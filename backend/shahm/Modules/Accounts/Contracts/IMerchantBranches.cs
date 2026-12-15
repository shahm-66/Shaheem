using NetTopologySuite.Geometries;

namespace Shahm.Modules.Accounts.Contracts;

/// <summary>A branch's pickup point. X is longitude and Y is latitude (SRID 4326).</summary>
public sealed record MerchantBranchPickup(Guid Id, Point Point, bool IsActive);

/// <summary>What other modules need of a Merchant branch: name, commercial activity and pickup.</summary>
public sealed record MerchantBranch(Guid Id, string StoreName, bool IsActive, MerchantBranchPickup? Pickup);

/// <summary>Merchant branches for other modules. Reads and locks only: Accounts alone changes a branch.</summary>
public interface IMerchantBranches
{
    /// <summary>The branch of a Merchant login, or null.</summary>
    Task<Guid?> FindIdByUserAsync(Guid userId, CancellationToken ct);

    /// <summary>The branch as stored now, or null.</summary>
    Task<MerchantBranch?> FindAsync(Guid merchantId, CancellationToken ct);

    /// <summary>The store names of the existing branches among <paramref name="merchantIds"/>.</summary>
    Task<IReadOnlyDictionary<Guid, string>> NamesAsync(IReadOnlyCollection<Guid> merchantIds, CancellationToken ct);

    /// <summary>Row-locks the branch for the rest of the caller's transaction; false when it does not exist.</summary>
    Task<bool> LockAsync(Guid merchantId, CancellationToken ct);
}
