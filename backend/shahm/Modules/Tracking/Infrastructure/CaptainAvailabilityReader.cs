using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Tracking.Contracts;
using Shahm.Modules.Tracking.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Tracking.Infrastructure;

/// <inheritdoc />
internal sealed class CaptainAvailabilityReader(ShahmDbContext db) : ICaptainAvailabilityReader
{
    /// <inheritdoc />
    public async Task<IReadOnlyDictionary<Guid, bool>> ReadAsync(IReadOnlyCollection<Guid> captainUserIds, CancellationToken ct)
    {
        if (captainUserIds.Count == 0) return new Dictionary<Guid, bool>();
        return await db.Set<CaptainAvailability>().AsNoTracking().Where(a => captainUserIds.Contains(a.CaptainUserId))
            .Select(a => new { a.CaptainUserId, a.IsAvailable })
            .ToDictionaryAsync(a => a.CaptainUserId, a => a.IsAvailable, ct);
    }
}
