using System;
using Microsoft.EntityFrameworkCore.Migrations;
using NetTopologySuite.Geometries;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class OrdersAdminExternalR7 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // R7 (D-A114/D-A116): existing rows take origin 'merchant_portal' from the default and NULL in
            // every external column, so the shape check holds without a backfill.
            migrationBuilder.AddColumn<string>(
                name: "destination_address_text",
                schema: "orders",
                table: "orders",
                type: "character varying(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "destination_building_details",
                schema: "orders",
                table: "orders",
                type: "character varying(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "destination_place_id",
                schema: "orders",
                table: "orders",
                type: "character varying(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.AddColumn<Point>(
                name: "destination_point",
                schema: "orders",
                table: "orders",
                type: "geography(Point,4326)",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "origin",
                schema: "orders",
                table: "orders",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "merchant_portal");

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "zone_review_confirmed_at",
                schema: "orders",
                table: "orders",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_orders_origin_created_at",
                schema: "orders",
                table: "orders",
                columns: new[] { "origin", "created_at" },
                descending: new[] { false, true });

            migrationBuilder.AddCheckConstraint(
                name: "ck_orders_admin_external_shape",
                schema: "orders",
                table: "orders",
                sql: "(origin = 'merchant_portal' AND destination_point IS NULL AND destination_address_text IS NULL AND destination_building_details IS NULL AND destination_place_id IS NULL AND zone_review_confirmed_at IS NULL) OR (origin = 'admin_external' AND order_kind = 'instant' AND destination_point IS NOT NULL AND zone_review_confirmed_at IS NOT NULL AND goods_amount_fils IS NULL AND (destination_address_text IS NOT NULL OR destination_building_details IS NOT NULL) AND char_length(coalesce(destination_address_text, '')) + char_length(coalesce(destination_building_details, '')) <= 500)");

            migrationBuilder.AddCheckConstraint(
                name: "ck_orders_destination_address_not_blank",
                schema: "orders",
                table: "orders",
                sql: "destination_address_text IS NULL OR btrim(destination_address_text) <> ''");

            migrationBuilder.AddCheckConstraint(
                name: "ck_orders_destination_building_not_blank",
                schema: "orders",
                table: "orders",
                sql: "destination_building_details IS NULL OR btrim(destination_building_details) <> ''");

            migrationBuilder.AddCheckConstraint(
                name: "ck_orders_origin",
                schema: "orders",
                table: "orders",
                sql: "origin IN ('merchant_portal', 'admin_external')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Down refuses once an Admin external order exists, instead of silently dropping its exact
            // destination and turning it into a Merchant order.
            migrationBuilder.Sql("""
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM orders.orders WHERE origin = 'admin_external') THEN
                        RAISE EXCEPTION 'OrdersAdminExternalR7 down: admin_external orders exist';
                    END IF;
                END $$;
                """);

            migrationBuilder.DropIndex(
                name: "ix_orders_origin_created_at",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropCheckConstraint(
                name: "ck_orders_admin_external_shape",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropCheckConstraint(
                name: "ck_orders_destination_address_not_blank",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropCheckConstraint(
                name: "ck_orders_destination_building_not_blank",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropCheckConstraint(
                name: "ck_orders_origin",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropColumn(
                name: "destination_address_text",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropColumn(
                name: "destination_building_details",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropColumn(
                name: "destination_place_id",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropColumn(
                name: "destination_point",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropColumn(
                name: "origin",
                schema: "orders",
                table: "orders");

            migrationBuilder.DropColumn(
                name: "zone_review_confirmed_at",
                schema: "orders",
                table: "orders");
        }
    }
}
