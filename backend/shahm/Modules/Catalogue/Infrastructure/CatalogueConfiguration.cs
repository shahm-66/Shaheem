using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Shahm.Modules.Catalogue.Domain;

namespace Shahm.Modules.Catalogue.Infrastructure;

/// <summary>Maps <c>reference.governorates</c>.</summary>
internal sealed class GovernorateConfiguration : IEntityTypeConfiguration<Governorate>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Governorate> b)
    {
        b.ToTable("governorates", "reference", t =>
        {
            t.HasCheckConstraint("ck_governorates_name_not_blank", "btrim(name_ar) <> ''");
            t.HasCheckConstraint("ck_governorates_sort_order_positive", "sort_order IS NULL OR sort_order > 0");
        });
        b.HasKey(g => g.Id);
        b.Property(g => g.NameAr).HasMaxLength(CatalogueLimits.NameMaxLength).IsRequired();
        b.Property(g => g.NameEn).HasMaxLength(CatalogueLimits.NameMaxLength);
        // D-A125: the seeded order is unique; Admin-added governorates have none (NULLs are distinct).
        b.HasIndex(g => g.SortOrder).IsUnique().HasDatabaseName("uq_governorates_sort_order");
    }
}

/// <summary>
/// Maps <c>reference.areas</c> with the R4.1 E1/E3 constraints. The normalization function and the
/// single-level trigger are created by raw SQL in the migration (EF cannot model them).
/// </summary>
internal sealed class AreaConfiguration : IEntityTypeConfiguration<Area>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<Area> b)
    {
        b.ToTable("areas", "reference", t =>
        {
            t.HasCheckConstraint("ck_areas_name_not_blank", "btrim(name_ar) <> ''");
            t.HasCheckConstraint("ck_areas_not_own_parent", "parent_area_id IS NULL OR parent_area_id <> id");
        });
        b.HasKey(a => a.Id);
        b.Property(a => a.NameAr).HasMaxLength(CatalogueLimits.NameMaxLength).IsRequired();
        b.Property(a => a.NormalizedName)
            .HasComputedColumnSql("reference.normalize_area_name(name_ar)", stored: true)
            .UseCollation("C");
        b.Property(a => a.NameEn).HasMaxLength(CatalogueLimits.NameMaxLength);
        b.Property(a => a.Aliases).HasDefaultValueSql("'{}'::text[]").IsRequired();
        b.Property(a => a.AdminNotes).HasMaxLength(CatalogueLimits.NotesMaxLength);

        // E1: duplicate names are scoped to siblings (same governorate and parent); top-level rows share NULL.
        b.HasIndex(a => new { a.GovernorateId, a.ParentAreaId, a.NormalizedName })
            .IsUnique().AreNullsDistinct(false).HasDatabaseName("uq_areas_scoped_normalized_name");
        // E3: target of the composite parent FK, so a parent is always in the same governorate.
        b.HasAlternateKey(a => new { a.Id, a.GovernorateId }).HasName("uq_areas_id_governorate");
        b.HasIndex(a => a.ParentAreaId).HasDatabaseName("ix_areas_parent_area_id");

        b.HasOne<Governorate>().WithMany().HasForeignKey(a => a.GovernorateId)
            .HasConstraintName("fk_areas_governorate").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Area>().WithMany().HasForeignKey(a => new { a.ParentAreaId, a.GovernorateId })
            .HasPrincipalKey(a => new { a.Id, a.GovernorateId })
            .HasConstraintName("fk_areas_parent_within_governorate").OnDelete(DeleteBehavior.Restrict);
    }
}

/// <summary>Maps <c>reference.merchant_categories</c>; rows are seeded by the migration, not by the app.</summary>
internal sealed class MerchantCategoryConfiguration : IEntityTypeConfiguration<MerchantCategory>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<MerchantCategory> b)
    {
        b.ToTable("merchant_categories", "reference", t =>
            t.HasCheckConstraint("ck_merchant_categories_code", "code ~ '^[a-z][a-z0-9_]*$'"));
        b.HasKey(c => c.Code);
        b.Property(c => c.Code).HasMaxLength(CatalogueLimits.CategoryCodeMaxLength);
        b.Property(c => c.NameAr).HasMaxLength(CatalogueLimits.NameMaxLength).IsRequired();
        b.HasIndex(c => c.SortOrder).IsUnique().HasDatabaseName("uq_merchant_categories_sort_order");
    }
}
