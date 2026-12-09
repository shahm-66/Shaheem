namespace Shahm.Modules.Finance.Contracts;

/// <summary>The wallet part of a Captain's work eligibility (D-A109).</summary>
/// <param name="Allowed">True when <c>balance_fils &gt; -1000</c>.</param>
/// <param name="BalanceFils">The signed balance the decision used.</param>
/// <param name="AmountNeededFils">Smallest recharge that clears the blocker; 0 when allowed.</param>
public sealed record WalletWorkEligibility(bool Allowed, long BalanceFils, long AmountNeededFils);

/// <summary>
/// The one server check of the wallet rule for new work (D-A109). Offer, acceptance, manual
/// assignment and scheduled-trip activation must call it, with <c>lockWallet: true</c> inside the
/// committing transaction, after taking the order row lock (shared order-then-wallet order). It never
/// changes availability, account status or any assignment. Other eligibility checks stay separate.
/// </summary>
public interface ICaptainWorkEligibility
{
    /// <summary>
    /// Reads the Captain's wallet and applies the rule; with <paramref name="lockWallet"/> the row is
    /// read <c>FOR UPDATE</c> so a concurrent debit or recharge serializes with the caller's commit.
    /// Returns null when the Captain has no wallet.
    /// </summary>
    Task<WalletWorkEligibility?> CheckWalletAsync(Guid captainUserId, bool lockWallet, CancellationToken ct);
}
