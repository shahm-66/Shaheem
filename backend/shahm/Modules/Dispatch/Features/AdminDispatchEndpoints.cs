using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Shahm.Modules.Dispatch.Domain;
using Shahm.Modules.Dispatch.Infrastructure;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Paging;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Dispatch.Features;

/// <summary>The open private offer of a queued order, as the Admin sees it.</summary>
public sealed record AdminOpenOfferDto(Guid OfferId, Guid CaptainUserId, string CaptainName, DateTimeOffset CreatedAt, DateTimeOffset ExpiresAt, int RemainingSeconds);

/// <summary>
/// An order in the Admin dispatch queue. <see cref="Status"/> is the effective status: an order whose
/// private offer expired reads as <c>pending_dispatch</c> even before the expiry is recorded.
/// <see cref="Origin"/> tells a Merchant portal order from an Admin external one («طلب خارجي», R7); both
/// origins share this queue.
/// </summary>
public sealed record AdminQueueOrderDto(
    Guid OrderId, string OrderNumber, string Status, Guid MerchantId, string StoreName, string DestinationLabel,
    long DeliveryFeeFils, long? GoodsAmountFils, DateTimeOffset CreatedAt, AdminOpenOfferDto? OpenOffer, string Origin);

/// <summary>
/// One Captain for a private offer: what the offer dialog shows and nothing more (no coordinates, accuracy
/// or wallet balance). <see cref="Reasons"/> is empty when eligible; otherwise it lists computed codes
/// (<c>account_inactive</c>, <c>not_available</c>, <c>location_missing</c>, <c>location_stale</c>,
/// <c>location_inaccurate</c>, <c>active_assignment</c>, <c>wallet_blocked</c>, <c>wallet_missing</c>).
/// <see cref="LocationAgeSeconds"/> is the age of the last counted fix at the read and
/// <see cref="DistanceMeters"/> its straight-line distance from the pickup; both are null without one.
/// </summary>
public sealed record OfferCandidateDto(
    Guid CaptainUserId, string Username, string FullName, bool Eligible, string[] Reasons, int? LocationAgeSeconds, int? DistanceMeters);

/// <summary>
/// One page of the candidates for one order: eligible Captains first, then the nearest (D-A119, ten rows).
/// <see cref="Offerable"/> is false unless the order is effectively pending. <see cref="Total"/> and
/// <see cref="EligibleTotal"/> count every Captain matching the search, not only this page.
/// </summary>
public sealed record OfferCandidatesDto(Guid OrderId, string OrderNumber, string Status, bool Offerable, OfferCandidateDto[] Candidates,
    int Page, int PageSize, int ReturnedCount, int Total, int EligibleTotal);

/// <summary>Private offer request: the one Captain to offer the order to.</summary>
public sealed record PrivateOfferRequest(Guid? CaptainUserId);

/// <summary>
/// The Admin dispatch queue and private offers (Slice C1, D-A117). The queue lists orders waiting for
/// a Captain, whatever their origin. A private offer goes to one eligible Captain for two minutes of
/// server time; the server re-checks eligibility under the order lock.
/// </summary>
public static class AdminDispatchEndpoints
{
    /// <summary>Command type of a private offer (idempotency scope).</summary>
    public const string PrivateOfferCommand = "admin.order.private_offer";

    /// <summary>The statuses the queue can be filtered by.</summary>
    public static readonly IReadOnlyList<string> QueueStatuses = [OrderStatuses.PendingDispatch, OrderStatuses.OfferedPrivately];

