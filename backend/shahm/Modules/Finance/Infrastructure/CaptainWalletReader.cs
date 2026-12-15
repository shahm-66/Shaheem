using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Finance.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Finance.Infrastructure;

/// <inheritdoc />
internal sealed class CaptainWalletReader(ShahmDbContext db) : ICaptainWalletReader
{
    /// <inheritdoc />
    public async Task<IReadOnlyDictionary<Guid, CaptainWalletSummary>> ReadAsync(IReadOnlyCollection<Guid> captainUserIds, CancellationToken ct)
    {
        if (captainUserIds.Count == 0) return new Dictionary<Guid, CaptainWalletSummary>();
        return await db.Set<Wallet>().AsNoTracking().Where(w => captainUserIds.Contains(w.CaptainUserId))
            .Select(w => new { w.CaptainUserId, w.BalanceFils })
            .ToDictionaryAsync(w => w.CaptainUserId, w => new CaptainWalletSummary(w.BalanceFils, CaptainWalletRules.AllowsNewWork(w.BalanceFils)), ct);
    }
}
