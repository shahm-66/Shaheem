using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class FinanceWalletR5 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "wallet_recharges",
                schema: "finance",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    wallet_id = table.Column<Guid>(type: "uuid", nullable: false),
                    amount_fils = table.Column<long>(type: "bigint", nullable: false),
                    transfer_method = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    external_reference = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    confirmed_by_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    confirmed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_wallet_recharges", x => x.id);
                    table.CheckConstraint("ck_wallet_recharges_amount_positive", "amount_fils > 0");
                    table.CheckConstraint("ck_wallet_recharges_reference_length", "external_reference IS NULL OR char_length(external_reference) BETWEEN 1 AND 100");
                    table.CheckConstraint("ck_wallet_recharges_transfer_method", "transfer_method IN ('cliq', 'bank_transfer', 'e_wallet')");
                    table.ForeignKey(
                        name: "fk_wallet_recharges_confirmed_by",
                        column: x => x.confirmed_by_user_id,
                        principalSchema: "auth",
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_wallet_recharges_wallet",
                        column: x => x.wallet_id,
                        principalSchema: "finance",
                        principalTable: "wallets",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "wallet_entries",
                schema: "finance",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    wallet_id = table.Column<Guid>(type: "uuid", nullable: false),
                    entry_type = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    delta_fils = table.Column<long>(type: "bigint", nullable: false),
                    order_id = table.Column<Guid>(type: "uuid", nullable: true),
                    recharge_id = table.Column<Guid>(type: "uuid", nullable: true),
                    financial_effect_id = table.Column<Guid>(type: "uuid", nullable: false),
                    actor_user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    reason = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_wallet_entries", x => x.id);
                    table.CheckConstraint("ck_wallet_entries_adjustment_shape", "entry_type <> 'manual_adjustment' OR (delta_fils <> 0 AND actor_user_id IS NOT NULL AND reason IS NOT NULL AND recharge_id IS NULL AND order_id IS NULL)");
                    table.CheckConstraint("ck_wallet_entries_commission_shape", "entry_type <> 'commission_debit' OR (delta_fils <= 0 AND order_id IS NOT NULL AND recharge_id IS NULL)");
                    table.CheckConstraint("ck_wallet_entries_reason_length", "reason IS NULL OR char_length(reason) BETWEEN 1 AND 500");
                    table.CheckConstraint("ck_wallet_entries_recharge_shape", "entry_type <> 'recharge_credit' OR (delta_fils > 0 AND recharge_id IS NOT NULL AND order_id IS NULL AND actor_user_id IS NOT NULL)");
                    table.CheckConstraint("ck_wallet_entries_type", "entry_type IN ('recharge_credit', 'commission_debit', 'manual_adjustment')");
                    table.ForeignKey(
                        name: "fk_wallet_entries_actor",
                        column: x => x.actor_user_id,
                        principalSchema: "auth",
                        principalTable: "users",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_wallet_entries_order",
                        column: x => x.order_id,
                        principalSchema: "orders",
                        principalTable: "orders",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_wallet_entries_recharge",
                        column: x => x.recharge_id,
                        principalSchema: "finance",
                        principalTable: "wallet_recharges",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "fk_wallet_entries_wallet",
                        column: x => x.wallet_id,
                        principalSchema: "finance",
                        principalTable: "wallets",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "ix_wallet_entries_actor_user_id",
                schema: "finance",
                table: "wallet_entries",
                column: "actor_user_id");

            migrationBuilder.CreateIndex(
                name: "ix_wallet_entries_wallet_created",
                schema: "finance",
                table: "wallet_entries",
                columns: new[] { "wallet_id", "created_at" },
                descending: new[] { false, true });

            migrationBuilder.CreateIndex(
                name: "uq_wallet_entries_commission_order",
                schema: "finance",
                table: "wallet_entries",
                column: "order_id",
                unique: true,
                filter: "entry_type = 'commission_debit'");

            migrationBuilder.CreateIndex(
                name: "uq_wallet_entries_financial_effect",
                schema: "finance",
                table: "wallet_entries",
                column: "financial_effect_id",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "uq_wallet_entries_recharge",
                schema: "finance",
                table: "wallet_entries",
                column: "recharge_id",
                unique: true,
                filter: "recharge_id IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ix_wallet_recharges_confirmed_by_user_id",
                schema: "finance",
                table: "wallet_recharges",
                column: "confirmed_by_user_id");

            migrationBuilder.CreateIndex(
                name: "ix_wallet_recharges_wallet_confirmed",
                schema: "finance",
                table: "wallet_recharges",
                columns: new[] { "wallet_id", "confirmed_at" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "wallet_entries",
                schema: "finance");

            migrationBuilder.DropTable(
                name: "wallet_recharges",
                schema: "finance");
        }
    }
}
