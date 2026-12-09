using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class FinanceRechargeMethodOptionalR6 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_wallet_recharges_transfer_method",
                schema: "finance",
                table: "wallet_recharges");

            migrationBuilder.AlterColumn<string>(
                name: "transfer_method",
                schema: "finance",
                table: "wallet_recharges",
                type: "character varying(32)",
                maxLength: 32,
                nullable: true,
                oldClrType: typeof(string),
                oldType: "character varying(32)",
                oldMaxLength: 32);

            migrationBuilder.AddCheckConstraint(
                name: "ck_wallet_recharges_transfer_method",
                schema: "finance",
                table: "wallet_recharges",
                sql: "transfer_method IS NULL OR transfer_method IN ('cliq', 'bank_transfer', 'e_wallet')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_wallet_recharges_transfer_method",
                schema: "finance",
                table: "wallet_recharges");

            migrationBuilder.AlterColumn<string>(
                name: "transfer_method",
                schema: "finance",
                table: "wallet_recharges",
                type: "character varying(32)",
                maxLength: 32,
                nullable: false,
                defaultValue: "",
                oldClrType: typeof(string),
                oldType: "character varying(32)",
                oldMaxLength: 32,
                oldNullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_wallet_recharges_transfer_method",
                schema: "finance",
                table: "wallet_recharges",
                sql: "transfer_method IN ('cliq', 'bank_transfer', 'e_wallet')");
        }
    }
}
