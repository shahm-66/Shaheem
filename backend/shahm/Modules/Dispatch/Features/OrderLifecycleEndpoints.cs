using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Dispatch.Domain;
using Shahm.Modules.Dispatch.Infrastructure;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Orders.Domain;
using Shahm.Modules.Orders.Features;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Dispatch.Features;

/// <summary>
/// First arrival and Merchant cancellation (Slice C2, D-A90, D-A91, D-A117). Both take the shared
/// order lock (<see cref="OrderDispatchLock"/>) first, so when they race exactly one commits: an
/// arrival recorded first makes the cancellation fail with <c>captain_arrived</c>; a cancellation
/// committed first makes the arrival fail with <c>order_cancelled</c>.
/// </summary>
public static class OrderLifecycleEndpoints
{
    /// <summary>Command type of a first arrival (idempotency scope).</summary>
    public const string ArrivalCommand = "captain.order.arrival";

    /// <summary>Command type of a Merchant cancellation (idempotency scope).</summary>
    public const string CancelCommand = "merchant.order.cancel";

    /// <summary>Statuses the Merchant can cancel from, while the Captain has not arrived (D-A91).</summary>
    public static readonly IReadOnlyList<string> CancellableStatuses =
    [
        OrderStatuses.PendingDispatch, OrderStatuses.AwaitingCaptain, OrderStatuses.OfferedPrivately,
        OrderStatuses.Accepted, OrderStatuses.HeadingToPickup, OrderStatuses.DispatchExpired,
    ];

    /// <summary>Statuses in which the assigned Captain records the first arrival.</summary>
    public static readonly IReadOnlyList<string> ArrivalStatuses = [OrderStatuses.Accepted, OrderStatuses.HeadingToPickup];

    /// <summary>Maps the Captain arrival route.</summary>
    public static void MapCaptain(RouteGroupBuilder captain) =>
        captain.MapPost("/orders/{orderRef}/arrival", ArriveAsync).WithTags("Captain").WithName("RecordPickupArrival")
            .WithSummary("Record the first arrival at the pickup; a repeat returns the first time")
            .Produces<CaptainOrderDto>()
            .WithProblems(ApiProblems.OrdersNotEnabled, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden,
                ApiProblems.NotFound, ApiProblems.OrderCancelled, ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate, ApiProblems.ServiceUnavailable)
            // D-P65: refused outside the local synthetic environments (RealOrderGate).
            .RequireRealOrderGate();

    /// <summary>Maps the Merchant cancellation route.</summary>
    public static void MapMerchant(RouteGroupBuilder merchant) =>
        merchant.MapPost("/orders/{orderRef}/cancel", CancelAsync).WithTags("Merchant orders").WithName("CancelOwnOrder")
            .WithSummary("Cancel an own order before the Captain's first arrival; ends the assignment and withdraws an open offer")
            .Produces<MerchantOrderDto>()
            .WithProblems(ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden,
                ApiProblems.NotFound, ApiProblems.CaptainArrived, ApiProblems.OrderCancelled, ApiProblems.OrderNotCancellable,
                ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate, ApiProblems.ServiceUnavailable);

    private static async Task<IResult> ArriveAsync(string orderRef, HttpContext http, IdempotentCommandRunner runner, ShahmDbContext db,
        AuditWriter audit, TimeProvider clock)
    {
        if (!OrderReferences.TryParse(orderRef, out var id, out var number)) return ApiProblems.Result(ApiProblems.NotFound, http);
        var actor = http.Current();
        // Only an order this Captain was ever assigned is visible here; any other answers like an unknown one.
        var orderId = await OrderLookup.ByReference(db.Set<Order>().AsNoTracking(), id, number)
            .Where(o => db.Set<OrderAssignment>().Any(a => a.OrderId == o.Id && a.CaptainUserId == actor.UserId))
            .Select(o => (Guid?)o.Id).SingleOrDefaultAsync(http.RequestAborted);
        if (orderId is null) return ApiProblems.Result(ApiProblems.NotFound, http);

        return await runner.RunAsync(http, actor.UserId, ArrivalCommand, new { orderId }, async ct =>
        {
            var order = await OrderDispatchLock.LockOrderAsync(db, orderId.Value, ct);
            if (order is null) return new ApiFailure(ApiProblems.NotFound);
            if (order.Status == OrderStatuses.Cancelled) return new ApiFailure(ApiProblems.OrderCancelled);
            var assignment = await db.Set<OrderAssignment>()
                .SingleOrDefaultAsync(a => a.OrderId == order.Id && a.CaptainUserId == actor.UserId && a.EndedAt == null, ct);
            if (assignment is null) return new ApiFailure(ApiProblems.NotFound);

            // A repeat (or a later stage) keeps the first arrival time and writes nothing.
            if (order.PickupArrivedAt is not null || !ArrivalStatuses.Contains(order.Status))
                return CaptainOrderViews.CaptainCommandSuccess(order);

            var now = clock.GetUtcNow();
            order.PickupArrivedAt = now;
            order.UpdatedAt = now;
            db.Add(new OrderEvent
            {
                Id = Guid.NewGuid(), OrderId = order.Id, EventType = OrderEventTypes.PickupArrived, ActorUserId = actor.UserId,
                AssignmentId = assignment.Id, OccurredAt = now,
            });
            audit.Add(AuditTypes.OrderPickupArrived, AuditTypes.Success, actor: actor.UserId, subject: actor.UserId, session: actor.SessionId,
                resourceType: "order", resourceId: order.Id.ToString("D"),
                changes: new { orderNumber = OrderReferences.Format(order.OrderNumber), assignmentId = assignment.Id });
            await db.SaveChangesAsync(ct);
            return CaptainOrderViews.CaptainCommandSuccess(order);
        }, (stored, ct) => CaptainOrderViews.CaptainReplayBodyAsync(db, orderId.Value, actor.UserId, stored, ct));
    }