    /// <summary>Maps the routes on the Admin group.</summary>
    public static void Map(RouteGroupBuilder admin)
    {
        admin.MapGet("/orders", QueueAsync).WithTags("Admin dispatch").WithName("ListDispatchQueue")
            .WithSummary("The ten oldest orders waiting for a Captain; use the directory for other pages; optional status filter")
            .Produces<AdminQueueOrderDto[]>()
            .WithProblems(ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.ServiceUnavailable);
        admin.MapGet("/orders/directory", QueueDirectoryAsync).WithTags("Admin dispatch").WithName("ListDispatchQueueDirectory")
            .WithSummary("One page of orders waiting for a Captain, ten rows each, oldest first (status, page)")
            .Produces<TablePage<AdminQueueOrderDto>>()
            .WithProblems(ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.ServiceUnavailable);
        admin.MapGet("/orders/{orderRef}/offer-candidates", CandidatesAsync).WithTags("Admin dispatch").WithName("ListOfferCandidates")
            .WithSummary("Captains with computed eligibility for a private offer of this order, ten per page, eligible and nearest first (q, page)")
            .Produces<OfferCandidatesDto>()
            .WithProblems(ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.ServiceUnavailable);
        admin.MapPost("/orders/{orderRef}/private-offer", OfferAsync).WithTags("Admin dispatch").WithName("SendPrivateOffer").WithBodyLimit()
            .WithSummary("Offer the order to one eligible Captain for two minutes (server time)")
            .Produces<AdminQueueOrderDto>(StatusCodes.Status201Created)
            .WithProblems(ApiProblems.OrdersNotEnabled, ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired,
                ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.OrderNotDispatchable, ApiProblems.CaptainNotEligible,
                ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable)
            // D-P65: refused outside the local synthetic environments (RealOrderGate).
            .RequireRealOrderGate();
    }

    private static async Task<IResult> QueueAsync(string? status, HttpContext http, ShahmDbContext db, TimeProvider clock, CancellationToken ct)
    {
        if (status is not null && !QueueStatuses.Contains(status))
            return ApiProblems.Result(ApiProblems.ValidationFailed, http, new Dictionary<string, string[]> { ["status"] = ["status_invalid"] });
        var now = clock.GetUtcNow();
        return TypedResults.Ok(await QueuePageAsync(FilteredQueue(db, status, now), 1, now, ct));
    }

    private static async Task<IResult> QueueDirectoryAsync(HttpContext http, ShahmDbContext db, TimeProvider clock, CancellationToken ct,
        string? status = null, string? page = null)
    {
        var errors = new Dictionary<string, string[]>();
        var pageNumber = TablePaging.ParsePage(page, errors);
        if (string.IsNullOrEmpty(status)) status = null;
        else if (!QueueStatuses.Contains(status)) errors["status"] = ["status_invalid"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);
        var now = clock.GetUtcNow();
        var rows = FilteredQueue(db, status, now);
        var total = await rows.CountAsync(ct);
        return TypedResults.Ok(TablePaging.Of(await QueuePageAsync(rows, pageNumber, now, ct), pageNumber, total));
    }

    /// <summary>The waiting orders whose effective status matches <paramref name="status"/> (all when null).</summary>
    private static IQueryable<QueueRow> FilteredQueue(ShahmDbContext db, string? status, DateTimeOffset now)
    {
        var rows = QueueRows(db, now).Where(r => QueueStatuses.Contains(r.Order.Status));
        // The effective-status filter runs in the query, before the limit, so older orders of the other
        // status can never push matching ones out of the page. An order stored as offered whose offer has
        // expired has no live offer row here, so it counts as pending (D-A117).
        if (status == OrderStatuses.PendingDispatch)
            rows = rows.Where(r => r.Order.Status == OrderStatuses.PendingDispatch || r.Offer == null);
        else if (status == OrderStatuses.OfferedPrivately)
            rows = rows.Where(r => r.Order.Status == OrderStatuses.OfferedPrivately && r.Offer != null);
        return rows;
    }

    private static async Task<IReadOnlyList<AdminQueueOrderDto>> QueuePageAsync(IQueryable<QueueRow> rows, int page, DateTimeOffset now, CancellationToken ct)
    {
        var orders = await rows.OrderBy(r => r.Order.CreatedAt).ThenBy(r => r.Order.OrderNumber)
            .Skip(TablePaging.Offset(page)).Take(TablePaging.PageSize).ToListAsync(ct);
        return [.. orders.Select(r => ToQueueDto(r, now))];
    }

