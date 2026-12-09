using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Orders.Domain;

namespace Shahm.Modules.Finance.Infrastructure;

/// <summary><c>finance.wallet_recharges</c>: Admin-verified external recharges (D-A109).</summary>
internal sealed class WalletRechargeConfiguration : IEntityTypeConfiguration<WalletRecharge>
{
    public void Configure(EntityTypeBuilder<WalletRecharge> b)
    {
        var methods = string.Join(", ", TransferMethods.All.Select(m => $"'{m}'"));
        b.ToTable("wallet_recharges", "finance", t =>
        {
            // Positive only; no 5,000-fils ceiling on the amount or the resulting balance (D-A109).
            t.HasCheckConstraint("ck_wallet_recharges_amount_positive", "amount_fils > 0");
            // Optional since D-A110 (R6): unknown values are still refused.
            t.HasCheckConstraint("ck_wallet_recharges_transfer_method", $"transfer_method IS NULL OR transfer_method IN ({methods})");
            t.HasCheckConstraint("ck_wallet_recharges_reference_length", "external_reference IS NULL OR char_length(external_reference) BETWEEN 1 AND 100");
        });
        b.Property(r => r.TransferMethod).HasMaxLength(32);
        b.Property(r => r.ExternalReference).HasMaxLength(100);
        b.HasIndex(r => new { r.WalletId, r.ConfirmedAt }).HasDatabaseName("ix_wallet_recharges_wallet_confirmed");
        b.HasOne<Wallet>().WithMany().HasForeignKey(r => r.WalletId).HasConstraintName("fk_wallet_recharges_wallet").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(r => r.ConfirmedByUserId).HasConstraintName("fk_wallet_recharges_confirmed_by").OnDelete(DeleteBehavior.Restrict);
    }
}

/// <summary>
/// <c>finance.wallet_entries</c>: the append-only ledger. Per-kind checks keep a recharge positive and
/// tied to one recharge row, a commission at most once per order and never positive, and a manual
/// adjustment non-zero with an Admin actor and a reason. No balance CHECK: balances may be negative and
/// cross the −1,000-fils work threshold (D-A109).
/// </summary>
internal sealed class WalletEntryConfiguration : IEntityTypeConfiguration<WalletEntry>
{
    public void Configure(EntityTypeBuilder<WalletEntry> b)
    {
        b.ToTable("wallet_entries", "finance", t =>
        {
            t.HasCheckConstraint("ck_wallet_entries_type",
                $"entry_type IN ('{WalletEntryKinds.RechargeCredit}', '{WalletEntryKinds.CommissionDebit}', '{WalletEntryKinds.ManualAdjustment}')");
            t.HasCheckConstraint("ck_wallet_entries_recharge_shape",
                $"entry_type <> '{WalletEntryKinds.RechargeCredit}' OR (delta_fils > 0 AND recharge_id IS NOT NULL AND order_id IS NULL AND actor_user_id IS NOT NULL)");
            t.HasCheckConstraint("ck_wallet_entries_commission_shape",
                $"entry_type <> '{WalletEntryKinds.CommissionDebit}' OR (delta_fils <= 0 AND order_id IS NOT NULL AND recharge_id IS NULL)");
            t.HasCheckConstraint("ck_wallet_entries_adjustment_shape",
                $"entry_type <> '{WalletEntryKinds.ManualAdjustment}' OR (delta_fils <> 0 AND actor_user_id IS NOT NULL AND reason IS NOT NULL AND recharge_id IS NULL AND order_id IS NULL)");
            t.HasCheckConstraint("ck_wallet_entries_reason_length", "reason IS NULL OR char_length(reason) BETWEEN 1 AND 500");
        });
        b.Property(e => e.EntryType).HasMaxLength(32);
        b.Property(e => e.Reason).HasMaxLength(500);
        b.HasIndex(e => e.FinancialEffectId).IsUnique().HasDatabaseName("uq_wallet_entries_financial_effect");
        b.HasIndex(e => e.RechargeId).IsUnique().HasFilter("recharge_id IS NOT NULL").HasDatabaseName("uq_wallet_entries_recharge");
        b.HasIndex(e => e.OrderId).IsUnique().HasFilter($"entry_type = '{WalletEntryKinds.CommissionDebit}'").HasDatabaseName("uq_wallet_entries_commission_order");
        b.HasIndex(e => new { e.WalletId, e.CreatedAt }).IsDescending(false, true).HasDatabaseName("ix_wallet_entries_wallet_created");
        b.HasOne<Wallet>().WithMany().HasForeignKey(e => e.WalletId).HasConstraintName("fk_wallet_entries_wallet").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<WalletRecharge>().WithMany().HasForeignKey(e => e.RechargeId).HasConstraintName("fk_wallet_entries_recharge").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<Order>().WithMany().HasForeignKey(e => e.OrderId).HasConstraintName("fk_wallet_entries_order").OnDelete(DeleteBehavior.Restrict);
        b.HasOne<ShahmUser>().WithMany().HasForeignKey(e => e.ActorUserId).HasConstraintName("fk_wallet_entries_actor").OnDelete(DeleteBehavior.Restrict);
    }
}
