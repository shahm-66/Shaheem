START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211230538_OrderArrivalCancellationC2') THEN
    ALTER TABLE orders.order_events DROP CONSTRAINT ck_order_events_type;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211230538_OrderArrivalCancellationC2') THEN
    ALTER TABLE orders.orders ADD cancelled_at timestamp with time zone;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211230538_OrderArrivalCancellationC2') THEN
    ALTER TABLE orders.orders ADD pickup_arrived_at timestamp with time zone;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211230538_OrderArrivalCancellationC2') THEN
    UPDATE orders.orders SET cancelled_at = updated_at WHERE status = 'cancelled' AND cancelled_at IS NULL;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211230538_OrderArrivalCancellationC2') THEN
    ALTER TABLE orders.orders ADD CONSTRAINT ck_orders_arrival_after_created CHECK (pickup_arrived_at IS NULL OR pickup_arrived_at >= created_at);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211230538_OrderArrivalCancellationC2') THEN
    ALTER TABLE orders.orders ADD CONSTRAINT ck_orders_cancel_before_arrival CHECK (cancelled_at IS NULL OR pickup_arrived_at IS NULL);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211230538_OrderArrivalCancellationC2') THEN
    ALTER TABLE orders.orders ADD CONSTRAINT ck_orders_cancelled_after_created CHECK (cancelled_at IS NULL OR cancelled_at >= created_at);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211230538_OrderArrivalCancellationC2') THEN
    ALTER TABLE orders.orders ADD CONSTRAINT ck_orders_cancelled_at CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL));
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211230538_OrderArrivalCancellationC2') THEN
    ALTER TABLE orders.order_events ADD CONSTRAINT ck_order_events_type CHECK (event_type IN ('offered_privately', 'offer_expired', 'offer_accepted', 'pickup_arrived', 'order_cancelled'));
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211230538_OrderArrivalCancellationC2') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261211230538_OrderArrivalCancellationC2', '10.0.16');
    END IF;
END $EF$;
COMMIT;

