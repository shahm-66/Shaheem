namespace Shahm.Modules.Finance.Domain;

/// <summary>A Captain wallet (<c>finance.wallets</c>). Integer fils; may be negative for legacy state.</summary>
public sealed class Wallet
{
    public Guid Id { get; set; }
    public Guid CaptainUserId { get; set; }
    /// <summary>
    /// Starts at 0 and moves only through <see cref="TryApplyLedgerDelta"/>. The private setter stops code
    /// from assigning a balance; it is not a database guarantee (raw SQL and the runtime role's grants are
    /// separate).
    /// </summary>
    public long BalanceFils { get; private set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>
    /// Moves the balance by one signed ledger delta, exactly (<see cref="CaptainWalletRules.TryApply"/>), and
    /// returns the new balance. Out of range returns null and changes nothing. The Finance ledger appender
    /// is the only caller: it records the matching ledger entry in the caller's transaction.
    /// </summary>
    public long? TryApplyLedgerDelta(long deltaFils, DateTimeOffset now)
    {
        if (CaptainWalletRules.TryApply(BalanceFils, deltaFils) is not { } after) return null;
        BalanceFils = after;
        UpdatedAt = now;
        return after;
    }
}
