namespace Shahm.Modules.Accounts.Domain;

/// <summary>
/// A Captain's self-registration awaiting an Admin decision (D-A103), stored in
/// <c>accounts.captain_registration_requests</c>. It links exactly one pre-approval identity
/// (an inactive <c>auth.users</c> row with no role, no profile and no session). Operational Captain
/// rows (role, profile, Captain, wallet, availability) are written only by the approval transaction.
/// The record keeps only the data needed to review the request; credentials stay in Identity.
/// </summary>
public sealed class CaptainRegistrationRequest
{
    /// <summary>Opaque, stable request reference returned to the applicant.</summary>
    public Guid Id { get; set; }

    /// <summary>The linked pre-approval identity (one request per identity).</summary>
    public Guid UserId { get; set; }

    /// <summary>Full name as submitted (trimmed, 1–100 characters). Copied to the profile on approval.</summary>
    public string FullName { get; set; } = "";

    /// <summary>Exactly 10 Latin digits after normalization. Copied to the Captain row on approval.</summary>
    public string PhoneNumber { get; set; } = "";

    /// <summary>One of <see cref="CaptainRegistrationStatuses"/>.</summary>
    public string Status { get; set; } = CaptainRegistrationStatuses.Pending;

    /// <summary>Server time of the first accepted submission.</summary>
    public DateTimeOffset SubmittedAt { get; set; }

    /// <summary>The Admin who decided; null while pending.</summary>
    public Guid? ReviewedByUserId { get; set; }

    /// <summary>Server time of the decision; null while pending.</summary>
    public DateTimeOffset? DecidedAt { get; set; }

    /// <summary>Client operation id (the submission's <c>Idempotency-Key</c>); unique, binds replays.</summary>
    public Guid SubmissionOperationId { get; set; }

    /// <summary>Keyed HMAC of the submitted payload, so a replay must carry the same body.</summary>
    public string SubmissionFingerprint { get; set; } = "";

    /// <summary>SHA-256 hex digest of the applicant's registration proof; the proof itself is never stored.</summary>
    public string ProofDigest { get; set; } = "";
}

/// <summary>The three registration states. Approved and rejected are terminal.</summary>
public static class CaptainRegistrationStatuses
{
    public const string Pending = "pending";
    public const string Approved = "approved";
    public const string Rejected = "rejected";

    public static readonly IReadOnlyList<string> All = [Pending, Approved, Rejected];
}