    private static async Task<IResult> CancelAsync(string orderRef, HttpContext http, IdempotentCommandRunner runner, ShahmDbContext db,
        AuditWriter audit, TimeProvider clock)
    {
        var merchantId = await MerchantOrderViews.OwnMerchantIdAsync(db, http, http.RequestAborted);
        if (merchantId is null || !OrderReferences.TryParse(orderRef, out var id, out var number)) return ApiProblems.Result(ApiProblems.NotFound, http);
        // Ownership is part of the lookup: another branch's order is "not found".
        var orderId = await OrderLookup.ByReference(db.Set<Order>().AsNoTracking(), id, number)
            .Where(o => o.MerchantId == merchantId).Select(o => (Guid?)o.Id).SingleOrDefaultAsync(http.RequestAborted);
        if (orderId is null) return ApiProblems.Result(ApiProblems.NotFound, http);
        var actor = http.Current();

        return await runner.RunAsync(http, actor.UserId, CancelCommand, new { orderId }, async ct =>
        {
            var order = await OrderDispatchLock.LockOrderAsync(db, orderId.Value, ct);
            if (order is null) return new ApiFailure(ApiProblems.NotFound);
            if (order.Status == OrderStatuses.Cancelled) return new ApiFailure(ApiProblems.OrderCancelled);
            if (order.PickupArrivedAt is not null) return new ApiFailure(ApiProblems.CaptainArrived);
            if (!CancellableStatuses.Contains(order.Status)) return ApiFailure.Field(ApiProblems.OrderNotCancellable, "status", order.Status);

            var now = clock.GetUtcNow();
            // Lock order: order → offer → assignment. A due offer is recorded as expired first, so only a
            // still-open offer is withdrawn.
            await OrderDispatchLock.ExpireDueOfferAsync(db, order, now, ct);
            // The query filters on the stored status, but returns the tracked instance: an offer just
            // marked expired above comes back with its in-memory status, so check it again here.
            var offer = await db.Set<OrderOffer>().SingleOrDefaultAsync(f => f.OrderId == order.Id && f.Status == OfferStatuses.Open, ct);
            if (offer is { Status: OfferStatuses.Open })
            {
                offer.Status = OfferStatuses.Withdrawn;
                offer.WithdrawnAt = now;
            }
            var withdrawn = offer is { Status: OfferStatuses.Withdrawn } ? offer : null;
            var assignment = await db.Set<OrderAssignment>()
                .FromSql($"SELECT * FROM orders.order_assignments WHERE order_id = {order.Id} AND ended_at IS NULL FOR UPDATE")
                .SingleOrDefaultAsync(ct);
            if (assignment is not null) assignment.EndedAt = now;

            order.Status = OrderStatuses.Cancelled;
            order.CancelledAt = now;
            order.UpdatedAt = now;
            db.Add(new OrderEvent
            {
                Id = Guid.NewGuid(), OrderId = order.Id, EventType = OrderEventTypes.OrderCancelled, ActorUserId = actor.UserId,
                OfferId = withdrawn?.Id, AssignmentId = assignment?.Id, OccurredAt = now,
            });
            audit.Add(AuditTypes.OrderCancelled, AuditTypes.Success, actor: actor.UserId, session: actor.SessionId,
                resourceType: "order", resourceId: order.Id.ToString("D"),
                changes: new
                {
                    orderNumber = OrderReferences.Format(order.OrderNumber), withdrawnOfferId = withdrawn?.Id, endedAssignmentId = assignment?.Id,
                });
            await db.SaveChangesAsync(ct);
            return new CommandSuccess(StatusCodes.Status200OK, MerchantOrderViews.ToMerchantDto(order, null));
        });
    }
}
