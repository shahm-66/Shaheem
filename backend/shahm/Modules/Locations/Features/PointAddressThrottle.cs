using System.Threading.RateLimiting;
using Microsoft.Extensions.Options;

namespace Shahm.Modules.Locations.Features;

/// <summary>
/// Limits address lookups per signed-in Admin, so one account cannot spend the provider quota. It runs in the
/// handler, after authentication, because the framework rate limiter runs before the user is known. Single
/// instance, in memory, like <c>LoginThrottle</c>.
/// </summary>
public sealed class PointAddressThrottle(IOptions<MapsOptions> options) : IDisposable
{
    private readonly PartitionedRateLimiter<Guid> _limiter = PartitionedRateLimiter.Create<Guid, Guid>(actor =>
        RateLimitPartition.GetFixedWindowLimiter(actor, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = options.Value.AddressLookupPermitsPerActor,
            Window = TimeSpan.FromSeconds(options.Value.AddressLookupWindowSeconds),
            QueueLimit = 0,
            AutoReplenishment = true,
        }));

    /// <summary>Takes one permit of <paramref name="actor"/>, or reports how long to wait.</summary>
    public bool TryAcquire(Guid actor, out TimeSpan? retryAfter)
    {
        using var lease = _limiter.AttemptAcquire(actor);
        retryAfter = lease.TryGetMetadata(MetadataName.RetryAfter, out var value) ? value : null;
        return lease.IsAcquired;
    }

    /// <inheritdoc />
    public void Dispose() => _limiter.Dispose();
}
