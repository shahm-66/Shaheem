using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Catalogue.Domain;
using Shahm.Modules.Dispatch.Domain;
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
            // Slice C2: the cancellation time exists exactly for cancelled orders, and a Merchant can
            // cancel only before the Captain's first arrival, so both times never coexist.
            t.HasCheckConstraint("ck_orders_cancelled_at", $"(status = '{OrderStatuses.Cancelled}') = (cancelled_at IS NOT NULL)");
            t.HasCheckConstraint("ck_orders_cancel_before_arrival", "cancelled_at IS NULL OR pickup_arrived_at IS NULL");
            t.HasCheckConstraint("ck_orders_arrival_after_created", "pickup_arrived_at IS NULL OR pickup_arrived_at >= created_at");
            t.HasCheckConstraint("ck_orders_cancelled_after_created", "cancelled_at IS NULL OR cancelled_at >= created_at");
            // R7 (D-A114/D-A116): a Merchant order carries no exact destination; an Admin external order is an
            // immediate order with an exact point, a confirmed zone review, no goods amount, and an address
            // and/or building details whose stored lengths are at most 500 characters together.
            t.HasCheckConstraint("ck_orders_origin", $"origin IN ('{OrderOrigins.MerchantPortal}', '{OrderOrigins.AdminExternal}')");
            t.HasCheckConstraint("ck_orders_destination_address_not_blank", "destination_address_text IS NULL OR btrim(destination_address_text) <> ''");
            t.HasCheckConstraint("ck_orders_destination_building_not_blank", "destination_building_details IS NULL OR btrim(destination_building_details) <> ''");
            t.HasCheckConstraint("ck_orders_admin_external_shape",
                $"(origin = '{OrderOrigins.MerchantPortal}' AND destination_point IS NULL AND destination_address_text IS NULL"
                + " AND destination_building_details IS NULL AND destination_place_id IS NULL AND zone_review_confirmed_at IS NULL)"
                + $" OR (origin = '{OrderOrigins.AdminExternal}' AND order_kind = '{OrderKinds.Instant}' AND destination_point IS NOT NULL"
                + " AND zone_review_confirmed_at IS NOT NULL AND goods_amount_fils IS NULL"
                + " AND (destination_address_text IS NOT NULL OR destination_building_details IS NOT NULL)"
                + " AND char_length(coalesce(destination_address_text, '')) + char_length(coalesce(destination_building_details, ''))"
                + $" <= {OrderRules.ExternalAddressMaxLength})");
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
        b.Property(o => o.Origin).HasMaxLength(20).HasDefaultValue(OrderOrigins.MerchantPortal);
        b.Property(o => o.DestinationPoint).HasColumnType("geography(Point,4326)");
        b.Property(o => o.DestinationAddressText).HasMaxLength(OrderRules.ExternalAddressMaxLength);
        b.Property(o => o.DestinationBuildingDetails).HasMaxLength(OrderRules.ExternalAddressMaxLength);
        b.Property(o => o.DestinationPlaceId).HasMaxLength(OrderRules.PlaceIdMaxLength);
        b.HasIndex(o => new { o.Origin, o.CreatedAt }).IsDescending(false, true).HasDatabaseName("ix_orders_origin_created_at");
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
        var reasons = string.Join(", ", AssignmentStartReasons.All.Select(r => $"'{r}'"));
        b.ToTable("order_assignments", "orders", t =>
        {
            t.HasCheckConstraint("ck_order_assignments_ended_after_assigned", "ended_at IS NULL OR ended_at >= assigned_at");
            t.HasCheckConstraint("ck_order_assignments_start_reason", $"start_reason IS NULL OR start_reason IN ({reasons})");
        });
        b.HasKey(a => a.Id);
        b.Property(a => a.StartReason).HasMaxLength(30);
        // One active assignment per order and one per Captain (D-A117); history rows keep their ended_at.
        b.HasIndex(a => a.OrderId).IsUnique().HasFilter("ended_at IS NULL").HasDatabaseName("uq_order_assignments_active_order");
        b.HasIndex(a => a.CaptainUserId).IsUnique().HasFilter("ended_at IS NULL").HasDatabaseName("uq_order_assignments_active_captain");
        b.HasIndex(a => new { a.CaptainUserId, a.EndedAt }).HasDatabaseName("ix_order_assignments_captain_active");
        // One assignment per accepted offer.
        b.HasIndex(a => a.OfferId).IsUnique().HasDatabaseName("uq_order_assignments_offer");
        b.HasOne<Order>().WithMany().HasForeignKey(a => a.OrderId)
            .HasConstraintName("fk_order_assignments_order").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Captain>().WithMany().HasForeignKey(a => a.CaptainUserId)
            .HasConstraintName("fk_order_assignments_captain").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<OrderOffer>().WithMany().HasForeignKey(a => a.OfferId)
            .HasConstraintName("fk_order_assignments_offer").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(a => a.ActorUserId)
            .HasConstraintName("fk_order_assignments_actor").OnDelete(DeleteBehavior.Restrict);
    }
}

/// <summary>Maps <c>orders.order_events</c> (append-only order history).</summary>
internal sealed class OrderEventConfiguration : IEntityTypeConfiguration<OrderEvent>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<OrderEvent> b)
    {
        var types = string.Join(", ", OrderEventTypes.All.Select(t => $"'{t}'"));
        b.ToTable("order_events", "orders", t => t.HasCheckConstraint("ck_order_events_type", $"event_type IN ({types})"));
        b.HasKey(e => e.Id);
        b.Property(e => e.EventType).HasMaxLength(40);
        b.HasIndex(e => new { e.OrderId, e.OccurredAt }).HasDatabaseName("ix_order_events_order_occurred");
        b.HasOne<Order>().WithMany().HasForeignKey(e => e.OrderId)
            .HasConstraintName("fk_order_events_order").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(e => e.ActorUserId)
            .HasConstraintName("fk_order_events_actor").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<OrderOffer>().WithMany().HasForeignKey(e => e.OfferId)
            .HasConstraintName("fk_order_events_offer").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<OrderAssignment>().WithMany().HasForeignKey(e => e.AssignmentId)
            .HasConstraintName("fk_order_events_assignment").OnDelete(DeleteBehavior.Restrict);
    }
}
