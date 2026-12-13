namespace Shahm.Modules.Locations.Contracts;

/// <summary>How one address lookup ended. "No address" is a successful answer, never a failure.</summary>
public enum PointAddressOutcome
{
    /// <summary>The provider answered; the address is null when it knows none for this point.</summary>
    Answered,
    /// <summary>No key is configured, or the provider refused the key, the project or the request.</summary>
    Unavailable,
    /// <summary>The provider's quota or rate limit is used up.</summary>
    QuotaExhausted,
    /// <summary>Timeout, network failure, provider error or an unreadable answer. A later try may work.</summary>
    Failed,
}

/// <summary>The result of one lookup. It carries no provider payload, message or credential.</summary>
public sealed record PointAddressResult(PointAddressOutcome Outcome, string? FormattedAddress = null, TimeSpan? RetryAfter = null);

/// <summary>Turns a valid point into a readable Arabic address. The implementation keeps every provider detail.</summary>
public interface IPointAddressProvider
{
    /// <summary>Looks up one point that the caller has already validated. Throws only when <paramref name="ct"/> is cancelled.</summary>
    Task<PointAddressResult> LookupAsync(double latitude, double longitude, CancellationToken ct);
}
