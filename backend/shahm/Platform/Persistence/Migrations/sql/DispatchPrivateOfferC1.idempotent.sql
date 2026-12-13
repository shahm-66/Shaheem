START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
        IF NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname = 'dispatch') THEN
            CREATE SCHEMA dispatch;
        END IF;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    ALTER TABLE orders.order_assignments ADD actor_user_id uuid;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    ALTER TABLE orders.order_assignments ADD offer_id uuid;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    ALTER TABLE orders.order_assignments ADD start_reason character varying(30);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE TABLE tracking.captain_latest_locations (
        captain_user_id uuid NOT NULL,
        session_id uuid NOT NULL,
        point geography(Point,4326) NOT NULL,
        accuracy_m double precision NOT NULL,
        captured_at timestamp with time zone NOT NULL,
        received_at timestamp with time zone NOT NULL,
        CONSTRAINT pk_captain_latest_locations PRIMARY KEY (captain_user_id),
        CONSTRAINT ck_captain_latest_locations_accuracy CHECK (accuracy_m > 0),
        CONSTRAINT fk_captain_latest_locations_captain FOREIGN KEY (captain_user_id) REFERENCES accounts.captains (user_id) ON DELETE RESTRICT,
        CONSTRAINT fk_captain_latest_locations_session FOREIGN KEY (session_id) REFERENCES auth.user_sessions (id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE TABLE dispatch.order_offers (
        id uuid NOT NULL,
        order_id uuid NOT NULL,
        captain_user_id uuid NOT NULL,
        offer_mode character varying(20) NOT NULL,
        status character varying(20) NOT NULL,
        created_by_user_id uuid NOT NULL,
        created_at timestamp with time zone NOT NULL,
        expires_at timestamp with time zone NOT NULL,
        responded_at timestamp with time zone,
        withdrawn_at timestamp with time zone,
        CONSTRAINT pk_order_offers PRIMARY KEY (id),
        CONSTRAINT ck_order_offers_expiry CHECK (expires_at > created_at),
        CONSTRAINT ck_order_offers_mode CHECK (offer_mode IN ('admin_private')),
        CONSTRAINT ck_order_offers_responded CHECK ((status IN ('accepted', 'expired')) = (responded_at IS NOT NULL)),
        CONSTRAINT ck_order_offers_status CHECK (status IN ('open', 'accepted', 'expired', 'withdrawn')),
        CONSTRAINT ck_order_offers_withdrawn CHECK ((status = 'withdrawn') = (withdrawn_at IS NOT NULL)),
        CONSTRAINT fk_order_offers_captain FOREIGN KEY (captain_user_id) REFERENCES accounts.captains (user_id) ON DELETE RESTRICT,
        CONSTRAINT fk_order_offers_created_by FOREIGN KEY (created_by_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT,
        CONSTRAINT fk_order_offers_order FOREIGN KEY (order_id) REFERENCES orders.orders (id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE TABLE orders.order_events (
        id uuid NOT NULL,
        order_id uuid NOT NULL,
        event_type character varying(40) NOT NULL,
        actor_user_id uuid,
        offer_id uuid,
        assignment_id uuid,
        occurred_at timestamp with time zone NOT NULL,
        CONSTRAINT pk_order_events PRIMARY KEY (id),
        CONSTRAINT ck_order_events_type CHECK (event_type IN ('offered_privately', 'offer_expired', 'offer_accepted')),
        CONSTRAINT fk_order_events_actor FOREIGN KEY (actor_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT,
        CONSTRAINT fk_order_events_assignment FOREIGN KEY (assignment_id) REFERENCES orders.order_assignments (id) ON DELETE RESTRICT,
        CONSTRAINT fk_order_events_offer FOREIGN KEY (offer_id) REFERENCES dispatch.order_offers (id) ON DELETE RESTRICT,
        CONSTRAINT fk_order_events_order FOREIGN KEY (order_id) REFERENCES orders.orders (id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE INDEX ix_order_assignments_actor_user_id ON orders.order_assignments (actor_user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE UNIQUE INDEX uq_order_assignments_active_captain ON orders.order_assignments (captain_user_id) WHERE ended_at IS NULL;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE UNIQUE INDEX uq_order_assignments_offer ON orders.order_assignments (offer_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    ALTER TABLE orders.order_assignments ADD CONSTRAINT ck_order_assignments_start_reason CHECK (start_reason IS NULL OR start_reason IN ('private_offer'));
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE INDEX ix_captain_latest_locations_session ON tracking.captain_latest_locations (session_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE INDEX ix_order_events_actor_user_id ON orders.order_events (actor_user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE INDEX ix_order_events_assignment_id ON orders.order_events (assignment_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE INDEX ix_order_events_offer_id ON orders.order_events (offer_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE INDEX ix_order_events_order_occurred ON orders.order_events (order_id, occurred_at);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE INDEX ix_order_offers_captain_status ON dispatch.order_offers (captain_user_id, status);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE INDEX ix_order_offers_created_by_user_id ON dispatch.order_offers (created_by_user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE INDEX ix_order_offers_order_created ON dispatch.order_offers (order_id, created_at);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    CREATE UNIQUE INDEX uq_order_offers_open_order ON dispatch.order_offers (order_id) WHERE status = 'open';
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    ALTER TABLE orders.order_assignments ADD CONSTRAINT fk_order_assignments_actor FOREIGN KEY (actor_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    ALTER TABLE orders.order_assignments ADD CONSTRAINT fk_order_assignments_offer FOREIGN KEY (offer_id) REFERENCES dispatch.order_offers (id) ON DELETE RESTRICT;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261211224107_DispatchPrivateOfferC1') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261211224107_DispatchPrivateOfferC1', '10.0.15');
    END IF;
END $EF$;
COMMIT;

