using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Finance.Features;

/// <summary>
/// Admin-verified external recharge (D-A109). <see cref="AmountFils"/> is read from the original JSON
/// token (<see cref="ExactFilsAmount"/>), so no fractional, quoted or out-of-range value is narrowed.
/// <see cref="TransferMethod"/> is optional since D-A110 (blank or absent = not recorded); a value that
/// is present must still be one of <see cref="TransferMethods"/>.
/// </summary>
public sealed record RechargeWalletRequest(ExactFilsAmount AmountFils, string? TransferMethod, string? ExternalReference);

/// <summary>
/// Audited Admin debit (D-A109). The amount is positive on the wire and is recorded as a negative
/// <c>manual_adjustment</c>; it may take the balance below zero.
/// </summary>
public sealed record DebitWalletRequest(ExactFilsAmount AmountFils, string? Reason);

/// <summary>
/// The committed ledger movement. Balances are the server's values under the wallet lock; clients show
/// them as returned and never compute a balance themselves.
/// </summary>
/// <param name="EntryId">The ledger entry.</param>
/// <param name="CaptainUserId">The Captain whose wallet moved.</param>
/// <param name="Kind"><c>recharge_credit</c> or <c>manual_adjustment</c>.</param>
/// <param name="AmountFils">The positive amount as sent.</param>
/// <param name="DeltaFils">The signed ledger change (negative for a debit).</param>
/// <param name="BalanceBeforeFils">Balance read under the lock before the change. A preserved legacy balance
/// can lie outside ±(2^53 − 1); JSON-number clients read <paramref name="BalanceBeforeFilsExact"/>.</param>
/// <param name="BalanceAfterFils">Balance after the change (always within ±(2^53 − 1)).</param>
/// <param name="BalanceBeforeFilsExact">The same value as a signed base-10 string, exact for every bigint.</param>
/// <param name="BalanceAfterFilsExact">The same value as a signed base-10 string.</param>
/// <param name="WalletAllowsNewWork">The D-A109 rule on <paramref name="BalanceAfterFils"/>.</param>
/// <param name="AmountNeededForWorkFils">Smallest recharge that clears the blocker; 0 when allowed.</param>
/// <param name="RechargeId">The recharge record of a credit; null for a debit.</param>
/// <param name="RecordedAt">Server time of the entry (UTC).</param>
public sealed record WalletOperationReceipt(
    Guid EntryId, Guid CaptainUserId, string Kind, long AmountFils, long DeltaFils, long BalanceBeforeFils, long BalanceAfterFils,
    string BalanceBeforeFilsExact, string BalanceAfterFilsExact, bool WalletAllowsNewWork, long AmountNeededForWorkFils, Guid? RechargeId, DateTimeOffset RecordedAt);

/// <summary>
/// Admin Captain wallet writes (D-A109): <c>POST /admin/captains/{captainId}/recharges</c> and
/// <c>/debits</c>. Each runs once per Idempotency-Key; both share one command type so a key reused for
/// the other operation, another Captain or another amount is an <c>idempotency_conflict</c>. The wallet
/// row is locked, the balance changes together with exactly one ledger entry and one audit event, and
/// any failure leaves nothing behind. Nothing here changes availability, account status or assignments.
/// </summary>
public static class WalletEndpoints
{
    /// <summary>The single runner command type for both wallet operations.</summary>
    public const string CommandType = "admin.wallet.operation";
    private const int MaxReferenceLength = 100;
    private const int MaxReasonLength = 500;

    private static readonly ProblemKind[] WriteProblems =
        [ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable];

    /// <summary>Maps the routes on the Admin group.</summary>
    public static void Map(RouteGroupBuilder admin)
    {
        var captains = admin.MapGroup("/captains").WithTags("Admin captain wallets");
        captains.MapPost("/{captainId}/recharges", RechargeAsync).WithName("RechargeCaptainWallet").WithBodyLimit()
            .WithSummary("Record an Admin-verified external recharge (no 5.000 JOD ceiling)")
            .Produces<WalletOperationReceipt>(StatusCodes.Status201Created).WithProblems(WriteProblems);
        captains.MapPost("/{captainId}/debits", DebitAsync).WithName("DebitCaptainWallet").WithBodyLimit()
            .WithSummary("Record an audited Admin debit; the balance may become negative")
            .Produces<WalletOperationReceipt>(StatusCodes.Status201Created).WithProblems(WriteProblems);
    }

