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
/// An offer as the Captain sees it before accepting: store, delivery area and fee only — no customer
/// data and no goods amount (D-A105: assigned Captain only). <see cref="RemainingSeconds"/> is computed
/// from server time, so the app's countdown does not depend on the device clock.
/// </summary>
public sealed record CaptainOfferDto(
    Guid OfferId, Guid OrderId, string OrderNumber, string StoreName, string DestinationLabel, long DeliveryFeeFils,
    DateTimeOffset ExpiresAt, int RemainingSeconds);

/// <summary>
/// The Captain's offers, acceptance and active order (Slice C1, D-A117). Acceptance commits the offer,
/// order, assignment and history together under the order lock, after re-checking eligibility.
/// </summary>
public static class CaptainOfferEndpoints
{
    /// <summary>Command type of an acceptance (idempotency scope).</summary>
    public const string AcceptCommand = "captain.offer.accept";

    /// <summary>Maps the routes on the Captain group.</summary>
    public static void Map(RouteGroupBuilder captain)
    {
        captain.MapGet("/offers", ListAsync).WithTags("Captain").WithName("ListOwnOffers")
            .WithSummary("The signed-in Captain's open, unexpired offers").Produces<CaptainOfferDto[]>()
            .WithProblems(ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.ServiceUnavailable);
        captain.MapPost("/offers/{offerId}/accept", AcceptAsync).WithTags("Captain").WithName("AcceptOffer")
            .WithSummary("Accept an own open offer; returns the active order").Produces<CaptainOrderDto>()
            .WithProblems(ApiProblems.OrdersNotEnabled, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden,
                ApiProblems.NotFound, ApiProblems.OfferUnavailable, ApiProblems.CaptainNotEligible, ApiProblems.IdempotencyConflict,
                ApiProblems.ConcurrentUpdate, ApiProblems.ServiceUnavailable)
            // D-P65: refused outside the local synthetic environments (RealOrderGate).
            .RequireRealOrderGate();
        captain.MapGet("/orders/active", ActiveAsync).WithTags("Captain").WithName("GetActiveOrder")
            .WithSummary("The signed-in Captain's live assignment; 204 when there is none")
            .Produces<CaptainOrderDto>().Produces(StatusCodes.Status204NoContent)
            .WithProblems(ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.ServiceUnavailable);
    }

    private static async Task<IResult> ListAsync(HttpContext http, ShahmDbContext db, TimeProvider clock, CancellationToken ct)
    {
        var captainId = http.Current().UserId;
        var now = clock.GetUtcNow();
        var rows = await (from f in db.Set<OrderOffer>().AsNoTracking()
                          join o in db.Set<Order>().AsNoTracking() on f.OrderId equals o.Id
                          where f.CaptainUserId == captainId && f.Status == OfferStatuses.Open && f.ExpiresAt > now
                          orderby f.ExpiresAt
                          select new { f, o }).ToListAsync(ct);
        return TypedResults.Ok(rows.Select(r => new CaptainOfferDto(
            r.f.Id, r.o.Id, OrderReferences.Format(r.o.OrderNumber), r.o.MerchantNameSnapshot, r.o.DestinationLabelSnapshot, r.o.DeliveryFeeFils,
            r.f.ExpiresAt, (int)Math.Ceiling((r.f.ExpiresAt - now).TotalSeconds))).ToArray());
    }

    private static async Task<IResult> AcceptAsync(string offerId, HttpContext http, IdempotentCommandRunner runner, ShahmDbContext db,
        CaptainDispatchEligibility eligibility, AuditWriter audit)
    {
        if (!Guid.TryParse(offerId, out var id) || id == Guid.Empty) return ApiProblems.Result(ApiProblems.NotFound, http);
        var actor = http.Current();
        // Another Captain's offer id answers like an unknown one.
        var orderId = await db.Set<OrderOffer>().AsNoTracking().Where(f => f.Id == id && f.CaptainUserId == actor.UserId)
            .Select(f => (Guid?)f.OrderId).SingleOrDefaultAsync(http.RequestAborted);
        if (orderId is null) return ApiProblems.Result(ApiProblems.NotFound, http);

        return await runner.RunAsync(http, actor.UserId, AcceptCommand, new { offerId = id }, async ct =>
        {
            var order = await OrderDispatchLock.LockOrderAsync(db, orderId.Value, ct);
            if (order is null) return new ApiFailure(ApiProblems.NotFound);
            var offer = await db.Set<OrderOffer>().FromSql($"SELECT * FROM dispatch.order_offers WHERE id = {id} FOR UPDATE").SingleAsync(ct);
            // A refused acceptance writes nothing: expiry is recorded later, by a successful write under this lock.
            if (offer.Status != OfferStatuses.Open || order.Status != OrderStatuses.OfferedPrivately) return new ApiFailure(ApiProblems.OfferUnavailable);

            // The Captain's account, availability and wallet locks can wait. The time used below is read
            // after all of them are held, so an offer that expired (or a fix that went stale) while this
            // request waited is refused, and a successful acceptance is stamped with that time.
            var locked = await eligibility.CheckLockedAsync(actor.UserId, ct);
            if (locked is null) return new ApiFailure(ApiProblems.Forbidden);
            var (check, now) = (locked.Result, locked.CheckedAt);
            if (!offer.IsOpenAt(now)) return new ApiFailure(ApiProblems.OfferUnavailable);
            if (!check.Eligible) return ApiFailure.Field(ApiProblems.CaptainNotEligible, "reasons", [.. check.Reasons]);

            var assignment = new OrderAssignment
            {
                Id = Guid.NewGuid(), OrderId = order.Id, CaptainUserId = actor.UserId, AssignedAt = now,
                OfferId = offer.Id, StartReason = AssignmentStartReasons.PrivateOffer, ActorUserId = actor.UserId,
            };
            db.Add(assignment);
            offer.Status = OfferStatuses.Accepted;
            offer.RespondedAt = now;
            order.Status = OrderStatuses.Accepted;
            order.UpdatedAt = now;
            db.Add(new OrderEvent
            {
                Id = Guid.NewGuid(), OrderId = order.Id, EventType = OrderEventTypes.OfferAccepted, ActorUserId = actor.UserId,
                OfferId = offer.Id, AssignmentId = assignment.Id, OccurredAt = now,
            });
            audit.Add(AuditTypes.OrderOfferAccepted, AuditTypes.Success, actor: actor.UserId, subject: actor.UserId, session: actor.SessionId,
                resourceType: "order", resourceId: order.Id.ToString("D"),
                changes: new { orderNumber = OrderReferences.Format(order.OrderNumber), offerId = offer.Id, assignmentId = assignment.Id });
            await db.SaveChangesAsync(ct);
            return CaptainOrderViews.CaptainCommandSuccess(order);
        }, (stored, ct) => CaptainOrderViews.CaptainReplayBodyAsync(db, orderId.Value, actor.UserId, stored, ct));
    }

    private static async Task<IResult> ActiveAsync(HttpContext http, ShahmDbContext db, CancellationToken ct)
    {
        var captainId = http.Current().UserId;
        var order = await (from a in db.Set<OrderAssignment>().AsNoTracking()
                           join o in db.Set<Order>().AsNoTracking() on a.OrderId equals o.Id
                           where a.CaptainUserId == captainId && a.EndedAt == null
                           select o).SingleOrDefaultAsync(ct);
        return order is null ? TypedResults.NoContent() : TypedResults.Ok(CaptainOrderViews.ToCaptainDto(order));
    }
}
