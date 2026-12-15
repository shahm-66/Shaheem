using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Catalogue.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Orders.Domain;

namespace Shahm.Modules.Orders.Infrastructure;

/// <summary>Sequence names shared by the model and the migration.</summary>
internal static class OrderSequences
{
    /// <summary>Schema of the order number sequence.</summary>
    public const string Schema = "orders";
    /// <summary>Issues <see cref="Order.OrderNumber"/>, starting at <see cref="OrderReferences.FirstOrderNumber"/>.</summary>
    public const string OrderNumber = "order_number_seq";
}

/// <summary>Maps <c>orders.delivery_quotes</c>.</summary>
internal sealed class DeliveryQuoteConfiguration : IEntityTypeConfiguration<DeliveryQuote>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<DeliveryQuote> b)
    {
        b.ToTable("delivery_quotes", "orders", t =>
        {
            t.HasCheckConstraint("ck_delivery_quotes_fee_positive", "delivery_fee_fils > 0");
            t.HasCheckConstraint("ck_delivery_quotes_fee_step", "delivery_fee_fils % 500 = 0");
            t.HasCheckConstraint("ck_delivery_quotes_expiry", "expires_at > created_at");
        });
        b.HasKey(q => q.Id);
        b.HasIndex(q => new { q.MerchantId, q.CreatedAt }).HasDatabaseName("ix_delivery_quotes_merchant_created");
        b.HasOne<Merchant>().WithMany().HasForeignKey(q => q.MerchantId)
            .HasConstraintName("fk_delivery_quotes_merchant").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Area>().WithMany().HasForeignKey(q => q.DestinationAreaId)
            .HasConstraintName("fk_delivery_quotes_destination_area").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(q => q.CreatedByUserId)
            .HasConstraintName("fk_delivery_quotes_created_by").OnDelete(DeleteBehavior.Restrict);
    }
}

