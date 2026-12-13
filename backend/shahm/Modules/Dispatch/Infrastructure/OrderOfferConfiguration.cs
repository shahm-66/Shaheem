using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Dispatch.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Orders.Domain;

namespace Shahm.Modules.Dispatch.Infrastructure;

/// <summary>Maps <c>dispatch.order_offers</c>.</summary>
internal sealed class OrderOfferConfiguration : IEntityTypeConfiguration<OrderOffer>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<OrderOffer> b)
    {
        var modes = string.Join(", ", OfferModes.All.Select(m => $"'{m}'"));
        var statuses = string.Join(", ", OfferStatuses.All.Select(s => $"'{s}'"));
        b.ToTable("order_offers", "dispatch", t =>
        {
            t.HasCheckConstraint("ck_order_offers_mode", $"offer_mode IN ({modes})");
            t.HasCheckConstraint("ck_order_offers_status", $"status IN ({statuses})");
            t.HasCheckConstraint("ck_order_offers_expiry", "expires_at > created_at");
            // Responded and withdrawn times match the status that set them.
            t.HasCheckConstraint("ck_order_offers_responded", $"(status IN ('{OfferStatuses.Accepted}', '{OfferStatuses.Expired}')) = (responded_at IS NOT NULL)");
            t.HasCheckConstraint("ck_order_offers_withdrawn", $"(status = '{OfferStatuses.Withdrawn}') = (withdrawn_at IS NOT NULL)");
        });
        b.HasKey(o => o.Id);
        b.Property(o => o.OfferMode).HasMaxLength(20);
        b.Property(o => o.Status).HasMaxLength(20);
        // One open offer per order (D-A117); history rows keep their final status.
        b.HasIndex(o => o.OrderId).IsUnique().HasFilter($"status = '{OfferStatuses.Open}'").HasDatabaseName("uq_order_offers_open_order");
        b.HasIndex(o => new { o.CaptainUserId, o.Status }).HasDatabaseName("ix_order_offers_captain_status");
        b.HasIndex(o => new { o.OrderId, o.CreatedAt }).HasDatabaseName("ix_order_offers_order_created");
        b.HasOne<Order>().WithMany().HasForeignKey(o => o.OrderId)
            .HasConstraintName("fk_order_offers_order").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Captain>().WithMany().HasForeignKey(o => o.CaptainUserId)
            .HasConstraintName("fk_order_offers_captain").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(o => o.CreatedByUserId)
            .HasConstraintName("fk_order_offers_created_by").OnDelete(DeleteBehavior.Restrict);
    }
}
