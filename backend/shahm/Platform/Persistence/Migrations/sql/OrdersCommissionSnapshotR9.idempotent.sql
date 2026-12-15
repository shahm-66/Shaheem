START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215105808_OrdersCommissionSnapshotR9') THEN
    ALTER TABLE orders.orders ADD commission_amount_fils_snapshot bigint;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215105808_OrdersCommissionSnapshotR9') THEN
    ALTER TABLE orders.orders ADD commission_rate_bps_snapshot integer;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215105808_OrdersCommissionSnapshotR9') THEN
    ALTER TABLE orders.orders ADD commission_rate_effective_from_snapshot timestamp with time zone;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215105808_OrdersCommissionSnapshotR9') THEN
    ALTER TABLE orders.orders ADD CONSTRAINT ck_orders_commission_amount_non_negative CHECK (commission_amount_fils_snapshot IS NULL OR commission_amount_fils_snapshot >= 0);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215105808_OrdersCommissionSnapshotR9') THEN
    ALTER TABLE orders.orders ADD CONSTRAINT ck_orders_commission_rate_non_negative CHECK (commission_rate_bps_snapshot IS NULL OR commission_rate_bps_snapshot >= 0);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215105808_OrdersCommissionSnapshotR9') THEN
    ALTER TABLE orders.orders ADD CONSTRAINT ck_orders_commission_snapshot_complete CHECK ((commission_rate_bps_snapshot IS NULL AND commission_amount_fils_snapshot IS NULL AND commission_rate_effective_from_snapshot IS NULL) OR (commission_rate_bps_snapshot IS NOT NULL AND commission_amount_fils_snapshot IS NOT NULL AND commission_rate_effective_from_snapshot IS NOT NULL));
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215105808_OrdersCommissionSnapshotR9') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261215105808_OrdersCommissionSnapshotR9', '10.0.16');
    END IF;
END $EF$;
COMMIT;
