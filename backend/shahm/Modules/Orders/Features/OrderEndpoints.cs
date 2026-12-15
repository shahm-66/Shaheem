using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using NetTopologySuite.Geometries;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Dispatch.Infrastructure;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Orders.Domain;
using Shahm.Modules.Pricing.Features;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Paging;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;
using static Shahm.Modules.Orders.Features.MerchantOrderViews;

namespace Shahm.Modules.Orders.Features;

/// <summary>Quote request: the destination the Merchant selected.</summary>
public sealed record DeliveryQuoteRequest(Guid? DestinationAreaId);

/// <summary>
/// A delivery fee quote shown to the Merchant. Sending <see cref="QuoteId"/> with the order before
/// <see cref="ExpiresAt"/> charges exactly <see cref="DeliveryFeeFils"/>.
/// </summary>
public sealed record DeliveryQuoteDto(Guid QuoteId, Guid DestinationAreaId, string DestinationLabel, long DeliveryFeeFils, DateTimeOffset ExpiresAt);

/// <summary>
/// Immediate order creation. The fee comes from the quote, never from this body.
/// <see cref="GoodsAmountFils"/>: null or absent = omitted, 0 = an explicit zero.
/// </summary>
public sealed record CreateOrderRequest(
    Guid? QuoteId, Guid? DestinationAreaId, string? CustomerName, string? CustomerPhone, string? DeliveryNotes, long? GoodsAmountFils);

/// <summary>
/// The Merchant's own order. The only Captain data is <see cref="CaptainFirstName"/>, the first word of
/// the assigned Captain's name while the assignment is live (D-A96): never a phone, id or location.
/// <see cref="PickupArrivedAt"/> and <see cref="CancelledAt"/> are server times (Slice C2); the Merchant
/// can cancel only while both are null and the order is not picked up or finished. <see cref="Origin"/> is
/// <c>admin_external</c> for an order SHAHM's team created for the branch («أنشأه فريق شهم», R7); the
/// exact external destination is never part of the Merchant's view. <see cref="Status"/> is the effective
/// status: an order whose private offer has expired reads as <c>pending_dispatch</c> (D-A117), like the Admin queue.
/// </summary>
public sealed record MerchantOrderDto(
    Guid OrderId, string OrderNumber, string Status, string OrderKind, Guid DestinationAreaId, string DestinationLabel,
    string? CustomerName, string? CustomerPhone, string? DeliveryNotes, long DeliveryFeeFils, long? GoodsAmountFils, DateTimeOffset CreatedAt,
    string? CaptainFirstName, DateTimeOffset? PickupArrivedAt, DateTimeOffset? CancelledAt, string Origin);

/// <summary>The pickup point on the Captain's order details.</summary>
public sealed record OrderPickupDto(double Latitude, double Longitude);

/// <summary>
/// The exact destination of an Admin external order (R7, D-A116): the customer point and the address
/// and/or building details the Admin entered. Given only to the currently assigned Captain, and only
/// once the goods are picked up (<c>picked_up</c> or <c>on_the_way</c>).
/// </summary>
public sealed record CaptainExternalDestinationDto(double Latitude, double Longitude, string? AddressText, string? BuildingDetails);

/// <summary>
/// The assigned Captain's order details. <see cref="GoodsAmountFils"/> is the amount to collect from
/// the customer for the goods (a manual reminder, D-A98 as amended); <see cref="DeliveryFeeFils"/> is
/// shown separately. Neither involves payment processing. <see cref="PickupArrivedAt"/> is the server
/// time of the first arrival at the pickup (Slice C2), null until then. <see cref="ExternalDestination"/> is
/// set only for an Admin external order after pickup (R7, D-A116); otherwise null. <see cref="Pickup"/> is
/// null when the order's stored point cannot be used; the order stays readable and the app switches
/// navigation off (D-A123).
/// </summary>
public sealed record CaptainOrderDto(
    Guid OrderId, string OrderNumber, string Status, string StoreName, OrderPickupDto? Pickup, string DestinationLabel,
    string? CustomerName, string? CustomerPhone, string? DeliveryNotes, long DeliveryFeeFils, long? GoodsAmountFils, DateTimeOffset CreatedAt,
    DateTimeOffset? PickupArrivedAt, string Origin, CaptainExternalDestinationDto? ExternalDestination);

/// <summary>
/// Merchant order creation and own-branch reads (owner decisions 2026-12-06, Slice B). A quote binds a
/// fee to the branch and destination; creation re-checks current eligibility and stores the quoted fee
/// as the order's snapshot. Reads accept the UUID or the display number and always filter by owner.
/// </summary>
public static class MerchantOrderEndpoints
{
    private static readonly ProblemKind[] ReadProblems =
        [ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.ServiceUnavailable];

