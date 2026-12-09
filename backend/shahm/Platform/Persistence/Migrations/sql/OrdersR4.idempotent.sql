START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
        IF NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname = 'orders') THEN
            CREATE SCHEMA orders;
        END IF;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE SEQUENCE orders.order_number_seq START WITH 10001 INCREMENT BY 1 NO CYCLE;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE SEQUENCE auth.user_number_seq START WITH 1001 INCREMENT BY 1 NO CYCLE;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    ALTER TABLE auth.users ADD user_number bigint;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    UPDATE auth.users AS u
    SET user_number = n.number
    FROM (SELECT id, 1000 + row_number() OVER (ORDER BY created_at, id) AS number FROM auth.users) AS n
    WHERE u.id = n.id;
    -- Continue the sequence after the highest number. Written as an UPDATE, not a bare SELECT,
    -- so it is also valid inside the idempotent script's PL/pgSQL blocks. With no users no row
    -- matches and the sequence keeps its start (1001); otherwise every evaluation sets it to max.
    UPDATE auth.users SET user_number = user_number
    WHERE user_number = (SELECT max(user_number) FROM auth.users)
      AND setval('auth.user_number_seq', (SELECT max(user_number) FROM auth.users), true) IS NOT NULL;
    ALTER TABLE auth.users ALTER COLUMN user_number SET DEFAULT nextval('auth.user_number_seq');
    ALTER TABLE auth.users ALTER COLUMN user_number SET NOT NULL;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE TABLE orders.delivery_quotes (
        id uuid NOT NULL,
        merchant_id uuid NOT NULL,
        destination_area_id uuid NOT NULL,
        delivery_fee_fils bigint NOT NULL,
        created_by_user_id uuid NOT NULL,
        created_at timestamp with time zone NOT NULL,
        expires_at timestamp with time zone NOT NULL,
        CONSTRAINT pk_delivery_quotes PRIMARY KEY (id),
        CONSTRAINT ck_delivery_quotes_expiry CHECK (expires_at > created_at),
        CONSTRAINT ck_delivery_quotes_fee_positive CHECK (delivery_fee_fils > 0),
        CONSTRAINT ck_delivery_quotes_fee_step CHECK (delivery_fee_fils % 500 = 0),
        CONSTRAINT fk_delivery_quotes_created_by FOREIGN KEY (created_by_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT,
        CONSTRAINT fk_delivery_quotes_destination_area FOREIGN KEY (destination_area_id) REFERENCES reference.areas (id) ON DELETE RESTRICT,
        CONSTRAINT fk_delivery_quotes_merchant FOREIGN KEY (merchant_id) REFERENCES accounts.merchants (id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE TABLE orders.orders (
        id uuid NOT NULL,
        order_number bigint NOT NULL DEFAULT (nextval('orders.order_number_seq')),
        merchant_id uuid NOT NULL,
        created_by_user_id uuid NOT NULL,
        pickup_location_id uuid NOT NULL,
        destination_area_id uuid NOT NULL,
        quote_id uuid NOT NULL,
        order_kind character varying(20) NOT NULL,
        status character varying(30) NOT NULL,
        merchant_name_snapshot character varying(100) NOT NULL,
        pickup_point_snapshot geography(Point,4326) NOT NULL,
        destination_label_snapshot text NOT NULL,
        customer_name character varying(100),
        customer_phone character varying(10),
        delivery_notes character varying(500),
        delivery_fee_fils bigint NOT NULL,
        goods_amount_fils bigint,
        created_at timestamp with time zone NOT NULL,
        updated_at timestamp with time zone NOT NULL,
        CONSTRAINT pk_orders PRIMARY KEY (id),
        CONSTRAINT ck_orders_customer_name_not_blank CHECK (customer_name IS NULL OR btrim(customer_name) <> ''),
        CONSTRAINT ck_orders_customer_phone CHECK (customer_phone IS NULL OR customer_phone ~ '^07[0-9]{8}$'),
        CONSTRAINT ck_orders_delivery_notes_not_blank CHECK (delivery_notes IS NULL OR btrim(delivery_notes) <> ''),
        CONSTRAINT ck_orders_fee_positive CHECK (delivery_fee_fils > 0),
        CONSTRAINT ck_orders_fee_step CHECK (delivery_fee_fils % 500 = 0),
        CONSTRAINT ck_orders_goods_amount_range CHECK (goods_amount_fils IS NULL OR goods_amount_fils BETWEEN 0 AND 99999999),
        CONSTRAINT ck_orders_kind CHECK (order_kind IN ('instant', 'scheduled')),
        CONSTRAINT ck_orders_merchant_name_not_blank CHECK (btrim(merchant_name_snapshot) <> ''),
        CONSTRAINT ck_orders_order_number_positive CHECK (order_number > 0),
        CONSTRAINT ck_orders_status CHECK (status IN ('pending_dispatch', 'awaiting_captain', 'offered_privately', 'accepted', 'heading_to_pickup', 'picked_up', 'on_the_way', 'delivered', 'cancelled', 'dispatch_expired')),
        CONSTRAINT fk_orders_created_by FOREIGN KEY (created_by_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT,
        CONSTRAINT fk_orders_destination_area FOREIGN KEY (destination_area_id) REFERENCES reference.areas (id) ON DELETE RESTRICT,
        CONSTRAINT fk_orders_merchant FOREIGN KEY (merchant_id) REFERENCES accounts.merchants (id) ON DELETE RESTRICT,
        CONSTRAINT fk_orders_pickup_location FOREIGN KEY (pickup_location_id) REFERENCES accounts.merchant_pickup_locations (id) ON DELETE RESTRICT,
        CONSTRAINT fk_orders_quote FOREIGN KEY (quote_id) REFERENCES orders.delivery_quotes (id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE TABLE orders.order_assignments (
        id uuid NOT NULL,
        order_id uuid NOT NULL,
        captain_user_id uuid NOT NULL,
        assigned_at timestamp with time zone NOT NULL,
        ended_at timestamp with time zone,
        CONSTRAINT pk_order_assignments PRIMARY KEY (id),
        CONSTRAINT ck_order_assignments_ended_after_assigned CHECK (ended_at IS NULL OR ended_at >= assigned_at),
        CONSTRAINT fk_order_assignments_captain FOREIGN KEY (captain_user_id) REFERENCES accounts.captains (user_id) ON DELETE RESTRICT,
        CONSTRAINT fk_order_assignments_order FOREIGN KEY (order_id) REFERENCES orders.orders (id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE UNIQUE INDEX uq_users_user_number ON auth.users (user_number);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE INDEX ix_delivery_quotes_created_by_user_id ON orders.delivery_quotes (created_by_user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE INDEX ix_delivery_quotes_destination_area_id ON orders.delivery_quotes (destination_area_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE INDEX ix_delivery_quotes_merchant_created ON orders.delivery_quotes (merchant_id, created_at);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE INDEX ix_order_assignments_captain_active ON orders.order_assignments (captain_user_id, ended_at);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE UNIQUE INDEX uq_order_assignments_active_order ON orders.order_assignments (order_id) WHERE ended_at IS NULL;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE INDEX ix_orders_created_by_user_id ON orders.orders (created_by_user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE INDEX ix_orders_destination_area_id ON orders.orders (destination_area_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE INDEX ix_orders_merchant_created ON orders.orders (merchant_id, created_at);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE INDEX ix_orders_pickup_location_id ON orders.orders (pickup_location_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE UNIQUE INDEX uq_orders_order_number ON orders.orders (order_number);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    CREATE UNIQUE INDEX uq_orders_quote_id ON orders.orders (quote_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261206170449_OrdersR4') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261206170449_OrdersR4', '10.0.15');
    END IF;
END $EF$;
COMMIT;

