START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261212110157_FinanceCommissionSettingsR8') THEN
    CREATE TABLE finance.commission_settings (
        id smallint NOT NULL,
        commission_rate_bps integer NOT NULL,
        updated_at timestamp with time zone NOT NULL,
        updated_by_user_id uuid,
        CONSTRAINT pk_commission_settings PRIMARY KEY (id),
        CONSTRAINT ck_commission_settings_rate CHECK (commission_rate_bps BETWEEN 0 AND 10000),
        CONSTRAINT ck_commission_settings_singleton CHECK (id = 1),
        CONSTRAINT fk_commission_settings_updated_by FOREIGN KEY (updated_by_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261212110157_FinanceCommissionSettingsR8') THEN
    INSERT INTO finance.commission_settings (id, commission_rate_bps, updated_at, updated_by_user_id)
    VALUES (1, 2000, TIMESTAMPTZ '2026-12-12T00:00:00+00:00', NULL);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261212110157_FinanceCommissionSettingsR8') THEN
    CREATE INDEX ix_commission_settings_updated_by_user_id ON finance.commission_settings (updated_by_user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261212110157_FinanceCommissionSettingsR8') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261212110157_FinanceCommissionSettingsR8', '10.0.16');
    END IF;
END $EF$;
COMMIT;
