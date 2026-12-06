using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Options;
using Shahm.Modules.Identity.Security;

namespace Shahm.Modules.Accounts.Features.CaptainRegistration;

/// <summary>
/// The applicant's registration proof (D-A103): a high-entropy, client-generated secret sent only in
/// the <see cref="HeaderName"/> header, scoped to exactly one registration request. The server stores
/// only its SHA-256 digest and compares digests in constant time. The value is never logged, echoed,
/// stored in plaintext or returned in a receipt. It grants nothing but the status read of its request.
/// </summary>
public static class RegistrationProof
{
    public const string HeaderName = "X-Shahm-Registration-Proof";

    /// <summary>At least 32 random bytes as unpadded base64url (43 characters).</summary>
    public const int MinLength = 43;

    public const int MaxLength = 128;

    /// <summary>Reads exactly one well-formed header value; otherwise null.</summary>
    public static string? Read(HttpContext http)
    {
        var values = http.Request.Headers[HeaderName];
        if (values.Count != 1 || values[0] is not { } value) return null;
        if (value.Length is < MinLength or > MaxLength) return null;
        foreach (var ch in value)
            if (!(char.IsAsciiLetterOrDigit(ch) || ch is '-' or '_')) return null;
        return value;
    }

    /// <summary>Lowercase hex SHA-256 of the proof.</summary>
    public static string Digest(string proof) => Convert.ToHexStringLower(SHA256.HashData(Encoding.ASCII.GetBytes(proof)));

    /// <summary>Constant-time comparison of two lowercase hex digests.</summary>
    public static bool Matches(string storedDigest, string proof) =>
        CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(storedDigest), Encoding.ASCII.GetBytes(Digest(proof)));
}

/// <summary>
/// Bounds concurrent password hashing for anonymous registration submissions, so a burst of
/// submissions cannot monopolise the CPU (the per-address rate limit bounds the volume). A caller
/// that cannot enter within <see cref="Wait"/> is told to retry (<c>503 service_unavailable</c>).
/// </summary>
public sealed class RegistrationHashGate(IOptions<AuthOptions> options) : IDisposable
{
    public static readonly TimeSpan Wait = TimeSpan.FromSeconds(2);

    private readonly SemaphoreSlim _slots = new(options.Value.RateLimits.RegistrationHashConcurrency, options.Value.RateLimits.RegistrationHashConcurrency);

    /// <summary>Returns a lease to dispose, or null when no slot freed up in time.</summary>
    public async Task<IDisposable?> TryEnterAsync(CancellationToken ct) =>
        await _slots.WaitAsync(Wait, ct) ? new Lease(_slots) : null;

    public void Dispose() => _slots.Dispose();

    private sealed class Lease(SemaphoreSlim slots) : IDisposable
    {
        private int _released;
        public void Dispose()
        {
            if (Interlocked.Exchange(ref _released, 1) == 0) slots.Release();
        }
    }
}
