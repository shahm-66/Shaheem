namespace Shahm.Modules.Orders.Contracts;

/// <summary>
/// Order totals of one Merchant branch. <see cref="Open"/> counts orders that are neither delivered nor
/// cancelled (<c>OrderStatuses.Terminal</c>): waiting for dispatch, offered, in delivery, or
/// <c>dispatch_expired</c> (still needs Admin attention).
/// </summary>
public sealed record MerchantOrderCounts(int Total, int Open)
{
    /// <summary>A branch with no orders.</summary>
    public static readonly MerchantOrderCounts None = new(0, 0);
}

/// <summary>One persisted order as the Admin sees it in a branch's order list, with its origin (R7). No customer data.</summary>
public sealed record MerchantOrderSummary(
    Guid OrderId, long OrderNumber, string Status, string OrderKind, string DestinationLabel, long DeliveryFeeFils, DateTimeOffset CreatedAt,
    string Origin);

/// <summary>
/// Orders-owned reads used by the Admin Merchant management screens (2026-12-08). Counts for many
/// branches come from one grouped query (no per-row queries); the list is newest first with a
/// stable tie-break on the order number. Snapshots (destination label, fee) are returned as stored.
/// </summary>
public interface IMerchantOrderReader
{
    /// <summary>Totals per branch for <paramref name="merchantIds"/>; a branch without orders is absent from the map.</summary>
    Task<IReadOnlyDictionary<Guid, MerchantOrderCounts>> CountsAsync(IReadOnlyCollection<Guid> merchantIds, CancellationToken ct);

    /// <summary>One page of the branch's orders, newest first. <paramref name="page"/> starts at 1.</summary>
    Task<IReadOnlyList<MerchantOrderSummary>> PageAsync(Guid merchantId, int page, int pageSize, CancellationToken ct);
}
