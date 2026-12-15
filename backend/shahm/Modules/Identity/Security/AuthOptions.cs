using Microsoft.Extensions.Options;

namespace Shahm.Modules.Identity.Security;

/// <summary>
/// Authentication configuration (section <c>Auth</c>). Session, password and username-reservation
/// values are POLICY and must always be configured explicitly (no silent defaults):
/// <list type="bullet">
/// <item><c>local-test</c>: technical proposals (D-P44, D-P53, D-P45); a local development run only (Debug build,
/// Development/Testing and <c>LocalDevelopment:Enabled</c>, D-A128).</item>
/// <item><c>staging</c>: the shared Staging environment only; needs the owner's written authorization of
/// the Staging values (<see cref="PolicyApprovals.StagingScopeAuthorization"/>). It is scoped to Staging
/// and never stands in for, or records, a product-wide decision.</item>
/// <item>Any other profile: must name the owner decisions that approved its values.</item>
/// </list>
/// Without that, the application (and the bootstrap command) refuses to start.
/// </summary>
public sealed class AuthOptions
{
    public const string Section = "Auth";
    public const string LocalTestProfile = "local-test";
    public const string StagingProfile = "staging";
    public const string StagingEnvironment = "Staging";

    /// <summary><c>local-test</c>, or a name for an owner-approved policy set.</summary>
    public string PolicyProfile { get; set; } = "";

    public JwtOptions Jwt { get; set; } = new();
    public SessionPolicyOptions Session { get; set; } = new();
    public PasswordPolicyOptions Password { get; set; } = new();
    public LockoutPolicyOptions Lockout { get; set; } = new();
    public AuthRateLimitOptions RateLimits { get; set; } = new();
    public BrowserOptions Browser { get; set; } = new();
    public PolicyApprovals Approvals { get; set; } = new();

    /// <summary>
    /// Base64 key (≥ 32 bytes) for HMAC fingerprints of secret-bearing Admin commands. Must differ
    /// from the JWT signing key and never be persisted in the database.
    /// </summary>
    public string IdempotencyFingerprintKey { get; set; } = "";

    public bool IsLocalTestProfile => string.Equals(PolicyProfile, LocalTestProfile, StringComparison.Ordinal);
    public bool IsStagingProfile => string.Equals(PolicyProfile, StagingProfile, StringComparison.Ordinal);

    /// <summary>
    /// Admin account creation needs a username reservation design (D-P45): the local proposal, a
    /// Staging-scoped authorization under the <c>staging</c> profile, or the product decision.
    /// </summary>
    public bool AccountProvisioningEnabled =>
        IsLocalTestProfile
        || (IsStagingProfile ? !string.IsNullOrWhiteSpace(Approvals.StagingProvisioningAuthorization)
                             : !string.IsNullOrWhiteSpace(Approvals.UsernameReservationDecision));

    /// <summary>
    /// Merchant account creation uses the same gate, except under the <c>staging</c> profile: the
    /// Staging provisioning authorization covers synthetic Captain accounts only, so it never enables
    /// Merchant creation. Widening it to Merchants needs its own owner authorization (not configured).
    /// </summary>
    public bool MerchantProvisioningEnabled => AccountProvisioningEnabled && !IsStagingProfile;

    /// <summary>
    /// Captain self-registration and its Admin review (D-A103). It writes permanent username
    /// reservations, so it needs the local proposal or the product reservation decision (D-P45). It is
    /// not mapped under the <c>staging</c> profile: the public-app flow needs its own approved hosted
    /// rollout, and the Staging provisioning authorization covers Admin-created synthetic Captains only.
    /// </summary>
    public bool CaptainRegistrationEnabled =>
        IsLocalTestProfile || (!IsStagingProfile && !string.IsNullOrWhiteSpace(Approvals.UsernameReservationDecision));

    /// <summary>
    /// Direct Admin creation of an active Captain (<c>POST /api/v1/admin/captains</c>). Superseded as the
    /// normal workflow by self-registration (D-A103) and kept only as a confined operator/test path:
    /// the <c>local-test</c> profile (integration fixtures, local operators) and Staging with its separate
    /// provisioning authorization (synthetic team accounts). A product profile no longer maps it.
    /// </summary>
    public bool DirectCaptainProvisioningEnabled =>
        IsLocalTestProfile || (IsStagingProfile && !string.IsNullOrWhiteSpace(Approvals.StagingProvisioningAuthorization));
}

public sealed class JwtOptions
{
    public string Issuer { get; set; } = "";
    public string Audience { get; set; } = "";

    /// <summary>Base64 HMAC-SHA256 key, at least 32 bytes. Supplied by user secrets or the deployment secret store.</summary>
    public string SigningKey { get; set; } = "";

    /// <summary>Approved access-token lifetime is 15 minutes (D-A53/D-A97).</summary>
    public int AccessTokenMinutes { get; set; } = 15;

