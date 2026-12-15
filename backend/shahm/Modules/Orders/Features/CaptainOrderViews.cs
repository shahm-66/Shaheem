using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using NetTopologySuite.Geometries;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Orders.Features;

/// <summary>
/// The Captain's view of an order and the privacy rules that shape it: the exact external destination only
/// after pickup (D-A116), assignment-only fields kept out of stored replays (D-A105), and the replay answer once
/// the assignment has ended. Shared by <see cref="CaptainOrderEndpoints"/> and the Dispatch commands (offer
/// acceptance, active order, arrival), so it lives outside any one HTTP endpoint class. Moved unchanged from
/// <see cref="CaptainOrderEndpoints"/> (architecture audit, 2026-12-14).
/// </summary>
public static class CaptainOrderViews
{
    /// <summary>
    /// The assigned Captain's view of an order; shared by the Captain order route, acceptance and the active-order read.
    /// Callers pass only orders the Captain currently holds; the exact external destination is added here
    /// only after pickup (D-A116).
    /// </summary>
    public static CaptainOrderDto ToCaptainDto(Order order) => new(
        order.Id, OrderReferences.Format(order.OrderNumber), order.Status, order.MerchantNameSnapshot,
        UsablePickup(order.PickupPointSnapshot), order.DestinationLabelSnapshot,
        order.CustomerName, order.CustomerPhone, order.DeliveryNotes, order.DeliveryFeeFils, order.GoodsAmountFils, order.CreatedAt,
        order.PickupArrivedAt, order.Origin, ExternalDestinationAfterPickup(order));

    /// <summary>
    /// The replay copy of <see cref="ToCaptainDto"/> kept by Captain commands (acceptance, arrival): no
    /// customer name, phone, notes, goods amount or exact destination. Those are assignment-only (D-A105,
    /// D-A116), and a stored response must not keep handing them out after the assignment ends.
    /// </summary>
    public static CaptainOrderDto ToStoredCaptainDto(Order order) => ToCaptainDto(order) with
    {
        CustomerName = null, CustomerPhone = null, DeliveryNotes = null, GoodsAmountFils = null, ExternalDestination = null,
    };

    /// <summary>
    /// The success of a Captain command on <paramref name="order"/>: the full assigned view in the answer and
    /// <see cref="ToStoredCaptainDto"/> in the replay record.
    /// </summary>
    public static CommandSuccess CaptainCommandSuccess(Order order) =>
        new(StatusCodes.Status200OK, ToCaptainDto(order)) { StoredBody = ToStoredCaptainDto(order) };

    /// <summary>
    /// The answer to a replay of a Captain command (acceptance, arrival). While <paramref name="captainId"/>
    /// still holds the order's live assignment: the current authorized view, with the exact destination only
    /// after pickup (D-A116). Otherwise: <see cref="ToEndedReplayDto"/> of the stored answer. One query reads
    /// the assignment and the order together. Read-only.
    /// </summary>
    public static async Task<object> CaptainReplayBodyAsync(ShahmDbContext db, Guid orderId, Guid captainId, JsonNode? stored, CancellationToken ct)
    {
        var order = await db.Set<Order>().AsNoTracking()
            .Where(o => o.Id == orderId && db.Set<OrderAssignment>().Any(a => a.OrderId == o.Id && a.CaptainUserId == captainId && a.EndedAt == null))
            .SingleOrDefaultAsync(ct);
        return order is null ? ToEndedReplayDto(stored) : ToCaptainDto(order);
    }

    /// <summary>
    /// The only fields a replay takes from a stored Captain answer once the assignment has ended. Anything
    /// else in the payload is dropped on reading. That covers records written before
    /// <see cref="ToStoredCaptainDto"/> existed, which still hold the customer's data. <c>Origin</c> is
    /// absent from records older than R7, when every order came from the Merchant portal.
    /// </summary>
    private sealed record EndedReplayFields(
        Guid OrderId, string OrderNumber, string Status, string StoreName, OrderPickupDto? Pickup, string DestinationLabel,
        long DeliveryFeeFils, DateTimeOffset CreatedAt, DateTimeOffset? PickupArrivedAt, string? Origin);

    /// <summary>
    /// The stored answer rebuilt from <see cref="EndedReplayFields"/>, in the same response shape with every
    /// assignment-only field null. It describes the original operation (status, first arrival time), not the
    /// order's later progress, which the former Captain may not read.
    /// </summary>
    private static CaptainOrderDto ToEndedReplayDto(JsonNode? stored)
    {
        var f = stored.Deserialize<EndedReplayFields>(JsonSerializerOptions.Web)
            ?? throw new InvalidOperationException("The stored Captain command answer has no body.");
        return new CaptainOrderDto(
            f.OrderId, f.OrderNumber, f.Status, f.StoreName, f.Pickup, f.DestinationLabel,
            CustomerName: null, CustomerPhone: null, DeliveryNotes: null, f.DeliveryFeeFils, GoodsAmountFils: null, f.CreatedAt,
            f.PickupArrivedAt, f.Origin ?? OrderOrigins.MerchantPortal, ExternalDestination: null);
    }

    /// <summary>The statuses after pickup in which the exact external destination is released (D-A116).</summary>
    public static readonly IReadOnlyList<string> DestinationReleaseStatuses = [OrderStatuses.PickedUp, OrderStatuses.OnTheWay];

    /// <summary>
    /// The pickup as latitude (Y) and longitude (X), or null for a legacy snapshot without a usable point:
    /// empty, not finite, out of range or (0,0). Current pickup validation refuses such points, but the
    /// snapshot column has no check, and an unusable point must never make the active order fail.
    /// </summary>
    private static OrderPickupDto? UsablePickup(Point? point) =>
        point is { IsEmpty: false, X: >= -180 and <= 180, Y: >= -90 and <= 90 } and not { X: 0, Y: 0 } ? new OrderPickupDto(point.Y, point.X) : null;

    private static CaptainExternalDestinationDto? ExternalDestinationAfterPickup(Order order) =>
        order is { Origin: OrderOrigins.AdminExternal, DestinationPoint: { } point } && DestinationReleaseStatuses.Contains(order.Status)
            ? new CaptainExternalDestinationDto(point.Y, point.X, order.DestinationAddressText, order.DestinationBuildingDetails)
            : null;
}
