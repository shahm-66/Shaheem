using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Orders.Contracts;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Orders.Infrastructure;

/// <summary>
/// Reads the active-delivery fact from <c>orders.order_assignments</c> (replaces the interim reader
/// that failed closed once this table existed). A Captain has an active delivery while holding an
/// unended assignment on an order that is neither delivered nor cancelled.
/// </summary>
internal sealed class AssignmentActiveDeliveryReader(ShahmDbContext db) : ICaptainActiveDeliveryReader
{
    /// <inheritdoc />
    public Task<bool> HasActiveDeliveryAsync(Guid captainUserId, CancellationToken ct) =>
        (from a in db.Set<OrderAssignment>().AsNoTracking()
         join o in db.Set<Order>() on a.OrderId equals o.Id
         where a.CaptainUserId == captainUserId && a.EndedAt == null && !OrderStatuses.Terminal.Contains(o.Status)
         select a.Id).AnyAsync(ct);
}
