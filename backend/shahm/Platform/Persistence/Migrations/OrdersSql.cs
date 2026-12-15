namespace Shahm.Platform.Persistence.Migrations;

/// <summary>
/// Raw SQL used by the <c>OrdersCommissionSnapshotImmutableR10</c> migration for objects EF Core cannot model.
/// </summary>
internal static class OrdersSql
{
    /// <summary>
    /// D-A116: an order's commission snapshot never changes after the order is inserted. Any UPDATE that
    /// changes one of the three snapshot columns is refused, whoever runs it and whatever the grants:
    /// set → other value, set → NULL, and NULL (an order from before snapshots) → set. Every other column
    /// stays updatable. <c>IS DISTINCT FROM</c> compares NULLs as values. Raised as a named check
    /// violation, like <c>ck_areas_single_level</c>. Only the table owner can disable the trigger.
    /// </summary>
    public const string CreateCommissionSnapshotImmutableTrigger = """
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
        """;

    /// <summary>Removes only the protection; the snapshot columns and their values stay.</summary>
    public const string DropCommissionSnapshotImmutableTrigger = """
        DROP TRIGGER IF EXISTS trg_orders_commission_snapshot_immutable ON orders.orders;
        DROP FUNCTION IF EXISTS orders.orders_commission_snapshot_immutable();
        """;
}
