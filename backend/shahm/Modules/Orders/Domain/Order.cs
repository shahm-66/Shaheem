using NetTopologySuite.Geometries;

namespace Shahm.Modules.Orders.Domain;

/// <summary>
/// Who opened the order. Existing and future Merchant-portal orders are <see cref="MerchantPortal"/>;
/// <see cref="AdminExternal"/> is an order an Admin creates on behalf of a registered Merchant after
/// a WhatsApp or other external request (owner, 2026-12-07). Stored values must never be
/// reinterpreted: a record without an explicit origin is a Merchant-portal order.
/// </summary>
public enum OrderOrigin
{
    MerchantPortal = 0,
    AdminExternal = 1,
}

/// <summary>
/// The documented order status set (docs/database/DATA_DICTIONARY.md, <c>orders.orders</c>, R2).
/// One lifecycle for every origin; no status is added for Admin-created orders.
/// </summary>
public static class OrderStatuses
{
    public const string PendingDispatch = "pending_dispatch";
    public const string AwaitingCaptain = "awaiting_captain";
    public const string OfferedPrivately = "offered_privately";
    public const string Accepted = "accepted";
    public const string HeadingToPickup = "heading_to_pickup";
    public const string PickedUp = "picked_up";
    public const string OnTheWay = "on_the_way";
    public const string Delivered = "delivered";
    public const string Cancelled = "cancelled";
    public const string DispatchExpired = "dispatch_expired";
}

/// <summary>
/// The order record (<c>orders.orders</c>, proposed R2), limited to the fields known when an order is
/// created. Lifecycle timestamps, commission snapshots and scheduling belong to the Orders slice and
/// are not modelled here yet. Not mapped by EF Core: no configuration, table or migration exists
/// (owner, 2026-12-07: domain model only).
/// </summary>
public sealed class Order
{
    /// <summary>Stable order id across stages and reassignment.</summary>
    public Guid Id { get; set; }
    /// <summary>The Merchant branch that owns the order (D-A94: a Merchant is one branch).</summary>
    public Guid MerchantId { get; set; }
    /// <summary>How the order was opened. Defaults to Merchant portal so older records keep their meaning.</summary>
    public OrderOrigin Origin { get; set; } = OrderOrigin.MerchantPortal;
    /// <summary>The authorized account that created the order: the Merchant, or the Admin for <see cref="OrderOrigin.AdminExternal"/>.</summary>
    public Guid CreatedByUserId { get; set; }
    /// <summary>The Merchant's pickup point at creation (reference; the snapshots below keep history).</summary>
    public Guid PickupLocationId { get; set; }
    /// <summary>The customer's destination area or subdivision; prices and coverage are per area (D-A95).</summary>
    public Guid DestinationAreaId { get; set; }
    /// <summary>Documented kind: <c>instant</c> or <c>scheduled</c>.</summary>
    public string Kind { get; set; } = "instant";
    /// <summary>Current status from <see cref="OrderStatuses"/>; set by the server only.</summary>
    public string Status { get; set; } = OrderStatuses.PendingDispatch;

    /// <summary>Store name at creation.</summary>
    public string MerchantNameSnapshot { get; set; } = "";
    /// <summary>Pickup description at creation, when one exists; never invented.</summary>
    public string? PickupLabelSnapshot { get; set; }
    /// <summary>Pickup coordinates at creation (SRID 4326, X = longitude). Never the customer or Captain position.</summary>
    public Point PickupPointSnapshot { get; set; } = null!;
    /// <summary>Destination area name at creation.</summary>
    public string DestinationAreaNameSnapshot { get; set; } = "";
    /// <summary>
    /// Free-text destination (locality, street, building) as the Merchant gave it to the Admin.
    /// Required for <see cref="OrderOrigin.AdminExternal"/>; provider-neutral (no map ids or URLs).
    /// </summary>
    public string? DestinationAddressText { get; set; }

    /// <summary>Optional; blank means absent. Creates no customer account.</summary>
    public string? CustomerName { get; set; }
    /// <summary>Optional normalized 10-digit phone; never required to start or finish a delivery.</summary>
    public string? CustomerPhone { get; set; }
    /// <summary>Optional delivery notes, separate from pickup instructions.</summary>
    public string? DeliveryNotes { get; set; }
    /// <summary>Optional pickup instructions.</summary>
    public string? PickupInstructions { get; set; }

    /// <summary>Full fixed delivery fee in fils, taken from the Merchant's configured area price by the server.</summary>
    public long DeliveryFeeFils { get; set; }

    /// <summary>
    /// The Admin who reviewed and confirmed the destination area. Required for
    /// <see cref="OrderOrigin.AdminExternal"/>; the Merchant never validates it (owner, 2026-12-07).
    /// Null for Merchant-portal orders.
    /// </summary>
    public Guid? ZoneReviewedByUserId { get; set; }
    /// <summary>Server UTC time of that review; set together with <see cref="ZoneReviewedByUserId"/>.</summary>
    public DateTimeOffset? ZoneReviewedAt { get; set; }

    /// <summary>Server time of creation (UTC).</summary>
    public DateTimeOffset CreatedAt { get; set; }
    /// <summary>Server time of the last change (UTC).</summary>
    public DateTimeOffset UpdatedAt { get; set; }
}
