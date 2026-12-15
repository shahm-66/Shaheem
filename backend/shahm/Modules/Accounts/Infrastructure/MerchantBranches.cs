using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Accounts.Contracts;
using Shahm.Modules.Accounts.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Accounts.Infrastructure;

/// <inheritdoc />
internal sealed class MerchantBranches(ShahmDbContext db) : IMerchantBranches
{
    /// <inheritdoc />
    public Task<Guid?> FindIdByUserAsync(Guid userId, CancellationToken ct) =>
        db.Set<Merchant>().Where(m => m.UserId == userId).Select(m => (Guid?)m.Id).SingleOrDefaultAsync(ct);

    /// <inheritdoc />
    public async Task<MerchantBranch?> FindAsync(Guid merchantId, CancellationToken ct)
    {
        var merchant = await db.Set<Merchant>().AsNoTracking().SingleOrDefaultAsync(m => m.Id == merchantId, ct);
        if (merchant is null) return null;
        var pickup = await db.Set<MerchantPickupLocation>().AsNoTracking().SingleOrDefaultAsync(p => p.MerchantId == merchantId, ct);
        return new MerchantBranch(merchant.Id, merchant.StoreName, merchant.IsActive,
            pickup is null ? null : new MerchantBranchPickup(pickup.Id, pickup.PickupPoint, pickup.IsActive));
    }

    /// <inheritdoc />
    public async Task<IReadOnlyDictionary<Guid, string>> NamesAsync(IReadOnlyCollection<Guid> merchantIds, CancellationToken ct)
    {
        if (merchantIds.Count == 0) return new Dictionary<Guid, string>();
        return await db.Set<Merchant>().AsNoTracking().Where(m => merchantIds.Contains(m.Id)).ToDictionaryAsync(m => m.Id, m => m.StoreName, ct);
    }

    /// <inheritdoc />
    public async Task<bool> LockAsync(Guid merchantId, CancellationToken ct) =>
        (await db.Database.SqlQuery<Guid>($"SELECT id AS \"Value\" FROM accounts.merchants WHERE id = {merchantId} FOR UPDATE").ToListAsync(ct)).Count > 0;
}
