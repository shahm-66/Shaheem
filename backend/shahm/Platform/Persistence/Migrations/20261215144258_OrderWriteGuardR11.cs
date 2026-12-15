using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <summary>
    /// R11 (D-A129): the database-side part of the real-order restriction (D-P65 open). Order work can be created or advanced
    /// only in a database marked synthetic in its own cluster (the same v2 marker the API checks:
    /// <c>shahm-synthetic-v2:&lt;database&gt;:&lt;pg_control_system().system_identifier&gt;</c>). Elsewhere a BEFORE trigger refuses,
    /// with SQLSTATE <c>SH065</c>, whatever writes it: EF saves, bulk updates, raw SQL, any login that cannot drop or disable the
    /// trigger (only a table owner or superuser can). Refused: inserting an order, offer or assignment; an order status change
    /// that is not a cancellation or expiry; setting the arrival time; accepting an offer; reopening or re-targeting an
    /// assignment; inserting an offer, acceptance or arrival event. Allowed everywhere: cancellation, expiry, their events, and
    /// every other table. The rule text is frozen here; <c>OrderWriteRules</c> in the API mirrors it and a test runs both.
    /// Only the marker layer is known to the database: build, environment, listener and request layers stay in the API.
    /// A restore loads data before triggers (pg_dump post-data), so restoring a backup into a new database still works.
    /// Down drops the triggers and both functions.
    /// </summary>
    public partial class OrderWriteGuardR11 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                CREATE FUNCTION system.shahm_database_is_synthetic() RETURNS boolean
                LANGUAGE sql STABLE SET search_path = pg_catalog AS $fn$
                    SELECT coalesce(shobj_description(d.oid, 'pg_database'), '')
                           = 'shahm-synthetic-v2:' || d.datname || ':' || (SELECT system_identifier FROM pg_control_system())::text
                    FROM pg_database d WHERE d.datname = current_database()
                $fn$;
                """);
            migrationBuilder.Sql("""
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
                """);
            migrationBuilder.Sql("""
                CREATE TRIGGER trg_orders_real_order_guard BEFORE INSERT OR UPDATE ON orders.orders
                    FOR EACH ROW EXECUTE FUNCTION system.shahm_refuse_order_work_unless_synthetic();
                CREATE TRIGGER trg_order_offers_real_order_guard BEFORE INSERT OR UPDATE ON dispatch.order_offers
                    FOR EACH ROW EXECUTE FUNCTION system.shahm_refuse_order_work_unless_synthetic();
                CREATE TRIGGER trg_order_assignments_real_order_guard BEFORE INSERT OR UPDATE ON orders.order_assignments
                    FOR EACH ROW EXECUTE FUNCTION system.shahm_refuse_order_work_unless_synthetic();
                CREATE TRIGGER trg_order_events_real_order_guard BEFORE INSERT ON orders.order_events
                    FOR EACH ROW EXECUTE FUNCTION system.shahm_refuse_order_work_unless_synthetic();
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DROP TRIGGER IF EXISTS trg_order_events_real_order_guard ON orders.order_events;
                DROP TRIGGER IF EXISTS trg_order_assignments_real_order_guard ON orders.order_assignments;
                DROP TRIGGER IF EXISTS trg_order_offers_real_order_guard ON dispatch.order_offers;
                DROP TRIGGER IF EXISTS trg_orders_real_order_guard ON orders.orders;
                DROP FUNCTION IF EXISTS system.shahm_refuse_order_work_unless_synthetic();
                DROP FUNCTION IF EXISTS system.shahm_database_is_synthetic();
                """);
        }
    }
}
