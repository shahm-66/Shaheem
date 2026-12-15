using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <summary>
    /// R12: hardens the R11 database write guard (D-A129, D-P65 open) without a table or column change. R11 is already applied
    /// to a persistent development database, so it stays as it is and this migration replaces its trigger function. On a
    /// database not marked synthetic, an UPDATE may change only the listed columns; every other column of the row is compared
    /// as a whole (<c>to_jsonb(NEW)</c> against <c>to_jsonb(OLD)</c>), so identity, ownership, snapshots, customer data and
    /// history stay immutable, including columns added later:
    /// <list type="bullet">
    /// <item><c>orders.orders</c>: <c>status</c> with <c>updated_at</c>; <c>cancelled_at</c> only when cancelling. Cancel from
    /// pending_dispatch, awaiting_captain, offered_privately, accepted, heading_to_pickup or dispatch_expired, before the first
    /// arrival (D-A91); back to pending_dispatch from offered_privately or awaiting_captain (expiry); dispatch_expired from any
    /// status (R11 behaviour kept: no approved source states). Setting or clearing <c>pickup_arrived_at</c> is refused.</item>
    /// <item><c>dispatch.order_offers</c>: open → expired setting <c>responded_at</c>, or open → withdrawn setting
    /// <c>withdrawn_at</c>; nothing else.</item>
    /// <item><c>orders.order_assignments</c>: <c>ended_at</c> from null to a time; never reopened, rewritten or retargeted.</item>
    /// <item><c>orders.order_events</c>: inserting offered_privately, offer_accepted or pickup_arrived is refused, and the
    /// history is append-only: UPDATE and DELETE are refused too (the trigger now fires on them).</item>
    /// </list>
    /// <c>OrderWriteRules</c> in the API mirrors this text and <c>OrderWriteDatabaseGuardTests</c> runs both. Down restores the
    /// R11 function and the INSERT-only events trigger.
    /// </summary>
    public partial class OrderWriteGuardHardeningR12 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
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
                """);
            migrationBuilder.Sql("""
                DROP TRIGGER trg_order_events_real_order_guard ON orders.order_events;
                CREATE TRIGGER trg_order_events_real_order_guard BEFORE INSERT OR UPDATE OR DELETE ON orders.order_events
                    FOR EACH ROW EXECUTE FUNCTION system.shahm_refuse_order_work_unless_synthetic();
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DROP TRIGGER trg_order_events_real_order_guard ON orders.order_events;
                CREATE TRIGGER trg_order_events_real_order_guard BEFORE INSERT ON orders.order_events
                    FOR EACH ROW EXECUTE FUNCTION system.shahm_refuse_order_work_unless_synthetic();
                """);
            migrationBuilder.Sql("""
                CREATE OR REPLACE FUNCTION system.shahm_refuse_order_work_unless_synthetic() RETURNS trigger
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
                """);
        }
    }
}