    /// <summary>Maps the Merchant order routes.</summary>
    public static void Map(RouteGroupBuilder merchant)
    {
        merchant.MapPost("/delivery-quotes", QuoteAsync).WithTags("Merchant orders").WithName("CreateDeliveryQuote").WithBodyLimit()
            .WithSummary("Quote the delivery fee for one destination of the signed-in branch")
            .Produces<DeliveryQuoteDto>(StatusCodes.Status201Created)
            .WithProblems(ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession,
                ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.OrderingUnavailable, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable);
        merchant.MapPost("/orders", CreateAsync).WithTags("Merchant orders").WithName("CreateOrder").WithBodyLimit()
            .WithSummary("Create an immediate order with a valid quote (the quoted fee is honored)")
            .Produces<MerchantOrderDto>(StatusCodes.Status201Created)
            .WithProblems(ApiProblems.OrdersNotEnabled, ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired,
                ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.OrderingUnavailable, ApiProblems.QuoteExpired,
                ApiProblems.QuoteAlreadyUsed, ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate, ApiProblems.PayloadTooLarge,
                ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable)
            // D-P65: refused outside the local synthetic environments (RealOrderGate).
            .RequireRealOrderGate();
        merchant.MapGet("/orders", ListAsync).WithTags("Merchant orders").WithName("ListOwnOrders")
            .WithSummary("The signed-in branch's ten latest orders, newest first; use the directory for other pages")
            .Produces<MerchantOrderDto[]>().WithProblems(ReadProblems);
        merchant.MapGet("/orders/directory", DirectoryAsync).WithTags("Merchant orders").WithName("ListOwnOrderDirectory")
            .WithSummary("One page of the signed-in branch's orders, ten rows each, newest first (group=waiting|active, page)")
            .Produces<TablePage<MerchantOrderDto>>().WithProblems([ApiProblems.ValidationFailed, .. ReadProblems]);
        merchant.MapGet("/orders/{orderRef}", GetAsync).WithTags("Merchant orders").WithName("GetOwnOrder")
            .WithSummary("One order of the signed-in branch, by UUID or display number").Produces<MerchantOrderDto>().WithProblems(ReadProblems);
    }

    /// <summary>
    /// The <c>group</c> filter of the directory: <c>waiting</c> = open orders without a Captain,
    /// <c>active</c> = a Captain is assigned and the order is not finished. Both are read from the stored
    /// status: an expired private offer is still waiting, so the effective status never changes the group.
    /// </summary>
    private static readonly Dictionary<string, string[]> Groups = new()
    {
        ["waiting"] = [OrderStatuses.PendingDispatch, OrderStatuses.AwaitingCaptain, OrderStatuses.OfferedPrivately, OrderStatuses.DispatchExpired],
        ["active"] = [OrderStatuses.Accepted, OrderStatuses.HeadingToPickup, OrderStatuses.PickedUp, OrderStatuses.OnTheWay],
    };

    private static async Task<IResult> QuoteAsync(DeliveryQuoteRequest? body, HttpContext http, ShahmDbContext db, IOptions<OrderOptions> options,
        TimeProvider clock, CancellationToken ct)
    {
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        if (body.DestinationAreaId is not { } areaId || areaId == Guid.Empty)
            return ApiProblems.Result(ApiProblems.ValidationFailed, http, new Dictionary<string, string[]> { ["destinationAreaId"] = ["destination_required"] });

        var actor = http.Current();
        var merchant = await db.Set<Merchant>().AsNoTracking().SingleOrDefaultAsync(m => m.UserId == actor.UserId, ct);
        if (merchant is null) return ApiProblems.Result(ApiProblems.NotFound, http);

        var (failure, quote) = await DeliveryQuoteIssuer.IssueAsync(db, merchant, areaId, actor.UserId, requireActiveLogin: false,
            options.Value.QuoteLifetimeMinutes, clock.GetUtcNow(), ct);
        return failure is not null
            ? ApiProblems.Result(failure.Kind, http, failure.Errors)
            : TypedResults.Json(quote, statusCode: StatusCodes.Status201Created);
    }

