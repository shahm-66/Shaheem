namespace Shahm.Modules.Tracking.Contracts;

/// <summary>Captain availability for other modules' read models. Read-only.</summary>
public interface ICaptainAvailabilityReader
{
    /// <summary>Returns the availability of <paramref name="captainUserIds"/> in one query; a user without an availability row is absent.</summary>
    Task<IReadOnlyDictionary<Guid, bool>> ReadAsync(IReadOnlyCollection<Guid> captainUserIds, CancellationToken ct);
}
