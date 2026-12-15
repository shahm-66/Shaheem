-- SHAHM Staging: least-privilege grants for the Web runtime login.
--
-- Run as the migration/operator login (schema owner) AFTER each migration, against the staging database:
--   psql -X -W "$stage_pg" -v ON_ERROR_STOP=1 -v runtime_role=<runtime-login> -f backend/deploy/staging/runtime-grants.sql
-- The runtime login must already exist (create it in the Neon console or with CREATE ROLE ... LOGIN).
-- Re-runnable. Needs the schema through R9. Grants what every implemented route uses (R1–R9, C1, C2), derived from the
-- running API (stabilization task 2026-12-15): no DDL, no TRUNCATE, no ownership, and DELETE only on
-- pricing.merchant_area_coverage (a coverage row's existence is the coverage; removing coverage deletes it).
-- UPDATE on a table also covers the row locks (SELECT ... FOR UPDATE) the API takes before it writes.
-- Proof: RuntimeGrantsTests runs one path of every module as a login holding only this file; the whole suite runs this
-- way with SHAHM_TEST_RUNTIME_ROLE=1. Extend this file in the same change as any migration that adds tables or new
-- write paths.

\set ON_ERROR_STOP on
SELECT current_database() AS target_database, current_user AS operator, :'runtime_role' AS runtime_role;

-- No schema creation and no DDL anywhere for the runtime login.
REVOKE CREATE ON SCHEMA public FROM :"runtime_role";
REVOKE ALL ON SCHEMA auth, accounts, finance, tracking, system, reference, pricing, orders, dispatch FROM :"runtime_role";
GRANT USAGE ON SCHEMA auth, accounts, finance, tracking, system, reference, pricing, orders, dispatch TO :"runtime_role";
REVOKE ALL ON ALL TABLES IN SCHEMA auth, accounts, finance, tracking, system, reference, pricing, orders, dispatch FROM :"runtime_role";
REVOKE ALL ON ALL SEQUENCES IN SCHEMA auth, accounts, orders FROM :"runtime_role";

-- Identity: sign-in, sessions, refresh rotation, Admin reset/suspend (SELECT ... FOR UPDATE needs UPDATE).
GRANT SELECT, INSERT, UPDATE ON auth.users          TO :"runtime_role";
GRANT SELECT                 ON auth.roles          TO :"runtime_role";
GRANT SELECT, INSERT         ON auth.user_roles     TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE ON auth.user_sessions  TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE ON auth.refresh_tokens TO :"runtime_role";
GRANT SELECT, INSERT         ON auth.username_reservations TO :"runtime_role";
-- ASP.NET Identity framework tables: read-only (no R1 feature writes them).
GRANT SELECT ON auth.user_claims, auth.user_logins, auth.user_tokens, auth.role_claims TO :"runtime_role";

-- Accounts, wallet and availability rows written by Admin "create Captain".
GRANT SELECT, INSERT, UPDATE ON accounts.user_profiles TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE ON accounts.captains      TO :"runtime_role";
-- Display numbers issued by column defaults on insert: U-… (R4, D-A106) and KP-… (R8, D-A120). USAGE allows nextval only,
-- so the runtime login can never reset a sequence (setval needs UPDATE).
GRANT USAGE ON SEQUENCE auth.user_number_seq, accounts.captain_number_seq TO :"runtime_role";
-- D-A109: Admin recharges and debits lock and update the wallet row (FOR UPDATE needs UPDATE).
GRANT SELECT, INSERT, UPDATE ON finance.wallets        TO :"runtime_role";
-- The availability switch locks its row (FOR UPDATE) and updates it.
GRANT SELECT, INSERT, UPDATE ON tracking.captain_availability TO :"runtime_role";

-- R2 Catalogue (Admin writes; categories are seeded by the migration and read-only at runtime).
GRANT SELECT, INSERT, UPDATE ON reference.governorates       TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE ON reference.areas              TO :"runtime_role";
GRANT SELECT                 ON reference.merchant_categories TO :"runtime_role";

-- R2 Merchants and pickup points (PostGIS functions in public are executable by PUBLIC by default).
GRANT SELECT, INSERT, UPDATE ON accounts.merchants                TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE ON accounts.merchant_pickup_locations TO :"runtime_role";

-- R2 pricing: prices are updated in place; coverage rows are inserted and deleted.
GRANT SELECT, INSERT, UPDATE ON pricing.merchant_area_prices   TO :"runtime_role";
GRANT SELECT, INSERT, DELETE ON pricing.merchant_area_coverage TO :"runtime_role";

-- D-A109 wallet ledger: append-only (no UPDATE, no DELETE).
GRANT SELECT, INSERT         ON finance.wallet_recharges TO :"runtime_role";
GRANT SELECT, INSERT         ON finance.wallet_entries   TO :"runtime_role";

-- R3 Captain registration: public submission, then an Admin decision that locks the request row.
GRANT SELECT, INSERT, UPDATE ON accounts.captain_registration_requests TO :"runtime_role";

-- R4/R7 Orders: quotes are locked and consumed; orders are locked for every status change; SH-… numbers come from the
-- column default. The order history is append-only (no UPDATE, no DELETE).
GRANT SELECT, INSERT, UPDATE ON orders.delivery_quotes   TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE ON orders.orders            TO :"runtime_role";
GRANT SELECT, INSERT         ON orders.order_events      TO :"runtime_role";
GRANT USAGE ON SEQUENCE orders.order_number_seq TO :"runtime_role";

-- C1/C2 Dispatch: offers expire and are accepted under a lock; the live assignment is locked for arrival and cancel.
GRANT SELECT, INSERT, UPDATE ON dispatch.order_offers      TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE ON orders.order_assignments   TO :"runtime_role";

-- Captain location: one latest row per Captain, written by INSERT ... ON CONFLICT DO UPDATE.
GRANT SELECT, INSERT, UPDATE ON tracking.captain_latest_locations TO :"runtime_role";

-- Platform: idempotency (claim + complete) and append-only audit.
GRANT SELECT, INSERT, UPDATE ON system.idempotency_records TO :"runtime_role";
GRANT INSERT                 ON system.audit_events        TO :"runtime_role";
-- The Admin price-copy history is read from the audit (PricingEndpoints.CopyEvents): only these columns. Subject,
-- session and reason stay unreadable, and audit rows can never be changed or deleted.
GRANT SELECT (id, actor_user_id, event_type, resource_type, resource_id, outcome, occurred_at, changes) ON system.audit_events TO :"runtime_role";
-- The migration history is the operator's: the runtime login may only read it, so /health/ready can report
-- "migrations not applied" (SchemaReadinessHealthCheck). It never writes it and cannot run a migration.
GRANT SELECT ON system.__ef_migrations_history TO :"runtime_role";

-- Evidence: what the runtime login can now do.
SELECT table_schema || '.' || table_name AS "table", string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE grantee = :'runtime_role'
GROUP BY 1 ORDER BY 1;
