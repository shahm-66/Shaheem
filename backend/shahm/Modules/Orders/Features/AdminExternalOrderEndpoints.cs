using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using NetTopologySuite.Geometries;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Orders.Features;

/// <summary>
/// The exact customer destination of an external order: a point from a place search result or a map tap,
/// with the provider's address text and place id when the Admin picked a result.
/// </summary>
public sealed record ExternalDestinationRequest(double? Latitude, double? Longitude, string? AddressText, string? PlaceId);

/// <summary>
/// Admin external order creation (R7, D-A114/D-A116). There is no fee, pickup, status, origin or actor
/// field: the quote sets the fee, the branch sets the pickup, and the server sets the rest. Blank
/// optional text is stored as absent. The initial version takes no customer name and no goods amount.
/// </summary>
public sealed record CreateAdminExternalOrderRequest(
    Guid? MerchantId, Guid? QuoteId, Guid? DestinationAreaId, ExternalDestinationRequest? Destination, string? BuildingDetails,
    string? CustomerPhone, string? DeliveryNotes, bool? ZoneReviewConfirmed);

/// <summary>
/// The dispatch receipt of a new external order. <c>queued</c>: the order waits in the shared Admin
/// queue (Slice C1) like a Merchant order; a Captain's acceptance is a separate step.
/// </summary>
public sealed record ExternalOrderDispatchDto(string State);

/// <summary>The created external order, as the Admin sees it. No customer data is echoed.</summary>
public sealed record AdminExternalOrderDto(
    Guid OrderId, string OrderNumber, string Status, string Origin, Guid MerchantId, Guid DestinationAreaId, string DestinationLabel,
    long DeliveryFeeFils, ExternalOrderDispatchDto Dispatch, DateTimeOffset CreatedAt);

/// <summary>
/// «طلب كابتن خارجي» (R7, D-A114 refined by D-A116): an Admin quotes and creates an immediate order on a
/// branch's behalf. It reuses the Merchant quote and order model: the same quote rules and lifetime, the
/// same quote lock with the issuer predicate (the Admin who requested the quote), create-time eligibility
/// plus the branch's sign-in, the branch's pickup snapshot and the same <c>SH-n</c> numbering. The order
/// enters the shared Admin queue as <c>pending_dispatch</c>. D-P59 (who pays and who receives the
/// delivery fee) stays open: nothing here moves money.
/// </summary>
public static class AdminExternalOrderEndpoints
{
    /// <summary>Idempotency command type of an external order.</summary>
    public const string CreateCommand = "admin.order.external.create";

    /// <summary>Dispatch state of a new external order: it is in the shared Admin queue (Slice C1).</summary>
    public const string DispatchQueued = "queued";

    /// <summary>Maps the Admin quote and create routes.</summary>
    public static void Map(RouteGroupBuilder admin)
    {
        admin.MapPost("/merchants/{merchantId}/delivery-quotes", QuoteAsync).WithTags("Admin external orders").WithName("CreateAdminDeliveryQuote")
            .WithBodyLimit()
            .WithSummary("Quote the delivery fee of one destination for a branch, for an external order")
            .Produces<DeliveryQuoteDto>(StatusCodes.Status201Created)
            .WithProblems(ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession,
                ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.OrderingUnavailable, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType,
                ApiProblems.ServiceUnavailable);
        admin.MapPost("/orders/external", CreateAsync).WithTags("Admin external orders").WithName("CreateAdminExternalOrder").WithBodyLimit()
            .WithSummary("Create an immediate order on a branch's behalf with the Admin's quote (the quoted fee is honored)")
            .Produces<AdminExternalOrderDto>(StatusCodes.Status201Created)
            .WithProblems(ApiProblems.OrdersNotEnabled, ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired,
                ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.OrderingUnavailable, ApiProblems.QuoteExpired,
                ApiProblems.QuoteAlreadyUsed, ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate, ApiProblems.PayloadTooLarge,
                ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable)
            // D-P65: refused outside the local synthetic environments (RealOrderGate).
            .RequireRealOrderGate();
    }

    private static async Task<IResult> QuoteAsync(string merchantId, DeliveryQuoteRequest? body, HttpContext http, ShahmDbContext db,
        IOptions<OrderOptions> options, TimeProvider clock, CancellationToken ct)
    {
        if (RequestHelpers.ParseId(merchantId, "merchantId", http, out var id) is { } invalid) return invalid;
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        if (body.DestinationAreaId is not { } areaId || areaId == Guid.Empty)
            return ApiProblems.Result(ApiProblems.ValidationFailed, http, new Dictionary<string, string[]> { ["destinationAreaId"] = ["destination_required"] });

        var merchant = await db.Set<Merchant>().AsNoTracking().SingleOrDefaultAsync(m => m.Id == id, ct);
        if (merchant is null) return ApiProblems.Result(ApiProblems.NotFound, http);
        var (failure, quote) = await DeliveryQuoteIssuer.IssueAsync(db, merchant, areaId, http.Current().UserId, requireActiveLogin: true,
            options.Value.QuoteLifetimeMinutes, clock.GetUtcNow(), ct);
        return failure is not null
            ? ApiProblems.Result(failure.Kind, http, failure.Errors)
            : TypedResults.Json(quote, statusCode: StatusCodes.Status201Created);
    }