/// <summary>Maps <c>orders.orders</c>.</summary>
internal sealed class OrderConfiguration : IEntityTypeConfiguration<Order>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Order> b)
    {
        var statuses = string.Join(", ", OrderStatuses.All.Select(s => $"'{s}'"));
        b.ToTable("orders", "orders", t =>
        {
            t.HasCheckConstraint("ck_orders_kind", $"order_kind IN ('{OrderKinds.Instant}', '{OrderKinds.Scheduled}')");
            t.HasCheckConstraint("ck_orders_status", $"status IN ({statuses})");
            t.HasCheckConstraint("ck_orders_order_number_positive", "order_number > 0");
            t.HasCheckConstraint("ck_orders_fee_positive", "delivery_fee_fils > 0");
            t.HasCheckConstraint("ck_orders_fee_step", "delivery_fee_fils % 500 = 0");
            t.HasCheckConstraint("ck_orders_goods_amount_range", $"goods_amount_fils IS NULL OR goods_amount_fils BETWEEN 0 AND {OrderRules.MaxGoodsAmountFils}");
            t.HasCheckConstraint("ck_orders_customer_phone", "customer_phone IS NULL OR customer_phone ~ '^07[0-9]{8}$'");
            t.HasCheckConstraint("ck_orders_customer_name_not_blank", "customer_name IS NULL OR btrim(customer_name) <> ''");
            t.HasCheckConstraint("ck_orders_delivery_notes_not_blank", "delivery_notes IS NULL OR btrim(delivery_notes) <> ''");
            t.HasCheckConstraint("ck_orders_merchant_name_not_blank", "btrim(merchant_name_snapshot) <> ''");
            // D-A116: a commission snapshot is whole or absent. Absent only on orders created before snapshots (legacy, unknown).
            t.HasCheckConstraint("ck_orders_commission_snapshot_complete",
                "(commission_rate_bps_snapshot IS NULL AND commission_amount_fils_snapshot IS NULL AND commission_rate_effective_from_snapshot IS NULL)"
                + " OR (commission_rate_bps_snapshot IS NOT NULL AND commission_amount_fils_snapshot IS NOT NULL AND commission_rate_effective_from_snapshot IS NOT NULL)");
            // Non-negative only: minimum and maximum rates are still an owner decision.
            t.HasCheckConstraint("ck_orders_commission_rate_non_negative", "commission_rate_bps_snapshot IS NULL OR commission_rate_bps_snapshot >= 0");
            t.HasCheckConstraint("ck_orders_commission_amount_non_negative", "commission_amount_fils_snapshot IS NULL OR commission_amount_fils_snapshot >= 0");
        });
        b.HasKey(o => o.Id);
        b.Property(o => o.OrderNumber)
            .HasDefaultValueSql($"nextval('{OrderSequences.Schema}.{OrderSequences.OrderNumber}')")
            .ValueGeneratedOnAdd();
        b.Property(o => o.OrderKind).HasMaxLength(20);
        b.Property(o => o.Status).HasMaxLength(30);
        b.Property(o => o.MerchantNameSnapshot).HasMaxLength(MerchantRules.StoreNameMaxLength);
        b.Property(o => o.PickupPointSnapshot).HasColumnType("geography(Point,4326)").IsRequired();
        b.Property(o => o.CustomerName).HasMaxLength(OrderRules.CustomerNameMaxLength);
        b.Property(o => o.CustomerPhone).HasMaxLength(10);
        b.Property(o => o.DeliveryNotes).HasMaxLength(OrderRules.DeliveryNotesMaxLength);
        b.HasIndex(o => o.OrderNumber).IsUnique().HasDatabaseName("uq_orders_order_number");
        b.HasIndex(o => o.QuoteId).IsUnique().HasDatabaseName("uq_orders_quote_id");
        b.HasIndex(o => new { o.MerchantId, o.CreatedAt }).HasDatabaseName("ix_orders_merchant_created");
        b.HasIndex(o => o.DestinationAreaId).HasDatabaseName("ix_orders_destination_area_id");
        b.HasOne<Merchant>().WithMany().HasForeignKey(o => o.MerchantId)
            .HasConstraintName("fk_orders_merchant").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(o => o.CreatedByUserId)
            .HasConstraintName("fk_orders_created_by").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<MerchantPickupLocation>().WithMany().HasForeignKey(o => o.PickupLocationId)
            .HasConstraintName("fk_orders_pickup_location").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Area>().WithMany().HasForeignKey(o => o.DestinationAreaId)
            .HasConstraintName("fk_orders_destination_area").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<DeliveryQuote>().WithMany().HasForeignKey(o => o.QuoteId)
            .HasConstraintName("fk_orders_quote").OnDelete(DeleteBehavior.Restrict);
    }
}

/// <summary>Maps <c>orders.order_assignments</c>.</summary>
internal sealed class OrderAssignmentConfiguration : IEntityTypeConfiguration<OrderAssignment>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<OrderAssignment> b)
    {
        b.ToTable("order_assignments", "orders", t =>
            t.HasCheckConstraint("ck_order_assignments_ended_after_assigned", "ended_at IS NULL OR ended_at >= assigned_at"));
        b.HasKey(a => a.Id);
        // One active assignment per order; history rows keep their ended_at.
        b.HasIndex(a => a.OrderId).IsUnique().HasFilter("ended_at IS NULL").HasDatabaseName("uq_order_assignments_active_order");
        b.HasIndex(a => new { a.CaptainUserId, a.EndedAt }).HasDatabaseName("ix_order_assignments_captain_active");
        b.HasOne<Order>().WithMany().HasForeignKey(a => a.OrderId)
            .HasConstraintName("fk_order_assignments_order").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Captain>().WithMany().HasForeignKey(a => a.CaptainUserId)
            .HasConstraintName("fk_order_assignments_captain").OnDelete(DeleteBehavior.Restrict);
    }
}
