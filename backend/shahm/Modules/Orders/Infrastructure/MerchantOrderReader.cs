using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Dispatch.Domain;
using Shahm.Modules.Orders.Contracts;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Orders.Infrastructure;

/// <summary>
/// Reads <c>orders.orders</c> for the Admin Merchant screens. Both queries use the existing
/// <c>ix_orders_merchant_created</c> index (merchant_id, created_at). The page reports the effective
/// status (D-A117): an order stored as privately offered whose offer has expired reads as pending,
/// as in the Admin queue and the Merchant portal.
/// </summary>
internal sealed class MerchantOrderReader(ShahmDbContext db, TimeProvider clock) : IMerchantOrderReader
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
    public async Task<IReadOnlyList<MerchantOrderSummary>> PageAsync(Guid merchantId, int page, int pageSize, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        return await db.Set<Order>().AsNoTracking()
            .Where(o => o.MerchantId == merchantId)
            .OrderByDescending(o => o.CreatedAt).ThenByDescending(o => o.OrderNumber)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(o => new MerchantOrderSummary(o.Id, o.OrderNumber,
                o.Status == OrderStatuses.OfferedPrivately
                    && !db.Set<OrderOffer>().Any(f => f.OrderId == o.Id && f.Status == OfferStatuses.Open && f.ExpiresAt > now)
                    ? OrderStatuses.PendingDispatch : o.Status,
                o.OrderKind, o.DestinationLabelSnapshot, o.DeliveryFeeFils, o.CreatedAt, o.Origin))
            .ToListAsync(ct);
    }
}
