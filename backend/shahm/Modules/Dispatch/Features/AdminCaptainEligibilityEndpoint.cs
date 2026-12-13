using Shahm.Modules.Dispatch.Infrastructure;
using Shahm.Platform.Hosting;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Dispatch.Features;

/// <summary>
/// One Captain's eligibility for a private offer at <see cref="CheckedAt"/> (server time).
/// <see cref="Scope"/> is always <c>private_offer</c>: today's rule looks at the Captain only, not at an
/// order, so it says nothing about distance or public rounds (D-P46). <see cref="Reasons"/> holds the same
/// codes as the offer candidates and is empty when eligible. It carries no coordinates.
/// </summary>
public sealed record CaptainOfferEligibilityDto(Guid CaptainUserId, string Scope, bool Eligible, string[] Reasons, DateTimeOffset CheckedAt);

/// <summary>
/// <c>GET /admin/captains/{captainId}/offer-eligibility</c> for the Admin Captain details. It is a reading,
/// not a reservation: sending and accepting an offer re-check the same rule under locks.
/// </summary>
public static class AdminCaptainEligibilityEndpoint
{
    /// <summary>The only scope evaluated today.</summary>
    public const string PrivateOfferScope = "private_offer";

    /// <summary>Maps the route on the Admin group.</summary>
    public static void Map(RouteGroupBuilder admin) =>
        admin.MapGet("/captains/{captainId}/offer-eligibility", GetAsync).WithTags("Admin captains").WithName("GetCaptainOfferEligibility")
            .WithSummary("Whether the Captain can take a private offer now, with reason codes; not specific to an order")
            .Produces<CaptainOfferEligibilityDto>()
            .WithProblems(ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.ServiceUnavailable);

    private static async Task<IResult> GetAsync(string captainId, HttpContext http, CaptainDispatchEligibility eligibility, TimeProvider clock, CancellationToken ct)
    {
        if (RequestHelpers.ParseId(captainId, "captainId", http, out var id) is { } invalid) return invalid;
        var now = clock.GetUtcNow();
        var found = await eligibility.ReadAsync(id, now, ct);
        return found is null
            ? ApiProblems.Result(ApiProblems.NotFound, http)
            : TypedResults.Ok(new CaptainOfferEligibilityDto(id, PrivateOfferScope, found.Eligible, [.. found.Reasons], now));
    }
}
