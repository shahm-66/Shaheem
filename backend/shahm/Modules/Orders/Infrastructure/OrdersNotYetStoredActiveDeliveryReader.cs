using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Orders.Contracts;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Orders.Infrastructure;

/// <summary>
/// Interim reader while the Orders slice is not built. With no <c>orders.order_assignments</c>
/// table no Captain can have an active delivery, so the answer is false. If that table appears
/// before a real reader replaces this class, it FAILS CLOSED by throwing, so a suspension can never
/// skip the guard by mistake.
/// </summary>
internal sealed class OrdersNotYetStoredActiveDeliveryReader(ShahmDbContext db) : ICaptainActiveDeliveryReader
{
    public async Task<bool> HasActiveDeliveryAsync(Guid captainUserId, CancellationToken ct)
    {
        var exists = await db.Database
            .SqlQuery<bool>($"SELECT to_regclass('orders.order_assignments') IS NOT NULL AS \"Value\"")
            .SingleAsync(ct);
        if (exists)
            throw new InvalidOperationException("Orders storage exists but the active-delivery reader is not implemented.");
        return false;
    }
}
