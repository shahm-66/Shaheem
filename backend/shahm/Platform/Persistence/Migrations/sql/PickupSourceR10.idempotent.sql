START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215123811_PickupSourceR10') THEN
    ALTER TABLE accounts.merchant_pickup_locations ADD source text NOT NULL DEFAULT 'legacy_unknown';
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215123811_PickupSourceR10') THEN
    ALTER TABLE accounts.merchant_pickup_locations ALTER COLUMN source DROP DEFAULT;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215123811_PickupSourceR10') THEN
    ALTER TABLE accounts.merchant_pickup_locations ADD CONSTRAINT ck_merchant_pickups_source CHECK (source IN ('google_places', 'google_map_tap', 'openstreetmap', 'photon', 'manual', 'legacy_unknown'));
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215123811_PickupSourceR10') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261215123811_PickupSourceR10', '10.0.16');
    END IF;
END $EF$;
COMMIT;

