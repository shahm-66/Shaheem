START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261209173021_FinanceRechargeMethodOptionalR6') THEN
    ALTER TABLE finance.wallet_recharges DROP CONSTRAINT ck_wallet_recharges_transfer_method;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261209173021_FinanceRechargeMethodOptionalR6') THEN
    ALTER TABLE finance.wallet_recharges ALTER COLUMN transfer_method DROP NOT NULL;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261209173021_FinanceRechargeMethodOptionalR6') THEN
    ALTER TABLE finance.wallet_recharges ADD CONSTRAINT ck_wallet_recharges_transfer_method CHECK (transfer_method IS NULL OR transfer_method IN ('cliq', 'bank_transfer', 'e_wallet'));
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261209173021_FinanceRechargeMethodOptionalR6') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261209173021_FinanceRechargeMethodOptionalR6', '10.0.15');
    END IF;
END $EF$;
COMMIT;

