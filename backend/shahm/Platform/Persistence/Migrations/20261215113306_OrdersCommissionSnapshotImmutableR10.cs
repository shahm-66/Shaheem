using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Shahm.Platform.Persistence.Migrations
{
    /// <summary>
    /// D-A116: the database refuses any change to an order's commission snapshot after insertion
    /// (<see cref="OrdersSql.CreateCommissionSnapshotImmutableTrigger"/>). No table, column, grant or row
    /// changes. Down removes only the protection and keeps every snapshot value.
    /// </summary>
    public partial class OrdersCommissionSnapshotImmutableR10 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder) =>
            migrationBuilder.Sql(OrdersSql.CreateCommissionSnapshotImmutableTrigger);

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder) =>
            migrationBuilder.Sql(OrdersSql.DropCommissionSnapshotImmutableTrigger);
    }
}
