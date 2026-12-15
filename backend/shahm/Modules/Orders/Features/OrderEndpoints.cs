using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Shahm.Modules.Accounts.Contracts;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Orders.Domain;
using Shahm.Modules.Pricing.Contracts;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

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

/// <summary>The Merchant's own order. No Captain data: none is assigned before dispatch exists.</summary>
public sealed record MerchantOrderDto(
    Guid OrderId, string OrderNumber, string Status, string OrderKind, Guid DestinationAreaId, string DestinationLabel,
    string? CustomerName, string? CustomerPhone, string? DeliveryNotes, long DeliveryFeeFils, long? GoodsAmountFils, DateTimeOffset CreatedAt);

/// <summary>The pickup point on the Captain's order details.</summary>
public sealed record OrderPickupDto(double Latitude, double Longitude);

/// <summary>
/// The assigned Captain's order details. <see cref="GoodsAmountFils"/> is the amount to collect from
/// the customer for the goods (a manual reminder, D-A98 as amended); <see cref="DeliveryFeeFils"/> is
/// shown separately. Neither involves payment processing.
/// </summary>
public sealed record CaptainOrderDto(
    Guid OrderId, string OrderNumber, string Status, string StoreName, OrderPickupDto Pickup, string DestinationLabel,
    string? CustomerName, string? CustomerPhone, string? DeliveryNotes, long DeliveryFeeFils, long? GoodsAmountFils, DateTimeOffset CreatedAt);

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
            .WithProblems(ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired,
                ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.OrderingUnavailable, ApiProblems.QuoteExpired,
                ApiProblems.QuoteAlreadyUsed, ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate, ApiProblems.PayloadTooLarge,
                ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable);
        merchant.MapGet("/orders", ListAsync).WithTags("Merchant orders").WithName("ListOwnOrders")
            .WithSummary("The signed-in branch's latest orders, newest first").Produces<MerchantOrderDto[]>().WithProblems(ReadProblems);
        merchant.MapGet("/orders/{orderRef}", GetAsync).WithTags("Merchant orders").WithName("GetOwnOrder")
            .WithSummary("One order of the signed-in branch, by UUID or display number").Produces<MerchantOrderDto>().WithProblems(ReadProblems);
    }

    /// <summary>The most orders one list read returns.</summary>
    public const int ListLimit = 50;

    private static async Task<IResult> QuoteAsync(DeliveryQuoteRequest? body, HttpContext http, ShahmDbContext db, IMerchantBranches branches, IMerchantOrdering ordering, IOptions<OrderOptions> options,
        TimeProvider clock, CancellationToken ct)
    {
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        if (body.DestinationAreaId is not { } areaId || areaId == Guid.Empty)
            return ApiProblems.Result(ApiProblems.ValidationFailed, http, new Dictionary<string, string[]> { ["destinationAreaId"] = ["destination_required"] });

        var actor = http.Current();
        if (await branches.FindIdByUserAsync(actor.UserId, ct) is not { } merchantId || await ordering.EvaluateAsync(merchantId, ct) is not { } state)
            return ApiProblems.Result(ApiProblems.NotFound, http);
        if (Unavailable(state, areaId, out var destination) is { } failure) return ApiProblems.Result(failure.Kind, http, failure.Errors);

        var now = clock.GetUtcNow();
        var quote = new DeliveryQuote
        {
            Id = Guid.NewGuid(), MerchantId = merchantId, DestinationAreaId = areaId, DeliveryFeeFils = destination!.DeliveryFeeFils,
            CreatedByUserId = actor.UserId, CreatedAt = now, ExpiresAt = now.AddMinutes(options.Value.QuoteLifetimeMinutes),
        };
        db.Add(quote);
        await db.SaveChangesAsync(ct);
        return TypedResults.Json(new DeliveryQuoteDto(quote.Id, areaId, destination.Label, quote.DeliveryFeeFils, quote.ExpiresAt), statusCode: StatusCodes.Status201Created);
    }

    private static async Task<IResult> CreateAsync(CreateOrderRequest? body, HttpContext http, IdempotentCommandRunner runner, ShahmDbContext db,
        IMerchantBranches branches, IMerchantOrdering ordering, AuditWriter audit, TimeProvider clock, CancellationToken ct)
    {
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var errors = new Dictionary<string, string[]>();
        if (body.QuoteId is not { } quoteId || quoteId == Guid.Empty) errors["quoteId"] = ["quote_required"];
        if (body.DestinationAreaId is not { } areaId || areaId == Guid.Empty) errors["destinationAreaId"] = ["destination_required"];
        var customerName = RequestHelpers.Clean(body.CustomerName);
        if (customerName is { Length: > OrderRules.CustomerNameMaxLength }) errors["customerName"] = ["customer_name_too_long"];
        var notes = RequestHelpers.Clean(body.DeliveryNotes);
        if (notes is { Length: > OrderRules.DeliveryNotesMaxLength }) errors["deliveryNotes"] = ["delivery_notes_too_long"];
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
            if (await branches.FindIdByUserAsync(actor.UserId, ct2) is not { } merchantId) return new ApiFailure(ApiProblems.NotFound);

            // Lock the quote so two submissions with different keys cannot both use it.
            var quote = await db.Set<DeliveryQuote>()
                .FromSql($"SELECT * FROM orders.delivery_quotes WHERE id = {qid} AND merchant_id = {merchantId} FOR UPDATE")
                .AsNoTracking().SingleOrDefaultAsync(ct2);
            // Another branch's quote answers like an unknown one, so it reveals nothing.
            if (quote is null) return ApiFailure.Field(ApiProblems.ValidationFailed, "quoteId", "quote_invalid");
            if (quote.DestinationAreaId != aid) return ApiFailure.Field(ApiProblems.ValidationFailed, "destinationAreaId", "quote_destination_mismatch");
            if (await db.Set<Order>().AnyAsync(o => o.QuoteId == qid, ct2)) return new ApiFailure(ApiProblems.QuoteAlreadyUsed);
            var now = clock.GetUtcNow();
            if (now >= quote.ExpiresAt) return new ApiFailure(ApiProblems.QuoteExpired);

            // Current eligibility is still required; only the fee is honored from the quote.
            if (await ordering.EvaluateAsync(merchantId, ct2) is not { } state) return new ApiFailure(ApiProblems.NotFound);
            if (Unavailable(state, aid, out var destination) is { } failure) return failure;

            var order = new Order
            {
                Id = Guid.NewGuid(), MerchantId = merchantId, CreatedByUserId = actor.UserId, PickupLocationId = state.Branch.Pickup!.Id,
                DestinationAreaId = aid, QuoteId = qid, OrderKind = OrderKinds.Instant, Status = OrderStatuses.PendingDispatch,
                MerchantNameSnapshot = state.Branch.StoreName, PickupPointSnapshot = state.Branch.Pickup.Point, DestinationLabelSnapshot = destination!.Label,
                CustomerName = customerName, CustomerPhone = phone, DeliveryNotes = notes,
                DeliveryFeeFils = quote.DeliveryFeeFils, GoodsAmountFils = goods, CreatedAt = now, UpdatedAt = now,
            };
            db.Add(order);
            await db.SaveChangesAsync(ct2);
            audit.Add(AuditTypes.OrderCreated, AuditTypes.Success, actor: actor.UserId, session: actor.SessionId,
                resourceType: "order", resourceId: order.Id.ToString("D"),
                changes: new
                {
                    orderNumber = OrderReferences.Format(order.OrderNumber), quoteId = qid, deliveryFeeFils = order.DeliveryFeeFils,
                    currentPriceFils = destination.DeliveryFeeFils, goodsAmountEntered = goods is not null,
                });
            await db.SaveChangesAsync(ct2);
            return new CommandSuccess(StatusCodes.Status201Created, ToMerchantDto(order), $"/api/v1/merchant/orders/{order.Id:D}");
        });
    }

    private static async Task<IResult> ListAsync(HttpContext http, ShahmDbContext db, IMerchantBranches branches, CancellationToken ct)
    {
        var merchantId = await branches.FindIdByUserAsync(http.Current().UserId, ct);
        if (merchantId is null) return ApiProblems.Result(ApiProblems.NotFound, http);
        var orders = await db.Set<Order>().AsNoTracking().Where(o => o.MerchantId == merchantId)
            .OrderByDescending(o => o.CreatedAt).ThenByDescending(o => o.OrderNumber).Take(ListLimit).ToListAsync(ct);
        return TypedResults.Ok(orders.Select(ToMerchantDto).ToArray());
    }

    private static async Task<IResult> GetAsync(string orderRef, HttpContext http, ShahmDbContext db, IMerchantBranches branches, CancellationToken ct)
    {
        var merchantId = await branches.FindIdByUserAsync(http.Current().UserId, ct);
        if (merchantId is null || !OrderReferences.TryParse(orderRef, out var id, out var number)) return ApiProblems.Result(ApiProblems.NotFound, http);
        // Ownership is part of the query: another branch's order is "not found", whichever identifier is used.
        var order = await OrderLookup.ByReference(db.Set<Order>().AsNoTracking(), id, number)
            .Where(o => o.MerchantId == merchantId).SingleOrDefaultAsync(ct);
        return order is null ? ApiProblems.Result(ApiProblems.NotFound, http) : TypedResults.Ok(ToMerchantDto(order));
    }

    /// <summary>A blocker failure, or null with the orderable destination for <paramref name="areaId"/>.</summary>
    private static ApiFailure? Unavailable(OrderingState state, Guid areaId, out OrderableDestination? destination)
    {
        destination = null;
        if (!state.Available) return new ApiFailure(ApiProblems.OrderingUnavailable, new Dictionary<string, string[]> { ["ordering"] = [.. state.Blockers] });
        destination = state.Destinations.FirstOrDefault(d => d.AreaId == areaId);
        return destination is null ? ApiFailure.Field(ApiProblems.OrderingUnavailable, "destinationAreaId", "destination_not_orderable") : null;
    }

    private static MerchantOrderDto ToMerchantDto(Order o) => new(
        o.Id, OrderReferences.Format(o.OrderNumber), o.Status, o.OrderKind, o.DestinationAreaId, o.DestinationLabelSnapshot,
        o.CustomerName, o.CustomerPhone, o.DeliveryNotes, o.DeliveryFeeFils, o.GoodsAmountFils, o.CreatedAt);
}

