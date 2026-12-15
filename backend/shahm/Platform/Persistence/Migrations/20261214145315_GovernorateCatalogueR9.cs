using Microsoft.EntityFrameworkCore.Migrations;
using Shahm.Modules.Catalogue.Infrastructure;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <summary>
    /// R9 (D-A125): the twelve Jordanian governorates as reference data. Adds <c>reference.governorates.sort_order</c>
    /// (optional, positive, unique) and seeds the twelve in the product's order with <see cref="GovernorateSeed"/>:
    /// an existing governorate with the same name keeps its ID and only gets the position; a missing one is inserted
    /// active with its fixed ID; a name matching two rows, or a position held by another row, stops the migration.
    /// No other table changes. Down drops the column but keeps the rows, because areas may already reference them.
    /// </summary>
    public partial class GovernorateCatalogueR9 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "sort_order",
                schema: "reference",
                table: "governorates",
                type: "integer",
                nullable: true);

            // Before the unique index: the seed checks positions itself and reports a conflict by name.
            migrationBuilder.Sql(GovernorateSeed.Sql());

            migrationBuilder.CreateIndex(
                name: "uq_governorates_sort_order",
                schema: "reference",
                table: "governorates",
                column: "sort_order",
                unique: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_governorates_sort_order_positive",
                schema: "reference",
                table: "governorates",
                sql: "sort_order IS NULL OR sort_order > 0");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // The seeded governorates stay: deleting them could orphan areas, coverage and order history.
            migrationBuilder.DropIndex(
                name: "uq_governorates_sort_order",
                schema: "reference",
                table: "governorates");

            migrationBuilder.DropCheckConstraint(
                name: "ck_governorates_sort_order_positive",
                schema: "reference",
                table: "governorates");

            migrationBuilder.DropColumn(
                name: "sort_order",
                schema: "reference",
                table: "governorates");
        }
    }
}
