using Shahm.Platform.Observability;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Locations.Contracts;
using Shahm.Platform.Hosting;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Locations.Features;

/// <summary>A point in decimal degrees (WGS 84). It is sent in the body so no address or log line holds it.</summary>
public sealed record PointAddressRequest(double? Latitude, double? Longitude);

/// <summary>The readable address of the point, or null when the provider answered that it has none.</summary>
public sealed record PointAddressDto(string? FormattedAddress);

/// <summary>
/// Address lookup for a point an Admin tapped on a map. It reads no table beyond the session check and saves
/// nothing. The tapped coordinates stay the caller's: a nearby place's address never moves the point.
/// </summary>
public static class AdminPointAddressEndpoint
{
    /// <summary>Maps <c>POST /admin/point-address-lookups</c> on the Admin group.</summary>
    public static void Map(RouteGroupBuilder admin) =>
        admin.MapPost("/point-address-lookups", LookupAsync).WithTags("Admin locations").WithName("LookupPointAddress").WithBodyLimit()
            .WithSummary("Find the readable Arabic address of a chosen map point (null when there is none; nothing is saved)")
            .WithDescription("Limited per Admin before the provider is called. 429 rate_limited and 503 address_lookup_quota_exhausted may carry Retry-After (seconds).")
            .Produces<PointAddressDto>()
            .WithProblems(ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession,
                ApiProblems.Forbidden, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.RateLimited,
                ApiProblems.AddressLookupFailed, ApiProblems.AddressLookupUnavailable, ApiProblems.AddressLookupQuotaExhausted, ApiProblems.ServiceUnavailable);

    private static async Task<IResult> LookupAsync(PointAddressRequest? body, HttpContext http, PointAddressThrottle throttle,
        IPointAddressProvider provider, CancellationToken ct)
    {
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        // The same point rule as the Merchant pickup, checked before the limit and before any provider call.
        if (MerchantRules.ValidateCoordinates(body.Latitude, body.Longitude) is { } code)
            return ApiProblems.Result(ApiProblems.ValidationFailed, http, new Dictionary<string, string[]> { ["coordinates"] = [code] });
        if (!throttle.TryAcquire(http.Current().UserId, out var wait)) return Refuse(ApiProblems.RateLimited, http, wait);

        var result = await provider.LookupAsync(body.Latitude!.Value, body.Longitude!.Value, ct);
        ShahmTelemetry.AddressLookups.Add(1, new KeyValuePair<string, object?>("shahm.outcome", OutcomeTag(result.Outcome)));
        return result.Outcome switch
        {
            PointAddressOutcome.Answered => TypedResults.Ok(new PointAddressDto(result.FormattedAddress)),
            PointAddressOutcome.QuotaExhausted => Refuse(ApiProblems.AddressLookupQuotaExhausted, http, result.RetryAfter),
            PointAddressOutcome.Unavailable => Refuse(ApiProblems.AddressLookupUnavailable, http, null),
            _ => Refuse(ApiProblems.AddressLookupFailed, http, null),
        };
    }

    /// <summary>The metric word for an outcome (fixed vocabulary; never the address or the point).</summary>
    private static string OutcomeTag(PointAddressOutcome outcome) => outcome switch
    {
        PointAddressOutcome.Answered => "answered",
        PointAddressOutcome.Unavailable => "unavailable",
        PointAddressOutcome.QuotaExhausted => "quota_exhausted",
        _ => "failed",
    };

    private static IResult Refuse(ProblemKind kind, HttpContext http, TimeSpan? wait)
    {
        if (wait is { } value) http.Response.Headers.RetryAfter = ((int)Math.Ceiling(value.TotalSeconds)).ToString();
        return ApiProblems.Result(kind, http);
    }
}