    private static async Task<IResult> CandidatesAsync(string orderRef, HttpContext http, ShahmDbContext db, CaptainDispatchEligibility eligibility,
        TimeProvider clock, CancellationToken ct, string? q = null, string? page = null)
    {
        if (!OrderReferences.TryParse(orderRef, out var id, out var number)) return ApiProblems.Result(ApiProblems.NotFound, http);
        var errors = new Dictionary<string, string[]>();
        var pageNumber = TablePaging.ParsePage(page, errors);
        var search = RequestHelpers.Clean(q);
        if (search is { Length: > 100 }) errors["q"] = ["q_too_long"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);
        var now = clock.GetUtcNow();
        var order = await ByReference(db.Set<Order>().AsNoTracking(), id, number).SingleOrDefaultAsync(ct);
        if (order is null) return ApiProblems.Result(ApiProblems.NotFound, http);
        var live = await db.Set<OrderOffer>().AnyAsync(o => o.OrderId == order.Id && o.Status == OfferStatuses.Open && o.ExpiresAt > now, ct);
        var effective = OrderDispatchLock.EffectiveStatus(order.Status, live);
        // One statement searches, ranks (eligible, then nearest), counts and reads this page's facts: one snapshot.
        var ranked = await eligibility.RankAsync(order.PickupPointSnapshot, now, search, pageNumber, ct);
        OfferCandidateDto[] candidates = [.. ranked.Captains.Select(r => new OfferCandidateDto(
            r.CaptainUserId, r.Username, r.FullName, r.Eligible, [.. r.Reasons], r.LocationAgeSeconds, r.DistanceMeters))];
        return TypedResults.Ok(new OfferCandidatesDto(order.Id, OrderReferences.Format(order.OrderNumber), effective,
            effective == OrderStatuses.PendingDispatch, candidates, pageNumber, TablePaging.PageSize, candidates.Length, ranked.Total, ranked.EligibleTotal));
    }

    private static async Task<IResult> OfferAsync(string orderRef, PrivateOfferRequest? body, HttpContext http, IdempotentCommandRunner runner,
        ShahmDbContext db, CaptainDispatchEligibility eligibility, IOptions<DispatchOptions> options, AuditWriter audit, TimeProvider clock)
    {
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        if (body.CaptainUserId is not { } captainId || captainId == Guid.Empty)
            return ApiProblems.Result(ApiProblems.ValidationFailed, http, new Dictionary<string, string[]> { ["captainUserId"] = ["captain_required"] });
        if (!OrderReferences.TryParse(orderRef, out var id, out var number)) return ApiProblems.Result(ApiProblems.NotFound, http);

        var actor = http.Current();
        var orderId = await ByReference(db.Set<Order>().AsNoTracking(), id, number).Select(o => (Guid?)o.Id).SingleOrDefaultAsync(http.RequestAborted);
        if (orderId is null) return ApiProblems.Result(ApiProblems.NotFound, http);
        return await runner.RunAsync(http, actor.UserId, PrivateOfferCommand, new { orderId, captainId }, async ct =>
        {
            var order = await OrderDispatchLock.LockOrderAsync(db, orderId.Value, ct);
            if (order is null) return new ApiFailure(ApiProblems.NotFound);
            // A replacement offer first records the expiry of the previous one under this lock.
            await OrderDispatchLock.ExpireDueOfferAsync(db, order, clock.GetUtcNow(), ct);
            if (order.Status != OrderStatuses.PendingDispatch)
                return ApiFailure.Field(ApiProblems.OrderNotDispatchable, "status", order.Status);

            // The Captain's locks can wait; the offer's times and the eligibility check use the server time
            // read after all of them are held.
            var locked = await eligibility.CheckLockedAsync(captainId, ct);
            if (locked is null) return ApiFailure.Field(ApiProblems.ValidationFailed, "captainUserId", "captain_not_found");
            var (check, now) = (locked.Result, locked.CheckedAt);
            if (!check.Eligible) return ApiFailure.Field(ApiProblems.CaptainNotEligible, "reasons", [.. check.Reasons]);

            var offer = new OrderOffer
            {
                Id = Guid.NewGuid(), OrderId = order.Id, CaptainUserId = captainId, OfferMode = OfferModes.AdminPrivate, Status = OfferStatuses.Open,
                CreatedByUserId = actor.UserId, CreatedAt = now, ExpiresAt = now.AddSeconds(options.Value.PrivateOfferLifetimeSeconds),
            };
            db.Add(offer);
            order.Status = OrderStatuses.OfferedPrivately;
            order.UpdatedAt = now;
            db.Add(new OrderEvent { Id = Guid.NewGuid(), OrderId = order.Id, EventType = OrderEventTypes.OfferedPrivately, ActorUserId = actor.UserId, OfferId = offer.Id, OccurredAt = now });
            audit.Add(AuditTypes.OrderOfferedPrivately, AuditTypes.Success, actor: actor.UserId, subject: captainId, session: actor.SessionId,
                resourceType: "order", resourceId: order.Id.ToString("D"),
                changes: new { orderNumber = OrderReferences.Format(order.OrderNumber), offerId = offer.Id, expiresAt = offer.ExpiresAt });
            await db.SaveChangesAsync(ct);
            var row = await QueueRows(db, now).Where(r => r.Order.Id == order.Id).SingleAsync(ct);
            return new CommandSuccess(StatusCodes.Status201Created, ToQueueDto(row, now));
        });
    }

