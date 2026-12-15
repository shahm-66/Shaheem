using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Finance.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Finance.Infrastructure;

/// <inheritdoc />
internal sealed class CaptainWalletProvisioner(ShahmDbContext db) : ICaptainWalletProvisioner
{
    public Task<CaptainWalletSummary> ProvisionAsync(Guid captainUserId, DateTimeOffset now, CancellationToken ct)
    {
        var wallet = new Wallet { Id = Guid.NewGuid(), CaptainUserId = captainUserId, BalanceFils = 0, CreatedAt = now, UpdatedAt = now };
        db.Set<Wallet>().Add(wallet);
        return Task.FromResult(new CaptainWalletSummary(wallet.BalanceFils, CaptainWalletRules.AllowsNewWork(wallet.BalanceFils)));
    }
}