    private static async Task<IResult> CreateAsync(CreateOrderRequest? body, HttpContext http, IdempotentCommandRunner runner, ShahmDbContext db,
        AuditWriter audit, TimeProvider clock, CancellationToken ct)
    {
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var errors = new Dictionary<string, string[]>();
        if (body.QuoteId is not { } quoteId || quoteId == Guid.Empty) errors["quoteId"] = ["quote_required"];
        if (body.DestinationAreaId is not { } areaId || areaId == Guid.Empty) errors["destinationAreaId"] = ["destination_required"];
        var customerName = RequestHelpers.Clean(body.CustomerName);
        if (OrderRules.TextLength(customerName) > OrderRules.CustomerNameMaxLength) errors["customerName"] = ["customer_name_too_long"];
        var notes = RequestHelpers.Clean(body.DeliveryNotes);
        if (OrderRules.TextLength(notes) > OrderRules.DeliveryNotesMaxLength) errors["deliveryNotes"] = ["delivery_notes_too_long"];
        var (phone, phoneError) = OrderRules.NormalizeCustomerPhone(body.CustomerPhone);
        if (phoneError is not null) errors["customerPhone"] = [phoneError];
        if (OrderRules.ValidateGoodsAmount(body.GoodsAmountFils) is { } goodsError) errors["goodsAmountFils"] = [goodsError];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var actor = http.Current();
        var qid = body.QuoteId!.Value;
        var aid = body.DestinationAreaId!.Value;
        var goods = body.GoodsAmountFils;
        return await runner.RunAsync(http, actor.UserId, "merchant.order.create", new { qid, aid, customerName, phone, notes, goods }, async ct2 =>
        {
            var merchant = await db.Set<Merchant>().AsNoTracking().SingleOrDefaultAsync(m => m.UserId == actor.UserId, ct2);
            if (merchant is null) return new ApiFailure(ApiProblems.NotFound);

            // Lock the quote so two submissions with different keys cannot both use it. Only a quote this
            // Merchant account requested qualifies (D-A116): another branch's quote, or one an Admin issued
            // for this branch, answers like an unknown one, so it reveals nothing.
            var (quoteFailure, quote, now) = await DeliveryQuoteIssuer.ConsumeAsync(db, qid, merchant.Id, actor.UserId, aid, clock, ct2);
            if (quoteFailure is not null) return quoteFailure;

            // Current eligibility is still required; only the fee is honored from the quote.
            var state = await DeliveryQuoteIssuer.EvaluateAsync(db, merchant, aid, requireActiveLogin: false, ct2);
            if (DeliveryQuoteIssuer.Unavailable(state, out var destination) is { } failure) return failure;

            var order = new Order
            {
                Id = Guid.NewGuid(), MerchantId = merchant.Id, CreatedByUserId = actor.UserId, PickupLocationId = state.Pickup!.Id,
                DestinationAreaId = aid, QuoteId = qid, OrderKind = OrderKinds.Instant, Status = OrderStatuses.PendingDispatch,
                MerchantNameSnapshot = merchant.StoreName, PickupPointSnapshot = state.Pickup.PickupPoint, DestinationLabelSnapshot = destination!.Label,
                CustomerName = customerName, CustomerPhone = phone, DeliveryNotes = notes,
                DeliveryFeeFils = quote!.DeliveryFeeFils, GoodsAmountFils = goods, CreatedAt = now, UpdatedAt = now,
                Origin = OrderOrigins.MerchantPortal,
            };
            db.Add(order);
            await db.SaveChangesAsync(ct2);
            audit.Add(AuditTypes.OrderCreated, AuditTypes.Success, actor: actor.UserId, session: actor.SessionId,
                resourceType: "order", resourceId: order.Id.ToString("D"),
                changes: new
                {
                    orderNumber = OrderReferences.Format(order.OrderNumber), origin = order.Origin, quoteId = qid, deliveryFeeFils = order.DeliveryFeeFils,
                    currentPriceFils = destination.DeliveryFeeFils, goodsAmountEntered = goods is not null,
                });
            await db.SaveChangesAsync(ct2);
            return new CommandSuccess(StatusCodes.Status201Created, ToMerchantDto(order, null), $"/api/v1/merchant/orders/{order.Id:D}");
        });
    }

    private static async Task<IResult> ListAsync(HttpContext http, ShahmDbContext db, TimeProvider clock, CancellationToken ct)
    {
        var merchantId = await OwnMerchantIdAsync(db, http, ct);
        if (merchantId is null) return ApiProblems.Result(ApiProblems.NotFound, http);
        return TypedResults.Ok(await PageAsync(db, db.Set<Order>().AsNoTracking().Where(o => o.MerchantId == merchantId), 1, clock.GetUtcNow(), ct));
    }

