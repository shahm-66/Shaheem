using System.Globalization;
using NetTopologySuite.Geometries;

namespace Shahm.Modules.Orders.Domain;

/// <summary>
/// A server-issued delivery fee quote (owner decision 2026-12-06, Slice B §1). It binds one fee to
/// one Merchant branch and one destination for a limited time. An order created with a valid quote
/// is charged the quoted fee, even if an Admin changed the price after the quote was shown. Current
/// ordering eligibility is still checked when the order is created. A quote is used by at most one
/// order. The fee in a quote comes from the server's price table, never from the browser.
/// </summary>
public sealed class DeliveryQuote
{
    /// <summary>Primary key; the opaque value the client sends back with the order.</summary>
    public Guid Id { get; set; }
    /// <summary>The Merchant branch the quote was issued to; another branch cannot use it.</summary>
    public Guid MerchantId { get; set; }
    /// <summary>The destination area or subdivision the fee applies to.</summary>
    public Guid DestinationAreaId { get; set; }
    /// <summary>The fee shown to the Merchant, in fils: positive and a multiple of 500.</summary>
    public long DeliveryFeeFils { get; set; }
    /// <summary>The Merchant account that requested the quote.</summary>
    public Guid CreatedByUserId { get; set; }
    /// <summary>Server time the quote was issued (UTC).</summary>
    public DateTimeOffset CreatedAt { get; set; }
    /// <summary>Server time after which the quote can no longer be used (UTC).</summary>
    public DateTimeOffset ExpiresAt { get; set; }
}

/// <summary>
/// The original order record (<c>orders.orders</c>). Slice B stores immediate orders only, created
/// by the Merchant branch. The delivery fee is a snapshot of the honored quote; the goods amount is
/// exactly what the Merchant entered and never feeds commission or wallet calculations.
/// </summary>
public sealed class Order
{
    /// <summary>Primary key; database identity used for authorization joins.</summary>
    public Guid Id { get; set; }
    /// <summary>Server-generated display number (sequence); shown as <see cref="OrderReferences.Format"/>.</summary>
    public long OrderNumber { get; set; }
    /// <summary>The Merchant branch that owns the order.</summary>
    public Guid MerchantId { get; set; }
    /// <summary>The Merchant account that created the order.</summary>
    public Guid CreatedByUserId { get; set; }
    /// <summary>The pickup point the order starts from.</summary>
    public Guid PickupLocationId { get; set; }
    /// <summary>The customer's destination area; there are no customer coordinates (D-A88).</summary>
    public Guid DestinationAreaId { get; set; }
    /// <summary>The quote whose fee was honored; unique, so a quote is used once.</summary>
    public Guid QuoteId { get; set; }
    /// <summary><see cref="OrderKinds.Instant"/> only in Slice B.</summary>
    public string OrderKind { get; set; } = OrderKinds.Instant;
    /// <summary>Server-owned status; see <see cref="OrderStatuses"/>.</summary>
    public string Status { get; set; } = OrderStatuses.PendingDispatch;
    /// <summary>The store name at creation time.</summary>
    public string MerchantNameSnapshot { get; set; } = "";
    /// <summary>The pickup coordinates at creation time (X = longitude, Y = latitude).</summary>
    public Point PickupPointSnapshot { get; set; } = null!;
    /// <summary>The destination label at creation time, for example «خلدا › الحي الشرقي».</summary>
    public string DestinationLabelSnapshot { get; set; } = "";
    /// <summary>Optional customer name; blank is stored as null.</summary>
    public string? CustomerName { get; set; }
    /// <summary>Optional customer phone: 10 digits starting with 07; blank is stored as null.</summary>
    public string? CustomerPhone { get; set; }
    /// <summary>Optional delivery notes for the customer leg; not pickup instructions.</summary>
    public string? DeliveryNotes { get; set; }
    /// <summary>The honored quote's fee in fils (the order's delivery fee snapshot).</summary>
    public long DeliveryFeeFils { get; set; }
    /// <summary>
    /// The goods amount the Merchant entered, in fils, exactly as entered. Null means omitted;
    /// 0 is an explicit zero. A collection reminder for the Captain only (D-A98 as amended).
    /// </summary>
    public long? GoodsAmountFils { get; set; }
    /// <summary>Server time of creation (UTC).</summary>
    public DateTimeOffset CreatedAt { get; set; }
    /// <summary>Server time of the last change (UTC).</summary>
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>
    /// Server time of the assigned Captain's first arrival at the pickup (Slice C2, D-A90). Set once
    /// under the order lock; a repeat keeps the first value. After it the Merchant can no longer cancel.
    /// </summary>
    public DateTimeOffset? PickupArrivedAt { get; set; }

