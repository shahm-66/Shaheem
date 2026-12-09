using System;
using Microsoft.EntityFrameworkCore.Migrations;
using NetTopologySuite.Geometries;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <summary>
    /// R4: Merchant order creation (owner decisions 2026-12-06, Slice B). Adds the display-number
    /// sequences and backfills <c>auth.users.user_number</c>; creates <c>orders.delivery_quotes</c>
    /// (server-issued fee quotes), <c>orders.orders</c> (immediate orders with the honored fee snapshot
    /// and the goods amount as entered) and <c>orders.order_assignments</c> (no creating route yet).
    /// Existing tables and rows are otherwise unchanged.
    /// </summary>
    public partial class OrdersR4 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "orders");

            migrationBuilder.CreateSequence(
                name: "order_number_seq",
                schema: "orders",
                startValue: 10001L);

            migrationBuilder.CreateSequence(
                name: "user_number_seq",
                schema: "auth",
                startValue: 1001L);

            // Backfill (Slice B §3): every existing account gets one stable number in creation order
            // (created_at, then id), starting at 1001. The sequence then continues after the highest
            // number, and only afterwards becomes the column default and NOT NULL.
            migrationBuilder.AddColumn<long>(
                name: "user_number",
                schema: "auth",
                table: "users",
                type: "bigint",
                nullable: true);

            migrationBuilder.Sql("""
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
                """);

            migrationBuilder.CreateTable(
                name: "delivery_quotes",
                schema: "orders",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    merchant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    destination_area_id = table.Column<Guid>(type: "uuid", nullable: false),
                    delivery_fee_fils = table.Column<long>(type: "bigint", nullable: false),
                    created_by_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    expires_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_delivery_quotes", x => x.id);
                    table.CheckConstraint("ck_delivery_quotes_expiry", "expires_at > created_at");
                    table.CheckConstraint("ck_delivery_quotes_fee_positive", "delivery_fee_fils > 0");
                    table.CheckConstraint("ck_delivery_quotes_fee_step", "delivery_fee_fils % 500 = 0");
                    table.ForeignKey(
                        name: "fk_delivery_quotes_created_by",
                        column: x => x.created_by_user_id,
                        principalSchema: "auth",
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_delivery_quotes_destination_area",
                        column: x => x.destination_area_id,
                        principalSchema: "reference",
                        principalTable: "areas",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_delivery_quotes_merchant",
                        column: x => x.merchant_id,
                        principalSchema: "accounts",
                        principalTable: "merchants",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "orders",
                schema: "orders",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    order_number = table.Column<long>(type: "bigint", nullable: false, defaultValueSql: "nextval('orders.order_number_seq')"),
                    merchant_id = table.Column<Guid>(type: "uuid", nullable: false),
                    created_by_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    pickup_location_id = table.Column<Guid>(type: "uuid", nullable: false),
                    destination_area_id = table.Column<Guid>(type: "uuid", nullable: false),
                    quote_id = table.Column<Guid>(type: "uuid", nullable: false),
                    order_kind = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    status = table.Column<string>(type: "character varying(30)", maxLength: 30, nullable: false),
                    merchant_name_snapshot = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    pickup_point_snapshot = table.Column<Point>(type: "geography(Point,4326)", nullable: false),
                    destination_label_snapshot = table.Column<string>(type: "text", nullable: false),
                    customer_name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    customer_phone = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: true),
                    delivery_notes = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    delivery_fee_fils = table.Column<long>(type: "bigint", nullable: false),
                    goods_amount_fils = table.Column<long>(type: "bigint", nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_orders", x => x.id);
                    table.CheckConstraint("ck_orders_customer_name_not_blank", "customer_name IS NULL OR btrim(customer_name) <> ''");
                    table.CheckConstraint("ck_orders_customer_phone", "customer_phone IS NULL OR customer_phone ~ '^07[0-9]{8}$'");
                    table.CheckConstraint("ck_orders_delivery_notes_not_blank", "delivery_notes IS NULL OR btrim(delivery_notes) <> ''");
                    table.CheckConstraint("ck_orders_fee_positive", "delivery_fee_fils > 0");
                    table.CheckConstraint("ck_orders_fee_step", "delivery_fee_fils % 500 = 0");
                    table.CheckConstraint("ck_orders_goods_amount_range", "goods_amount_fils IS NULL OR goods_amount_fils BETWEEN 0 AND 99999999");
                    table.CheckConstraint("ck_orders_kind", "order_kind IN ('instant', 'scheduled')");
                    table.CheckConstraint("ck_orders_merchant_name_not_blank", "btrim(merchant_name_snapshot) <> ''");
                    table.CheckConstraint("ck_orders_order_number_positive", "order_number > 0");
                    table.CheckConstraint("ck_orders_status", "status IN ('pending_dispatch', 'awaiting_captain', 'offered_privately', 'accepted', 'heading_to_pickup', 'picked_up', 'on_the_way', 'delivered', 'cancelled', 'dispatch_expired')");
                    table.ForeignKey(
                        name: "fk_orders_created_by",
                        column: x => x.created_by_user_id,
                        principalSchema: "auth",
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_orders_destination_area",
                        column: x => x.destination_area_id,
                        principalSchema: "reference",
                        principalTable: "areas",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_orders_merchant",
                        column: x => x.merchant_id,
                        principalSchema: "accounts",
                        principalTable: "merchants",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_orders_pickup_location",
                        column: x => x.pickup_location_id,
                        principalSchema: "accounts",
                        principalTable: "merchant_pickup_locations",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_orders_quote",
                        column: x => x.quote_id,
                        principalSchema: "orders",
                        principalTable: "delivery_quotes",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "order_assignments",
                schema: "orders",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    order_id = table.Column<Guid>(type: "uuid", nullable: false),
                    captain_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    assigned_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    ended_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_order_assignments", x => x.id);
                    table.CheckConstraint("ck_order_assignments_ended_after_assigned", "ended_at IS NULL OR ended_at >= assigned_at");
                    table.ForeignKey(
                        name: "fk_order_assignments_captain",
                        column: x => x.captain_user_id,
                        principalSchema: "accounts",
                        principalTable: "captains",
                        principalColumn: "user_id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_order_assignments_order",
                        column: x => x.order_id,
                        principalSchema: "orders",
                        principalTable: "orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "uq_users_user_number",
                schema: "auth",
                table: "users",
                column: "user_number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_delivery_quotes_created_by_user_id",
                schema: "orders",
                table: "delivery_quotes",
                column: "created_by_user_id");

            migrationBuilder.CreateIndex(
                name: "ix_delivery_quotes_destination_area_id",
                schema: "orders",
                table: "delivery_quotes",
                column: "destination_area_id");

            migrationBuilder.CreateIndex(
                name: "ix_delivery_quotes_merchant_created",
                schema: "orders",
                table: "delivery_quotes",
                columns: new[] { "merchant_id", "created_at" });

            migrationBuilder.CreateIndex(
                name: "ix_order_assignments_captain_active",
                schema: "orders",
                table: "order_assignments",
                columns: new[] { "captain_user_id", "ended_at" });

            migrationBuilder.CreateIndex(
                name: "uq_order_assignments_active_order",
                schema: "orders",
                table: "order_assignments",
                column: "order_id",
                unique: true,
                filter: "ended_at IS NULL");

            migrationBuilder.CreateIndex(
                name: "ix_orders_created_by_user_id",
                schema: "orders",
                table: "orders",
                column: "created_by_user_id");

            migrationBuilder.CreateIndex(
                name: "ix_orders_destination_area_id",
                schema: "orders",
                table: "orders",
                column: "destination_area_id");

            migrationBuilder.CreateIndex(
                name: "ix_orders_merchant_created",
                schema: "orders",
                table: "orders",
                columns: new[] { "merchant_id", "created_at" });

            migrationBuilder.CreateIndex(
                name: "ix_orders_pickup_location_id",
                schema: "orders",
                table: "orders",
                column: "pickup_location_id");

            migrationBuilder.CreateIndex(
                name: "uq_orders_order_number",
                schema: "orders",
                table: "orders",
                column: "order_number",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "uq_orders_quote_id",
                schema: "orders",
                table: "orders",
                column: "quote_id",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "order_assignments",
                schema: "orders");

            migrationBuilder.DropTable(
                name: "orders",
                schema: "orders");

            migrationBuilder.DropTable(
                name: "delivery_quotes",
                schema: "orders");

            migrationBuilder.DropIndex(
                name: "uq_users_user_number",
                schema: "auth",
                table: "users");

            migrationBuilder.DropColumn(
                name: "user_number",
                schema: "auth",
                table: "users");

            migrationBuilder.DropSequence(
                name: "order_number_seq",
                schema: "orders");

            migrationBuilder.DropSequence(
                name: "user_number_seq",
                schema: "auth");
        }
    }
}
