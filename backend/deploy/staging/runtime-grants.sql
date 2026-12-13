-- SHAHM Staging: least-privilege grants for the Web runtime login.
--
-- Run as the migration/operator login (schema owner) AFTER each migration, against the staging database:
--   psql -X -W "$stage_pg" -v ON_ERROR_STOP=1 -v runtime_role=<runtime-login> -f backend/deploy/staging/runtime-grants.sql
-- The runtime login must already exist (create it in the Neon console or with CREATE ROLE ... LOGIN).
-- Re-runnable. Needs the schema through R8. Grants only what the implemented R1, R2 and R5 Finance routes use (R3, R4, C1, C2 and R7 tables: not yet granted): no DDL, no TRUNCATE, no ownership, and DELETE
-- only on pricing.merchant_area_coverage (a coverage row's existence is the coverage; removing coverage deletes it).
-- Review and extend this file in the same change as any migration that adds tables or new write paths.

\set ON_ERROR_STOP on
SELECT current_database() AS target_database, current_user AS operator, :'runtime_role' AS runtime_role;

-- No schema creation and no DDL anywhere for the runtime login.
REVOKE CREATE ON SCHEMA public FROM :"runtime_role";
REVOKE ALL ON SCHEMA auth, accounts, finance, tracking, system, reference, pricing FROM :"runtime_role";
GRANT USAGE ON SCHEMA auth, accounts, finance, tracking, system, reference, pricing TO :"runtime_role";
REVOKE ALL ON ALL TABLES IN SCHEMA auth, accounts, finance, tracking, system, reference, pricing FROM :"runtime_role";
REVOKE ALL ON ALL SEQUENCES IN SCHEMA auth, accounts FROM :"runtime_role";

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
GRANT SELECT, INSERT         ON tracking.captain_availability TO :"runtime_role";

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

-- Platform: idempotency (claim + complete) and append-only audit.
GRANT SELECT, INSERT, UPDATE ON system.idempotency_records TO :"runtime_role";
GRANT INSERT                 ON system.audit_events        TO :"runtime_role";
-- The migration history is the operator's: no access for the runtime login.

-- Evidence: what the runtime login can now do.
SELECT table_schema || '.' || table_name AS "table", string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE grantee = :'runtime_role'
GROUP BY 1 ORDER BY 1;
