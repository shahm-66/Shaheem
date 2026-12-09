using Microsoft.AspNetCore.Identity;

namespace Shahm.Modules.Identity.Domain;

/// <summary>
/// The single SHAHM account record shared by Admin, Merchant and Captain (D-A97), stored in
/// <c>auth.users</c>. Email and phone columns of the framework base type are not mapped:
/// SHAHM signs in by username only.
/// </summary>
public sealed class ShahmUser : IdentityUser<Guid>
{
    /// <summary>Account activity; independent of Captain availability (D-A87).</summary>
    public bool IsActive { get; set; } = true;

    public DateTimeOffset CreatedAt { get; set; }

    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>The Admin who created the account; null only for the bootstrapped first Admin.</summary>
    public Guid? CreatedByUserId { get; set; }

    /// <summary>
    /// Stable, server-generated display number (owner decision 2026-12-06, Slice B §3), issued by
    /// <c>auth.user_number_seq</c> and unique. Shown only to the user in their own account view
    /// (formatted by <c>OrderReferences.FormatUser</c>). Never a key and never used for authorization.
    /// </summary>
    public long UserNumber { get; set; }
}

/// <summary>Application role (<c>auth.roles</c>). Values are listed in <see cref="ShahmRoles"/>.</summary>
public sealed class ShahmRole : IdentityRole<Guid>
{
}

/// <summary>The three application roles. A user holds exactly one of them.</summary>
public static class ShahmRoles
{
    public const string Admin = "Admin";
    public const string Merchant = "Merchant";
    public const string Captain = "Captain";

    public static readonly IReadOnlyList<string> All = [Admin, Merchant, Captain];

    /// <summary>Stable role ids so the seed data is identical in every database.</summary>
    public static readonly IReadOnlyDictionary<string, Guid> SeedIds = new Dictionary<string, Guid>
    {
        [Admin] = Guid.Parse("6f1d4a52-0d0e-4c64-9d0b-2f3e7f0a0001"),
        [Merchant] = Guid.Parse("6f1d4a52-0d0e-4c64-9d0b-2f3e7f0a0002"),
        [Captain] = Guid.Parse("6f1d4a52-0d0e-4c64-9d0b-2f3e7f0a0003"),
    };
}

/// <summary>
/// Client surface that opened a session. It is an input to validate against the user's role,
/// never a source of permission.
/// </summary>
public static class ClientTypes
{
    public const string AdminWeb = "admin_web";
    public const string MerchantWeb = "merchant_web";
    public const string CaptainMobile = "captain_mobile";

    public static readonly IReadOnlyList<string> All = [AdminWeb, MerchantWeb, CaptainMobile];

    /// <summary>Browser clients keep the refresh credential in an HTTP-only cookie.</summary>
    public static bool IsBrowser(string clientType) => clientType is AdminWeb or MerchantWeb;

    /// <summary>The only client type each role may sign in through.</summary>
    public static string ForRole(string role) => role switch
    {
        ShahmRoles.Admin => AdminWeb,
        ShahmRoles.Merchant => MerchantWeb,
        ShahmRoles.Captain => CaptainMobile,
        _ => throw new ArgumentOutOfRangeException(nameof(role), role, "Unknown role."),
    };
}

/// <summary>A sign-in session (<c>auth.user_sessions</c>). Its id is carried in access tokens.</summary>
public sealed class UserSession
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string ClientType { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>Fixed end of the session; refresh rotation never moves it (D-P44 local proposal).</summary>
    public DateTimeOffset ExpiresAt { get; set; }

    public DateTimeOffset? RevokedAt { get; set; }
    public string? RevocationReason { get; set; }
}

/// <summary>Why a session was revoked. Stored as text; never secret.</summary>
public static class RevocationReasons
{
    public const string Logout = "logout";
    public const string ReplacedBySignIn = "replaced_by_new_sign_in";
    public const string PasswordReset = "password_reset";
    public const string AccountSuspended = "account_suspended";
    public const string RefreshReuse = "refresh_token_reuse";
}

/// <summary>
/// One issued refresh credential (<c>auth.refresh_tokens</c>). Only the SHA-256 digest of the
/// random value is stored. All tokens of a session form one rotation family.
/// </summary>
public sealed class RefreshToken
{
    public Guid Id { get; set; }
    public Guid SessionId { get; set; }
    public string TokenHash { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }

    /// <summary>Set when the token was consumed by a rotation. Presenting it again is reuse.</summary>
    public DateTimeOffset? UsedAt { get; set; }

    public DateTimeOffset? RevokedAt { get; set; }
    public Guid? ReplacedByTokenId { get; set; }
}

/// <summary>
/// Permanent hold on a normalized username (<c>auth.username_reservations</c>). PROPOSED design
/// for D-P45: rows are never deleted or expired, so a name can never be given to another account.
/// </summary>
public sealed class UsernameReservation
{
    public string NormalizedUsername { get; set; } = "";
    public Guid UserId { get; set; }
    public DateTimeOffset ReservedAt { get; set; }
}

/// <summary>Shared personal profile (<c>accounts.user_profiles</c>), owned by Identity.</summary>
public sealed class UserProfile
{
    public Guid UserId { get; set; }
    public string? FullName { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}
