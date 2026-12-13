using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <summary>
    /// R8 (D-A120): the permanent Captain registration number. Adds <c>accounts.captain_number_seq</c> and
    /// <c>accounts.captains.captain_number</c> (unique, positive), backfills the existing roster in approval order and
    /// continues the sequence after it. No other table changes. Down drops the numbers, so a later upgrade issues them
    /// again from the same backfill rule.
    /// </summary>
    public partial class CaptainNumberR8 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateSequence(
                name: "captain_number_seq",
                schema: "accounts");

            migrationBuilder.AddColumn<long>(
                name: "captain_number",
                schema: "accounts",
                table: "captains",
                type: "bigint",
                nullable: true);

            // Backfill: existing roster rows get 1, 2, 3… in the order they were approved. A Captain approved from a
            // registration uses the recorded decision time; one created directly by an Admin has no decision, so the
            // roster row's creation time stands in; the user id breaks ties.
            migrationBuilder.Sql("""
                UPDATE accounts.captains AS c
                SET captain_number = n.number
                FROM (
                    SELECT k.user_id, row_number() OVER (ORDER BY COALESCE(r.decided_at, k.created_at), k.user_id) AS number
                    FROM accounts.captains AS k
                    LEFT JOIN accounts.captain_registration_requests AS r ON r.user_id = k.user_id AND r.status = 'approved'
                ) AS n
                WHERE c.user_id = n.user_id;
                -- Continue the sequence after the highest number. An UPDATE, not a bare SELECT, so it is also valid inside
                -- the idempotent script's PL/pgSQL blocks. With no Captains no row matches and the sequence starts at 1.
                UPDATE accounts.captains SET captain_number = captain_number
                WHERE captain_number = (SELECT max(captain_number) FROM accounts.captains)
                  AND setval('accounts.captain_number_seq', (SELECT max(captain_number) FROM accounts.captains), true) IS NOT NULL;
                ALTER TABLE accounts.captains ALTER COLUMN captain_number SET DEFAULT nextval('accounts.captain_number_seq');
                ALTER TABLE accounts.captains ALTER COLUMN captain_number SET NOT NULL;
                """);

            migrationBuilder.CreateIndex(
                name: "uq_captains_captain_number",
                schema: "accounts",
                table: "captains",
                column: "captain_number",
                unique: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_captains_captain_number_positive",
                schema: "accounts",
                table: "captains",
                sql: "captain_number > 0");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "uq_captains_captain_number",
                schema: "accounts",
                table: "captains");

            migrationBuilder.DropCheckConstraint(
                name: "ck_captains_captain_number_positive",
                schema: "accounts",
                table: "captains");

            migrationBuilder.DropColumn(
                name: "captain_number",
                schema: "accounts",
                table: "captains");

            migrationBuilder.DropSequence(
                name: "captain_number_seq",
                schema: "accounts");
        }
    }
}
