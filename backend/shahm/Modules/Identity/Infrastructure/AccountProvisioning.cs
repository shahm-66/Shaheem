using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Domain;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Identity.Infrastructure;

/// <inheritdoc />
internal sealed class AccountProvisioning(
    UserManager<ShahmUser> users, ShahmDbContext db, PasswordPolicy passwords, SessionStore sessions, TimeProvider clock) : IAccountProvisioning
{
    public async Task<(ProvisionedIdentity? Identity, ApiFailure? Failure)> CreateAsync(
        string canonicalUsername, string password, string role, string? fullName, Guid? createdByUserId, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
            throw new InvalidOperationException("Account provisioning must run inside the command transaction.");

        var normalized = UsernameRules.Normalize(canonicalUsername);
        var passwordErrors = passwords.Validate(password, canonicalUsername);
        if (passwordErrors.Count > 0)
            return (null, ApiFailure.Field(ApiProblems.PasswordPolicyViolation, "password", [.. passwordErrors]));

        // Reservation first: a name ever used by any account is never given out again (D-A97, D-P45 proposal).
        if (await db.Set<UsernameReservation>().AnyAsync(r => r.NormalizedUsername == normalized, ct))
            return (null, ApiFailure.Field(ApiProblems.UsernameUnavailable, "username", "username_unavailable"));

        var now = clock.GetUtcNow();
        var user = new ShahmUser
        {
            Id = Guid.NewGuid(),
            UserName = canonicalUsername,
            IsActive = true,
            CreatedAt = now,
            UpdatedAt = now,
            CreatedByUserId = createdByUserId,
            LockoutEnabled = true,
        };
        var created = await users.CreateAsync(user, password);
        if (!created.Succeeded)
        {
            if (created.Errors.Any(e => e.Code == nameof(IdentityErrorDescriber.DuplicateUserName)))
                return (null, ApiFailure.Field(ApiProblems.UsernameUnavailable, "username", "username_unavailable"));
            throw new InvalidOperationException("Identity rejected the account: " + string.Join(",", created.Errors.Select(e => e.Code)));
        }
        var roleResult = await users.AddToRoleAsync(user, role);
        if (!roleResult.Succeeded)
            throw new InvalidOperationException("Role assignment failed: " + string.Join(",", roleResult.Errors.Select(e => e.Code)));

        db.Set<UsernameReservation>().Add(new UsernameReservation { NormalizedUsername = normalized, UserId = user.Id, ReservedAt = now });
        db.Set<UserProfile>().Add(new UserProfile { UserId = user.Id, FullName = fullName, UpdatedAt = now });
        return (new ProvisionedIdentity(user.Id, user.UserName, now), null);
    }

    /// <inheritdoc />
    public async Task<(ProvisionedIdentity? Identity, ApiFailure? Failure)> CreatePendingAsync(
        string canonicalUsername, string password, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
            throw new InvalidOperationException("Pending provisioning must run inside the command transaction.");

        var normalized = UsernameRules.Normalize(canonicalUsername);
        var passwordErrors = passwords.Validate(password, canonicalUsername);
        if (passwordErrors.Count > 0)
            return (null, ApiFailure.Field(ApiProblems.PasswordPolicyViolation, "password", [.. passwordErrors]));

        // Same global namespace as every other account (D-A97): a reserved name is never reused.
        if (await db.Set<UsernameReservation>().AnyAsync(r => r.NormalizedUsername == normalized, ct))
            return (null, ApiFailure.Field(ApiProblems.UsernameUnavailable, "username", "username_unavailable"));

        var now = clock.GetUtcNow();
        var user = new ShahmUser
        {
            Id = Guid.NewGuid(),
            UserName = canonicalUsername,
            // Inactive until an Admin approves: sign-in and session validation both require IsActive.
            IsActive = false,
            CreatedAt = now,
            UpdatedAt = now,
            CreatedByUserId = null,
            LockoutEnabled = true,
        };
        var created = await users.CreateAsync(user, password);
        if (!created.Succeeded)
        {
            if (created.Errors.Any(e => e.Code == nameof(IdentityErrorDescriber.DuplicateUserName)))
                return (null, ApiFailure.Field(ApiProblems.UsernameUnavailable, "username", "username_unavailable"));
            throw new InvalidOperationException("Identity rejected the pending account: " + string.Join(",", created.Errors.Select(e => e.Code)));
        }
        db.Set<UsernameReservation>().Add(new UsernameReservation { NormalizedUsername = normalized, UserId = user.Id, ReservedAt = now });
        return (new ProvisionedIdentity(user.Id, user.UserName, now), null);
    }

    /// <inheritdoc />
    public async Task LockAsync(Guid userId, CancellationToken ct)
    {
        if (await sessions.LockUserAsync(userId, ct) is null) throw new InvalidOperationException("The account to lock does not exist.");
    }

    /// <inheritdoc />
    public async Task<DateTimeOffset> ActivatePendingAsync(Guid userId, string role, string fullName, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
            throw new InvalidOperationException("Activation must run inside the command transaction.");

        var user = await db.Users.SingleAsync(u => u.Id == userId, ct);
        if (user.IsActive || await db.UserRoles.AnyAsync(r => r.UserId == userId, ct)
            || await db.Set<UserProfile>().AnyAsync(p => p.UserId == userId, ct))
            throw new InvalidOperationException("The pre-approval identity is not in its pending state.");

        var now = clock.GetUtcNow();
        user.IsActive = true;
        user.UpdatedAt = now;
        db.Set<UserProfile>().Add(new UserProfile { UserId = userId, FullName = fullName, UpdatedAt = now });
        var roleResult = await users.AddToRoleAsync(user, role);
        if (!roleResult.Succeeded)
            throw new InvalidOperationException("Role assignment failed: " + string.Join(",", roleResult.Errors.Select(e => e.Code)));
        // A new stamp: nothing issued for the pending identity can survive the state change.
        await users.UpdateSecurityStampAsync(user);
        return now;
    }

    /// <inheritdoc />
    public async Task<(bool Changed, ApiFailure? Failure)> RenameAsync(Guid userId, string canonicalUsername, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
            throw new InvalidOperationException("Renaming must run inside the command transaction.");

        var user = await db.Users.SingleAsync(u => u.Id == userId, ct);
        var normalized = UsernameRules.Normalize(canonicalUsername);
        if (user.UserName == canonicalUsername) return (false, null);

        if (user.NormalizedUserName != normalized)
        {
            // The new name must be free or already reserved by this same user (an earlier name of theirs).
            var reservation = await db.Set<UsernameReservation>().SingleOrDefaultAsync(r => r.NormalizedUsername == normalized, ct);
            if (reservation is not null && reservation.UserId != userId)
                return (false, ApiFailure.Field(ApiProblems.UsernameUnavailable, "username", "username_unavailable"));
            if (reservation is null)
                db.Set<UsernameReservation>().Add(new UsernameReservation { NormalizedUsername = normalized, UserId = userId, ReservedAt = clock.GetUtcNow() });
        }
        // The old name's reservation row stays in place, so it can never be given to another account.
        user.UserName = canonicalUsername;
        user.NormalizedUserName = normalized;
        user.UpdatedAt = clock.GetUtcNow();
        return (true, null);
    }

    /// <inheritdoc />
    public async Task<bool> SetFullNameAsync(Guid userId, string? fullName, CancellationToken ct)
    {
        var profile = await db.Set<UserProfile>().SingleAsync(p => p.UserId == userId, ct);
        if (profile.FullName == fullName) return false;
        profile.FullName = fullName;
        profile.UpdatedAt = clock.GetUtcNow();
        return true;
    }
}
