namespace Shahm.Modules.Finance.Contracts;

/// <summary>Everything an order must store to reproduce its commission: one rate version and its result.</summary>
/// <param name="DeliveryFeeFils">The delivery fee the amount was computed from.</param>
/// <param name="CommissionRateBps">The active global rate in basis points.</param>
/// <param name="CommissionAmountFils">The commission in whole fils.</param>
/// <param name="RateEffectiveFrom">When that rate became active (UTC).</param>
public sealed record CommissionTerms(long DeliveryFeeFils, int CommissionRateBps, long CommissionAmountFils, DateTimeOffset RateEffectiveFrom);

/// <summary>
/// The only way another module obtains a commission. The caller stores the returned terms once, on
/// its order, and never asks again for that order. Which event takes the snapshot is still open
/// (D-P47), so nothing calls this yet. It reserves nothing and touches no wallet.
/// </summary>
public interface ICommissionTermsProvider
{
    /// <summary>
    /// Reads the active rate once and computes the commission. Must run inside the transaction that
    /// stores the snapshot: the rate row is held <c>FOR SHARE</c>, so a concurrent Admin change waits
    /// for that commit and never applies to it.
    /// </summary>
    Task<CommissionTerms> GetForSnapshotAsync(long deliveryFeeFils, CancellationToken ct);
}
