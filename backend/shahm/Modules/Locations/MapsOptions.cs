using Microsoft.Extensions.Options;

namespace Shahm.Modules.Locations;

/// <summary>
/// Server-side Google Maps settings (section <c>Maps</c>). The key is a secret of the API: set it in user
/// secrets or the deployment secret store, never in appsettings and never in the Web bundle. Without it the
/// address lookup answers <c>address_lookup_unavailable</c> and sends nothing to Google.
/// </summary>
public sealed class MapsOptions
{
    /// <summary>Configuration section name.</summary>
    public const string Section = "Maps";

    /// <summary>Google API key allowed to call the Geocoding API (v4) from this server. Empty: the lookup is off. Spaces around it are dropped.</summary>
    public string GeocodingApiKey { get; set => field = value?.Trim() ?? ""; } = "";

    /// <summary>How long one provider call may take, in seconds.</summary>
    public int AddressLookupTimeoutSeconds { get; set; } = 5;

    /// <summary>Address lookups one Admin may make per window, counted before any provider call.</summary>
    public int AddressLookupPermitsPerActor { get; set; } = 20;

    /// <summary>Length of the lookup window, in seconds.</summary>
    public int AddressLookupWindowSeconds { get; set; } = 60;
}

/// <summary>Refuses start-up with unusable limits or a key that cannot be sent in a header. Never prints the key.</summary>
public sealed class MapsOptionsValidator : IValidateOptions<MapsOptions>
{
    /// <inheritdoc />
    public ValidateOptionsResult Validate(string? name, MapsOptions options)
    {
        var errors = new List<string>();
        if (options.AddressLookupTimeoutSeconds is < 1 or > 30) errors.Add("Maps:AddressLookupTimeoutSeconds must be between 1 and 30.");
        if (options.AddressLookupPermitsPerActor < 1 || options.AddressLookupWindowSeconds < 1) errors.Add("Maps address lookup limits must be positive.");
        if (options.GeocodingApiKey.Any(c => c is <= ' ' or > '~')) errors.Add("Maps:GeocodingApiKey contains spaces or characters that are not allowed.");
        return errors.Count == 0 ? ValidateOptionsResult.Success : ValidateOptionsResult.Fail(errors);
    }
}
