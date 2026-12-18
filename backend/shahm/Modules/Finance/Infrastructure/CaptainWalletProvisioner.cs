using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Finance.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Finance.Infrastructure;

/// <inheritdoc />
internal sealed class CaptainWalletProvisioner(ShahmDbContext db) : ICaptainWalletProvisioner
{
    public Task<CaptainWalletSummary> ProvisionAsync(Guid captainUserId, DateTimeOffset now, CancellationToken ct)
    {
        // A new wallet starts at 0 (BalanceFils has no public setter), which matches its empty ledger.
        var wallet = new Wallet { Id = Guid.NewGuid(), CaptainUserId = captainUserId, CreatedAt = now, UpdatedAt = now };
        db.Set<Wallet>().Add(wallet);
        return Task.FromResult(new CaptainWalletSummary(wallet.BalanceFils, CaptainWalletRules.AllowsNewWork(wallet.BalanceFils)));
    }
}
