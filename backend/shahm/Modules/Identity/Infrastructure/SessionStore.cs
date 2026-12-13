using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Identity.Infrastructure;

/// <summary>Row state read while holding the user lock.</summary>
public sealed record LockedUser(bool IsActive, string? SecurityStamp);

/// <summary>
/// Session persistence with ONE lock order for every writer: <c>auth.users</c> row, then
/// <c>auth.user_sessions</c>, then <c>auth.refresh_tokens</c>. Sign-in, refresh, logout, password
/// reset and suspension all take the user row lock first, so they serialize per account. None of
/// these operations touches orders (D-A97: logout or device switch never cancels an active order).
/// All methods must run inside the caller's transaction.
/// </summary>
public sealed class SessionStore(ShahmDbContext db, TimeProvider clock)
{
    /// <summary>Locks the account row (<c>FOR UPDATE</c>) and returns its current state, or null if missing.</summary>
    public async Task<LockedUser?> LockUserAsync(Guid userId, CancellationToken ct)
    {
        var rows = await db.Database.SqlQuery<LockedUserRow>(
            $"SELECT is_active, security_stamp FROM auth.users WHERE id = {userId} FOR UPDATE")
            .ToListAsync(ct);
        return rows.Count == 0 ? null : new LockedUser(rows[0].IsActive, rows[0].SecurityStamp);
    }

    /// <summary>
    /// Locks the account row with <c>FOR NO KEY UPDATE</c> and returns <c>is_active</c>, or null if missing.
    /// For commands on the Captain's own work (availability, offer, acceptance): it conflicts with the
    /// <c>FOR UPDATE</c> of <see cref="LockUserAsync"/> (suspension, password reset) and with itself, so
    /// those serialize per account, but not with the key-share locks that foreign-key checks take on
    /// the same row (for example the caller's own idempotency record), which would otherwise deadlock
    /// concurrent commands of one Captain.
    /// </summary>
    public async Task<bool?> LockUserForWorkAsync(Guid userId, CancellationToken ct)
    {
        var rows = await db.Database.SqlQuery<bool>($"SELECT is_active AS \"Value\" FROM auth.users WHERE id = {userId} FOR NO KEY UPDATE").ToListAsync(ct);
        return rows.Count == 0 ? null : rows[0];
    }

    /// <summary>Locks a session row after its user row.</summary>
    public async Task<UserSession?> LockSessionAsync(Guid sessionId, CancellationToken ct) =>
        await db.Set<UserSession>().FromSql($"SELECT * FROM auth.user_sessions WHERE id = {sessionId} FOR UPDATE").SingleOrDefaultAsync(ct);

    /// <summary>Locks a refresh token row after its session row.</summary>
    public async Task<RefreshToken?> LockTokenAsync(Guid tokenId, CancellationToken ct) =>
        await db.Set<RefreshToken>().FromSql($"SELECT * FROM auth.refresh_tokens WHERE id = {tokenId} FOR UPDATE").SingleOrDefaultAsync(ct);

    /// <summary>Creates a session with a fixed end and its first refresh token.</summary>
    public (UserSession Session, string RefreshValue) CreateSession(Guid userId, string clientType, TimeSpan lifetime)
    {
        var now = clock.GetUtcNow();
        var session = new UserSession { Id = Guid.NewGuid(), UserId = userId, ClientType = clientType, CreatedAt = now, ExpiresAt = now + lifetime };
        db.Set<UserSession>().Add(session);
        var (value, hash) = RefreshTokenFactory.Create();
        db.Set<RefreshToken>().Add(new RefreshToken { Id = Guid.NewGuid(), SessionId = session.Id, TokenHash = hash, CreatedAt = now, ExpiresAt = session.ExpiresAt });
        return (session, value);
    }

    /// <summary>Consumes <paramref name="current"/> and issues its replacement; the session end does not move.</summary>
    public string Rotate(UserSession session, RefreshToken current)
    {
        var now = clock.GetUtcNow();
        var (value, hash) = RefreshTokenFactory.Create();
        var next = new RefreshToken { Id = Guid.NewGuid(), SessionId = session.Id, TokenHash = hash, CreatedAt = now, ExpiresAt = session.ExpiresAt };
        db.Set<RefreshToken>().Add(next);
        current.UsedAt = now;
        current.ReplacedByTokenId = next.Id;
        return value;
    }

    /// <summary>Revokes every unrevoked session of the user (and their tokens). Returns the session count.</summary>
    public Task<int> RevokeAllAsync(Guid userId, string reason, CancellationToken ct) =>
        RevokeWhereAsync(db.Set<UserSession>().Where(s => s.UserId == userId), reason, ct);

    /// <summary>Revokes unrevoked Captain device sessions, including expired-but-unrevoked rows (R4 E10).</summary>
    public Task<int> RevokeCaptainDeviceSessionsAsync(Guid userId, CancellationToken ct) =>
        RevokeWhereAsync(db.Set<UserSession>().Where(s => s.UserId == userId && s.ClientType == ClientTypes.CaptainMobile),
            RevocationReasons.ReplacedBySignIn, ct);

    public Task<int> RevokeSessionAsync(Guid sessionId, string reason, CancellationToken ct) =>
        RevokeWhereAsync(db.Set<UserSession>().Where(s => s.Id == sessionId), reason, ct);

    private async Task<int> RevokeWhereAsync(IQueryable<UserSession> sessions, string reason, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var open = sessions.Where(s => s.RevokedAt == null);
        var ids = await open.Select(s => s.Id).ToListAsync(ct);
        if (ids.Count == 0) return 0;
        await db.Set<UserSession>().Where(s => ids.Contains(s.Id))
            .ExecuteUpdateAsync(u => u.SetProperty(s => s.RevokedAt, now).SetProperty(s => s.RevocationReason, reason), ct);
        await db.Set<RefreshToken>().Where(t => ids.Contains(t.SessionId) && t.RevokedAt == null)
            .ExecuteUpdateAsync(u => u.SetProperty(t => t.RevokedAt, now), ct);
        return ids.Count;
    }

    private sealed record LockedUserRow(bool IsActive, string? SecurityStamp);
}
