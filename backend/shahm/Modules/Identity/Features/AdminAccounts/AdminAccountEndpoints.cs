using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Infrastructure;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Orders.Contracts;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Identity.Features.AdminAccounts;

/// <summary>Admin-entered replacement password (D-A101: separate, explicit action).</summary>
public sealed record PasswordResetRequest(string? NewPassword)
{
    /// <summary>Records print every property by default; a password must never reach a log that way.</summary>
    public override string ToString() => nameof(PasswordResetRequest);
}

public sealed record PasswordResetReceipt(Guid UserId, DateTimeOffset ChangedAt, int RevokedSessions);

public sealed record SetAccountStatusRequest(bool? IsActive, string? Reason);

public sealed record AccountStatusReceipt(Guid UserId, bool IsActive, bool Changed, DateTimeOffset ChangedAt, int RevokedSessions);

/// <summary>
/// Admin credential and status commands on Merchant/Captain accounts. Admin accounts are out of
/// scope for these routes (admin levels are open, D-P51) and answer <c>404 account_not_found</c>.
/// Both commands require <c>Idempotency-Key</c>, take the account row lock first, revoke sessions
/// server-side and never change orders.
/// </summary>
public static class AdminAccountEndpoints
{
    private const string ResetCommand = "admin.account.password_reset";
    private const string StatusCommand = "admin.account.status";

    public static void Map(RouteGroupBuilder admin)
    {
        var accounts = admin.MapGroup("/accounts").WithTags("Admin accounts");

        accounts.MapPost("/{userId}/password-reset", ResetPasswordAsync)
            .WithName("ResetAccountPassword").WithBodyLimit().Produces<PasswordResetReceipt>()
            .WithProblems(
                ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.AccountNotFound, ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.PasswordPolicyViolation, ApiProblems.ServiceUnavailable);

        accounts.MapPost("/{userId}/status", SetStatusAsync)
            .WithName("SetAccountStatus").WithBodyLimit().Produces<AccountStatusReceipt>()
            .WithProblems(
                ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.AccountNotFound, ApiProblems.IdempotencyConflict, ApiProblems.AccountHasActiveDelivery, ApiProblems.ConcurrentUpdate, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable);
    }

    private static async Task<IResult> ResetPasswordAsync(string userId, PasswordResetRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, UserManager<ShahmUser> users, PasswordPolicy passwords,
        SessionStore sessions, AuditWriter audit, TimeProvider clock)
    {
        if (!Guid.TryParse(userId, out var targetId)) return ApiProblems.Result(ApiProblems.ValidationFailed, http, Field("userId", "user_id_invalid"));
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        if (string.IsNullOrEmpty(body.NewPassword)) return ApiProblems.Result(ApiProblems.ValidationFailed, http, Field("newPassword", "password_required"));

        var actor = http.Current();
        return await runner.RunAsync(http, actor.UserId, ResetCommand, new { targetId, body.NewPassword }, async ct =>
        {
            var target = await ManageableTargetAsync(db, targetId, ct);
            if (target is null) return new ApiFailure(ApiProblems.AccountNotFound);

            var errors = passwords.Validate(body.NewPassword, target.Value.Username);
            if (errors.Count > 0) return ApiFailure.Field(ApiProblems.PasswordPolicyViolation, "newPassword", [.. errors]);

            await sessions.LockUserAsync(targetId, ct);
            var user = (await users.FindByIdAsync(targetId.ToString()))!;
            var now = clock.GetUtcNow();
            user.PasswordHash = users.PasswordHasher.HashPassword(user, body.NewPassword!);
            user.AccessFailedCount = 0;
            user.LockoutEnd = null;
            user.UpdatedAt = now;
            await users.UpdateSecurityStampAsync(user); // Persists the hash and invalidates the old stamp.

            var revoked = await sessions.RevokeAllAsync(targetId, RevocationReasons.PasswordReset, ct);
            audit.Add(AuditTypes.PasswordReset, AuditTypes.Success, actor: actor.UserId, subject: targetId, session: actor.SessionId,
                changes: new { revokedSessions = revoked });
            await db.SaveChangesAsync(ct);
            return new CommandSuccess(StatusCodes.Status200OK, new PasswordResetReceipt(targetId, now, revoked));
        });
    }

    private static async Task<IResult> SetStatusAsync(string userId, SetAccountStatusRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, SessionStore sessions, ICaptainActiveDeliveryReader deliveries,
        AuditWriter audit, TimeProvider clock)
    {
        if (!Guid.TryParse(userId, out var targetId)) return ApiProblems.Result(ApiProblems.ValidationFailed, http, Field("userId", "user_id_invalid"));
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        if (body.IsActive is null) return ApiProblems.Result(ApiProblems.ValidationFailed, http, Field("isActive", "is_active_required"));
        var reason = body.Reason?.Trim();
        if (reason is { Length: > 200 }) return ApiProblems.Result(ApiProblems.ValidationFailed, http, Field("reason", "reason_too_long"));

        var actor = http.Current();
        var activate = body.IsActive.Value;
        return await runner.RunAsync(http, actor.UserId, StatusCommand, new { targetId, activate, reason }, async ct =>
        {
            var target = await ManageableTargetAsync(db, targetId, ct);
            if (target is null) return new ApiFailure(ApiProblems.AccountNotFound);

            await sessions.LockUserAsync(targetId, ct);
            var user = await db.Users.SingleAsync(u => u.Id == targetId, ct);
            var now = clock.GetUtcNow();
            if (user.IsActive == activate)
                return new CommandSuccess(StatusCodes.Status200OK, new AccountStatusReceipt(targetId, activate, false, now, 0));

            // Approved refusal (D-A101 / D-P54): no suspension during an active delivery, no automatic reassignment.
            if (!activate && target.Value.Role == ShahmRoles.Captain && await deliveries.HasActiveDeliveryAsync(targetId, ct))
                return new ApiFailure(ApiProblems.AccountHasActiveDelivery);

            user.IsActive = activate;
            user.UpdatedAt = now;
            user.SecurityStamp = Guid.NewGuid().ToString("N");
            var revoked = activate ? 0 : await sessions.RevokeAllAsync(targetId, RevocationReasons.AccountSuspended, ct);
            // Activation never makes a Captain available (D-A87); availability is not touched here.
            audit.Add(AuditTypes.StatusChanged, AuditTypes.Success, actor: actor.UserId, subject: targetId, session: actor.SessionId,
                reason: reason, changes: new { isActive = new { from = !activate, to = activate }, revokedSessions = revoked });
            await db.SaveChangesAsync(ct);
            return new CommandSuccess(StatusCodes.Status200OK, new AccountStatusReceipt(targetId, activate, true, now, revoked));
        });
    }

    /// <summary>Returns the target only when it exists and holds the Merchant or Captain role.</summary>
    private static async Task<(string Username, string Role)?> ManageableTargetAsync(ShahmDbContext db, Guid userId, CancellationToken ct)
    {
        var row = await (from u in db.Users.AsNoTracking()
                         join ur in db.UserRoles on u.Id equals ur.UserId
                         join r in db.Roles on ur.RoleId equals r.Id
                         where u.Id == userId && (r.Name == ShahmRoles.Merchant || r.Name == ShahmRoles.Captain)
                         select new { u.UserName, r.Name }).SingleOrDefaultAsync(ct);
        return row is null ? null : (row.UserName!, row.Name!);
    }

    private static Dictionary<string, string[]> Field(string name, string code) => new() { [name] = [code] };
}
