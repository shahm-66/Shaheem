using System.Text.Json;
using Shahm.Platform.Persistence;

namespace Shahm.Platform.Audit;

/// <summary>Stable audit event types and outcomes (authentication, accounts, catalogue and pricing).</summary>
public static class AuditTypes
{
    public const string LoginSucceeded = "auth.login_succeeded";
    public const string LoginFailed = "auth.login_failed";
    public const string RefreshSucceeded = "auth.refresh_succeeded";
    public const string RefreshRejected = "auth.refresh_rejected";
    public const string RefreshReuseDetected = "auth.refresh_reuse_detected";
    public const string Logout = "auth.logout";
    public const string SessionReplaced = "auth.session_replaced";
    public const string AccountCreated = "account.created";
    public const string PasswordReset = "account.password_reset";
    public const string StatusChanged = "account.status_changed";
    public const string StatusChangeRefused = "account.status_change_refused";
    public const string AdminBootstrapped = "account.admin_bootstrapped";
    /// <summary>An Admin changed a Captain's full name or phone (no password involved).</summary>
    public const string ProfileUpdated = "account.profile_updated";
    /// <summary>An Admin renamed an account; the old username stays reserved.</summary>
    public const string UsernameChanged = "account.username_changed";
    /// <summary>An Admin changed a Captain's rating value (before/after recorded).</summary>
    public const string CaptainRatingChanged = "captain.rating_changed";
    /// <summary>An Admin changed a Captain's internal notes; the text is never recorded.</summary>
    public const string CaptainNotesChanged = "captain.notes_changed";
    /// <summary>An Admin changed a Merchant's store name, category, phone or activity.</summary>
    public const string MerchantUpdated = "merchant.updated";
    /// <summary>An Admin changed a Merchant's pickup area or coordinates.</summary>
    public const string MerchantPickupUpdated = "merchant.pickup_updated";
    /// <summary>An Admin created a governorate.</summary>
    public const string GovernorateCreated = "catalogue.governorate_created";
    /// <summary>An Admin changed a governorate.</summary>
    public const string GovernorateUpdated = "catalogue.governorate_updated";
    /// <summary>An Admin created an area or subdivision.</summary>
    public const string AreaCreated = "catalogue.area_created";
    /// <summary>An Admin changed an area; a notes change is recorded without the text.</summary>
    public const string AreaUpdated = "catalogue.area_updated";
    /// <summary>An Admin confirmed an area bundle (counts and created ids recorded).</summary>
    public const string AreaBundleCreated = "catalogue.area_bundle_created";
    /// <summary>An Admin set a Merchant's price for one destination.</summary>
    public const string PriceSet = "pricing.price_set";
    /// <summary>An Admin changed a Merchant's coverage (added and removed areas).</summary>
    public const string CoverageChanged = "pricing.coverage_changed";
    /// <summary>An Admin copied prices from one Merchant to another.</summary>
    public const string PricesCopied = "pricing.prices_copied";
    /// <summary>An applicant submitted a Captain registration (pending identity created, D-A103).</summary>
    public const string CaptainRegistrationSubmitted = "captain_registration.submitted";
    /// <summary>An Admin approved a registration; the Captain account was provisioned in the same transaction.</summary>
    public const string CaptainRegistrationApproved = "captain_registration.approved";
    /// <summary>An Admin rejected a registration; the identity stays inactive and reserved.</summary>
    public const string CaptainRegistrationRejected = "captain_registration.rejected";

    /// <summary>A Merchant created an order (Slice B). Changes hold no customer data.</summary>
    public const string OrderCreated = "order.created";
    /// <summary>An Admin recorded a verified external recharge (D-A109); changes hold the entry and before/after balances.</summary>
    public const string WalletRecharged = "wallet.recharged";
    /// <summary>An Admin recorded a manual wallet debit (D-A109); the reason is the audit reason.</summary>
    public const string WalletDebited = "wallet.debited";
    /// <summary>A Captain changed their own availability (D-A87).</summary>
    public const string CaptainAvailabilityChanged = "captain.availability_changed";
    /// <summary>An Admin sent a private offer (Slice C1).</summary>
    public const string OrderOfferedPrivately = "order.offered_privately";
    /// <summary>A Captain accepted an offer and the assignment started (Slice C1).</summary>
    public const string OrderOfferAccepted = "order.offer_accepted";
    /// <summary>The assigned Captain recorded the first arrival at the pickup (Slice C2).</summary>
    public const string OrderPickupArrived = "order.pickup_arrived";
    /// <summary>The Merchant cancelled an order before first arrival (Slice C2).</summary>
    public const string OrderCancelled = "order.cancelled";
    public const string Success = "success";
    public const string Denied = "denied";
}

/// <summary>
/// Adds audit rows to the current write context, so they commit or roll back with the command.
/// Callers pass only identifiers and allowed, non-secret values.
/// </summary>
public sealed class AuditWriter(ShahmDbContext db, TimeProvider clock)
{
    public void Add(string eventType, string outcome, Guid? actor = null, Guid? subject = null, Guid? session = null,
        string? reason = null, object? changes = null, string? resourceType = null, string? resourceId = null)
    {
        db.Set<AuditEvent>().Add(new AuditEvent
        {
            Id = Guid.NewGuid(),
            EventType = eventType,
            Outcome = outcome,
            ActorUserId = actor,
            SubjectUserId = subject,
            SessionId = session,
            Reason = reason is { Length: > 200 } ? reason[..200] : reason,
            Changes = changes is null ? null : JsonSerializer.Serialize(changes),
            ResourceType = resourceType,
            ResourceId = resourceId,
            OccurredAt = clock.GetUtcNow(),
        });
    }

    /// <summary>Adds and saves immediately, for denials that have no command transaction.</summary>
    public async Task WriteNowAsync(string eventType, string outcome, Guid? actor = null, Guid? subject = null,
        Guid? session = null, string? reason = null, CancellationToken ct = default)
    {
        Add(eventType, outcome, actor, subject, session, reason);
        await db.SaveChangesAsync(ct);
    }
}