    private static async Task<IResult> RechargeAsync(string captainId, RechargeWalletRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, AuditWriter audit, TimeProvider clock)
    {
        if (RequestHelpers.ParseId(captainId, "captainId", http, out var id) is { } invalid) return invalid;
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var method = RequestHelpers.Clean(body.TransferMethod);
        var reference = RequestHelpers.Clean(body.ExternalReference);
        var errors = new Dictionary<string, string[]>();
        var amount = ValidateAmount(body.AmountFils, errors);
        // D-A110: no method is required; a method that is sent must be a known one.
        if (method is not null && !TransferMethods.All.Contains(method)) errors["transferMethod"] = ["transfer_method_invalid"];
        if (reference?.Length > MaxReferenceLength) errors["externalReference"] = ["external_reference_too_long"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var actor = http.Current();
        var fingerprint = new { kind = WalletEntryKinds.RechargeCredit, captainId = id, amountFils = amount, transferMethod = method, externalReference = reference };
        return await runner.RunAsync(http, actor.UserId, CommandType, fingerprint, async ct =>
        {
            var wallet = await LockWalletAsync(db, id, ct);
            if (wallet is null) return new ApiFailure(ApiProblems.NotFound);
            if (CaptainWalletRules.TryApply(wallet.BalanceFils, amount) is not { } after) return BalanceOutOfRange();

            var now = clock.GetUtcNow();
            var recharge = new WalletRecharge
            {
                Id = Guid.NewGuid(), WalletId = wallet.Id, AmountFils = amount, TransferMethod = method,
                ExternalReference = reference, ConfirmedByUserId = actor.UserId, ConfirmedAt = now,
            };
            db.Set<WalletRecharge>().Add(recharge);
            var receipt = Post(db, wallet, WalletEntryKinds.RechargeCredit, amount, amount, after, actor.UserId, null, recharge.Id, now);
            audit.Add(AuditTypes.WalletRecharged, AuditTypes.Success, actor: actor.UserId, subject: id, session: actor.SessionId,
                resourceType: "wallet", resourceId: wallet.Id.ToString("D"),
                changes: new { receipt.EntryId, receipt.Kind, receipt.AmountFils, receipt.DeltaFils, receipt.BalanceBeforeFils, receipt.BalanceAfterFils, transferMethod = method, rechargeId = recharge.Id });
            await db.SaveChangesAsync(ct);
            return new CommandSuccess(StatusCodes.Status201Created, receipt);
        });
    }

    private static async Task<IResult> DebitAsync(string captainId, DebitWalletRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, AuditWriter audit, TimeProvider clock)
    {
        if (RequestHelpers.ParseId(captainId, "captainId", http, out var id) is { } invalid) return invalid;
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var reason = RequestHelpers.Clean(body.Reason);
        var errors = new Dictionary<string, string[]>();
        var amount = ValidateAmount(body.AmountFils, errors);
        if (reason is null) errors["reason"] = ["reason_required"];
        else if (reason.Length > MaxReasonLength) errors["reason"] = ["reason_too_long"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var actor = http.Current();
        var fingerprint = new { kind = WalletEntryKinds.ManualAdjustment, captainId = id, amountFils = amount, reason };
        return await runner.RunAsync(http, actor.UserId, CommandType, fingerprint, async ct =>
        {
            var wallet = await LockWalletAsync(db, id, ct);
            if (wallet is null) return new ApiFailure(ApiProblems.NotFound);
            // The amount is at most MaxExactFils, so its negation never overflows.
            if (CaptainWalletRules.TryApply(wallet.BalanceFils, -amount) is not { } after) return BalanceOutOfRange();

            var now = clock.GetUtcNow();
            var receipt = Post(db, wallet, WalletEntryKinds.ManualAdjustment, amount, -amount, after, actor.UserId, reason, null, now);
            audit.Add(AuditTypes.WalletDebited, AuditTypes.Success, actor: actor.UserId, subject: id, session: actor.SessionId,
                reason: reason, resourceType: "wallet", resourceId: wallet.Id.ToString("D"),
                changes: new { receipt.EntryId, receipt.Kind, receipt.AmountFils, receipt.DeltaFils, receipt.BalanceBeforeFils, receipt.BalanceAfterFils });
            await db.SaveChangesAsync(ct);
            return new CommandSuccess(StatusCodes.Status201Created, receipt);
        });
    }

    /// <summary>
    /// The amount as classified from the original JSON token: required, a plain integer literal, positive
    /// and within the exact range. Returns the value (0 when invalid; the caller stops on the recorded error).
    /// </summary>
    private static long ValidateAmount(ExactFilsAmount amount, Dictionary<string, string[]> errors)
    {
        if (amount.IsMissing) { errors["amountFils"] = ["amount_required"]; return 0; }
        if (amount.Error is { } code) { errors["amountFils"] = [code]; return 0; }
        return amount.Value;
    }

    private static string Exact(long fils) => fils.ToString(System.Globalization.CultureInfo.InvariantCulture);

    private static ApiFailure BalanceOutOfRange() =>
        ApiFailure.Field(ApiProblems.ValidationFailed, "amountFils", "balance_out_of_range");

    private static Task<Wallet?> LockWalletAsync(ShahmDbContext db, Guid captainUserId, CancellationToken ct) =>
        db.Set<Wallet>().FromSql($"SELECT * FROM finance.wallets WHERE captain_user_id = {captainUserId} FOR UPDATE").SingleOrDefaultAsync(ct);

    /// <summary>Adds the one ledger entry and moves the locked balance with it.</summary>
    private static WalletOperationReceipt Post(ShahmDbContext db, Wallet wallet, string kind, long amount, long delta, long after,
        Guid actorUserId, string? reason, Guid? rechargeId, DateTimeOffset now)
    {
        var before = wallet.BalanceFils;
        var entry = new WalletEntry
        {
            Id = Guid.NewGuid(), WalletId = wallet.Id, EntryType = kind, DeltaFils = delta, RechargeId = rechargeId,
            FinancialEffectId = Guid.NewGuid(), ActorUserId = actorUserId, Reason = reason, CreatedAt = now,
        };
        db.Set<WalletEntry>().Add(entry);
        wallet.BalanceFils = after;
        wallet.UpdatedAt = now;
        return new WalletOperationReceipt(entry.Id, wallet.CaptainUserId, kind, amount, delta, before, after,
            Exact(before), Exact(after), CaptainWalletRules.AllowsNewWork(after), CaptainWalletRules.AmountNeededForWork(after), rechargeId, now);
    }
}
