using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Shahm.Modules.Identity.Domain;

namespace Shahm.Modules.Identity.Infrastructure;

/// <summary>
/// Maps <c>auth.users</c> to the R4.1 column set. Framework email/phone/two-factor properties
/// are ignored, so the database has no columns for them and no such sign-in exists.
/// </summary>
internal sealed class ShahmUserConfiguration : IEntityTypeConfiguration<ShahmUser>
{
    public void Configure(EntityTypeBuilder<ShahmUser> b)
    {
        b.ToTable("users", "auth", t =>
        {
            t.HasCheckConstraint("ck_users_access_failed_count", "access_failed_count >= 0");
            t.HasCheckConstraint("ck_users_username_length", "char_length(username) BETWEEN 4 AND 30");
            t.HasCheckConstraint("ck_users_normalized_username", "normalized_username = lower(username)");
        });

        b.Ignore(u => u.Email);
        b.Ignore(u => u.NormalizedEmail);
        b.Ignore(u => u.EmailConfirmed);
        b.Ignore(u => u.PhoneNumber);
        b.Ignore(u => u.PhoneNumberConfirmed);
        b.Ignore(u => u.TwoFactorEnabled);

        b.Property(u => u.UserName).HasColumnName("username").HasMaxLength(30).IsRequired();
        b.Property(u => u.NormalizedUserName).HasColumnName("normalized_username").HasMaxLength(30).IsRequired();
        b.Property(u => u.PasswordHash).IsRequired();
        b.Property(u => u.IsActive).IsRequired();
        b.Property(u => u.CreatedAt).IsRequired();
        b.Property(u => u.UpdatedAt).IsRequired();

        b.HasIndex(u => u.NormalizedUserName).IsUnique().HasDatabaseName("uq_users_normalized_username");
        // Display number (Slice B §3): filled by the sequence on insert; existing rows were backfilled by OrdersR4.
        b.Property(u => u.UserNumber).HasDefaultValueSql("nextval('auth.user_number_seq')").ValueGeneratedOnAdd();
        b.HasIndex(u => u.UserNumber).IsUnique().HasDatabaseName("uq_users_user_number");
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(u => u.CreatedByUserId)
            .HasConstraintName("fk_users_created_by").OnDelete(DeleteBehavior.Restrict);

        // Framework relationships default to ON DELETE CASCADE; SHAHM restricts deletion of linked rows.
        b.HasMany<IdentityUserRole<Guid>>().WithOne().HasForeignKey(r => r.UserId).IsRequired()
            .HasConstraintName("fk_user_roles_user").OnDelete(DeleteBehavior.Restrict);
        b.HasMany<IdentityUserClaim<Guid>>().WithOne().HasForeignKey(c => c.UserId).IsRequired()
            .HasConstraintName("fk_user_claims_user").OnDelete(DeleteBehavior.Restrict);
        b.HasMany<IdentityUserLogin<Guid>>().WithOne().HasForeignKey(l => l.UserId).IsRequired()
            .HasConstraintName("fk_user_logins_user").OnDelete(DeleteBehavior.Restrict);
        b.HasMany<IdentityUserToken<Guid>>().WithOne().HasForeignKey(t => t.UserId).IsRequired()
            .HasConstraintName("fk_user_tokens_user").OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class ShahmRoleConfiguration : IEntityTypeConfiguration<ShahmRole>
{
    public void Configure(EntityTypeBuilder<ShahmRole> b)
    {
        b.ToTable("roles", "auth");
        b.Property(r => r.Name).HasMaxLength(50).IsRequired();
        b.Property(r => r.NormalizedName).HasMaxLength(50).IsRequired();
        b.HasIndex(r => r.NormalizedName).IsUnique().HasDatabaseName("uq_roles_normalized_name");
        b.HasMany<IdentityUserRole<Guid>>().WithOne().HasForeignKey(r => r.RoleId).IsRequired()
            .HasConstraintName("fk_user_roles_role").OnDelete(DeleteBehavior.Restrict);
        b.HasMany<IdentityRoleClaim<Guid>>().WithOne().HasForeignKey(c => c.RoleId).IsRequired()
            .HasConstraintName("fk_role_claims_role").OnDelete(DeleteBehavior.Restrict);
        b.HasData(ShahmRoles.All.Select(name => new ShahmRole
        {
            Id = ShahmRoles.SeedIds[name],
            Name = name,
            NormalizedName = name.ToLowerInvariant(), // Same normalizer as usernames.
            ConcurrencyStamp = ShahmRoles.SeedIds[name].ToString("N"),
        }));
    }
}

internal sealed class UserRoleConfiguration : IEntityTypeConfiguration<IdentityUserRole<Guid>>
{
    public void Configure(EntityTypeBuilder<IdentityUserRole<Guid>> b)
    {
        b.ToTable("user_roles", "auth");
        // One role per SHAHM user (the framework could hold several; policy does not).
        b.HasIndex(r => r.UserId).IsUnique().HasDatabaseName("uq_user_roles_single_role");
    }
}

/// <summary>Framework auxiliary tables. They exist because the Identity store requires them; no endpoint uses them.</summary>
internal sealed class IdentityAuxiliaryConfiguration :
    IEntityTypeConfiguration<IdentityUserClaim<Guid>>, IEntityTypeConfiguration<IdentityUserLogin<Guid>>,
    IEntityTypeConfiguration<IdentityRoleClaim<Guid>>, IEntityTypeConfiguration<IdentityUserToken<Guid>>
{
    public void Configure(EntityTypeBuilder<IdentityUserClaim<Guid>> b) => b.ToTable("user_claims", "auth");
    public void Configure(EntityTypeBuilder<IdentityUserLogin<Guid>> b) => b.ToTable("user_logins", "auth");
    public void Configure(EntityTypeBuilder<IdentityRoleClaim<Guid>> b) => b.ToTable("role_claims", "auth");
    public void Configure(EntityTypeBuilder<IdentityUserToken<Guid>> b) => b.ToTable("user_tokens", "auth");
}

internal sealed class UserSessionConfiguration : IEntityTypeConfiguration<UserSession>
{
    public void Configure(EntityTypeBuilder<UserSession> b)
    {
        b.ToTable("user_sessions", "auth", t =>
        {
            t.HasCheckConstraint("ck_user_sessions_expiry", "expires_at > created_at");
            t.HasCheckConstraint("ck_user_sessions_client_type", "client_type IN ('admin_web', 'merchant_web', 'captain_mobile')");
            t.HasCheckConstraint("ck_user_sessions_revocation_pair", "(revoked_at IS NULL) = (revocation_reason IS NULL)");
        });
        b.Property(s => s.ClientType).HasMaxLength(20);
        b.Property(s => s.RevocationReason).HasMaxLength(40);
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(s => s.UserId)
            .HasConstraintName("fk_user_sessions_user").OnDelete(DeleteBehavior.Restrict);
        // R4 E10: at most one unrevoked Captain device session per user.
        b.HasIndex(s => s.UserId).IsUnique()
            .HasFilter("client_type = 'captain_mobile' AND revoked_at IS NULL")
            .HasDatabaseName("uq_captain_unrevoked_mobile_session");
        b.HasIndex(s => new { s.UserId, s.RevokedAt }).HasDatabaseName("ix_user_sessions_user_revoked");
    }
}

internal sealed class RefreshTokenConfiguration : IEntityTypeConfiguration<RefreshToken>
{
    public void Configure(EntityTypeBuilder<RefreshToken> b)
    {
        b.ToTable("refresh_tokens", "auth", t =>
        {
            t.HasCheckConstraint("ck_refresh_tokens_expiry", "expires_at > created_at");
            t.HasCheckConstraint("ck_refresh_tokens_replacement", "replaced_by_token_id IS NULL OR used_at IS NOT NULL");
        });
        b.Property(t => t.TokenHash).HasMaxLength(64).IsRequired();
        b.HasIndex(t => t.TokenHash).IsUnique().HasDatabaseName("uq_refresh_tokens_token_hash");
        b.HasIndex(t => t.SessionId).HasDatabaseName("ix_refresh_tokens_session");
        b.HasOne<UserSession>().WithMany().HasForeignKey(t => t.SessionId)
            .HasConstraintName("fk_refresh_tokens_session").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<RefreshToken>().WithMany().HasForeignKey(t => t.ReplacedByTokenId)
            .HasConstraintName("fk_refresh_tokens_replaced_by").OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class UsernameReservationConfiguration : IEntityTypeConfiguration<UsernameReservation>
{
    public void Configure(EntityTypeBuilder<UsernameReservation> b)
    {
        b.ToTable("username_reservations", "auth", t =>
            t.HasCheckConstraint("ck_username_reservations_normalized", "normalized_username = lower(normalized_username)"));
        b.HasKey(r => r.NormalizedUsername).HasName("pk_username_reservations");
        b.Property(r => r.NormalizedUsername).HasMaxLength(30);
        b.HasIndex(r => r.UserId).HasDatabaseName("ix_username_reservations_user");
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(r => r.UserId)
            .HasConstraintName("fk_username_reservations_user").OnDelete(DeleteBehavior.Restrict);
    }
}

internal sealed class UserProfileConfiguration : IEntityTypeConfiguration<UserProfile>
{
    public void Configure(EntityTypeBuilder<UserProfile> b)
    {
        b.ToTable("user_profiles", "accounts");
        b.HasKey(p => p.UserId);
        b.Property(p => p.FullName).HasMaxLength(100);
        b.HasOne<ShahmUser>().WithOne().HasForeignKey<UserProfile>(p => p.UserId)
            .HasConstraintName("fk_user_profiles_user").OnDelete(DeleteBehavior.Restrict);
    }
}
