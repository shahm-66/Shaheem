using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Orders.Contracts;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Orders.Infrastructure;

/// <summary>
/// Reads <c>orders.orders</c> for the Admin Merchant screens. Both queries use the existing
/// <c>ix_orders_merchant_created</c> index (merchant_id, created_at).
/// </summary>
internal sealed class MerchantOrderReader(ShahmDbContext db) : IMerchantOrderReader
{
    /// <inheritdoc />
    public async Task<IReadOnlyDictionary<Guid, MerchantOrderCounts>> CountsAsync(IReadOnlyCollection<Guid> merchantIds, CancellationToken ct)
    {
        if (merchantIds.Count == 0) return new Dictionary<Guid, MerchantOrderCounts>();
        var ids = merchantIds.ToArray();
        var rows = await db.Set<Order>().AsNoTracking()
            .Where(o => ids.Contains(o.MerchantId))
            .GroupBy(o => o.MerchantId)
            .Select(g => new { MerchantId = g.Key, Total = g.Count(), Open = g.Count(o => !OrderStatuses.Terminal.Contains(o.Status)) })
            .ToListAsync(ct);
        return rows.ToDictionary(r => r.MerchantId, r => new MerchantOrderCounts(r.Total, r.Open));
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<MerchantOrderSummary>> PageAsync(Guid merchantId, int page, int pageSize, CancellationToken ct) =>
        await db.Set<Order>().AsNoTracking()
            .Where(o => o.MerchantId == merchantId)
            .OrderByDescending(o => o.CreatedAt).ThenByDescending(o => o.OrderNumber)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(o => new MerchantOrderSummary(o.Id, o.OrderNumber, o.Status, o.OrderKind, o.DestinationLabelSnapshot, o.DeliveryFeeFils, o.CreatedAt))
            .ToListAsync(ct);
}
