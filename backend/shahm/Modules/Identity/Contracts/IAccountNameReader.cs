namespace Shahm.Modules.Identity.Contracts;

/// <summary>The safe display fields of an account.</summary>
public sealed record AccountNames(string Username, string? FullName);

/// <summary>Lets other modules label an actor without reading Identity tables.</summary>
public interface IAccountNameReader
{
    /// <summary>Names by user id; an unknown id is absent.</summary>
    Task<IReadOnlyDictionary<Guid, AccountNames>> ReadAsync(IReadOnlyCollection<Guid> userIds, CancellationToken ct);
}