    /// <summary>Server time of the Merchant's cancellation (Slice C2, D-A91); set together with the <c>cancelled</c> status.</summary>
    public DateTimeOffset? CancelledAt { get; set; }

    /// <summary>
    /// Who created the order (R7, D-A114/D-A116); see <see cref="OrderOrigins"/>. An Admin external order is
    /// created by an Admin on the branch's behalf; <see cref="CreatedByUserId"/> is then that Admin.
    /// </summary>
    public string Origin { get; set; } = OrderOrigins.MerchantPortal;

    /// <summary>
    /// The exact customer point of an Admin external order (X = longitude, Y = latitude), from a place search
    /// result or a map tap; never guessed. Always null for Merchant orders, which stay area-only (D-A88).
    /// Only the currently assigned Captain receives it, after pickup (D-A116).
    /// </summary>
    public Point? DestinationPoint { get; set; }

    /// <summary>External order: the place-search or reverse-geocoded address, trimmed; display text only.</summary>
    public string? DestinationAddressText { get; set; }

    /// <summary>External order: building, floor or landmark, trimmed.</summary>
    public string? DestinationBuildingDetails { get; set; }

    /// <summary>External order: the optional provider place id (≤ 300 characters).</summary>
    public string? DestinationPlaceId { get; set; }

    /// <summary>External order: server time of the Admin's zone-review confirmation; the reviewer is <see cref="CreatedByUserId"/>.</summary>
    public DateTimeOffset? ZoneReviewConfirmedAt { get; set; }
}

/// <summary>Order origins (R7, D-A114). Stored as text, like the kind and the status.</summary>
public static class OrderOrigins
{
    /// <summary>The branch created the order in its own portal.</summary>
    public const string MerchantPortal = "merchant_portal";
    /// <summary>An Admin created the order on the branch's behalf («طلب خارجي»).</summary>
    public const string AdminExternal = "admin_external";

    /// <summary>Every origin, for the database check constraint.</summary>
    public static readonly IReadOnlyList<string> All = [MerchantPortal, AdminExternal];
}

/// <summary>
/// A Captain's responsibility for an order (<c>orders.order_assignments</c>). At most one assignment
/// per order and one per Captain is active (<see cref="EndedAt"/> null). Slice C1 (D-A117) creates
/// assignments only by accepting a private offer; the assignment decides who may read an order's
/// Captain details.
/// </summary>
public sealed class OrderAssignment
{
    /// <summary>Primary key.</summary>
    public Guid Id { get; set; }
    /// <summary>The assigned order.</summary>
    public Guid OrderId { get; set; }
    /// <summary>The assigned Captain's user id.</summary>
    public Guid CaptainUserId { get; set; }
    /// <summary>Server time of the assignment (UTC).</summary>
    public DateTimeOffset AssignedAt { get; set; }
    /// <summary>Server time the assignment ended (UTC); null while it is active.</summary>
    public DateTimeOffset? EndedAt { get; set; }
    /// <summary>The accepted offer that started the assignment (unique); null only for rows from before Slice C1.</summary>
    public Guid? OfferId { get; set; }
    /// <summary>Why the assignment started; see <see cref="AssignmentStartReasons"/>. Null only for rows from before Slice C1.</summary>
    public string? StartReason { get; set; }
    /// <summary>The user whose command created the assignment (the accepting Captain for a private offer).</summary>
    public Guid? ActorUserId { get; set; }
}

