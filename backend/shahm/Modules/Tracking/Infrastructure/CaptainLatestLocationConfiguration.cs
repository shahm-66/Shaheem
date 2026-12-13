using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Tracking.Domain;

namespace Shahm.Modules.Tracking.Infrastructure;

/// <summary>Maps <c>tracking.captain_latest_locations</c> (one row per Captain).</summary>
internal sealed class CaptainLatestLocationConfiguration : IEntityTypeConfiguration<CaptainLatestLocation>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<CaptainLatestLocation> b)
    {
        b.ToTable("captain_latest_locations", "tracking", t =>
        {
            t.HasCheckConstraint("ck_captain_latest_locations_accuracy", "accuracy_m > 0");
        });
        b.HasKey(l => l.CaptainUserId);
        b.Property(l => l.Point).HasColumnType("geography(Point,4326)").IsRequired();
        b.Property(l => l.AccuracyMeters).HasColumnName("accuracy_m");
        b.HasIndex(l => l.SessionId).HasDatabaseName("ix_captain_latest_locations_session");
        b.HasOne<Captain>().WithOne().HasForeignKey<CaptainLatestLocation>(l => l.CaptainUserId)
            .HasConstraintName("fk_captain_latest_locations_captain").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<UserSession>().WithMany().HasForeignKey(l => l.SessionId)
            .HasConstraintName("fk_captain_latest_locations_session").OnDelete(DeleteBehavior.Restrict);
    }
}
