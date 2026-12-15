START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215113306_OrdersCommissionSnapshotImmutableR10') THEN
    CREATE FUNCTION orders.orders_commission_snapshot_immutable()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $trigger$
    BEGIN
      IF NEW.commission_rate_bps_snapshot IS DISTINCT FROM OLD.commission_rate_bps_snapshot
         OR NEW.commission_amount_fils_snapshot IS DISTINCT FROM OLD.commission_amount_fils_snapshot
         OR NEW.commission_rate_effective_from_snapshot IS DISTINCT FROM OLD.commission_rate_effective_from_snapshot THEN
        RAISE EXCEPTION 'an order''s commission snapshot cannot change after the order is created'
          USING ERRCODE = 'check_violation', CONSTRAINT = 'ck_orders_commission_snapshot_immutable', TABLE = 'orders', SCHEMA = 'orders';
      END IF;
      RETURN NEW;
    END;
    $trigger$;

    CREATE TRIGGER trg_orders_commission_snapshot_immutable
      BEFORE UPDATE ON orders.orders
      FOR EACH ROW EXECUTE FUNCTION orders.orders_commission_snapshot_immutable();
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215113306_OrdersCommissionSnapshotImmutableR10') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261215113306_OrdersCommissionSnapshotImmutableR10', '10.0.16');
    END IF;
END $EF$;
COMMIT;
