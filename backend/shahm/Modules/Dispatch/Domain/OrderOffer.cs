using Microsoft.Extensions.Options;

namespace Shahm.Modules.Dispatch.Domain;

/// <summary>
/// An offer of one order to one Captain (<c>dispatch.order_offers</c>). Slice C1 (D-A117) creates
/// Admin private offers only (D-A60): one open offer per order, lasting
/// <see cref="DispatchOptions.PrivateOfferLifetimeSeconds"/> of server time. Reads treat an open offer
/// whose <see cref="ExpiresAt"/> has passed as expired; the stored status changes to
/// <see cref="OfferStatuses.Expired"/> only under the order lock (a later successful write or worker).
/// </summary>
public sealed class OrderOffer
{
    /// <summary>Primary key; the identifier the Captain accepts.</summary>
    public Guid Id { get; set; }
    /// <summary>The offered order.</summary>
    public Guid OrderId { get; set; }
    /// <summary>The one Captain the offer is addressed to.</summary>
    public Guid CaptainUserId { get; set; }
    /// <summary>See <see cref="OfferModes"/>.</summary>
    public string OfferMode { get; set; } = OfferModes.AdminPrivate;
    /// <summary>See <see cref="OfferStatuses"/>.</summary>
    public string Status { get; set; } = OfferStatuses.Open;
    /// <summary>The Admin who sent the offer.</summary>
    public Guid CreatedByUserId { get; set; }
    /// <summary>Server time the offer was created (UTC).</summary>
    public DateTimeOffset CreatedAt { get; set; }
    /// <summary>Server time after which the offer cannot be accepted (UTC).</summary>
    public DateTimeOffset ExpiresAt { get; set; }
    /// <summary>Server time the offer was accepted or recorded as expired (UTC).</summary>
    public DateTimeOffset? RespondedAt { get; set; }
    /// <summary>Server time the offer was withdrawn (UTC). No C1 route withdraws; C2 cancellation does.</summary>
    public DateTimeOffset? WithdrawnAt { get; set; }

    /// <summary>True while the offer is stored open and its expiry is still in the future.</summary>
    public bool IsOpenAt(DateTimeOffset now) => Status == OfferStatuses.Open && ExpiresAt > now;
}

/// <summary>How an offer was made. Public rounds (D-A93, D-P46) add a value in a later slice.</summary>
public static class OfferModes
{
    /// <summary>An Admin offered the order to one chosen Captain (D-A60).</summary>
    public const string AdminPrivate = "admin_private";

    /// <summary>Every mode, for the database check constraint.</summary>
    public static readonly IReadOnlyList<string> All = [AdminPrivate];
}

/// <summary>Offer statuses.</summary>
public static class OfferStatuses
{
    /// <summary>Waiting for the Captain; acceptable while unexpired.</summary>
    public const string Open = "open";
    /// <summary>Accepted; the assignment exists.</summary>
    public const string Accepted = "accepted";
    /// <summary>Recorded as expired under the order lock.</summary>
    public const string Expired = "expired";
    /// <summary>Withdrawn (C2 Merchant cancellation).</summary>
    public const string Withdrawn = "withdrawn";

    /// <summary>Every status, for the database check constraint.</summary>
    public static readonly IReadOnlyList<string> All = [Open, Accepted, Expired, Withdrawn];
}

/// <summary>
/// Dispatch settings (configuration section <c>Dispatch</c>). The two-minute private offer is the
/// approved value (D-A60, D-A117); the 90-second and 100-metre location limits are D-A57.
/// </summary>
public sealed class DispatchOptions
{
    /// <summary>Configuration section name.</summary>
    public const string Section = "Dispatch";

    /// <summary>Private offer lifetime in seconds. Approved: 120.</summary>
    public int PrivateOfferLifetimeSeconds { get; set; } = 120;

    /// <summary>How long a server-received fix keeps a Captain eligible, in seconds. Approved: 90.</summary>
    public int LocationFreshSeconds { get; set; } = 90;

    /// <summary>Worst accuracy radius, in metres, that still counts as a valid fix. Approved: 100.</summary>
    public double MaxLocationAccuracyMeters { get; set; } = 100;
}

/// <summary>Refuses start-up with settings outside safe ranges.</summary>
public sealed class DispatchOptionsValidator : IValidateOptions<DispatchOptions>
{
    /// <inheritdoc />
    public ValidateOptionsResult Validate(string? name, DispatchOptions o)
    {
        var errors = new List<string>();
        if (o.PrivateOfferLifetimeSeconds is < 10 or > 3600) errors.Add("Dispatch:PrivateOfferLifetimeSeconds must be between 10 and 3600.");
        if (o.LocationFreshSeconds is < 10 or > 3600) errors.Add("Dispatch:LocationFreshSeconds must be between 10 and 3600.");
        if (o.MaxLocationAccuracyMeters is < 1 or > 10_000) errors.Add("Dispatch:MaxLocationAccuracyMeters must be between 1 and 10000.");
        return errors.Count == 0 ? ValidateOptionsResult.Success : ValidateOptionsResult.Fail(errors);
    }
}
