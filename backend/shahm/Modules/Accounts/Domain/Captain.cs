namespace Shahm.Modules.Accounts.Domain;

/// <summary>
/// Captain business data (<c>accounts.captains</c>). <c>work_governorate_id</c> from the R4.1 design
/// is deferred to the Catalogue slice, because its foreign key needs <c>reference.governorates</c>.
/// </summary>
public sealed class Captain
{
    public Guid UserId { get; set; }

    /// <summary>
    /// The permanent registration number (D-A120). Filled by the database sequence when the roster row is inserted and
    /// never changed afterwards. Formatted only by <see cref="CaptainNumbers"/>.
    /// </summary>
    public long CaptainNumber { get; private set; }

    /// <summary>Exactly 10 Latin digits after normalization (Arabic-Indic digits converted).</summary>
    public string PhoneNumber { get; set; } = "";

    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }

    /// <summary>Admin rating 0–5; 0 is a real rating and NULL means unrated (D-A86, D-A101).</summary>
    public decimal? AdminRating { get; set; }

    public Guid? RatedByUserId { get; set; }
    public DateTimeOffset? RatedAt { get; set; }

    /// <summary>Internal Admin notes; never in Captain or Merchant DTOs, never in audit diffs.</summary>
    public string? AdminNotes { get; set; }
}
