using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using NetTopologySuite.Geometries;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Dispatch.Domain;
using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Infrastructure;
using Shahm.Modules.Orders.Domain;
using Shahm.Modules.Tracking.Domain;
using Shahm.Platform.Paging;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Dispatch.Infrastructure;

/// <summary>Computed reasons a Captain cannot take new work (D-A87: computed from state, never stored).</summary>
public static class IneligibilityReasons
{
    /// <summary>The account is suspended.</summary>
    public const string AccountInactive = "account_inactive";
    /// <summary>The Captain is not Available.</summary>
    public const string NotAvailable = "not_available";
    /// <summary>No fix from the Captain's current session.</summary>
    public const string LocationMissing = "location_missing";
    /// <summary>The latest fix was received more than the freshness window ago.</summary>
    public const string LocationStale = "location_stale";
    /// <summary>The latest fix's accuracy radius is above the limit.</summary>
    public const string LocationInaccurate = "location_inaccurate";
    /// <summary>The Captain already holds a live assignment.</summary>
    public const string ActiveAssignment = "active_assignment";
    /// <summary>The wallet balance is at or below −1,000 fils (D-A109).</summary>
    public const string WalletBlocked = "wallet_blocked";
    /// <summary>The Captain has no wallet row.</summary>
    public const string WalletMissing = "wallet_missing";
}

/// <summary>The Captain's latest valid-session fix, as the Admin sees it (D-A57: last fix and time).</summary>
public sealed record CandidateLocation(double Latitude, double Longitude, double AccuracyMeters, DateTimeOffset ReceivedAt);

/// <summary>One Captain's computed eligibility for new work at one server time.</summary>
public sealed record CaptainEligibility(
    Guid CaptainUserId, string Username, string FullName, bool IsActive, bool IsAvailable, long? WalletBalanceFils,
    CandidateLocation? Location, IReadOnlyList<string> Reasons)
{
    /// <summary>True when no reason blocks new work.</summary>
    public bool Eligible => Reasons.Count == 0;
}

/// <summary>
/// A locked eligibility check: the result and the server time it was evaluated at. That time is read
/// after every lock is held, so callers must use it for expiry checks and for the timestamps they write.
/// </summary>
public sealed record LockedEligibility(CaptainEligibility Result, DateTimeOffset CheckedAt);

/// <summary>
/// One ranked Captain as the offer list shows it. The age of the latest fix (whole seconds) and the
/// whole-metre straight-line distance from the pickup are null without a counted fix.
/// </summary>
public sealed record RankedCaptain(Guid CaptainUserId, string Username, string FullName, IReadOnlyList<string> Reasons, int? LocationAgeSeconds, int? DistanceMeters)
{
    /// <summary>True when no reason blocks new work.</summary>
    public bool Eligible => Reasons.Count == 0;
}

/// <summary>One page of ranked Captains; the two counts cover every Captain matching the search, not only the page.</summary>
public sealed record RankedCaptainPage(IReadOnlyList<RankedCaptain> Captains, int Total, int EligibleTotal);

