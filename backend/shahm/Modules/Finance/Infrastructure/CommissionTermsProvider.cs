using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Finance.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Finance.Infrastructure;

/// <inheritdoc />
internal sealed class CommissionTermsProvider(ShahmDbContext db) : ICommissionTermsProvider
{
    /// <inheritdoc />
    public async Task<CommissionTerms> GetForSnapshotAsync(long deliveryFeeFils, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
            throw new InvalidOperationException("Commission terms must be read inside the transaction that stores the snapshot.");
        var settings = await db.Set<CommissionSettings>()
            .FromSql($"SELECT * FROM finance.commission_settings WHERE id = {CommissionSettings.SingletonId} FOR SHARE")
            .AsNoTracking().SingleAsync(ct);
        return new CommissionTerms(deliveryFeeFils, settings.CommissionRateBps,
            CommissionRules.AmountFils(deliveryFeeFils, settings.CommissionRateBps), settings.UpdatedAt);
    }
}
