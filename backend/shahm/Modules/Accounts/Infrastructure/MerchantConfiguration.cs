using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Catalogue.Domain;
using Shahm.Modules.Identity.Domain;

namespace Shahm.Modules.Accounts.Infrastructure;

/// <summary>Maps <c>accounts.merchants</c>.</summary>
internal sealed class MerchantConfiguration : IEntityTypeConfiguration<Merchant>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Merchant> b)
    {
        b.ToTable("merchants", "accounts", t =>
        {
            t.HasCheckConstraint("ck_merchants_store_name_not_blank", "btrim(store_name) <> ''");
            t.HasCheckConstraint("ck_merchants_store_phone", "store_phone_number ~ '^[0-9]{10}$'");
        });
        b.HasKey(m => m.Id);
        b.Property(m => m.StoreName).HasMaxLength(MerchantRules.StoreNameMaxLength).IsRequired();
        b.Property(m => m.CategoryCode).HasMaxLength(CatalogueLimits.CategoryCodeMaxLength);
        b.Property(m => m.StorePhoneNumber).HasMaxLength(10).IsRequired();
        b.HasIndex(m => m.UserId).IsUnique().HasDatabaseName("uq_merchants_user");
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(m => m.UserId)
            .HasConstraintName("fk_merchants_user").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<MerchantCategory>().WithMany().HasForeignKey(m => m.CategoryCode)
            .HasConstraintName("fk_merchants_category").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(m => m.CreatedByUserId)
            .HasConstraintName("fk_merchants_created_by").OnDelete(DeleteBehavior.Restrict);
    }
}

/// <summary>Maps <c>accounts.merchant_pickup_locations</c> (PostGIS geography point).</summary>
internal sealed class MerchantPickupLocationConfiguration : IEntityTypeConfiguration<MerchantPickupLocation>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<MerchantPickupLocation> b)
    {
        b.ToTable("merchant_pickup_locations", "accounts", t =>
        {
            t.HasCheckConstraint("ck_merchant_pickups_not_null_island", "NOT (ST_X(pickup_point::geometry) = 0 AND ST_Y(pickup_point::geometry) = 0)");
            t.HasCheckConstraint("ck_merchant_pickups_coordinates", "ST_X(pickup_point::geometry) BETWEEN -180 AND 180 AND ST_Y(pickup_point::geometry) BETWEEN -90 AND 90");
            // Provenance (D-A128): only the known categories can be stored, whatever writes the row.
            t.HasCheckConstraint("ck_merchant_pickups_source",
                "source IN (" + string.Join(", ", PickupSources.All.Select(v => $"'{v}'")) + ")");
        });
        b.HasKey(p => p.Id);
        b.Property(p => p.PickupPoint).HasColumnType("geography(Point,4326)").IsRequired();
        b.Property(p => p.Source).HasColumnName("source").HasColumnType("text").IsRequired();
        b.HasIndex(p => p.MerchantId).IsUnique().HasDatabaseName("uq_merchant_pickups_merchant");
        // E4: lets a future order reference (pickup id, merchant id) so the pickup always belongs to the order's Merchant.
        b.HasAlternateKey(p => new { p.Id, p.MerchantId }).HasName("uq_merchant_pickups_id_merchant");
        b.HasIndex(p => p.AreaId).HasDatabaseName("ix_merchant_pickups_area_id");
        b.HasOne<Merchant>().WithMany().HasForeignKey(p => p.MerchantId)
            .HasConstraintName("fk_merchant_pickups_merchant").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Area>().WithMany().HasForeignKey(p => p.AreaId)
            .HasConstraintName("fk_merchant_pickups_area").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(p => p.UpdatedByUserId)
            .HasConstraintName("fk_merchant_pickups_updated_by").OnDelete(DeleteBehavior.Restrict);
    }
}