/// <summary>
/// The assigned Captain's order details (Slice B). Readable only while the caller holds the order's
/// active assignment; otherwise the order is "not found", whichever identifier is used. No route
/// creates assignments yet: dispatch arrives in a later slice.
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
        if (order is null) return ApiProblems.Result(ApiProblems.NotFound, http);
        return TypedResults.Ok(new CaptainOrderDto(
            order.Id, OrderReferences.Format(order.OrderNumber), order.Status, order.MerchantNameSnapshot,
            new OrderPickupDto(order.PickupPointSnapshot.Y, order.PickupPointSnapshot.X), order.DestinationLabelSnapshot,
            order.CustomerName, order.CustomerPhone, order.DeliveryNotes, order.DeliveryFeeFils, order.GoodsAmountFils, order.CreatedAt));
    }
}

/// <summary>Filters orders by the identifier parsed with <see cref="OrderReferences.TryParse"/>.</summary>
internal static class OrderLookup
{
    /// <summary>By display number when <paramref name="number"/> is set, otherwise by UUID. Callers add the ownership filter.</summary>
    public static IQueryable<Order> ByReference(IQueryable<Order> orders, Guid id, long number) =>
        number > 0 ? orders.Where(o => o.OrderNumber == number) : orders.Where(o => o.Id == id);
}
