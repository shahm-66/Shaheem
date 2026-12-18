using Shahm.Modules.Finance.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Finance.Infrastructure;

/// <summary>What a posting changed: the new entry and the locked balance before and after it.</summary>
internal readonly record struct WalletLedgerPosting(Guid EntryId, long BalanceBeforeFils, long BalanceAfterFils);

/// <summary>
/// The one place that moves a wallet balance together with its ledger entry (D-A109). It only stages
/// both changes on the caller's context: the caller owns the transaction, has already locked the wallet
/// row (<c>FOR UPDATE</c>) and checked the result with <see cref="CaptainWalletRules.TryApply"/>, and
/// saves, commits or rolls back. Authorization, validation, idempotency, recharge rows, audit and
/// responses stay with the caller. It is the only caller of <see cref="Wallet.TryApplyLedgerDelta"/>; that
/// is a code convention, not a database guarantee (raw SQL under the runtime role can still change a balance).
/// </summary>
internal static class WalletLedgerAppender
{
    /// <summary>Adds one entry for <paramref name="deltaFils"/> and moves the locked balance with it.</summary>
    public static WalletLedgerPosting Append(ShahmDbContext db, Wallet wallet, string kind, long deltaFils,
        Guid actorUserId, string? reason, Guid? rechargeId, DateTimeOffset now)
    {
        if (db.Database.CurrentTransaction is null)
            throw new InvalidOperationException("A wallet posting must be staged inside the caller's transaction.");
        var before = wallet.BalanceFils;
        // Changes nothing when out of range, so the throw leaves the wallet as it was.
        var after = wallet.TryApplyLedgerDelta(deltaFils, now)
            ?? throw new InvalidOperationException("The caller must reject a change outside the technical balance range.");

        var entry = new WalletEntry
        {
            Id = Guid.NewGuid(), WalletId = wallet.Id, EntryType = kind, DeltaFils = deltaFils, RechargeId = rechargeId,
            FinancialEffectId = Guid.NewGuid(), ActorUserId = actorUserId, Reason = reason, CreatedAt = now,
        };
        db.Set<WalletEntry>().Add(entry);
        return new WalletLedgerPosting(entry.Id, before, after);
    }
}
