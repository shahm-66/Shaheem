using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Identity.Domain;

namespace Shahm.Modules.Accounts.Infrastructure;

internal sealed class CaptainConfiguration : IEntityTypeConfiguration<Captain>
{
    public void Configure(EntityTypeBuilder<Captain> b)
    {
        b.ToTable("captains", "accounts", t =>
        {
            t.HasCheckConstraint("ck_captains_phone", "phone_number ~ '^[0-9]{10}$'");
            t.HasCheckConstraint("ck_captains_captain_number_positive", "captain_number > 0");
            t.HasCheckConstraint("ck_captains_rating_range", "admin_rating IS NULL OR (admin_rating >= 0 AND admin_rating <= 5)");
            t.HasCheckConstraint("ck_captains_rating_metadata", "(admin_rating IS NULL AND rated_at IS NULL AND rated_by_user_id IS NULL) OR (admin_rating IS NOT NULL AND rated_at IS NOT NULL AND rated_by_user_id IS NOT NULL)");
        });
        b.HasKey(c => c.UserId);
        // D-A120: issued by the sequence on insert; existing rows were backfilled by CaptainNumberR8. Any later change throws.
        b.Property(c => c.CaptainNumber).HasDefaultValueSql("nextval('accounts.captain_number_seq')").ValueGeneratedOnAdd()
            .Metadata.SetAfterSaveBehavior(PropertySaveBehavior.Throw);
        b.HasIndex(c => c.CaptainNumber).IsUnique().HasDatabaseName("uq_captains_captain_number");
        b.Property(c => c.PhoneNumber).HasMaxLength(10).IsRequired();
        b.Property(c => c.AdminRating).HasPrecision(3, 2);
        b.HasOne<UserProfile>().WithOne().HasForeignKey<Captain>(c => c.UserId)
            .HasConstraintName("fk_captains_profile").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(c => c.RatedByUserId)
            .HasConstraintName("fk_captains_rated_by").OnDelete(DeleteBehavior.Restrict);
    }
}