    /// <summary>A queue projection; member-initialized so EF can filter on its members.</summary>
    private sealed class QueueRow
    {
        public required Order Order { get; init; }
        public OrderOffer? Offer { get; init; }
        public string? CaptainUsername { get; init; }
        public string? CaptainFullName { get; init; }
    }

    /// <summary>Orders with their live (stored-open, unexpired) offer and its Captain's name.</summary>
    private static IQueryable<QueueRow> QueueRows(ShahmDbContext db, DateTimeOffset now) =>
        from o in db.Set<Order>().AsNoTracking()
        join f in db.Set<OrderOffer>().AsNoTracking().Where(f => f.Status == OfferStatuses.Open && f.ExpiresAt > now) on o.Id equals f.OrderId into offers
        from f in offers.DefaultIfEmpty()
        join u in db.Users on f.CaptainUserId equals u.Id into users
        from u in users.DefaultIfEmpty()
        join p in db.Set<UserProfile>() on f.CaptainUserId equals p.UserId into profiles
        from p in profiles.DefaultIfEmpty()
        select new QueueRow { Order = o, Offer = f, CaptainUsername = u != null ? u.UserName : null, CaptainFullName = p != null ? p.FullName : null };

    private static AdminQueueOrderDto ToQueueDto(QueueRow r, DateTimeOffset now)
    {
        var o = r.Order;
        var offer = r.Offer is { } f
            ? new AdminOpenOfferDto(f.Id, f.CaptainUserId, string.IsNullOrWhiteSpace(r.CaptainFullName) ? r.CaptainUsername ?? "" : r.CaptainFullName!,
                f.CreatedAt, f.ExpiresAt, (int)Math.Ceiling(Math.Max(0, (f.ExpiresAt - now).TotalSeconds)))
            : null;
        return new AdminQueueOrderDto(o.Id, OrderReferences.Format(o.OrderNumber), OrderDispatchLock.EffectiveStatus(o.Status, offer is not null),
            o.MerchantId, o.MerchantNameSnapshot, o.DestinationLabelSnapshot, o.DeliveryFeeFils, o.GoodsAmountFils, o.CreatedAt, offer, o.Origin);
    }

    private static IQueryable<Order> ByReference(IQueryable<Order> orders, Guid id, long number) =>
        number > 0 ? orders.Where(o => o.OrderNumber == number) : orders.Where(o => o.Id == id);
}
