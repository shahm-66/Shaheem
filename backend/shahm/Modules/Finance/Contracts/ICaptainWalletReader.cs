using System.Globalization;

namespace Shahm.Modules.Finance.Contracts;

/// <summary>A Captain's wallet as other modules show it.</summary>
/// <param name="BalanceFils">The signed balance.</param>
/// <param name="AllowsNewWork">The wallet part of work eligibility (D-A109), decided by Finance.</param>
public sealed record CaptainWalletSummary(long BalanceFils, bool AllowsNewWork)
{
    /// <summary>Exact signed base-10 text: preserved legacy balances may exceed 2^53 - 1.</summary>
    public string BalanceFilsExact => BalanceFils.ToString(CultureInfo.InvariantCulture);
}

/// <summary>Wallet balances for other modules' read models, such as the Admin Captain list. Read-only.</summary>
public interface ICaptainWalletReader
{
    /// <summary>Returns the wallets of <paramref name="captainUserIds"/> in one query; a user without a wallet is absent.</summary>
    Task<IReadOnlyDictionary<Guid, CaptainWalletSummary>> ReadAsync(IReadOnlyCollection<Guid> captainUserIds, CancellationToken ct);
}
