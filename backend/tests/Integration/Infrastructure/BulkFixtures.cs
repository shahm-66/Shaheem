using Microsoft.EntityFrameworkCore;

namespace Shahm.IntegrationTests.Infrastructure;

/// <summary>Large synthetic data sets inserted with SQL, for tests about how much a request reads.</summary>
public static class BulkFixtures
{
    /// <summary>
    /// Adds <paramref name="count"/> Captains named «كابتن قياس 00001» and so on, with usernames starting with
    /// <paramref name="tag"/>. Every fifth is not available, every seventh has a stale fix, every eleventh a blocked
    /// wallet, and the rest are eligible. Positions repeat, so many distances are equal.
    /// </summary>
    public static Task<int> AddCaptainsAsync(this ShahmApiFactory factory, int count, string tag) => factory.WithDbAsync(async db =>
    {
        var now = factory.Clock.GetUtcNow();
        db.Database.SetCommandTimeout(120);
        return await db.Database.ExecuteSqlAsync($"""
            WITH n AS MATERIALIZED (SELECT i, gen_random_uuid() AS uid, gen_random_uuid() AS sid, {tag} || lpad(i::text, 5, '0') AS username FROM generate_series(1, {count}) i),
            u AS (INSERT INTO auth.users (id, username, normalized_username, password_hash, security_stamp, is_active, lockout_enabled, access_failed_count, created_at, updated_at)
                  SELECT uid, username, username, 'x', 'x', TRUE, TRUE, 0, {now}::timestamptz + i * interval '1 millisecond', {now} FROM n),
            p AS (INSERT INTO accounts.user_profiles (user_id, full_name, updated_at) SELECT uid, 'كابتن قياس ' || lpad(i::text, 5, '0'), {now} FROM n),
            c AS (INSERT INTO accounts.captains (user_id, phone_number, created_at, updated_at) SELECT uid, '079' || lpad(i::text, 7, '0'), {now}, {now} FROM n),
            a AS (INSERT INTO tracking.captain_availability (captain_user_id, is_available, changed_at, changed_by_user_id) SELECT uid, i % 5 <> 0, {now}, uid FROM n),
            w AS (INSERT INTO finance.wallets (id, captain_user_id, balance_fils, created_at, updated_at) SELECT gen_random_uuid(), uid, CASE WHEN i % 11 = 0 THEN -1000 ELSE 0 END, {now}, {now} FROM n),
            s AS (INSERT INTO auth.user_sessions (id, user_id, client_type, created_at, expires_at) SELECT sid, uid, 'captain_mobile', {now}::timestamptz - interval '1 day', {now}::timestamptz + interval '1 day' FROM n)
            INSERT INTO tracking.captain_latest_locations (captain_user_id, session_id, accuracy_m, captured_at, received_at, point)
            SELECT uid, sid, 20, {now}, {now}::timestamptz - CASE WHEN i % 7 = 0 THEN interval '10 minutes' ELSE interval '5 seconds' END,
                   ST_SetSRID(ST_MakePoint({CatalogueFixtures.Longitude} + (i % 400) * 0.0005, {CatalogueFixtures.Latitude}), 4326)::geography FROM n
            """);
    });

    /// <summary>Adds <paramref name="count"/> active areas to a governorate, covered and priced (2,500 fils) for one branch.</summary>
    public static Task<int> AddPricedAreasAsync(this ShahmApiFactory factory, Guid governorateId, Guid merchantId, Guid adminId, int count) => factory.WithDbAsync(db =>
    {
        var now = factory.Clock.GetUtcNow();
        return db.Database.ExecuteSqlAsync($"""
            WITH n AS MATERIALIZED (SELECT i, gen_random_uuid() AS id FROM generate_series(1, {count}) i),
            a AS (INSERT INTO reference.areas (id, governorate_id, name_ar, aliases, is_active, created_at, updated_at)
                  SELECT id, {governorateId}, 'منطقة قياس ' || i, ARRAY[]::text[], TRUE, {now}, {now} FROM n),
            c AS (INSERT INTO pricing.merchant_area_coverage (merchant_id, area_id, enabled_at, enabled_by_user_id) SELECT {merchantId}, id, {now}, {adminId} FROM n)
            INSERT INTO pricing.merchant_area_prices (merchant_id, area_id, delivery_fee_fils, is_active, updated_at, updated_by_user_id) SELECT {merchantId}, id, 2500, TRUE, {now}, {adminId} FROM n
            """);
    });
}
