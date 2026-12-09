namespace Shahm.Modules.Finance.Domain;

/// <summary>
/// An external recharge an Admin verified before recording it (<c>finance.wallet_recharges</c>, D-A109).
/// It has exactly one <see cref="WalletEntryKinds.RechargeCredit"/> ledger entry.
/// </summary>
public sealed class WalletRecharge
{
    /// <summary>Recharge identifier.</summary>
    public Guid Id { get; set; }
    /// <summary>The credited wallet.</summary>
    public Guid WalletId { get; set; }
    /// <summary>Positive amount in integer fils. No 5,000-fils ceiling (D-A109).</summary>
    public long AmountFils { get; set; }
    /// <summary>
    /// How the Captain paid SHAHM, one of <see cref="TransferMethods"/>, or null when not recorded.
    /// Collecting the money is the business owner's responsibility and is not requested in the system
    /// yet (D-A110, 2026-12-09), so the Admin recharge screen sends none.
    /// </summary>
    public string? TransferMethod { get; set; }
    /// <summary>Optional external reference the Admin checked. Not unique: duplicate-transfer rules are still open.</summary>
    public string? ExternalReference { get; set; }
    /// <summary>The Admin who confirmed receipt.</summary>
    public Guid ConfirmedByUserId { get; set; }
    /// <summary>Server time of the confirmation (UTC).</summary>
    public DateTimeOffset ConfirmedAt { get; set; }
}

/// <summary>
/// One append-only ledger movement (<c>finance.wallet_entries</c>). The wallet balance changes only
/// together with exactly one entry, in the same transaction.
/// </summary>
public sealed class WalletEntry
{
    /// <summary>Entry identifier; also the receipt's <c>entryId</c>.</summary>
    public Guid Id { get; set; }
    /// <summary>The wallet whose balance moved.</summary>
    public Guid WalletId { get; set; }
    /// <summary>One of <see cref="WalletEntryKinds"/>.</summary>
    public string EntryType { get; set; } = "";
    /// <summary>Signed change in fils: positive for a recharge, negative for an Admin debit.</summary>
    public long DeltaFils { get; set; }
    /// <summary>The order of a commission debit; null for recharges and Admin debits.</summary>
    public Guid? OrderId { get; set; }
    /// <summary>The recharge of a recharge credit; null otherwise.</summary>
    public Guid? RechargeId { get; set; }
    /// <summary>Stable identity of the financial effect, unique across the ledger.</summary>
    public Guid FinancialEffectId { get; set; }
    /// <summary>The Admin who recorded the entry; null only for a system commission debit.</summary>
    public Guid? ActorUserId { get; set; }
    /// <summary>Audited reason; required for a manual adjustment.</summary>
    public string? Reason { get; set; }
    /// <summary>Server time of the entry (UTC).</summary>
    public DateTimeOffset CreatedAt { get; set; }
}

/// <summary>Ledger entry kinds. A manual Admin debit is a negative <see cref="ManualAdjustment"/>, never a commission.</summary>
public static class WalletEntryKinds
{
    /// <summary>An Admin-verified external recharge (positive).</summary>
    public const string RechargeCredit = "recharge_credit";
    /// <summary>The delivery commission posted once on completion (not written by this slice).</summary>
    public const string CommissionDebit = "commission_debit";
    /// <summary>An audited Admin adjustment; this slice writes only negative ones (debits).</summary>
    public const string ManualAdjustment = "manual_adjustment";
}

/// <summary>
/// Accepted external transfer methods for a recharge. Implementation choice (the data dictionary says
/// "CliQ / bank / external wallet as implemented"); change it only with an owner decision.
/// </summary>
public static class TransferMethods
{
    public const string Cliq = "cliq";
    public const string BankTransfer = "bank_transfer";
    public const string EWallet = "e_wallet";

    /// <summary>Every accepted value, in display order.</summary>
    public static readonly IReadOnlyList<string> All = [Cliq, BankTransfer, EWallet];
}

/// <summary>
/// The wallet rules of D-A109 in one place, so every caller (Admin reads, future dispatch and
/// assignment) applies the same threshold to the same signed balance.
/// </summary>
public static class CaptainWalletRules
{
    /// <summary>The wallet allows new work only strictly above this balance (−1.000 JOD).</summary>
    public const long WorkThresholdFils = -1000;

    /// <summary>
    /// Technical range for amounts and balances: ±(2^53 − 1), the largest integers a JSON-number client
    /// represents exactly. This protects exact fils on the wire; it is not a business limit.
    /// </summary>
    public const long MaxExactFils = 9_007_199_254_740_991;

    /// <summary>True when the wallet part of work eligibility passes: <c>balance_fils &gt; -1000</c>.</summary>
    public static bool AllowsNewWork(long balanceFils) => balanceFils > WorkThresholdFils;

    /// <summary>
    /// The smallest recharge that clears the wallet blocker (to reach −999 fils), or 0 when the wallet
    /// already allows work. From −2,000 fils this is 1,001 fils.
    /// </summary>
    public static long AmountNeededForWork(long balanceFils) =>
        AllowsNewWork(balanceFils) ? 0 : (WorkThresholdFils + 1) - balanceFils;

    /// <summary>
    /// Applies a signed change exactly, or returns null when the result leaves the technical range
    /// (including 64-bit overflow). Never rounds.
    /// </summary>
    public static long? TryApply(long balanceFils, long deltaFils)
    {
        long result;
        try { result = checked(balanceFils + deltaFils); }
        catch (OverflowException) { return null; }
        return result is < -MaxExactFils or > MaxExactFils ? null : result;
    }
}
