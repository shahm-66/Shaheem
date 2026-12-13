using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class OrderArrivalCancellationC2 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_order_events_type",
                schema: "orders",
                table: "order_events");

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "cancelled_at",
                schema: "orders",
                table: "orders",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "pickup_arrived_at",
                schema: "orders",
                table: "orders",
                type: "timestamp with time zone",
                nullable: true);

            // No route could cancel before C2, but a row stored as cancelled by hand gets its last
            // update time, so the new cancellation constraint holds for every existing order.
            migrationBuilder.Sql("UPDATE orders.orders SET cancelled_at = updated_at WHERE status = 'cancelled' AND cancelled_at IS NULL;");

            migrationBuilder.AddCheckConstraint(
                name: "ck_orders_arrival_after_created",
                schema: "orders",
                table: "orders",
                sql: "pickup_arrived_at IS NULL OR pickup_arrived_at >= created_at");

            migrationBuilder.AddCheckConstraint(
                name: "ck_orders_cancel_before_arrival",
                schema: "orders",
                table: "orders",
                sql: "cancelled_at IS NULL OR pickup_arrived_at IS NULL");

            migrationBuilder.AddCheckConstraint(
                name: "ck_orders_cancelled_after_created",
                schema: "orders",
                table: "orders",
                sql: "cancelled_at IS NULL OR cancelled_at >= created_at");

            migrationBuilder.AddCheckConstraint(
                name: "ck_orders_cancelled_at",
                schema: "orders",
                table: "orders",
                sql: "(status = 'cancelled') = (cancelled_at IS NOT NULL)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_order_events_type",
                schema: "orders",
                table: "order_events",
                sql: "event_type IN ('offered_privately', 'offer_expired', 'offer_accepted', 'pickup_arrived', 'order_cancelled')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Down refuses (the restored event check fails) once arrival or cancellation history exists,
            // instead of silently deleting it.
            migrationBuilder.DropCheckConstraint(
                name: "ck_orders_arrival_after_created",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropCheckConstraint(
                name: "ck_orders_cancel_before_arrival",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropCheckConstraint(
                name: "ck_orders_cancelled_after_created",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropCheckConstraint(
                name: "ck_orders_cancelled_at",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropCheckConstraint(
                name: "ck_order_events_type",
                schema: "orders",
                table: "order_events");

            migrationBuilder.DropColumn(
                name: "cancelled_at",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropColumn(
                name: "pickup_arrived_at",
                schema: "orders",
                table: "orders");

            migrationBuilder.AddCheckConstraint(
                name: "ck_order_events_type",
                schema: "orders",
                table: "order_events",
                sql: "event_type IN ('offered_privately', 'offer_expired', 'offer_accepted')");
        }
    }
}
