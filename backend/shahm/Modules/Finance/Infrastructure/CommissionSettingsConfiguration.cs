using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Identity.Domain;

namespace Shahm.Modules.Finance.Infrastructure;

/// <summary><c>finance.commission_settings</c>: one seeded row holding the global commission rate.</summary>
internal sealed class CommissionSettingsConfiguration : IEntityTypeConfiguration<CommissionSettings>
{
    /// <summary>Fixed seed time, so the migration is the same in every environment.</summary>
    private static readonly DateTimeOffset SeededAt = new(2026, 12, 12, 0, 0, 0, TimeSpan.Zero);

    public void Configure(EntityTypeBuilder<CommissionSettings> b)
    {
        b.ToTable("commission_settings", "finance", t =>
        {
            t.HasCheckConstraint("ck_commission_settings_singleton", $"id = {CommissionSettings.SingletonId}");
            t.HasCheckConstraint("ck_commission_settings_rate", $"commission_rate_bps BETWEEN 0 AND {CommissionRules.FullRateBps}");
        });
        b.Property(s => s.Id).ValueGeneratedNever();
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(s => s.UpdatedByUserId)
            .HasConstraintName("fk_commission_settings_updated_by").OnDelete(DeleteBehavior.Restrict);
        b.HasData(new CommissionSettings { Id = CommissionSettings.SingletonId, CommissionRateBps = CommissionRules.DefaultRateBps, UpdatedAt = SeededAt });
    }
}
