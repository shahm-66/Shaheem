using NetTopologySuite.Geometries;

namespace Shahm.Modules.Accounts.Domain;

/// <summary>
/// An independent Merchant branch with exactly one sign-in account (D-A94: no parent or group).
/// <see cref="IsActive"/> is commercial activation and is separate from <c>auth.users.is_active</c>.
/// Credentials live only in <c>auth.users</c>.
/// </summary>
public sealed class Merchant
{
    /// <summary>Primary key of the Merchant branch (not the user id).</summary>
    public Guid Id { get; set; }
    /// <summary>The branch's single sign-in account in <c>auth.users</c>; unique.</summary>
    public Guid UserId { get; set; }
    /// <summary>Store name; not blank, at most 100 characters.</summary>
    public string StoreName { get; set; } = "";

    /// <summary>One of the seeded category codes. Null and legacy codes are preserved as stored.</summary>
    public string? CategoryCode { get; set; }

    /// <summary>Store phone: 10 Latin digits after normalization.</summary>
    public string StorePhoneNumber { get; set; } = "";
    /// <summary>Commercial activation, separate from the login's activity.</summary>
    public bool IsActive { get; set; }
    /// <summary>Server time of creation (UTC).</summary>
    public DateTimeOffset CreatedAt { get; set; }
    /// <summary>Server time of the last change (UTC).</summary>
    public DateTimeOffset UpdatedAt { get; set; }
    /// <summary>The Admin who created the branch.</summary>
    public Guid CreatedByUserId { get; set; }
}

/// <summary>
/// The Merchant's single current pickup point (D-A94): exact coordinates, never (0,0), with no
/// geofence or containment check. X is longitude and Y is latitude (SRID 4326).
/// </summary>
public sealed class MerchantPickupLocation
{
    /// <summary>Primary key of the pickup point.</summary>
    public Guid Id { get; set; }
    /// <summary>The owning Merchant; one pickup point per Merchant.</summary>
    public Guid MerchantId { get; set; }
    /// <summary>The area or subdivision chosen for the pickup; the governorate follows from it.</summary>
    public Guid AreaId { get; set; }
    /// <summary>Exact pickup coordinates as <c>geography(Point,4326)</c>; X = longitude, Y = latitude.</summary>
    public Point PickupPoint { get; set; } = null!;
    /// <summary>False blocks new orders from this pickup point.</summary>
    public bool IsActive { get; set; }
    /// <summary>Server time of creation (UTC).</summary>
    public DateTimeOffset CreatedAt { get; set; }
    /// <summary>Server time of the last coordinate or area change (UTC).</summary>
    public DateTimeOffset UpdatedAt { get; set; }
    /// <summary>The Admin who last set the pickup point.</summary>
    public Guid UpdatedByUserId { get; set; }
    /// <summary>
    /// Where the coordinates came from, as declared by the Admin who set them (<see cref="PickupSources"/>). Points stored
    /// before provenance existed are <see cref="PickupSources.LegacyUnknown"/>.
    /// </summary>
    public string Source { get; set; } = "";
}

/// <summary>
/// Provenance of a Merchant pickup point (owner decision A, 2026-12-15, D-A128). D-P65 (whether Google-derived points may
/// be stored) is open, so both Google categories are refused until it is decided; a point tapped on a Google basemap counts
/// as Google until D-P65 says otherwise. The server cannot inspect where a client's coordinates really came from: the
/// declaration is required, validated, stored with the point, audited with its author and part of the idempotency
/// fingerprint, so a false declaration is an attributable act, never a silent default.
/// </summary>
public static class PickupSources
{
    /// <summary>A Google Places search result.</summary>
    public const string GooglePlaces = "google_places";
    /// <summary>A tap on a Google basemap (its classification is part of D-P65).</summary>
    public const string GoogleMapTap = "google_map_tap";
    /// <summary>A tap on an OpenStreetMap basemap.</summary>
    public const string OpenStreetMap = "openstreetmap";
    /// <summary>A Photon search result (OpenStreetMap data).</summary>
    public const string Photon = "photon";
    /// <summary>Coordinates typed or pasted by the Admin.</summary>
    public const string Manual = "manual";
    /// <summary>A point stored before provenance was recorded; never accepted from a client.</summary>
    public const string LegacyUnknown = "legacy_unknown";

    /// <summary>The values a client may declare.</summary>
    public static readonly IReadOnlyList<string> Declarable = [GooglePlaces, GoogleMapTap, OpenStreetMap, Photon, Manual];

    /// <summary>Every stored value (the database CHECK constraint lists the same set).</summary>
    public static readonly IReadOnlyList<string> All = [.. Declarable, LegacyUnknown];

    /// <summary>Declared sources that may not be stored while D-P65 is open.</summary>
    public static readonly IReadOnlyList<string> BlockedUntilDp65 = [GooglePlaces, GoogleMapTap];

    /// <summary>
    /// A field error code for the declaration (<c>pickup_source_required</c>, <c>pickup_source_unknown</c>), or null when
    /// it is one of <see cref="Declarable"/>. Exact match only: no trimming or case folding turns another value into one.
    /// </summary>
    public static string? Validate(string? source) =>
        string.IsNullOrEmpty(source) ? "pickup_source_required" : Declarable.Contains(source, StringComparer.Ordinal) ? null : "pickup_source_unknown";

    /// <summary>True when the declared source may not be stored until D-P65 is decided.</summary>
    public static bool IsBlocked(string source) => BlockedUntilDp65.Contains(source, StringComparer.Ordinal);
}

/// <summary>Merchant field limits and the coordinate rule shared by validators and the schema.</summary>
public static class MerchantRules
{
    /// <summary>Maximum store name length.</summary>
    public const int StoreNameMaxLength = 100;

    /// <summary>Returns a field error code, or null when the coordinates are valid and not (0,0).</summary>
    public static string? ValidateCoordinates(double? latitude, double? longitude)
    {
        if (latitude is null || longitude is null) return "coordinates_required";
        if (!double.IsFinite(latitude.Value) || !double.IsFinite(longitude.Value)) return "coordinates_invalid";
        if (latitude is < -90 or > 90 || longitude is < -180 or > 180) return "coordinates_out_of_range";
        if (latitude == 0 && longitude == 0) return "coordinates_null_island";
        return null;
    }

    /// <summary>Builds a WGS 84 point (X = longitude, Y = latitude).</summary>
    public static Point ToPoint(double latitude, double longitude) => new(longitude, latitude) { SRID = 4326 };
}
