using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <summary>
    /// R10 (D-A128, owner decision A of 2026-12-15): provenance of each Merchant pickup point. Adds
    /// <c>accounts.merchant_pickup_locations.source</c> (required text) and the CHECK that limits it to the known categories.
    /// Existing points get <c>legacy_unknown</c>: where they came from was never recorded, so nothing is guessed. The column
    /// then has no default, so every later write must state a source. No other table changes; grants are table-level and
    /// unchanged. Down drops the constraint and the column.
    /// </summary>
    public partial class PickupSourceR10 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "source",
                schema: "accounts",
                table: "merchant_pickup_locations",
                type: "text",
                nullable: false,
                defaultValue: "legacy_unknown");

            // The default only fills existing rows; new rows must carry a declared source (fail closed).
            migrationBuilder.Sql("ALTER TABLE accounts.merchant_pickup_locations ALTER COLUMN source DROP DEFAULT;");

            migrationBuilder.AddCheckConstraint(
                name: "ck_merchant_pickups_source",
                schema: "accounts",
                table: "merchant_pickup_locations",
                sql: "source IN ('google_places', 'google_map_tap', 'openstreetmap', 'photon', 'manual', 'legacy_unknown')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_merchant_pickups_source",
                schema: "accounts",
                table: "merchant_pickup_locations");

            migrationBuilder.DropColumn(
                name: "source",
                schema: "accounts",
                table: "merchant_pickup_locations");
        }
    }
}