/// <summary>How an assignment started. Public rounds and manual assignment add values later.</summary>
public static class AssignmentStartReasons
{
    /// <summary>The Captain accepted an Admin's private offer (D-A60, D-A117).</summary>
    public const string PrivateOffer = "private_offer";

    /// <summary>Every reason, for the database check constraint.</summary>
    public static readonly IReadOnlyList<string> All = [PrivateOffer];
}

/// <summary>
/// One append-only entry of an order's history (<c>orders.order_events</c>). Rows are never updated
/// or deleted. Slice C1 writes the offer lifecycle; C2 adds first arrival and cancellation.
/// </summary>
public sealed class OrderEvent
{
    /// <summary>Primary key.</summary>
    public Guid Id { get; set; }
    /// <summary>The order the event belongs to.</summary>
    public Guid OrderId { get; set; }
    /// <summary>What happened; see <see cref="OrderEventTypes"/>.</summary>
    public string EventType { get; set; } = "";
    /// <summary>The user whose command caused the event; null for an expiry recorded by the server.</summary>
    public Guid? ActorUserId { get; set; }
    /// <summary>The offer the event concerns, when any.</summary>
    public Guid? OfferId { get; set; }
    /// <summary>The assignment the event concerns, when any.</summary>
    public Guid? AssignmentId { get; set; }
    /// <summary>Server time the event took effect (UTC). An expiry uses the offer's expiry time.</summary>
    public DateTimeOffset OccurredAt { get; set; }
}

/// <summary>Order history event types.</summary>
public static class OrderEventTypes
{
    /// <summary>An Admin sent a private offer to one Captain.</summary>
    public const string OfferedPrivately = "offered_privately";
    /// <summary>A private offer reached its expiry without acceptance; the order is pending again.</summary>
    public const string OfferExpired = "offer_expired";
    /// <summary>The Captain accepted the offer and the assignment started.</summary>
    public const string OfferAccepted = "offer_accepted";
    /// <summary>The assigned Captain's first arrival at the pickup (Slice C2).</summary>
    public const string PickupArrived = "pickup_arrived";
    /// <summary>The Merchant cancelled before first arrival; carries the withdrawn offer and ended assignment, if any (Slice C2).</summary>
    public const string OrderCancelled = "order_cancelled";

    /// <summary>Every type, for the database check constraint.</summary>
    public static readonly IReadOnlyList<string> All = [OfferedPrivately, OfferExpired, OfferAccepted, PickupArrived, OrderCancelled];
}

/// <summary>Order kinds. Scheduled orders keep their open rules (D-P49) and are not created in Slice B.</summary>
public static class OrderKinds
{
    /// <summary>An immediate order («طلب فوري»).</summary>
    public const string Instant = "instant";
    /// <summary>A scheduled order («طلب مؤجل»); reserved in the schema, not creatable yet.</summary>
    public const string Scheduled = "scheduled";
}

/// <summary>The approved order statuses (database dictionary). Clients never set them directly.</summary>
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

    /// <summary>Every status, for the database check constraint.</summary>
    public static readonly IReadOnlyList<string> All =
        [PendingDispatch, AwaitingCaptain, OfferedPrivately, Accepted, HeadingToPickup, PickedUp, OnTheWay, Delivered, Cancelled, DispatchExpired];

    /// <summary>Terminal statuses: an assignment on such an order is not an active delivery.</summary>
    public static readonly IReadOnlyList<string> Terminal = [Delivered, Cancelled];

    /// <summary>
    /// Statuses the Merchant can cancel from, while the Captain has not arrived (D-A91). The cancel route and the database
    /// write guard (<c>OrderWriteRules</c>, migration R12) both read this list.
    /// </summary>
    public static readonly IReadOnlyList<string> MerchantCancellable =
        [PendingDispatch, AwaitingCaptain, OfferedPrivately, Accepted, HeadingToPickup, DispatchExpired];
}

