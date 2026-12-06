START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206092118_CaptainRegistrationR3') THEN
    CREATE TABLE accounts.captain_registration_requests (
        id uuid NOT NULL,
        user_id uuid NOT NULL,
        full_name character varying(100) NOT NULL,
        phone_number character varying(10) NOT NULL,
        status character varying(16) NOT NULL,
        submitted_at timestamp with time zone NOT NULL,
        reviewed_by_user_id uuid,
        decided_at timestamp with time zone,
        submission_operation_id uuid NOT NULL,
        submission_fingerprint character varying(64) NOT NULL,
        proof_digest character varying(64) NOT NULL,
        CONSTRAINT pk_captain_registration_requests PRIMARY KEY (id),
        CONSTRAINT ck_captain_registration_decision CHECK ((status = 'pending' AND reviewed_by_user_id IS NULL AND decided_at IS NULL) OR (status <> 'pending' AND reviewed_by_user_id IS NOT NULL AND decided_at IS NOT NULL AND decided_at >= submitted_at)),
        CONSTRAINT ck_captain_registration_digests CHECK (proof_digest ~ '^[0-9a-f]{64}$' AND submission_fingerprint ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_captain_registration_full_name CHECK (btrim(full_name) <> ''),
        CONSTRAINT ck_captain_registration_phone CHECK (phone_number ~ '^[0-9]{10}$'),
        CONSTRAINT ck_captain_registration_status CHECK (status IN ('pending', 'approved', 'rejected')),
        CONSTRAINT fk_captain_registration_reviewer FOREIGN KEY (reviewed_by_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT,
        CONSTRAINT fk_captain_registration_user FOREIGN KEY (user_id) REFERENCES auth.users (id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206092118_CaptainRegistrationR3') THEN
    CREATE INDEX ix_captain_registration_pending_queue ON accounts.captain_registration_requests (submitted_at, id) WHERE status = 'pending';
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206092118_CaptainRegistrationR3') THEN
    CREATE INDEX ix_captain_registration_requests_reviewed_by_user_id ON accounts.captain_registration_requests (reviewed_by_user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206092118_CaptainRegistrationR3') THEN
    CREATE UNIQUE INDEX uq_captain_registration_operation ON accounts.captain_registration_requests (submission_operation_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206092118_CaptainRegistrationR3') THEN
    CREATE UNIQUE INDEX uq_captain_registration_user ON accounts.captain_registration_requests (user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206092118_CaptainRegistrationR3') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261206092118_CaptainRegistrationR3', '10.0.15');
    END IF;
END $EF$;
COMMIT;

