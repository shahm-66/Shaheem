using Shahm.Platform.Problems;

namespace Shahm.Modules.Identity.Contracts;

/// <summary>Result of creating the identity part of an account.</summary>
public sealed record ProvisionedIdentity(Guid UserId, string Username, DateTimeOffset CreatedAt);

/// <summary>
/// Identity-owned step of Merchant/Captain provisioning, used by the Accounts module. Creates the
/// user, the single role, the shared profile and the permanent username reservation in the
/// caller's write context and transaction. Validation failures are returned, not thrown.
/// </summary>
public interface IAccountProvisioning
{
    Task<(ProvisionedIdentity? Identity, ApiFailure? Failure)> CreateAsync(
        string canonicalUsername, string password, string role, string? fullName, Guid? createdByUserId, CancellationToken ct);

    /// <summary>
    /// Renames an existing account inside the caller's transaction (D-A97, D-A101). The old name's
    /// reservation is kept (it is never released), and the new name is reserved for the same user in
    /// the same transaction; a name reserved by anyone else is refused with <c>username_unavailable</c>.
    /// Returns whether the stored name changed. The password and sessions are not touched.
    /// </summary>
    Task<(bool Changed, ApiFailure? Failure)> RenameAsync(Guid userId, string canonicalUsername, CancellationToken ct);

    /// <summary>Sets the shared profile's full name in the caller's write context. Returns whether it changed.</summary>
    Task<bool> SetFullNameAsync(Guid userId, string? fullName, CancellationToken ct);

    /// <summary>
    /// Creates a pre-approval identity for a self-registration (D-A103) inside the caller's
    /// transaction: an INACTIVE user with the Identity-managed password hash and the permanent
    /// username reservation, but no role, no profile and no session. Sign-in refuses it (inactive,
    /// no role) and no operational query sees it. The password is checked by <c>PasswordPolicy</c>.
    /// Validation failures are returned, not thrown.
    /// </summary>
    Task<(ProvisionedIdentity? Identity, ApiFailure? Failure)> CreatePendingAsync(
        string canonicalUsername, string password, CancellationToken ct);

    /// <summary>
    /// Locks the account row for the rest of the caller's transaction, in the order sign-in and every
    /// session writer use. Throws if the account does not exist.
    /// </summary>
    Task LockAsync(Guid userId, CancellationToken ct);

    /// <summary>
    /// Activates a pre-approval identity inside the caller's transaction (approval of D-A103):
    /// marks it active, grants exactly <paramref name="role"/>, creates the shared profile with
    /// <paramref name="fullName"/> and rotates the security stamp. The caller must hold the request
    /// row lock. Throws if the identity is missing, already active or already holds a role, so a
    /// second activation can never create a second role or profile.
    /// </summary>
    Task<DateTimeOffset> ActivatePendingAsync(Guid userId, string role, string fullName, CancellationToken ct);
}
