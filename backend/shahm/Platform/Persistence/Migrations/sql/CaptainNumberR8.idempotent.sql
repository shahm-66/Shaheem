START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261213111421_CaptainNumberR8') THEN
    CREATE SEQUENCE accounts.captain_number_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261213111421_CaptainNumberR8') THEN
    ALTER TABLE accounts.captains ADD captain_number bigint;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261213111421_CaptainNumberR8') THEN
    UPDATE accounts.captains AS c
    SET captain_number = n.number
    FROM (
        SELECT k.user_id, row_number() OVER (ORDER BY COALESCE(r.decided_at, k.created_at), k.user_id) AS number
        FROM accounts.captains AS k
        LEFT JOIN accounts.captain_registration_requests AS r ON r.user_id = k.user_id AND r.status = 'approved'
    ) AS n
    WHERE c.user_id = n.user_id;
    -- Continue the sequence after the highest number. An UPDATE, not a bare SELECT, so it is also valid inside
    -- the idempotent script's PL/pgSQL blocks. With no Captains no row matches and the sequence starts at 1.
    UPDATE accounts.captains SET captain_number = captain_number
    WHERE captain_number = (SELECT max(captain_number) FROM accounts.captains)
      AND setval('accounts.captain_number_seq', (SELECT max(captain_number) FROM accounts.captains), true) IS NOT NULL;
    ALTER TABLE accounts.captains ALTER COLUMN captain_number SET DEFAULT nextval('accounts.captain_number_seq');
    ALTER TABLE accounts.captains ALTER COLUMN captain_number SET NOT NULL;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261213111421_CaptainNumberR8') THEN
    CREATE UNIQUE INDEX uq_captains_captain_number ON accounts.captains (captain_number);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261213111421_CaptainNumberR8') THEN
    ALTER TABLE accounts.captains ADD CONSTRAINT ck_captains_captain_number_positive CHECK (captain_number > 0);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261213111421_CaptainNumberR8') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261213111421_CaptainNumberR8', '10.0.16');
    END IF;
END $EF$;
COMMIT;