    public int ClockSkewSeconds { get; set; } = 30;
}

public sealed class SessionPolicyOptions
{
    /// <summary>Only <c>fixed</c> is implemented: the session ends at login + lifetime. Must be configured.</summary>
    public string Mode { get; set; } = "";

    /// <summary>Fixed session length in days. Must be configured (no default).</summary>
    public int LifetimeDays { get; set; }
}

/// <summary>
/// Length bounds of the one password policy (D-P53). Every profile states them explicitly and they must
/// equal the owner's values, so no environment or flow can drift from the rules the clients show.
/// </summary>
public sealed class PasswordPolicyOptions
{
    public const int RequiredMinCodePoints = 8;
    public const int RequiredMaxCodePoints = 128;

    /// <summary>Minimum Unicode code points of a new password. Must be configured as 8.</summary>
    public int MinCodePoints { get; set; }

    /// <summary>Maximum Unicode code points. Must be configured as 128.</summary>
    public int MaxCodePoints { get; set; }
}

public sealed class LockoutPolicyOptions
{
    public int MaxFailedAttempts { get; set; } = 10;
    public int LockoutMinutes { get; set; } = 15;
}

public sealed class AuthRateLimitOptions
{
    /// <summary>Login attempts per client network address per window.</summary>
    public int LoginPerIpPermits { get; set; } = 30;

    /// <summary>Login attempts per normalized username per window, whether or not the account exists.</summary>
    public int LoginPerUsernamePermits { get; set; } = 10;

    public int RefreshPerIpPermits { get; set; } = 60;

    /// <summary>Captain registration submissions per client network address per window (D-A103).</summary>
    public int RegistrationPerIpPermits { get; set; } = 10;

    /// <summary>Registration status reads per client network address per window (separate from login).</summary>
    public int RegistrationStatusPerIpPermits { get; set; } = 60;

    /// <summary>Concurrent password hashes allowed for anonymous registration submissions.</summary>
    public int RegistrationHashConcurrency { get; set; } = 4;

    public int WindowSeconds { get; set; } = 60;
}

public sealed class BrowserOptions
{
    /// <summary>Exact origins of the Admin and Merchant portals (CORS and Origin checks).</summary>
    public string[] AllowedOrigins { get; set; } = [];

    /// <summary>Host-only cookie; the <c>__Host-</c> prefix forces Secure, Path=/ and no Domain.</summary>
    public string RefreshCookieName { get; set; } = "__Host-shahm_refresh";

    /// <summary><c>Strict</c> (default) or <c>Lax</c>, chosen for the approved deployment topology.</summary>
    public string SameSite { get; set; } = "Strict";

    /// <summary>Header browsers must send with cookie-backed calls (forces a CORS preflight).</summary>
    public string CsrfHeaderName { get; set; } = "X-Shahm-Csrf";
}

/// <summary>Owner references that make a non-local policy set legitimate.</summary>
public sealed class PolicyApprovals
{
    /// <summary>Product-wide decision references (D-P44 session, D-P53 password, D-P45 reservation).</summary>
    public string SessionPolicyDecision { get; set; } = "";
    public string PasswordPolicyDecision { get; set; } = "";
    public string UsernameReservationDecision { get; set; } = "";

    /// <summary>
    /// <c>staging</c> profile only: reference to the owner's written authorization of the exact Staging
    /// session and password values, scoped to the shared Staging environment. Not a product decision.
    /// </summary>
    public string StagingScopeAuthorization { get; set; } = "";

    /// <summary>
    /// <c>staging</c> profile only: reference to the owner's authorization to provision accounts (with
    /// username reservations) in Staging. Without it, account creation stays unmapped there.
    /// </summary>
    public string StagingProvisioningAuthorization { get; set; } = "";
}

