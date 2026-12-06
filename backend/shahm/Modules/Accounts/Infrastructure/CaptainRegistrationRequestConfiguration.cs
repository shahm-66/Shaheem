using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Identity.Domain;

namespace Shahm.Modules.Accounts.Infrastructure;

/// <summary>
/// Storage of <see cref="CaptainRegistrationRequest"/> (D-A103). The checks encode the real
/// invariants: a valid status, decision metadata present exactly when decided, the decision never
/// before the submission, and 64-hex digests. Foreign keys restrict deletion (no cascades).
/// </summary>
internal sealed class CaptainRegistrationRequestConfiguration : IEntityTypeConfiguration<CaptainRegistrationRequest>
{
    public void Configure(EntityTypeBuilder<CaptainRegistrationRequest> b)
    {
        b.ToTable("captain_registration_requests", "accounts", t =>
        {
            t.HasCheckConstraint("ck_captain_registration_status", "status IN ('pending', 'approved', 'rejected')");
            t.HasCheckConstraint("ck_captain_registration_decision",
                "(status = 'pending' AND reviewed_by_user_id IS NULL AND decided_at IS NULL) OR " +
                "(status <> 'pending' AND reviewed_by_user_id IS NOT NULL AND decided_at IS NOT NULL AND decided_at >= submitted_at)");
            t.HasCheckConstraint("ck_captain_registration_phone", "phone_number ~ '^[0-9]{10}$'");
            t.HasCheckConstraint("ck_captain_registration_full_name", "btrim(full_name) <> ''");
            t.HasCheckConstraint("ck_captain_registration_digests",
                "proof_digest ~ '^[0-9a-f]{64}$' AND submission_fingerprint ~ '^[0-9a-f]{64}$'");
        });
        b.HasKey(r => r.Id);
        b.Property(r => r.FullName).HasMaxLength(100).IsRequired();
        b.Property(r => r.PhoneNumber).HasMaxLength(10).IsRequired();
        b.Property(r => r.Status).HasMaxLength(16).IsRequired();
        b.Property(r => r.SubmissionFingerprint).HasMaxLength(64).IsRequired();
        b.Property(r => r.ProofDigest).HasMaxLength(64).IsRequired();

        b.HasIndex(r => r.UserId).IsUnique().HasDatabaseName("uq_captain_registration_user");
        b.HasIndex(r => r.SubmissionOperationId).IsUnique().HasDatabaseName("uq_captain_registration_operation");
        // The Admin queue reads pending rows oldest first; the partial index matches that filter and order.
        b.HasIndex(r => new { r.SubmittedAt, r.Id }).HasFilter("status = 'pending'").HasDatabaseName("ix_captain_registration_pending_queue");

        b.HasOne<ShahmUser>().WithMany().HasForeignKey(r => r.UserId)
            .HasConstraintName("fk_captain_registration_user").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(r => r.ReviewedByUserId)
            .HasConstraintName("fk_captain_registration_reviewer").OnDelete(DeleteBehavior.Restrict);
    }
}