/// <summary>
/// The dispatch eligibility rule of D-A117 (applying D-A57, D-A87, D-A109): active account, Available,
/// a fix from the current session received within the freshness window with accuracy within the limit,
/// no live assignment, and wallet balance above −1,000 fils. Offer creation and acceptance call
/// <see cref="CheckLockedAsync"/> inside their transaction after the order lock; it takes the account
/// row (the suspension lock), then availability, then the wallet, so it serializes with suspension,
/// availability changes and wallet writes. It reads the server clock only once all of those locks are
/// held, so a request that waited on a lock is judged at the time it actually proceeds (location
/// freshness included), never at the time it started waiting. The candidate list uses
/// <see cref="RankAsync"/> without locks.
/// </summary>
public sealed class CaptainDispatchEligibility(
    ShahmDbContext db, SessionStore sessions, ICaptainWorkEligibility wallets, IOptions<DispatchOptions> options, TimeProvider clock)
{
    private sealed record Row(
        Guid CaptainUserId, string Username, string? FullName, bool IsActive, bool IsAvailable, long? Balance,
        Point? Point, double? Accuracy, DateTimeOffset? ReceivedAt, bool SessionValid, bool HasAssignment);

    /// <summary>
    /// One line of the ranking query: the two counts of the whole search, and one Captain of the page. A page
    /// past the end is a single line without a Captain, so the counts never need a second read.
    /// </summary>
    private sealed record RankedRow(
        int Total, int EligibleTotal, Guid? CaptainUserId, string? Username, string? Name, bool? IsActive, bool? IsAvailable, bool? HasFix,
        DateTimeOffset? ReceivedAt, double? Accuracy, bool? HasAssignment, long? Balance, int? DistanceMeters);

    /// <summary>
    /// One page of Captains for an offer from <paramref name="origin"/>, without locks: eligible first, then
    /// the nearest by whole metre (no counted fix last), then the shown name by code point, then id.
    /// <paramref name="search"/> limits the Captains by name, username or phone (null = every Captain).
    /// Ranking, counts, distance and the facts behind each reason come from <b>one SQL statement</b>, so from
    /// one database snapshot judged at one <paramref name="now"/>: a Captain who changes meanwhile can never
    /// be ranked as eligible and shown as blocked, or the reverse. The order may still be outdated a moment
    /// later, which is why sending and accepting an offer check again under locks.
    /// </summary>
    public async Task<RankedCaptainPage> RankAsync(Point origin, DateTimeOffset now, string? search, int page, CancellationToken ct)
    {
        // PostgreSQL stores whole microseconds: the ranking and the reasons must compare with the same instant.
        now = new DateTimeOffset(now.Ticks - now.Ticks % TimeSpan.TicksPerMicrosecond, now.Offset);
        var rows = await RankRowsAsync(origin, now, search, TablePaging.Offset(page), TablePaging.PageSize, ct);
        return new RankedCaptainPage(
            [.. rows.Where(r => r.CaptainUserId is not null).Select(r => new RankedCaptain(
                r.CaptainUserId!.Value, r.Username!, r.Name!,
                ReasonsFor(new Facts(r.IsActive!.Value, r.IsAvailable!.Value, r.HasFix!.Value ? r.ReceivedAt : null, r.Accuracy, r.HasAssignment!.Value, r.Balance), now),
                r.HasFix.Value ? (int)Math.Max(0, (now - r.ReceivedAt!.Value).TotalSeconds) : null, r.DistanceMeters))],
            rows[0].Total, rows[0].EligibleTotal);
    }

    /// <summary>
    /// The ranking query. Its <c>eligible</c> expression is the rule of <see cref="ReasonsFor"/> in SQL; the two
    /// must change together (<c>ApiEfficiencyTests</c> compares them on every reason). Written by hand
    /// because the EF translation repeats the session and assignment checks for each use, which measured
    /// slower than reading every Captain; <c>MATERIALIZED</c> keeps planning short for the same reason. The
    /// distance is the great circle on a 6,371 km sphere, display and ranking only (D-A117). At most one live
    /// assignment per Captain exists (a partial unique index), so the joins never multiply a Captain.
    /// </summary>
    private Task<List<RankedRow>> RankRowsAsync(Point origin, DateTimeOffset now, string? search, int offset, int limit, CancellationToken ct)
    {
        var o = options.Value;
        var freshSince = now.AddSeconds(-o.LocationFreshSeconds);
        var pattern = search is null ? null : TablePaging.Contains(search);
        var digits = search is null ? "" : PhoneNumbers.SearchDigits(search);
        double lat = origin.Y, lng = origin.X;
        return db.Database.SqlQuery<RankedRow>($"""
            WITH facts AS MATERIALIZED (
              SELECT c.user_id, u.username, u.is_active, COALESCE(a.is_available, FALSE) AS is_available, s.id IS NOT NULL AS has_fix,
                     l.received_at, l.accuracy_m, x.id IS NOT NULL AS has_assignment, w.balance_fils,
                     CASE WHEN p.full_name IS NULL OR p.full_name ~ '^\s*$' THEN u.username ELSE p.full_name END AS name,
                     CASE WHEN s.id IS NOT NULL THEN l.point::geometry END AS fix,
                     COALESCE(u.is_active AND a.is_available AND s.id IS NOT NULL AND l.received_at >= {freshSince}
                       AND l.accuracy_m <= {o.MaxLocationAccuracyMeters} AND x.id IS NULL AND w.balance_fils > {CaptainWalletRules.WorkThresholdFils}, FALSE) AS eligible
              FROM accounts.captains c
              JOIN auth.users u ON u.id = c.user_id
              LEFT JOIN accounts.user_profiles p ON p.user_id = c.user_id
              LEFT JOIN tracking.captain_availability a ON a.captain_user_id = c.user_id
              LEFT JOIN finance.wallets w ON w.captain_user_id = c.user_id
              LEFT JOIN tracking.captain_latest_locations l ON l.captain_user_id = c.user_id
              LEFT JOIN auth.user_sessions s ON s.id = l.session_id AND s.user_id = c.user_id AND s.revoked_at IS NULL AND s.expires_at > {now}
              LEFT JOIN orders.order_assignments x ON x.captain_user_id = c.user_id AND x.ended_at IS NULL
              WHERE {pattern}::text IS NULL OR u.username ILIKE {pattern} ESCAPE '\' OR p.full_name ILIKE {pattern} ESCAPE '\'
                 OR ({digits} <> '' AND c.phone_number LIKE '%' || {digits} || '%')
            ), ranked AS (
              SELECT facts.*,
                     -- LEAST skips NULL, so a missing fix needs its own branch or it would read as half the Earth away.
                     CASE WHEN fix IS NOT NULL THEN round(2 * 6371000 * asin(least(1, sqrt(
                       sin(radians(ST_Y(fix) - {lat}) / 2) ^ 2
                       + cos(radians({lat})) * cos(radians(ST_Y(fix))) * sin(radians(ST_X(fix) - {lng}) / 2) ^ 2))))::int END AS distance
              FROM facts
            ), page AS (
              SELECT * FROM ranked
              ORDER BY eligible DESC, distance NULLS LAST, name COLLATE "C", user_id
              LIMIT {limit} OFFSET {offset}
            ), counts AS (
              SELECT count(*)::int AS total, (count(*) FILTER (WHERE eligible))::int AS eligible_total FROM facts
            )
            SELECT counts.total, counts.eligible_total, page.user_id AS captain_user_id, page.username, page.name, page.is_active, page.is_available,
                   page.has_fix, page.received_at, page.accuracy_m AS accuracy, page.has_assignment, page.balance_fils AS balance, page.distance AS distance_meters
            FROM counts LEFT JOIN page ON TRUE
            ORDER BY page.eligible DESC, page.distance NULLS LAST, page.name COLLATE "C", page.user_id
            """).ToListAsync(ct);
    }

    /// <summary>One Captain's eligibility at <paramref name="now"/>, without locks; null when the user is not a Captain.</summary>
    public async Task<CaptainEligibility?> ReadAsync(Guid captainUserId, DateTimeOffset now, CancellationToken ct) =>
        await Rows(db.Set<Captain>().AsNoTracking().Where(c => c.UserId == captainUserId), now).SingleOrDefaultAsync(ct) is { } row ? Evaluate(row, now) : null;

    /// <summary>
    /// Locks the Captain's account, availability and wallet rows (in that order), then reads the server
    /// clock and evaluates the rule on the committed state at that time. Null when the user is not a
    /// Captain. Call after the order lock (and any offer lock); use <see cref="LockedEligibility.CheckedAt"/>
    /// for every later time check and written timestamp.
    /// </summary>
    public async Task<LockedEligibility?> CheckLockedAsync(Guid captainUserId, CancellationToken ct)
    {
        if (await sessions.LockUserForWorkAsync(captainUserId, ct) is null) return null;
        await db.Database.SqlQuery<Guid>($"SELECT captain_user_id AS \"Value\" FROM tracking.captain_availability WHERE captain_user_id = {captainUserId} FOR UPDATE").ToListAsync(ct);
        var wallet = await wallets.CheckWalletAsync(captainUserId, lockWallet: true, ct);
        // Sampled only now: every blocking lock is held, so no later wait can make this time stale.
        var now = clock.GetUtcNow();
        var row = await Rows(db.Set<Captain>().AsNoTracking().Where(c => c.UserId == captainUserId), now).SingleOrDefaultAsync(ct);
        return row is null ? null : new LockedEligibility(Evaluate(row with { Balance = wallet?.BalanceFils }, now), now);
    }

    private IQueryable<Row> Rows(IQueryable<Captain> captains, DateTimeOffset now) =>
        from c in captains
        join u in db.Users on c.UserId equals u.Id
        join p in db.Set<UserProfile>() on c.UserId equals p.UserId into profiles
        from p in profiles.DefaultIfEmpty()
        join a in db.Set<CaptainAvailability>() on c.UserId equals a.CaptainUserId into availability
        from a in availability.DefaultIfEmpty()
        join w in db.Set<Wallet>() on c.UserId equals w.CaptainUserId into walletRows
        from w in walletRows.DefaultIfEmpty()
        join l in db.Set<CaptainLatestLocation>() on c.UserId equals l.CaptainUserId into locations
        from l in locations.DefaultIfEmpty()
        select new Row(
            c.UserId, u.UserName!, p.FullName, u.IsActive, a != null && a.IsAvailable, w != null ? w.BalanceFils : null,
            l != null ? l.Point : null, l != null ? l.AccuracyMeters : null, l != null ? l.ReceivedAt : null,
            // The fix counts only while the session that sent it is still the Captain's live session.
            l != null && db.Set<UserSession>().Any(s => s.Id == l.SessionId && s.UserId == c.UserId && s.RevokedAt == null && s.ExpiresAt > now),
            db.Set<OrderAssignment>().Any(x => x.CaptainUserId == c.UserId && x.EndedAt == null));

    private CaptainEligibility Evaluate(Row r, DateTimeOffset now)
    {
        // The fix counts only with a live session behind it; ReceivedAt carries that into the rule.
        var location = r is { SessionValid: true, ReceivedAt: { } received, Point: { } point, Accuracy: { } accuracy }
            ? new CandidateLocation(point.Y, point.X, accuracy, received) : null;
        var name = string.IsNullOrWhiteSpace(r.FullName) ? r.Username : r.FullName!;
        return new CaptainEligibility(r.CaptainUserId, r.Username, name, r.IsActive, r.IsAvailable, r.Balance, location,
            ReasonsFor(new Facts(r.IsActive, r.IsAvailable, location?.ReceivedAt, location?.AccuracyMeters, r.HasAssignment, r.Balance), now));
    }

    /// <summary>What the rule looks at. <c>ReceivedAt</c> is null when no fix counts (none, or its session is over).</summary>
    private readonly record struct Facts(bool IsActive, bool IsAvailable, DateTimeOffset? ReceivedAt, double? Accuracy, bool HasAssignment, long? Balance);

    /// <summary>The rule itself: every reason that blocks new work at <paramref name="now"/>, in a fixed order.</summary>
    private List<string> ReasonsFor(Facts f, DateTimeOffset now)
    {
        var o = options.Value;
        var reasons = new List<string>();
        if (!f.IsActive) reasons.Add(IneligibilityReasons.AccountInactive);
        if (!f.IsAvailable) reasons.Add(IneligibilityReasons.NotAvailable);
        if (f is { ReceivedAt: { } received, Accuracy: { } accuracy })
        {
            // Inclusive limits: a fix exactly 90 s old or exactly 100 m accurate still counts.
            if (now - received > TimeSpan.FromSeconds(o.LocationFreshSeconds)) reasons.Add(IneligibilityReasons.LocationStale);
            if (accuracy > o.MaxLocationAccuracyMeters) reasons.Add(IneligibilityReasons.LocationInaccurate);
        }
        else reasons.Add(IneligibilityReasons.LocationMissing);
        if (f.HasAssignment) reasons.Add(IneligibilityReasons.ActiveAssignment);
        if (f.Balance is not { } balance) reasons.Add(IneligibilityReasons.WalletMissing);
        else if (!CaptainWalletRules.AllowsNewWork(balance)) reasons.Add(IneligibilityReasons.WalletBlocked);
        return reasons;
    }
}
