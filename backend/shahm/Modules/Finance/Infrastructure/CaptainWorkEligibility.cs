using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Finance.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Finance.Infrastructure;

/// <inheritdoc />
internal sealed class CaptainWorkEligibility(ShahmDbContext db) : ICaptainWorkEligibility
{
    /// <inheritdoc />
    public async Task<WalletWorkEligibility?> CheckWalletAsync(Guid captainUserId, bool lockWallet, CancellationToken ct)
    {
        long? balance = lockWallet
            ? await db.Database.SqlQuery<long>($"SELECT balance_fils AS \"Value\" FROM finance.wallets WHERE captain_user_id = {captainUserId} FOR UPDATE")
                .Select(b => (long?)b).SingleOrDefaultAsync(ct)
            : await db.Set<Wallet>().AsNoTracking().Where(w => w.CaptainUserId == captainUserId).Select(w => (long?)w.BalanceFils).SingleOrDefaultAsync(ct);
        if (balance is not { } b) return null;
        return new WalletWorkEligibility(CaptainWalletRules.AllowsNewWork(b), b, CaptainWalletRules.AmountNeededForWork(b));
    }
}
