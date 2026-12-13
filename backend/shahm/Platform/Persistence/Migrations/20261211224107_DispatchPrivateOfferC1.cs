using System;
using Microsoft.EntityFrameworkCore.Migrations;
using NetTopologySuite.Geometries;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class DispatchPrivateOfferC1 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "dispatch");

            migrationBuilder.AddColumn<Guid>(
                name: "actor_user_id",
                schema: "orders",
                table: "order_assignments",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "offer_id",
                schema: "orders",
                table: "order_assignments",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "start_reason",
                schema: "orders",
                table: "order_assignments",
                type: "character varying(30)",
                maxLength: 30,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "captain_latest_locations",
                schema: "tracking",
                columns: table => new
                {
                    captain_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    session_id = table.Column<Guid>(type: "uuid", nullable: false),
                    point = table.Column<Point>(type: "geography(Point,4326)", nullable: false),
                    accuracy_m = table.Column<double>(type: "double precision", nullable: false),
                    captured_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    received_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_captain_latest_locations", x => x.captain_user_id);
                    table.CheckConstraint("ck_captain_latest_locations_accuracy", "accuracy_m > 0");
                    table.ForeignKey(
                        name: "fk_captain_latest_locations_captain",
                        column: x => x.captain_user_id,
                        principalSchema: "accounts",
                        principalTable: "captains",
                        principalColumn: "user_id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_captain_latest_locations_session",
                        column: x => x.session_id,
                        principalSchema: "auth",
                        principalTable: "user_sessions",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "order_offers",
                schema: "dispatch",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    order_id = table.Column<Guid>(type: "uuid", nullable: false),
                    captain_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    offer_mode = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    created_by_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    expires_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    responded_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    withdrawn_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_order_offers", x => x.id);
                    table.CheckConstraint("ck_order_offers_expiry", "expires_at > created_at");
                    table.CheckConstraint("ck_order_offers_mode", "offer_mode IN ('admin_private')");
                    table.CheckConstraint("ck_order_offers_responded", "(status IN ('accepted', 'expired')) = (responded_at IS NOT NULL)");
                    table.CheckConstraint("ck_order_offers_status", "status IN ('open', 'accepted', 'expired', 'withdrawn')");
                    table.CheckConstraint("ck_order_offers_withdrawn", "(status = 'withdrawn') = (withdrawn_at IS NOT NULL)");
                    table.ForeignKey(
                        name: "fk_order_offers_captain",
                        column: x => x.captain_user_id,
                        principalSchema: "accounts",
                        principalTable: "captains",
                        principalColumn: "user_id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_order_offers_created_by",
                        column: x => x.created_by_user_id,
                        principalSchema: "auth",
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_order_offers_order",
                        column: x => x.order_id,
                        principalSchema: "orders",
                        principalTable: "orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "order_events",
                schema: "orders",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    order_id = table.Column<Guid>(type: "uuid", nullable: false),
                    event_type = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    actor_user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    offer_id = table.Column<Guid>(type: "uuid", nullable: true),
                    assignment_id = table.Column<Guid>(type: "uuid", nullable: true),
                    occurred_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_order_events", x => x.id);
                    table.CheckConstraint("ck_order_events_type", "event_type IN ('offered_privately', 'offer_expired', 'offer_accepted')");
                    table.ForeignKey(
                        name: "fk_order_events_actor",
                        column: x => x.actor_user_id,
                        principalSchema: "auth",
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_order_events_assignment",
                        column: x => x.assignment_id,
                        principalSchema: "orders",
                        principalTable: "order_assignments",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_order_events_offer",
                        column: x => x.offer_id,
                        principalSchema: "dispatch",
                        principalTable: "order_offers",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_order_events_order",
                        column: x => x.order_id,
                        principalSchema: "orders",
                        principalTable: "orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_order_assignments_actor_user_id",
                schema: "orders",
                table: "order_assignments",
                column: "actor_user_id");

            migrationBuilder.CreateIndex(
                name: "uq_order_assignments_active_captain",
                schema: "orders",
                table: "order_assignments",
                column: "captain_user_id",
                unique: true,
                filter: "ended_at IS NULL");

            migrationBuilder.CreateIndex(
                name: "uq_order_assignments_offer",
                schema: "orders",
                table: "order_assignments",
                column: "offer_id",
                unique: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_order_assignments_start_reason",
                schema: "orders",
                table: "order_assignments",
                sql: "start_reason IS NULL OR start_reason IN ('private_offer')");

            migrationBuilder.CreateIndex(
                name: "ix_captain_latest_locations_session",
                schema: "tracking",
                table: "captain_latest_locations",
                column: "session_id");

            migrationBuilder.CreateIndex(
                name: "ix_order_events_actor_user_id",
                schema: "orders",
                table: "order_events",
                column: "actor_user_id");

            migrationBuilder.CreateIndex(
                name: "ix_order_events_assignment_id",
                schema: "orders",
                table: "order_events",
                column: "assignment_id");

            migrationBuilder.CreateIndex(
                name: "ix_order_events_offer_id",
                schema: "orders",
                table: "order_events",
                column: "offer_id");

            migrationBuilder.CreateIndex(
                name: "ix_order_events_order_occurred",
                schema: "orders",
                table: "order_events",
                columns: new[] { "order_id", "occurred_at" });

            migrationBuilder.CreateIndex(
                name: "ix_order_offers_captain_status",
                schema: "dispatch",
                table: "order_offers",
                columns: new[] { "captain_user_id", "status" });

            migrationBuilder.CreateIndex(
                name: "ix_order_offers_created_by_user_id",
                schema: "dispatch",
                table: "order_offers",
                column: "created_by_user_id");

            migrationBuilder.CreateIndex(
                name: "ix_order_offers_order_created",
                schema: "dispatch",
                table: "order_offers",
                columns: new[] { "order_id", "created_at" });

            migrationBuilder.CreateIndex(
                name: "uq_order_offers_open_order",
                schema: "dispatch",
                table: "order_offers",
                column: "order_id",
                unique: true,
                filter: "status = 'open'");

            migrationBuilder.AddForeignKey(
                name: "fk_order_assignments_actor",
                schema: "orders",
                table: "order_assignments",
                column: "actor_user_id",
                principalSchema: "auth",
                principalTable: "users",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "fk_order_assignments_offer",
                schema: "orders",
                table: "order_assignments",
                column: "offer_id",
                principalSchema: "dispatch",
                principalTable: "order_offers",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_order_assignments_actor",
                schema: "orders",
                table: "order_assignments");

            migrationBuilder.DropForeignKey(
                name: "fk_order_assignments_offer",
                schema: "orders",
                table: "order_assignments");

            migrationBuilder.DropTable(
                name: "captain_latest_locations",
                schema: "tracking");

            migrationBuilder.DropTable(
                name: "order_events",
                schema: "orders");

            migrationBuilder.DropTable(
                name: "order_offers",
                schema: "dispatch");

            migrationBuilder.DropIndex(
                name: "ix_order_assignments_actor_user_id",
                schema: "orders",
                table: "order_assignments");

            migrationBuilder.DropIndex(
                name: "uq_order_assignments_active_captain",
                schema: "orders",
                table: "order_assignments");

            migrationBuilder.DropIndex(
                name: "uq_order_assignments_offer",
                schema: "orders",
                table: "order_assignments");

            migrationBuilder.DropCheckConstraint(
                name: "ck_order_assignments_start_reason",
                schema: "orders",
                table: "order_assignments");

            migrationBuilder.DropColumn(
                name: "actor_user_id",
                schema: "orders",
                table: "order_assignments");

            migrationBuilder.DropColumn(
                name: "offer_id",
                schema: "orders",
                table: "order_assignments");

            migrationBuilder.DropColumn(
                name: "start_reason",
                schema: "orders",
                table: "order_assignments");
        }
    }
}