    private static async Task<IResult> CreateAsync(CreateAdminExternalOrderRequest? body, HttpContext http, IdempotentCommandRunner runner,
        ShahmDbContext db, AuditWriter audit, TimeProvider clock, CancellationToken ct)
    {
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var errors = new Dictionary<string, string[]>();
        if (body.MerchantId is not { } mid || mid == Guid.Empty) errors["merchantId"] = ["merchant_required"];
        if (body.QuoteId is not { } qid || qid == Guid.Empty) errors["quoteId"] = ["quote_required"];
        if (body.DestinationAreaId is not { } aid || aid == Guid.Empty) errors["destinationAreaId"] = ["destination_required"];

        var dest = body.Destination;
        if (!IsValidPoint(dest?.Latitude, dest?.Longitude)) errors["destination"] = ["destination_point_invalid"];
        // Address and building details are trimmed and counted in code points, the way PostgreSQL stores
        // them; their sum is limited, not each one separately (D-A116). Field errors go on addressText.
        var address = RequestHelpers.Clean(dest?.AddressText);
        var building = RequestHelpers.Clean(body.BuildingDetails);
        if (address is null && building is null) errors["addressText"] = ["destination_address_required"];
        else if (OrderRules.TextLength(address) + OrderRules.TextLength(building) > OrderRules.ExternalAddressMaxLength)
            errors["addressText"] = ["destination_address_too_long"];
        var placeId = RequestHelpers.Clean(dest?.PlaceId);
        if (OrderRules.TextLength(placeId) > OrderRules.PlaceIdMaxLength) errors["placeId"] = ["place_id_too_long"];
        var (phone, phoneError) = OrderRules.NormalizeCustomerPhone(body.CustomerPhone);
        if (phoneError is not null) errors["customerPhone"] = [phoneError];
        var notes = RequestHelpers.Clean(body.DeliveryNotes);
        if (OrderRules.TextLength(notes) > OrderRules.DeliveryNotesMaxLength) errors["deliveryNotes"] = ["delivery_notes_too_long"];
        if (body.ZoneReviewConfirmed != true) errors["zoneReviewConfirmed"] = ["zone_review_required"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var actor = http.Current();
        var merchantId = body.MerchantId!.Value;
        var quoteId = body.QuoteId!.Value;
        var areaId = body.DestinationAreaId!.Value;
        var lat = dest!.Latitude!.Value;
        var lng = dest.Longitude!.Value;
        return await runner.RunAsync(http, actor.UserId, CreateCommand,
            new { merchantId, quoteId, areaId, lat, lng, address, placeId, building, phone, notes }, async ct2 =>
        {
            var merchant = await db.Set<Merchant>().AsNoTracking().SingleOrDefaultAsync(m => m.Id == merchantId, ct2);
            if (merchant is null) return new ApiFailure(ApiProblems.NotFound);

            // Only the quote this Admin requested for this branch qualifies; a Merchant's quote, or another
            // Admin's, answers like an unknown one (D-A116).
            var (quoteFailure, quote, now) = await DeliveryQuoteIssuer.ConsumeAsync(db, quoteId, merchantId, actor.UserId, areaId, clock, ct2);
            if (quoteFailure is not null) return quoteFailure;

            // Current eligibility, including the branch's sign-in, is required again; only the fee comes from the quote.
            var state = await DeliveryQuoteIssuer.EvaluateAsync(db, merchant, areaId, requireActiveLogin: true, ct2);
            if (DeliveryQuoteIssuer.Unavailable(state, out var destination) is { } failure) return failure;

            var order = new Order
            {
                Id = Guid.NewGuid(), MerchantId = merchant.Id, CreatedByUserId = actor.UserId, PickupLocationId = state.Pickup!.Id,
                DestinationAreaId = areaId, QuoteId = quoteId, OrderKind = OrderKinds.Instant, Status = OrderStatuses.PendingDispatch,
                MerchantNameSnapshot = merchant.StoreName, PickupPointSnapshot = state.Pickup.PickupPoint, DestinationLabelSnapshot = destination!.Label,
                CustomerName = null, CustomerPhone = phone, DeliveryNotes = notes, DeliveryFeeFils = quote!.DeliveryFeeFils, GoodsAmountFils = null,
                CreatedAt = now, UpdatedAt = now, Origin = OrderOrigins.AdminExternal,
                DestinationPoint = new Point(lng, lat) { SRID = 4326 }, DestinationAddressText = address, DestinationBuildingDetails = building,
                DestinationPlaceId = placeId, ZoneReviewConfirmedAt = now,
            };
            db.Add(order);
            await db.SaveChangesAsync(ct2);
            // No customer data in the audit: no point, address, phone or notes (D-A114 R13).
            audit.Add(AuditTypes.OrderCreated, AuditTypes.Success, actor: actor.UserId, session: actor.SessionId,
                resourceType: "order", resourceId: order.Id.ToString("D"),
                changes: new
                {
                    orderNumber = OrderReferences.Format(order.OrderNumber), origin = order.Origin, merchantId = merchant.Id, quoteId,
                    deliveryFeeFils = order.DeliveryFeeFils, currentPriceFils = destination.DeliveryFeeFils,
                });
            await db.SaveChangesAsync(ct2);
            return new CommandSuccess(StatusCodes.Status201Created, new AdminExternalOrderDto(
                order.Id, OrderReferences.Format(order.OrderNumber), order.Status, order.Origin, order.MerchantId, order.DestinationAreaId,
                order.DestinationLabelSnapshot, order.DeliveryFeeFils, new ExternalOrderDispatchDto(DispatchQueued), order.CreatedAt));
        });
    }

    /// <summary>A finite WGS84 coordinate in range that is not the (0,0) "unset" value.</summary>
    private static bool IsValidPoint(double? latitude, double? longitude) =>
        latitude is { } lat && longitude is { } lng && double.IsFinite(lat) && double.IsFinite(lng)
        && lat is >= -90 and <= 90 && lng is >= -180 and <= 180 && !(lat == 0 && lng == 0);
}
