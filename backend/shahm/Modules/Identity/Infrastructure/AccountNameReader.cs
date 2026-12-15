using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Identity.Infrastructure;

/// <inheritdoc />
internal sealed class AccountNameReader(ShahmDbContext db) : IAccountNameReader
{
    /// <inheritdoc />
    public async Task<IReadOnlyDictionary<Guid, AccountNames>> ReadAsync(IReadOnlyCollection<Guid> userIds, CancellationToken ct)
    {
        if (userIds.Count == 0) return new Dictionary<Guid, AccountNames>();
        return await db.Users.AsNoTracking().Where(u => userIds.Contains(u.Id))
            .Select(u => new { u.Id, u.UserName, FullName = db.Set<UserProfile>().Where(p => p.UserId == u.Id).Select(p => p.FullName).FirstOrDefault() })
            .ToDictionaryAsync(u => u.Id, u => new AccountNames(u.UserName!, u.FullName), ct);
    }
}