/// <summary>
/// Display numbers for orders and users (owner decision 2026-12-06, Slice B §3). The database keeps a
/// plain unique number from a sequence; this class is the only place that formats or parses it, so the
/// still-open display format can change without a migration. Provisional format: <c>SH-10001</c> for
/// orders and <c>U-1001</c> for users. Authorization never depends on the number.
/// </summary>
public static class OrderReferences
{
    /// <summary>Prefix of an order display number.</summary>
    public const string OrderPrefix = "SH-";
    /// <summary>Prefix of a user display number.</summary>
    public const string UserPrefix = "U-";
    /// <summary>First order number issued by <c>orders.order_number_seq</c>.</summary>
    public const long FirstOrderNumber = 10001;
    /// <summary>First user number issued by <c>auth.user_number_seq</c>.</summary>
    public const long FirstUserNumber = 1001;

    /// <summary>Formats an order number, for example <c>SH-10001</c>.</summary>
    public static string Format(long orderNumber) => OrderPrefix + orderNumber.ToString(CultureInfo.InvariantCulture);

    /// <summary>Formats a user number, for example <c>U-1001</c>.</summary>
    public static string FormatUser(long userNumber) => UserPrefix + userNumber.ToString(CultureInfo.InvariantCulture);

    /// <summary>
    /// Reads an order identifier from a route: a UUID, or a display number with or without the prefix
    /// (case-insensitive). Returns false when it is neither. The caller still checks ownership.
    /// </summary>
    public static bool TryParse(string? raw, out Guid id, out long number)
    {
        id = Guid.Empty;
        number = 0;
        if (string.IsNullOrWhiteSpace(raw)) return false;
        var value = raw.Trim();
        if (Guid.TryParse(value, out id)) return id != Guid.Empty;
        if (value.StartsWith(OrderPrefix, StringComparison.OrdinalIgnoreCase)) value = value[OrderPrefix.Length..];
        return value.Length is > 0 and <= 18 && value.All(char.IsAsciiDigit)
            && long.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out number) && number > 0;
    }
}

/// <summary>Field rules for order creation, shared by validators and the schema.</summary>
public static class OrderRules
{
    /// <summary>Largest goods amount: 99,999.999 JOD in fils (the web's existing limit).</summary>
    public const long MaxGoodsAmountFils = 99_999_999;
    /// <summary>Maximum customer name length.</summary>
    public const int CustomerNameMaxLength = 100;
    /// <summary>Maximum delivery notes length, in characters (Unicode code points, as PostgreSQL counts them).</summary>
    public const int DeliveryNotesMaxLength = 500;
    /// <summary>External order: maximum of address text plus building details together, in characters (D-A116).</summary>
    public const int ExternalAddressMaxLength = 500;
    /// <summary>External order: maximum provider place id length (D-A116).</summary>
    public const int PlaceIdMaxLength = 300;

    /// <summary>
    /// The length of a stored text in characters as PostgreSQL's <c>char_length</c> counts it: Unicode code
    /// points, so an emoji counts once (not as two UTF-16 units). Web, server and database share this count
    /// (D-A116). Null counts as zero.
    /// </summary>
    public static int TextLength(string? value)
    {
        if (value is null) return 0;
        var count = 0;
        foreach (var _ in value.EnumerateRunes()) count++;
        return count;
    }

    /// <summary>Returns a field error code, or null when the goods amount is absent or within 0..max.</summary>
    public static string? ValidateGoodsAmount(long? fils) => fils switch
    {
        null => null,
        < 0 => "goods_amount_negative",
        > MaxGoodsAmountFils => "goods_amount_too_large",
        _ => null,
    };

    /// <summary>
    /// Normalizes an optional customer phone. Blank → (null, null). Otherwise the phone must be
    /// 10 digits starting with 07 after Arabic-digit conversion, else an error code.
    /// </summary>
    public static (string? Phone, string? Error) NormalizeCustomerPhone(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return (null, null);
        var phone = Accounts.Domain.PhoneNumbers.Normalize(raw);
        return phone is not null && phone.StartsWith("07", StringComparison.Ordinal) ? (phone, null) : (null, "customer_phone_invalid");
    }
}
