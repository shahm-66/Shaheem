using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Orders.Contracts;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Orders.Infrastructure;

/// <inheritdoc />
internal sealed class OrderLabelReader(ShahmDbContext db) : IOrderLabelReader
{
    /// <inheritdoc />
    public async Task<IReadOnlyDictionary<Guid, OrderLabels>> ReadAsync(IReadOnlyCollection<Guid> orderIds, CancellationToken ct)
    {
        if (orderIds.Count == 0) return new Dictionary<Guid, OrderLabels>();
        return await db.Set<Order>().AsNoTracking().Where(o => orderIds.Contains(o.Id))
            .Select(o => new { o.Id, o.MerchantNameSnapshot, o.DestinationLabelSnapshot })
            .ToDictionaryAsync(o => o.Id, o => new OrderLabels(o.MerchantNameSnapshot, o.DestinationLabelSnapshot), ct);
    }
}
