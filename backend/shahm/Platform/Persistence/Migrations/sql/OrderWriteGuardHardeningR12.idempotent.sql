START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215163429_OrderWriteGuardHardeningR12') THEN
    CREATE OR REPLACE FUNCTION system.shahm_refuse_order_work_unless_synthetic() RETURNS trigger
    LANGUAGE plpgsql SET search_path = pg_catalog AS $fn$
    DECLARE
        advancing boolean := false;
        changed text[] := '{}';
    BEGIN
        IF TG_OP = 'UPDATE' THEN
            SELECT coalesce(array_agg(n.key ORDER BY n.key), '{}') INTO changed
            FROM jsonb_each(to_jsonb(NEW)) n JOIN jsonb_each(to_jsonb(OLD)) o ON o.key = n.key
            WHERE n.value IS DISTINCT FROM o.value;
        END IF;
        IF TG_TABLE_NAME = 'orders' THEN
            advancing := TG_OP = 'INSERT'
                OR (cardinality(changed) > 0 AND NOT (
                    changed <@ ARRAY['status', 'cancelled_at', 'updated_at']
                    AND 'status' = ANY (changed)
                    AND (NOT 'cancelled_at' = ANY (changed) OR (NEW.status = 'cancelled' AND OLD.cancelled_at IS NULL))
                    AND CASE NEW.status
                            WHEN 'cancelled' THEN OLD.status IN ('pending_dispatch', 'awaiting_captain', 'offered_privately',
                                                                 'accepted', 'heading_to_pickup', 'dispatch_expired')
                                                  AND OLD.pickup_arrived_at IS NULL
                            WHEN 'pending_dispatch' THEN OLD.status IN ('offered_privately', 'awaiting_captain')
                            WHEN 'dispatch_expired' THEN true
                            ELSE false
                        END));
        ELSIF TG_TABLE_NAME = 'order_offers' THEN
            advancing := TG_OP = 'INSERT'
                OR (cardinality(changed) > 0 AND NOT (
                    changed <@ ARRAY['status', 'responded_at', 'withdrawn_at']
                    AND 'status' = ANY (changed)
                    AND OLD.status = 'open'
                    AND CASE NEW.status
                            WHEN 'expired' THEN 'responded_at' = ANY (changed) AND NOT 'withdrawn_at' = ANY (changed)
                                                AND OLD.responded_at IS NULL
                            WHEN 'withdrawn' THEN 'withdrawn_at' = ANY (changed) AND NOT 'responded_at' = ANY (changed)
                                                  AND OLD.withdrawn_at IS NULL
                            ELSE false
                        END));
        ELSIF TG_TABLE_NAME = 'order_assignments' THEN
            advancing := TG_OP = 'INSERT'
                OR (cardinality(changed) > 0 AND NOT (changed = ARRAY['ended_at'] AND OLD.ended_at IS NULL));
        ELSIF TG_TABLE_NAME = 'order_events' THEN
            advancing := TG_OP <> 'INSERT' OR NEW.event_type IN ('offered_privately', 'offer_accepted', 'pickup_arrived');
        END IF;
        IF advancing AND NOT system.shahm_database_is_synthetic() THEN
            RAISE EXCEPTION 'orders_not_enabled: order work is refused on a database that is not marked synthetic (D-P65)'
                USING ERRCODE = 'SH065';
        END IF;
        IF TG_OP = 'DELETE' THEN
            RETURN OLD;
        END IF;
        RETURN NEW;
    END
    $fn$;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215163429_OrderWriteGuardHardeningR12') THEN
    DROP TRIGGER trg_order_events_real_order_guard ON orders.order_events;
    CREATE TRIGGER trg_order_events_real_order_guard BEFORE INSERT OR UPDATE OR DELETE ON orders.order_events
        FOR EACH ROW EXECUTE FUNCTION system.shahm_refuse_order_work_unless_synthetic();
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261215163429_OrderWriteGuardHardeningR12') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261215163429_OrderWriteGuardHardeningR12', '10.0.16');
    END IF;
END $EF$;
COMMIT;

