using System.Globalization;
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Options;
using Shahm.Modules.Locations.Contracts;

namespace Shahm.Modules.Locations.Infrastructure;

/// <summary>
/// Reverse geocoding with the Google Geocoding API v4, called from the server only (Google's v4 guidance).
/// The address is fixed in code, the key travels in a header, and the field mask asks for formatted
/// addresses alone. Neither the coordinates nor the key are logged: the default HTTP client loggers, which
/// print the request address, are removed at registration. Nothing is stored or cached (D-P65).
/// </summary>
public sealed partial class GoogleGeocodingAddressProvider(HttpClient http, IOptions<MapsOptions> options, ILogger<GoogleGeocodingAddressProvider> logger)
    : IPointAddressProvider
{
    /// <summary>The documented reverse-geocoding resource. A point is appended as <c>latitude,longitude</c>.</summary>
    internal const string Endpoint = "https://geocode.googleapis.com/v4/geocode/location/";
    internal const string FieldMask = "results.formattedAddress";
    private const long MaxAnswerBytes = 256 * 1024;

    /// <summary>Registers the provider with its own client: fixed time limit and size, no redirects, no request logs.</summary>
    public static void Register(IServiceCollection services) =>
        services.AddHttpClient<IPointAddressProvider, GoogleGeocodingAddressProvider>((sp, client) =>
            {
                client.Timeout = TimeSpan.FromSeconds(sp.GetRequiredService<IOptions<MapsOptions>>().Value.AddressLookupTimeoutSeconds);
                client.MaxResponseContentBufferSize = MaxAnswerBytes;
            })
            // A redirect would carry the key header to another address.
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false, UseCookies = false })
            .RemoveAllLoggers();

    /// <inheritdoc />
    public async Task<PointAddressResult> LookupAsync(double latitude, double longitude, CancellationToken ct)
    {
        var key = options.Value.GeocodingApiKey;
        if (key.Length == 0)
        {
            logger.LogWarning("Address lookup is not configured (Maps:GeocodingApiKey).");
            return new(PointAddressOutcome.Unavailable);
        }

        using var request = new HttpRequestMessage(HttpMethod.Get, $"{Endpoint}{Degrees(latitude)},{Degrees(longitude)}?languageCode=ar&regionCode=JO");
        request.Headers.Add("X-Goog-Api-Key", key);
        request.Headers.Add("X-Goog-FieldMask", FieldMask);
        try
        {
            using var response = await http.SendAsync(request, ct);
            return response.IsSuccessStatusCode
                ? new(PointAddressOutcome.Answered, FirstUsableAddress(await response.Content.ReadAsByteArrayAsync(ct)))
                : await RefusalAsync(response, ct);
        }
        // The caller's own cancellation passes through; the client's time limit is a provider failure.
        catch (Exception e) when (!ct.IsCancellationRequested && e is (HttpRequestException or TaskCanceledException or JsonException))
        {
            logger.LogWarning("Address provider gave no usable answer: {ExceptionType}.", e.GetType().Name);
            return new(PointAddressOutcome.Failed);
        }
    }

    /// <summary>Plain decimal degrees at full precision, never an exponent or a local decimal comma.</summary>
    private static string Degrees(double value) => value.ToString("0.###############", CultureInfo.InvariantCulture);

    /// <summary>
    /// The first non-blank address. One that is only a plus code (<c>WWQM+5J عمّان</c>) is used when Google has nothing
    /// better. Google leaves <c>results</c> out when there is no match.
    /// </summary>
    private static string? FirstUsableAddress(byte[] body)
    {
        using var json = JsonDocument.Parse(body);
        if (json.RootElement.ValueKind != JsonValueKind.Object) throw new JsonException("Unexpected provider answer.");
        if (!json.RootElement.TryGetProperty("results", out var results)) return null;
        if (results.ValueKind != JsonValueKind.Array) throw new JsonException("Unexpected provider answer.");
        var addresses = results.EnumerateArray()
            .Select(r => r.ValueKind == JsonValueKind.Object && r.TryGetProperty("formattedAddress", out var a) && a.ValueKind == JsonValueKind.String ? a.GetString()!.Trim() : "")
            .Where(a => a.Length > 0).ToList();
        return addresses.FirstOrDefault(a => !PlusCode().IsMatch(a)) ?? addresses.FirstOrDefault();
    }

    /// <summary>Maps a refusal by status. Only Google's own upper-case status word is logged, never its message.</summary>
    private async Task<PointAddressResult> RefusalAsync(HttpResponseMessage response, CancellationToken ct)
    {
        var outcome = response.StatusCode switch
        {
            HttpStatusCode.TooManyRequests => PointAddressOutcome.QuotaExhausted,
            HttpStatusCode.RequestTimeout or >= HttpStatusCode.InternalServerError => PointAddressOutcome.Failed,
            _ => PointAddressOutcome.Unavailable,
        };
        logger.LogWarning("Address provider refused a lookup: HTTP {Status} {ProviderStatus}.", (int)response.StatusCode, await StatusWordAsync(response, ct));
        var wait = response.Headers.RetryAfter?.Delta;
        return new(outcome, RetryAfter: wait > TimeSpan.Zero ? wait : null);
    }

    private static async Task<string> StatusWordAsync(HttpResponseMessage response, CancellationToken ct)
    {
        try
        {
            using var json = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(ct));
            var word = json.RootElement.GetProperty("error").GetProperty("status").GetString() ?? "";
            return StatusWord().IsMatch(word) ? word : "unknown";
        }
        catch (Exception e) when (e is JsonException or InvalidOperationException or KeyNotFoundException)
        {
            return "unknown";
        }
    }

    [GeneratedRegex("^[A-Z_]{1,40}$")]
    private static partial Regex StatusWord();

    [GeneratedRegex(@"^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}\b")]
    private static partial Regex PlusCode();
}
