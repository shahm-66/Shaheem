namespace Shahm.Modules.Finance.Domain;

/// <summary>
/// The one global commission rate (<c>finance.commission_settings</c>, a single row with id 1). It is
/// never per Captain or per Merchant. Rate history lives in the audit log, not here.
/// </summary>
public sealed class CommissionSettings
{
    /// <summary>The only allowed row id.</summary>
    public const short SingletonId = 1;

    /// <summary>Always <see cref="SingletonId"/>.</summary>
    public short Id { get; set; }
    /// <summary>The active rate in basis points (2000 = 20%).</summary>
    public int CommissionRateBps { get; set; }
    /// <summary>When this rate became active (UTC). Strictly increases, so it also identifies the rate version.</summary>
    public DateTimeOffset UpdatedAt { get; set; }
    /// <summary>The Admin who set this rate; null only for the initial value created by the migration.</summary>
    public Guid? UpdatedByUserId { get; set; }
}

/// <summary>
/// The single commission formula: a percentage of the delivery fee only, in exact integer arithmetic.
/// </summary>
public static class CommissionRules
{
    /// <summary>The initial global rate: 20% (D-A74, D-A84).</summary>
    public const int DefaultRateBps = 2000;
    /// <summary>Basis points in 100%.</summary>
    public const int FullRateBps = 10_000;

    /// <summary>
    /// The range the approved schema design has always carried (0–100%). It only states what a
    /// percentage of the fee can be; a narrower business limit is still an owner decision.
    /// </summary>
    public static bool IsSupportedRate(int rateBps) => rateBps is >= 0 and <= FullRateBps;

    /// <summary>
    /// <paramref name="deliveryFeeFils"/> × <paramref name="rateBps"/> / 10000, to the nearest fils.
    /// An exact half rounds up; that tie-break is the prototype's and still awaits owner approval.
    /// </summary>
    public static long AmountFils(long deliveryFeeFils, int rateBps)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(deliveryFeeFils);
        if (!IsSupportedRate(rateBps)) throw new ArgumentOutOfRangeException(nameof(rateBps));
        return (long)(((Int128)deliveryFeeFils * rateBps + FullRateBps / 2) / FullRateBps);
    }
}