    private static async Task<IResult> DirectoryAsync(HttpContext http, ShahmDbContext db, TimeProvider clock, CancellationToken ct,
        string? group = null, string? page = null)
    {
        var errors = new Dictionary<string, string[]>();
        var pageNumber = TablePaging.ParsePage(page, errors);
        string[]? statuses = null;
        if (!string.IsNullOrEmpty(group) && !Groups.TryGetValue(group, out statuses)) errors["group"] = ["group_invalid"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);
        var merchantId = await OwnMerchantIdAsync(db, http, ct);
        if (merchantId is null) return ApiProblems.Result(ApiProblems.NotFound, http);

        var source = db.Set<Order>().AsNoTracking().Where(o => o.MerchantId == merchantId);
        if (statuses is not null) source = source.Where(o => statuses.Contains(o.Status));
        var total = await source.CountAsync(ct);
        return TypedResults.Ok(TablePaging.Of(await PageAsync(db, source, pageNumber, clock.GetUtcNow(), ct), pageNumber, total));
    }

    /// <summary>One page of <paramref name="source"/> (already limited to the branch), newest first.</summary>
    private static async Task<IReadOnlyList<MerchantOrderDto>> PageAsync(ShahmDbContext db, IQueryable<Order> source, int page, DateTimeOffset now, CancellationToken ct)
    {
        var orders = await source.OrderByDescending(o => o.CreatedAt).ThenByDescending(o => o.OrderNumber)
            .Skip(TablePaging.Offset(page)).Take(TablePaging.PageSize).ToListAsync(ct);
        Guid[] ids = [.. orders.Select(o => o.Id)];
        var names = await CaptainFirstNamesAsync(db, ids, ct);
        var live = await OrderDispatchLock.OrdersWithLiveOfferAsync(db, ids, now, ct);
        return [.. orders.Select(o => ToMerchantDto(o, names.GetValueOrDefault(o.Id), live.Contains(o.Id)))];
    }

    private static async Task<IResult> GetAsync(string orderRef, HttpContext http, ShahmDbContext db, TimeProvider clock, CancellationToken ct)
    {
        var merchantId = await OwnMerchantIdAsync(db, http, ct);
        if (merchantId is null || !OrderReferences.TryParse(orderRef, out var id, out var number)) return ApiProblems.Result(ApiProblems.NotFound, http);
        // Ownership is part of the query: another branch's order is "not found", whichever identifier is used.
        var order = await OrderLookup.ByReference(db.Set<Order>().AsNoTracking(), id, number)
            .Where(o => o.MerchantId == merchantId).SingleOrDefaultAsync(ct);
        if (order is null) return ApiProblems.Result(ApiProblems.NotFound, http);
        var names = await CaptainFirstNamesAsync(db, [order.Id], ct);
        var live = await OrderDispatchLock.OrdersWithLiveOfferAsync(db, [order.Id], clock.GetUtcNow(), ct);
        return TypedResults.Ok(ToMerchantDto(order, names.GetValueOrDefault(order.Id), live.Contains(order.Id)));
    }
}

/// <summary>
/// The assigned Captain's order details (Slice B). Readable only while the caller holds the order's
/// active assignment; otherwise the order is "not found", whichever identifier is used. Assignments
/// are created by accepting a private offer (Slice C1, <c>CaptainOfferEndpoints</c>).
/// </summary>
public static class CaptainOrderEndpoints
{
    /// <summary>Maps the Captain order route.</summary>
    public static void Map(RouteGroupBuilder captain) =>
        captain.MapGet("/orders/{orderRef}", GetAsync).WithTags("Captain").WithName("GetAssignedOrder")
            .WithSummary("Details of an order assigned to the signed-in Captain, by UUID or display number")
            .Produces<CaptainOrderDto>()
            .WithProblems(ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.ServiceUnavailable);

    private static async Task<IResult> GetAsync(string orderRef, HttpContext http, ShahmDbContext db, CancellationToken ct)
    {
        if (!OrderReferences.TryParse(orderRef, out var id, out var number)) return ApiProblems.Result(ApiProblems.NotFound, http);
        var captainId = http.Current().UserId;
        var order = await OrderLookup.ByReference(db.Set<Order>().AsNoTracking(), id, number)
            .Where(o => db.Set<OrderAssignment>().Any(a => a.OrderId == o.Id && a.CaptainUserId == captainId && a.EndedAt == null))
            .SingleOrDefaultAsync(ct);
        return order is null ? ApiProblems.Result(ApiProblems.NotFound, http) : TypedResults.Ok(CaptainOrderViews.ToCaptainDto(order));
    }
}

/// <summary>Filters orders by the identifier parsed with <see cref="OrderReferences.TryParse"/>.</summary>
internal static class OrderLookup
{
    /// <summary>By display number when <paramref name="number"/> is set, otherwise by UUID. Callers add the ownership filter.</summary>
    public static IQueryable<Order> ByReference(IQueryable<Order> orders, Guid id, long number) =>
        number > 0 ? orders.Where(o => o.OrderNumber == number) : orders.Where(o => o.Id == id);
}
