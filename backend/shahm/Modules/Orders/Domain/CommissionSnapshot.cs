namespace Shahm.Modules.Orders.Domain;

/// <summary>
/// The commission an order stores at creation (D-A116): the rate, the amount and the rate version, all
/// from one Finance answer. Orders never computes or rounds a commission: Finance does. This type only
/// refuses an answer that cannot belong to the order, so an order is never saved with a wrong snapshot.
/// </summary>
public sealed record CommissionSnapshot
{
    private CommissionSnapshot(int rateBps, long amountFils, DateTimeOffset rateEffectiveFrom) =>
        (RateBps, AmountFils, RateEffectiveFrom) = (rateBps, amountFils, rateEffectiveFrom);

    /// <summary>The rate in basis points.</summary>
    public int RateBps { get; }
    /// <summary>The commission in whole fils.</summary>
    public long AmountFils { get; }
    /// <summary>When the rate became active (UTC).</summary>
    public DateTimeOffset RateEffectiveFrom { get; }

    /// <summary>
    /// Accepts Finance's terms for an order whose fee is <paramref name="orderFeeFils"/>. Only rules that
    /// are already approved are checked: the same fee, no negative values and a real rate version. No
    /// minimum or maximum rate is applied here; those limits are still an owner decision.
    /// </summary>
    /// <exception cref="CommissionSnapshotException">The terms cannot be stored on this order.</exception>
    public static CommissionSnapshot Accept(long orderFeeFils, long termsFeeFils, int rateBps, long amountFils, DateTimeOffset rateEffectiveFrom)
    {
        if (termsFeeFils != orderFeeFils) throw new CommissionSnapshotException(CommissionSnapshotException.FeeMismatch);
        if (rateBps < 0) throw new CommissionSnapshotException(CommissionSnapshotException.NegativeRate);
        if (amountFils < 0) throw new CommissionSnapshotException(CommissionSnapshotException.NegativeAmount);
        if (rateEffectiveFrom == default) throw new CommissionSnapshotException(CommissionSnapshotException.MissingRateVersion);
        return new CommissionSnapshot(rateBps, amountFils, rateEffectiveFrom.ToUniversalTime());
    }

    /// <summary>Writes the snapshot onto a new order; called once, at creation.</summary>
    public void ApplyTo(Order order)
    {
        order.CommissionRateBpsSnapshot = RateBps;
        order.CommissionAmountFilsSnapshot = AmountFils;
        order.CommissionRateEffectiveFromSnapshot = RateEffectiveFrom;
    }
}

/// <summary>
/// Finance returned terms that cannot be stored on the order. This is a server defect, not a client
/// error: creation fails with 500 and its transaction, audit entry and idempotency claim roll back.
/// </summary>
public sealed class CommissionSnapshotException(string reason)
    : InvalidOperationException($"The commission snapshot was refused: {reason}.")
{
    /// <summary>Finance computed the commission from a fee other than the order's.</summary>
    public const string FeeMismatch = "fee_mismatch";
    /// <summary>The rate is below zero.</summary>
    public const string NegativeRate = "negative_rate";
    /// <summary>The amount is below zero.</summary>
    public const string NegativeAmount = "negative_amount";
    /// <summary>The rate version (effective-from time) is missing.</summary>
    public const string MissingRateVersion = "missing_rate_version";
    /// <summary>Finance returned no terms at all.</summary>
    public const string MissingTerms = "missing_terms";

    /// <summary>One of the constants above.</summary>
    public string Reason { get; } = reason;
}
