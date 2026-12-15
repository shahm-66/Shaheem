START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215144258_OrderWriteGuardR11') THEN
    CREATE FUNCTION system.shahm_database_is_synthetic() RETURNS boolean
    LANGUAGE sql STABLE SET search_path = pg_catalog AS $fn$
        SELECT coalesce(shobj_description(d.oid, 'pg_database'), '')
               = 'shahm-synthetic-v2:' || d.datname || ':' || (SELECT system_identifier FROM pg_control_system())::text
        FROM pg_database d WHERE d.datname = current_database()
    $fn$;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215144258_OrderWriteGuardR11') THEN
    CREATE FUNCTION system.shahm_refuse_order_work_unless_synthetic() RETURNS trigger
    LANGUAGE plpgsql SET search_path = pg_catalog AS $fn$
    DECLARE advancing boolean := false;
    BEGIN
        IF TG_TABLE_NAME = 'orders' THEN
            advancing := TG_OP = 'INSERT'
                OR (NEW.status IS DISTINCT FROM OLD.status
                    AND NOT (NEW.status IN ('cancelled', 'dispatch_expired')
                             OR (NEW.status = 'pending_dispatch' AND OLD.status IN ('offered_privately', 'awaiting_captain'))))
                OR (NEW.pickup_arrived_at IS NOT NULL AND NEW.pickup_arrived_at IS DISTINCT FROM OLD.pickup_arrived_at);
        ELSIF TG_TABLE_NAME = 'order_offers' THEN
            advancing := TG_OP = 'INSERT'
                OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status NOT IN ('expired', 'withdrawn'));
        ELSIF TG_TABLE_NAME = 'order_assignments' THEN
            advancing := TG_OP = 'INSERT'
                OR NEW.order_id IS DISTINCT FROM OLD.order_id OR NEW.captain_user_id IS DISTINCT FROM OLD.captain_user_id
                OR NEW.assigned_at IS DISTINCT FROM OLD.assigned_at OR NEW.offer_id IS DISTINCT FROM OLD.offer_id
                OR NEW.start_reason IS DISTINCT FROM OLD.start_reason OR NEW.actor_user_id IS DISTINCT FROM OLD.actor_user_id
                OR (NEW.ended_at IS NULL AND OLD.ended_at IS NOT NULL);
        ELSIF TG_TABLE_NAME = 'order_events' THEN
            advancing := NEW.event_type IN ('offered_privately', 'offer_accepted', 'pickup_arrived');
        END IF;
        IF advancing AND NOT system.shahm_database_is_synthetic() THEN
            RAISE EXCEPTION 'orders_not_enabled: order work is refused on a database that is not marked synthetic (D-P65)'
                USING ERRCODE = 'SH065';
        END IF;
        RETURN NEW;
    END
    $fn$;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215144258_OrderWriteGuardR11') THEN
    CREATE TRIGGER trg_orders_real_order_guard BEFORE INSERT OR UPDATE ON orders.orders
        FOR EACH ROW EXECUTE FUNCTION system.shahm_refuse_order_work_unless_synthetic();
    CREATE TRIGGER trg_order_offers_real_order_guard BEFORE INSERT OR UPDATE ON dispatch.order_offers
        FOR EACH ROW EXECUTE FUNCTION system.shahm_refuse_order_work_unless_synthetic();
    CREATE TRIGGER trg_order_assignments_real_order_guard BEFORE INSERT OR UPDATE ON orders.order_assignments
        FOR EACH ROW EXECUTE FUNCTION system.shahm_refuse_order_work_unless_synthetic();
    CREATE TRIGGER trg_order_events_real_order_guard BEFORE INSERT ON orders.order_events
        FOR EACH ROW EXECUTE FUNCTION system.shahm_refuse_order_work_unless_synthetic();
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215144258_OrderWriteGuardR11') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261215144258_OrderWriteGuardR11', '10.0.16');
    END IF;
END $EF$;
COMMIT;