/// <summary>Fails startup when the authentication configuration is unsafe or unapproved.</summary>
public sealed class AuthOptionsValidator(IHostEnvironment environment, IServiceProvider services) : IValidateOptions<AuthOptions>
{
    public ValidateOptionsResult Validate(string? name, AuthOptions o)
    {
        var errors = new List<string>(PolicyErrors(o, environment, Shahm.Platform.Hosting.LocalDevelopment.IsActive(services)));

        if (string.IsNullOrWhiteSpace(o.Jwt.Issuer)) errors.Add("Auth:Jwt:Issuer is required.");
        if (string.IsNullOrWhiteSpace(o.Jwt.Audience)) errors.Add("Auth:Jwt:Audience is required.");
        var signingKey = DecodeKey(o.Jwt.SigningKey);
        if (signingKey is null || signingKey.Length < 32)
            errors.Add("Auth:Jwt:SigningKey must be a base64 value of at least 32 bytes (use user secrets or the deployment secret store).");
        if (o.Jwt.AccessTokenMinutes is < 1 or > 15) errors.Add("Auth:Jwt:AccessTokenMinutes must be 1–15 (approved: 15).");
        if (o.Jwt.ClockSkewSeconds is < 0 or > 120) errors.Add("Auth:Jwt:ClockSkewSeconds must be 0–120.");

        var fingerprintKey = DecodeKey(o.IdempotencyFingerprintKey);
        if (fingerprintKey is null || fingerprintKey.Length < 32)
            errors.Add("Auth:IdempotencyFingerprintKey must be a base64 value of at least 32 bytes.");
        else if (signingKey is not null && fingerprintKey.AsSpan().SequenceEqual(signingKey))
            errors.Add("Auth:IdempotencyFingerprintKey must differ from the JWT signing key.");

        if (o.Lockout.MaxFailedAttempts < 1) errors.Add("Auth:Lockout:MaxFailedAttempts must be positive.");
        if (o.Lockout.LockoutMinutes < 1) errors.Add("Auth:Lockout:LockoutMinutes must be positive.");

        if (o.RateLimits.LoginPerIpPermits < 1 || o.RateLimits.LoginPerUsernamePermits < 1 ||
            o.RateLimits.RefreshPerIpPermits < 1 || o.RateLimits.WindowSeconds < 1 ||
            o.RateLimits.RegistrationPerIpPermits < 1 || o.RateLimits.RegistrationStatusPerIpPermits < 1 ||
            o.RateLimits.RegistrationHashConcurrency < 1)
            errors.Add("Auth:RateLimits values must be positive.");

        foreach (var origin in o.Browser.AllowedOrigins)
            if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri) || uri.PathAndQuery != "/" || origin.EndsWith('/'))
                errors.Add($"Auth:Browser:AllowedOrigins entry '{origin}' must be an exact origin such as https://admin.example.");
        if (!o.Browser.RefreshCookieName.StartsWith("__Host-", StringComparison.Ordinal))
            errors.Add("Auth:Browser:RefreshCookieName must use the __Host- prefix.");
        if (o.Browser.SameSite is not ("Strict" or "Lax"))
            errors.Add("Auth:Browser:SameSite must be Strict or Lax.");
        if (string.IsNullOrWhiteSpace(o.Browser.CsrfHeaderName)) errors.Add("Auth:Browser:CsrfHeaderName is required.");

        return errors.Count == 0 ? ValidateOptionsResult.Success : ValidateOptionsResult.Fail(errors);
    }

    /// <summary>
    /// Whether the session and password policy may run in this environment, and whether its values
    /// are explicit and in range. Shared by the API's startup validation and the bootstrap command.
    /// </summary>
    public static IReadOnlyList<string> PolicyErrors(AuthOptions o, IHostEnvironment environment, bool localDevelopment)
    {
        var errors = new List<string>();
        if (string.IsNullOrWhiteSpace(o.PolicyProfile))
            errors.Add("Auth:PolicyProfile is required.");
        else if (o.IsLocalTestProfile)
        {
            if (!localDevelopment)
                errors.Add("The local-test auth policy profile is allowed only in a local development run (Debug build, Development or Testing, LocalDevelopment:Enabled=true, loopback-only listeners).");
        }
        else if (o.IsStagingProfile)
        {
            if (!environment.IsEnvironment(AuthOptions.StagingEnvironment))
                errors.Add("The staging auth policy profile is allowed only in the Staging environment.");
            if (string.IsNullOrWhiteSpace(o.Approvals.StagingScopeAuthorization))
                errors.Add("The staging profile needs Auth:Approvals:StagingScopeAuthorization: a reference to the owner's authorization of the Staging session and password values.");
        }
        else if (string.IsNullOrWhiteSpace(o.Approvals.SessionPolicyDecision) ||
                 string.IsNullOrWhiteSpace(o.Approvals.PasswordPolicyDecision))
            errors.Add("A non-local auth profile must reference the owner-approved session (D-P44) and password (D-P53) decisions.");

        if (!string.Equals(o.Session.Mode, "fixed", StringComparison.Ordinal))
            errors.Add("Auth:Session:Mode must be configured as 'fixed' (sliding sessions are not implemented; D-P44 open).");
        if (o.Session.LifetimeDays is < 1 or > 90) errors.Add("Auth:Session:LifetimeDays must be configured, 1–90.");

        if (o.Password.MinCodePoints != PasswordPolicyOptions.RequiredMinCodePoints)
            errors.Add($"Auth:Password:MinCodePoints must be configured as {PasswordPolicyOptions.RequiredMinCodePoints} (D-P53).");
        if (o.Password.MaxCodePoints != PasswordPolicyOptions.RequiredMaxCodePoints)
            errors.Add($"Auth:Password:MaxCodePoints must be configured as {PasswordPolicyOptions.RequiredMaxCodePoints} (D-P53).");
        return errors;
    }

    internal static byte[]? DecodeKey(string value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        try { return Convert.FromBase64String(value); }
        catch (FormatException) { return null; }
    }
}
