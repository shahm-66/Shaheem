using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Dispatch.Domain;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Dispatch.Infrastructure;

/// <summary>
/// The shared order lock (D-A117). Every dispatch write, and in C2 first arrival and Merchant
/// cancellation, starts by locking the order row; the first committed operation decides what the
/// others can do. Lock order: order → offer → Captain account → availability → wallet.
/// </summary>
public static class OrderDispatchLock
{
    /// <summary>Locks the order row (<c>FOR UPDATE</c>) and returns it tracked, or null when it does not exist.</summary>
    public static Task<Order?> LockOrderAsync(ShahmDbContext db, Guid orderId, CancellationToken ct) =>
        db.Set<Order>().FromSql($"SELECT * FROM orders.orders WHERE id = {orderId} FOR UPDATE").SingleOrDefaultAsync(ct);

    /// <summary>
    /// Under the order lock: records a stored-open offer whose expiry has passed as expired, appends
    /// its history at the expiry time and returns the order to <c>pending_dispatch</c>. Reads never
    /// call this; they compute the effective state instead (<see cref="EffectiveStatus"/>).
    /// </summary>
    public static async Task ExpireDueOfferAsync(ShahmDbContext db, Order order, DateTimeOffset now, CancellationToken ct)
    {
        var due = await db.Set<OrderOffer>()
            .FromSql($"SELECT * FROM dispatch.order_offers WHERE order_id = {order.Id} AND status = {OfferStatuses.Open} FOR UPDATE")
            .SingleOrDefaultAsync(ct);
        if (due is null || due.ExpiresAt > now) return;
        due.Status = OfferStatuses.Expired;
        due.RespondedAt = due.ExpiresAt;
        db.Add(new OrderEvent { Id = Guid.NewGuid(), OrderId = order.Id, EventType = OrderEventTypes.OfferExpired, OfferId = due.Id, OccurredAt = due.ExpiresAt });
        if (order.Status == OrderStatuses.OfferedPrivately)
        {
            order.Status = OrderStatuses.PendingDispatch;
            order.UpdatedAt = now;
        }
    }

    /// <summary>
    /// The status a read reports: an order stored as offered whose open offer has expired is pending
    /// again, without writing anything.
    /// </summary>
    public static string EffectiveStatus(string storedStatus, bool hasLiveOffer) =>
        storedStatus == OrderStatuses.OfferedPrivately && !hasLiveOffer ? OrderStatuses.PendingDispatch : storedStatus;

    /// <summary>
    /// The ids among <paramref name="orderIds"/> that have a live offer at <paramref name="now"/>: stored
    /// open and expiring strictly later (the same rule as <see cref="OrderOffer.IsOpenAt"/>). Read-only.
    /// </summary>
    public static async Task<HashSet<Guid>> OrdersWithLiveOfferAsync(ShahmDbContext db, IReadOnlyCollection<Guid> orderIds, DateTimeOffset now, CancellationToken ct)
    {
        if (orderIds.Count == 0) return [];
        var ids = orderIds.ToArray();
        return [.. await db.Set<OrderOffer>().AsNoTracking()
            .Where(f => ids.Contains(f.OrderId) && f.Status == OfferStatuses.Open && f.ExpiresAt > now)
            .Select(f => f.OrderId).ToListAsync(ct)];
    }
}
