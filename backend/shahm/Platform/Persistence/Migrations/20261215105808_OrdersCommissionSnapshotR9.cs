using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <summary>
    /// D-A116: the commission snapshot on <c>orders.orders</c>. Additive and nullable; existing orders keep
    /// NULL (historical commission unknown) and nothing is backfilled from the current rate.
    /// <para><b>Down is destructive:</b> it drops every stored snapshot. It is a development rollback, not
    /// a production one: once orders carry snapshots they cannot be rebuilt from the current rate.</para>
    /// </summary>
    public partial class OrdersCommissionSnapshotR9 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "commission_amount_fils_snapshot",
                schema: "orders",
                table: "orders",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "commission_rate_bps_snapshot",
                schema: "orders",
                table: "orders",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "commission_rate_effective_from_snapshot",
                schema: "orders",
                table: "orders",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_orders_commission_amount_non_negative",
                schema: "orders",
                table: "orders",
                sql: "commission_amount_fils_snapshot IS NULL OR commission_amount_fils_snapshot >= 0");

            migrationBuilder.AddCheckConstraint(
                name: "ck_orders_commission_rate_non_negative",
                schema: "orders",
                table: "orders",
                sql: "commission_rate_bps_snapshot IS NULL OR commission_rate_bps_snapshot >= 0");

            migrationBuilder.AddCheckConstraint(
                name: "ck_orders_commission_snapshot_complete",
                schema: "orders",
                table: "orders",
                sql: "(commission_rate_bps_snapshot IS NULL AND commission_amount_fils_snapshot IS NULL AND commission_rate_effective_from_snapshot IS NULL) OR (commission_rate_bps_snapshot IS NOT NULL AND commission_amount_fils_snapshot IS NOT NULL AND commission_rate_effective_from_snapshot IS NOT NULL)");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_orders_commission_amount_non_negative",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropCheckConstraint(
                name: "ck_orders_commission_rate_non_negative",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropCheckConstraint(
                name: "ck_orders_commission_snapshot_complete",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropColumn(
                name: "commission_amount_fils_snapshot",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropColumn(
                name: "commission_rate_bps_snapshot",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropColumn(
                name: "commission_rate_effective_from_snapshot",
                schema: "orders",
                table: "orders");
        }
    }
}
