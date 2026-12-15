using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class FinanceCommissionSettingsR8 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "commission_settings",
                schema: "finance",
                columns: table => new
                {
                    id = table.Column<short>(type: "smallint", nullable: false),
                    commission_rate_bps = table.Column<int>(type: "integer", nullable: false),
                    updated_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    updated_by_user_id = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_commission_settings", x => x.id);
                    table.CheckConstraint("ck_commission_settings_rate", "commission_rate_bps BETWEEN 0 AND 10000");
                    table.CheckConstraint("ck_commission_settings_singleton", "id = 1");
                    table.ForeignKey(
                        name: "fk_commission_settings_updated_by",
                        column: x => x.updated_by_user_id,
                        principalSchema: "auth",
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.InsertData(
                schema: "finance",
                table: "commission_settings",
                columns: new[] { "id", "commission_rate_bps", "updated_at", "updated_by_user_id" },
                values: new object[] { (short)1, 2000, new DateTimeOffset(new DateTime(2026, 12, 12, 0, 0, 0, 0, DateTimeKind.Unspecified), new TimeSpan(0, 0, 0, 0, 0)), null });

            migrationBuilder.CreateIndex(
                name: "ix_commission_settings_updated_by_user_id",
                schema: "finance",
                table: "commission_settings",
                column: "updated_by_user_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "commission_settings",
                schema: "finance");
        }
    }
}
