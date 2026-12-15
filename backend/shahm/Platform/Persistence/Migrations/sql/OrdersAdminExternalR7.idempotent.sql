START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211232742_OrdersAdminExternalR7') THEN
    ALTER TABLE orders.orders ADD destination_address_text character varying(500);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211232742_OrdersAdminExternalR7') THEN
    ALTER TABLE orders.orders ADD destination_building_details character varying(500);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211232742_OrdersAdminExternalR7') THEN
    ALTER TABLE orders.orders ADD destination_place_id character varying(300);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211232742_OrdersAdminExternalR7') THEN
    ALTER TABLE orders.orders ADD destination_point geography(Point,4326);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211232742_OrdersAdminExternalR7') THEN
    ALTER TABLE orders.orders ADD origin character varying(20) NOT NULL DEFAULT 'merchant_portal';
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211232742_OrdersAdminExternalR7') THEN
    ALTER TABLE orders.orders ADD zone_review_confirmed_at timestamp with time zone;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211232742_OrdersAdminExternalR7') THEN
    CREATE INDEX ix_orders_origin_created_at ON orders.orders (origin, created_at DESC);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211232742_OrdersAdminExternalR7') THEN
    ALTER TABLE orders.orders ADD CONSTRAINT ck_orders_admin_external_shape CHECK ((origin = 'merchant_portal' AND destination_point IS NULL AND destination_address_text IS NULL AND destination_building_details IS NULL AND destination_place_id IS NULL AND zone_review_confirmed_at IS NULL) OR (origin = 'admin_external' AND order_kind = 'instant' AND destination_point IS NOT NULL AND zone_review_confirmed_at IS NOT NULL AND goods_amount_fils IS NULL AND (destination_address_text IS NOT NULL OR destination_building_details IS NOT NULL) AND char_length(coalesce(destination_address_text, '')) + char_length(coalesce(destination_building_details, '')) <= 500));
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211232742_OrdersAdminExternalR7') THEN
    ALTER TABLE orders.orders ADD CONSTRAINT ck_orders_destination_address_not_blank CHECK (destination_address_text IS NULL OR btrim(destination_address_text) <> '');
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211232742_OrdersAdminExternalR7') THEN
    ALTER TABLE orders.orders ADD CONSTRAINT ck_orders_destination_building_not_blank CHECK (destination_building_details IS NULL OR btrim(destination_building_details) <> '');
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211232742_OrdersAdminExternalR7') THEN
    ALTER TABLE orders.orders ADD CONSTRAINT ck_orders_origin CHECK (origin IN ('merchant_portal', 'admin_external'));
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211232742_OrdersAdminExternalR7') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261211232742_OrdersAdminExternalR7', '10.0.16');
    END IF;
END $EF$;
COMMIT;

