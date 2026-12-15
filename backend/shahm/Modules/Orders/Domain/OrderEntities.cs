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
    /// <summary>
    /// The global commission rate in basis points taken when the order was created (D-A116). Set once
    /// with <see cref="CommissionAmountFilsSnapshot"/> and <see cref="CommissionRateEffectiveFromSnapshot"/>
    /// and never changed. Null only on an order created before the server took snapshots: its
    /// historical commission is unknown, which is not the same as zero.
    /// </summary>
    public int? CommissionRateBpsSnapshot { get; set; }
    /// <summary>The commission in whole fils that Finance computed from <see cref="DeliveryFeeFils"/> at creation.</summary>
    public long? CommissionAmountFilsSnapshot { get; set; }
    /// <summary>When the snapshotted rate became active (UTC): the Finance rate version, not the order's creation time.</summary>
    public DateTimeOffset? CommissionRateEffectiveFromSnapshot { get; set; }
    /// <summary>Server time of creation (UTC); also the moment the commission snapshot was taken.</summary>
    public DateTimeOffset CreatedAt { get; set; }
    /// <summary>Server time of the last change (UTC).</summary>
    public DateTimeOffset UpdatedAt { get; set; }
}

/// <summary>
/// A Captain's responsibility for an order (<c>orders.order_assignments</c>). At most one assignment
/// per order is active (<see cref="EndedAt"/> null). Slice B has no route that creates one: dispatch
/// arrives later. It already decides who may read an order's Captain details.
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
}

/// <summary>
/// Display numbers for orders (owner decision 2026-12-06, Slice B §3). The database keeps a
/// plain unique number from a sequence; this class is the only place that formats or parses it, so the
/// still-open display format can change without a migration. Provisional format: <c>SH-10001</c>.
/// Authorization never depends on the number.
/// </summary>
public static class OrderReferences
{
    /// <summary>Prefix of an order display number.</summary>
    public const string OrderPrefix = "SH-";
    /// <summary>First order number issued by <c>orders.order_number_seq</c>.</summary>
    public const long FirstOrderNumber = 10001;

    /// <summary>Formats an order number, for example <c>SH-10001</c>.</summary>
    public static string Format(long orderNumber) => OrderPrefix + orderNumber.ToString(CultureInfo.InvariantCulture);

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
    /// <summary>Maximum delivery notes length.</summary>
    public const int DeliveryNotesMaxLength = 500;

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
        var phone = Shahm.Platform.Text.PhoneDigits.Extract(raw);
        return phone.Length == 10 && phone.StartsWith("07", StringComparison.Ordinal) ? (phone, null) : (null, "customer_phone_invalid");
    }
}
