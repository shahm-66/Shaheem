\set ON_ERROR_STOP on
WITH n AS MATERIALIZED (SELECT i, gen_random_uuid() AS uid, gen_random_uuid() AS sid, :'tag' || lpad(i::text, 6, '0') AS username FROM generate_series(1, :count) i),
u AS (INSERT INTO auth.users (id, username, normalized_username, password_hash, security_stamp, is_active, lockout_enabled, access_failed_count, created_at, updated_at)
      SELECT uid, username, username, 'x', 'x', TRUE, TRUE, 0, now() + i * interval '1 millisecond', now() FROM n),
p AS (INSERT INTO accounts.user_profiles (user_id, full_name, updated_at) SELECT uid, 'كابتن قياس ' || lpad(i::text, 6, '0'), now() FROM n),
c AS (INSERT INTO accounts.captains (user_id, phone_number, created_at, updated_at) SELECT uid, '079' || lpad(i::text, 7, '0'), now(), now() FROM n),
a AS (INSERT INTO tracking.captain_availability (captain_user_id, is_available, changed_at, changed_by_user_id) SELECT uid, i % 5 <> 0, now(), uid FROM n),
w AS (INSERT INTO finance.wallets (id, captain_user_id, balance_fils, created_at, updated_at) SELECT gen_random_uuid(), uid, CASE WHEN i % 11 = 0 THEN -1000 ELSE 0 END, now(), now() FROM n),
s AS (INSERT INTO auth.user_sessions (id, user_id, client_type, created_at, expires_at) SELECT sid, uid, 'captain_mobile', now() - interval '1 day', now() + interval '30 days' FROM n)
INSERT INTO tracking.captain_latest_locations (captain_user_id, session_id, accuracy_m, captured_at, received_at, point)
SELECT uid, sid, 20, now(), now() + interval '1 day', ST_SetSRID(ST_MakePoint(35.9106 + (i % 400) * 0.0005, 31.9539 + (i % 97) * 0.0003), 4326)::geography FROM n;
ANALYZE;
SELECT count(*) AS captains FROM accounts.captains;
