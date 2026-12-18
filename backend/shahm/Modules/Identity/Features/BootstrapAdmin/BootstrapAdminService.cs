using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Infrastructure;
using Shahm.Platform.Audit;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Identity.Features.BootstrapAdmin;

public enum BootstrapStatus
{
    Created,
    AlreadyBootstrapped,
    UsernameInvalid,
    PasswordRejected,
    PasswordMissing,
    ConflictExistingAccount,
    ConflictDifferentAdmin,
}

public sealed record BootstrapResult(BootstrapStatus Status, Guid? UserId = null, string? Username = null, IReadOnlyList<string>? Errors = null);

/// <summary>
/// Creates the first Admin through the normal provisioning path (user, Admin role, profile,
/// reservation, audit). Repeat-safe and concurrency-safe: a transaction-scoped advisory lock
/// serializes bootstraps; a repeat for the same Admin changes nothing (the password is never
/// overwritten); a different requested name after bootstrap, or a name already used by any other
/// account, is a conflict. Only an operator command calls this; there is no HTTP route.
/// </summary>
public sealed class BootstrapAdminService(ShahmDbContext db, IAccountProvisioning provisioning, AuditWriter audit)
{
    /// <summary>Arbitrary constant key for <c>pg_advisory_xact_lock</c>.</summary>
    private const long BootstrapLockKey = 0x5348_414D_0001;

    public async Task<BootstrapResult> RunAsync(string rawUsername, Func<CancellationToken, Task<string?>> passwordProvider, CancellationToken ct)
    {
        var username = UsernameRules.Canonicalize(rawUsername);
        if (UsernameRules.Validate(username) is { } error) return new BootstrapResult(BootstrapStatus.UsernameInvalid, Errors: [error]);
        var normalized = UsernameRules.Normalize(username);

        // Read-only pre-check so the password is requested only when an account will be created.
        var pre = await PrecheckAsync(normalized, ct);
        if (pre is not null) return pre;

        var password = await passwordProvider(ct);
        if (string.IsNullOrEmpty(password)) return new BootstrapResult(BootstrapStatus.PasswordMissing);

        // Read Committed on purpose: each re-check statement below starts after the lock is granted, so it sees every
        // bootstrap that committed before. A Repeatable Read snapshot here would be taken by the lock statement itself,
        // before the previous holder committed, and would miss that Admin.
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock({BootstrapLockKey})", ct);
        var decided = await DecideAsync(normalized, ct); // Re-check under the lock.
        if (decided is not null)
        {
            await tx.RollbackAsync(ct);
            return decided;
        }

        var (identity, failure) = await provisioning.CreateAsync(username, password, ShahmRoles.Admin, null, null, ct);
        if (failure is not null)
        {
            await tx.RollbackAsync(ct);
            var codes = failure.Errors?.Values.SelectMany(v => v).ToList() ?? [failure.Kind.Code];
            return failure.Kind.Code == "password_policy_violation"
                ? new BootstrapResult(BootstrapStatus.PasswordRejected, Errors: codes)
                : new BootstrapResult(BootstrapStatus.ConflictExistingAccount, Errors: codes);
        }
        audit.Add(AuditTypes.AdminBootstrapped, AuditTypes.Success, subject: identity!.UserId, reason: "operator_bootstrap");
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return new BootstrapResult(BootstrapStatus.Created, identity.UserId, identity.Username);
    }

    /// <summary>
    /// The pre-check reads the Admins and then the username in separate statements. Under Read Committed each statement
    /// has its own snapshot, so a first Admin committed between them looked like "no Admin, name taken" and was reported
    /// as <see cref="BootstrapStatus.ConflictExistingAccount"/> instead of <see cref="BootstrapStatus.AlreadyBootstrapped"/>
    /// (review 2026-12-18). One Repeatable Read snapshot makes every read describe the same database state; a bootstrap
    /// committed after the snapshot is found by the re-check under the lock. The transaction only reads and is never kept.
    /// </summary>
    private async Task<BootstrapResult?> PrecheckAsync(string normalized, CancellationToken ct)
    {
        await using var snapshot = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var decided = await DecideAsync(normalized, ct);
        await snapshot.RollbackAsync(ct);
        return decided;
    }

    /// <summary>
    /// The decision from the current database state: an existing Admin decides first (same name: already bootstrapped;
    /// another name: a different Admin); otherwise a name held by any account or reservation is a conflict. Callers give
    /// it one consistent view: the pre-check's snapshot, or the transaction holding the bootstrap lock.
    /// </summary>
    private async Task<BootstrapResult?> DecideAsync(string normalized, CancellationToken ct)
    {
        var adminRoleId = ShahmRoles.SeedIds[ShahmRoles.Admin];
        var admins = await db.Users.AsNoTracking()
            .Where(u => db.UserRoles.Any(ur => ur.UserId == u.Id && ur.RoleId == adminRoleId))
            .Select(u => new { u.Id, u.UserName, u.NormalizedUserName }).ToListAsync(ct);
        if (admins.Count > 0)
        {
            var same = admins.FirstOrDefault(a => a.NormalizedUserName == normalized);
            return same is not null
                ? new BootstrapResult(BootstrapStatus.AlreadyBootstrapped, same.Id, same.UserName)
                : new BootstrapResult(BootstrapStatus.ConflictDifferentAdmin);
        }
        var taken = await db.Set<UsernameReservation>().AnyAsync(r => r.NormalizedUsername == normalized, ct)
                    || await db.Users.AnyAsync(u => u.NormalizedUserName == normalized, ct);
        return taken ? new BootstrapResult(BootstrapStatus.ConflictExistingAccount) : null;
    }
}
