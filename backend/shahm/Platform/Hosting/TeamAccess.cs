using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Options;
using Shahm.Modules.Identity.Security;
using Shahm.Platform.Problems;

namespace Shahm.Platform.Hosting;

/// <summary>
/// Team access gate (section <c>TeamAccess</c>) for the shared Staging environment. Each developer has a
/// separate random token, delivered privately; the server stores only its SHA-256 digest. Every request
/// except the two health endpoints must carry a valid token in <see cref="HeaderName"/>, in addition to
/// (never instead of) the usual session and role checks. Required everywhere except a local development run
/// (<see cref="LocalDevelopment"/>) and Production (whose public access model is an open owner decision): the environment
/// name <c>Development</c> or <c>Testing</c> alone never makes it optional (owner decision 2026-12-15, D-A128).
/// </summary>
public sealed class TeamAccessOptions
{
    public const string Section = "TeamAccess";

    /// <summary>Turns the gate on where it is otherwise optional (local development runs, Production, tests).</summary>
    public bool Enabled { get; set; }

    /// <summary>Request header carrying the caller's team token.</summary>
    public string HeaderName { get; set; } = "X-Shahm-Team-Access";

    /// <summary>
    /// Accepted tokens. Rotation: add the new entry, deliver the token, then remove the old entry.
    /// Several entries may share a member name during rotation.
    /// </summary>
    public List<TeamAccessMember> Members { get; set; } = [];

    /// <summary>
    /// True when the gate applies: when enabled, and always unless this is a local development run or Production.
    /// A Release build, or a run without the explicit local opt-in, in <c>Development</c> or <c>Testing</c> needs it.
    /// </summary>
    public bool IsActive(IServiceProvider services) =>
        Enabled || !(LocalDevelopment.IsActive(services) || services.GetRequiredService<IHostEnvironment>().IsProduction());
}

/// <summary>One accepted token: who holds it (for operators; never a secret) and its digest.</summary>
public sealed class TeamAccessMember
{
    public string Name { get; set; } = "";

    /// <summary>Lowercase hex SHA-256 of the UTF-8 token (64 characters). The token itself is never stored.</summary>
    public string TokenSha256 { get; set; } = "";
}

/// <summary>Fails startup when the gate must apply but is not usable.</summary>
public sealed class TeamAccessOptionsValidator(IServiceProvider services) : IValidateOptions<TeamAccessOptions>
{
    public ValidateOptionsResult Validate(string? name, TeamAccessOptions o)
    {
        if (!o.IsActive(services)) return ValidateOptionsResult.Success;
        var environment = services.GetRequiredService<IHostEnvironment>();
        var errors = new List<string>();
        if (string.IsNullOrWhiteSpace(o.HeaderName)) errors.Add("TeamAccess:HeaderName is required.");
        if (o.Members.Count == 0)
            errors.Add($"TeamAccess:Members must list at least one token digest (required in '{environment.EnvironmentName}' unless this is a local development run).");
        for (var i = 0; i < o.Members.Count; i++)
        {
            if (string.IsNullOrWhiteSpace(o.Members[i].Name)) errors.Add($"TeamAccess:Members:{i}:Name is required.");
            if (TeamAccessGate.DecodeDigest(o.Members[i].TokenSha256) is null)
                errors.Add($"TeamAccess:Members:{i}:TokenSha256 must be 64 hexadecimal characters (SHA-256 of the token).");
        }
        return errors.Count == 0 ? ValidateOptionsResult.Success : ValidateOptionsResult.Fail(errors);
    }
}

/// <summary>Constant-time check of a presented token against every configured digest.</summary>
public sealed class TeamAccessGate(IOptions<TeamAccessOptions> options)
{
    private readonly byte[][] _digests = options.Value.Members
        .Select(m => DecodeDigest(m.TokenSha256)).OfType<byte[]>().ToArray();

    /// <summary>
    /// True when <paramref name="token"/> matches a configured digest. Every digest is compared (no early
    /// exit) with <see cref="CryptographicOperations.FixedTimeEquals"/>, so timing does not reveal which
    /// entry matched or how much of a guess was right.
    /// </summary>
    public bool Accepts(string? token)
    {
        if (string.IsNullOrEmpty(token) || token.Length > 512) return false;
        var presented = SHA256.HashData(Encoding.UTF8.GetBytes(token));
        var match = false;
        foreach (var digest in _digests) match |= CryptographicOperations.FixedTimeEquals(presented, digest);
        return match;
    }

    internal static byte[]? DecodeDigest(string? hex)
    {
        if (hex is not { Length: 64 }) return null;
        try { return Convert.FromHexString(hex); }
        catch (FormatException) { return null; }
    }
}

/// <summary>
/// Rejects requests without a valid team token with <c>403 team_access_denied</c> before routing, so no
/// API route (login and refresh included) or the OpenAPI document is reachable. The health endpoints stay
/// open for the platform's health checks. The token header is removed after the check.
/// </summary>
public sealed class TeamAccessMiddleware(RequestDelegate next, TeamAccessGate gate, IOptions<TeamAccessOptions> options)
{
    private static readonly PathString HealthLive = "/health/live";
    private static readonly PathString HealthReady = "/health/ready";

    public async Task InvokeAsync(HttpContext http)
    {
        var path = http.Request.Path;
        if (path.Equals(HealthLive, StringComparison.OrdinalIgnoreCase) || path.Equals(HealthReady, StringComparison.OrdinalIgnoreCase))
        {
            await next(http);
            return;
        }

        var header = options.Value.HeaderName;
        var values = http.Request.Headers[header];
        var accepted = values.Count == 1 && gate.Accepts(values[0]);
        http.Request.Headers.Remove(header);
        if (!accepted)
        {
            await ApiProblems.WriteAsync(http, ApiProblems.TeamAccessDenied);
            return;
        }
        await next(http);
    }
}
