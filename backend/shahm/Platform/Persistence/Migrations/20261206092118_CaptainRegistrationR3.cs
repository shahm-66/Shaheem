using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <summary>
    /// R3: Captain self-registration with Admin review (D-A103). Additive only: one new table
    /// <c>accounts.captain_registration_requests</c> linked to a pre-approval identity in
    /// <c>auth.users</c>; R1/R2 tables, rows and existing Captain accounts are unchanged (existing
    /// Captains never had a request row and keep signing in through the same predicate).
    /// </summary>
    public partial class CaptainRegistrationR3 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "captain_registration_requests",
                schema: "accounts",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    full_name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    phone_number = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    submitted_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    reviewed_by_user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    decided_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    submission_operation_id = table.Column<Guid>(type: "uuid", nullable: false),
                    submission_fingerprint = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    proof_digest = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_captain_registration_requests", x => x.id);
                    table.CheckConstraint("ck_captain_registration_decision", "(status = 'pending' AND reviewed_by_user_id IS NULL AND decided_at IS NULL) OR (status <> 'pending' AND reviewed_by_user_id IS NOT NULL AND decided_at IS NOT NULL AND decided_at >= submitted_at)");
                    table.CheckConstraint("ck_captain_registration_digests", "proof_digest ~ '^[0-9a-f]{64}$' AND submission_fingerprint ~ '^[0-9a-f]{64}$'");
                    table.CheckConstraint("ck_captain_registration_full_name", "btrim(full_name) <> ''");
                    table.CheckConstraint("ck_captain_registration_phone", "phone_number ~ '^[0-9]{10}$'");
                    table.CheckConstraint("ck_captain_registration_status", "status IN ('pending', 'approved', 'rejected')");
                    table.ForeignKey(
                        name: "fk_captain_registration_reviewer",
                        column: x => x.reviewed_by_user_id,
                        principalSchema: "auth",
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_captain_registration_user",
                        column: x => x.user_id,
                        principalSchema: "auth",
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_captain_registration_pending_queue",
                schema: "accounts",
                table: "captain_registration_requests",
                columns: new[] { "submitted_at", "id" },
                filter: "status = 'pending'");

            migrationBuilder.CreateIndex(
                name: "ix_captain_registration_requests_reviewed_by_user_id",
                schema: "accounts",
                table: "captain_registration_requests",
                column: "reviewed_by_user_id");

            migrationBuilder.CreateIndex(
                name: "uq_captain_registration_operation",
                schema: "accounts",
                table: "captain_registration_requests",
                column: "submission_operation_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "uq_captain_registration_user",
                schema: "accounts",
                table: "captain_registration_requests",
                column: "user_id",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "captain_registration_requests",
                schema: "accounts");
        }
    }
}
