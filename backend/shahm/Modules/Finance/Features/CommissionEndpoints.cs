using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Security;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Finance.Features;

/// <summary>The active global commission rate.</summary>
/// <param name="CommissionRateBps">Basis points (2000 = 20%).</param>
/// <param name="UpdatedAt">When this rate became active (UTC); send it back as <c>expectedUpdatedAt</c>.</param>
public sealed record CommissionRateDto(int CommissionRateBps, DateTimeOffset UpdatedAt);

/// <summary>A request to change the global rate. The acting Admin comes from the session, never from the body.</summary>
/// <param name="CommissionRateBps">The new rate as a plain JSON integer; a quoted or fractional value is refused.</param>
/// <param name="ExpectedUpdatedAt">The <c>updatedAt</c> this change was based on.</param>
public sealed record UpdateCommissionRateRequest(
    [property: JsonNumberHandling(JsonNumberHandling.Strict)] int? CommissionRateBps, DateTimeOffset? ExpectedUpdatedAt);

/// <summary>One audited change of the global rate.</summary>
/// <param name="ChangedAt">Server time of the change (UTC).</param>
/// <param name="PreviousRateBps">The rate before the change.</param>
/// <param name="NewRateBps">The rate after the change.</param>
/// <param name="AdminUserId">The Admin who made the change.</param>
/// <param name="AdminUsername">That Admin's current username.</param>
/// <param name="AdminFullName">That Admin's full name, when recorded.</param>
public sealed record CommissionRateChangeDto(
    DateTimeOffset ChangedAt, int PreviousRateBps, int NewRateBps, Guid AdminUserId, string? AdminUsername, string? AdminFullName);

/// <summary>
/// The Admin-managed global commission rate: <c>GET/PATCH /admin/commission</c> and
/// <c>GET /admin/commission/history</c>. A change is prospective only. It updates the single settings
/// row and appends one audit event in the same transaction, and touches no order, wallet or ledger entry.
/// </summary>
public static class CommissionEndpoints
{
    /// <summary>The runner command type of a rate change.</summary>
    public const string CommandType = "admin.commission.update";
    /// <summary>Most history rows one request returns.</summary>
    public const int MaxHistory = 50;
    private const int DefaultHistory = 10;
    private const string ResourceType = "commission_settings";

    private static readonly ProblemKind[] ReadProblems =
        [ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.ServiceUnavailable];

    private static readonly ProblemKind[] WriteProblems =
        [ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable];

    /// <summary>Maps the routes on the Admin group.</summary>
    public static void Map(RouteGroupBuilder admin)
    {
        var commission = admin.MapGroup("/commission").WithTags("Admin commission");
        commission.MapGet("", ReadAsync).WithName("GetCommissionRate")
            .WithSummary("Read the active global commission rate")
            .Produces<CommissionRateDto>().WithProblems(ReadProblems);
        commission.MapPatch("", UpdateAsync).WithName("UpdateCommissionRate").WithBodyLimit()
            .WithSummary("Change the global commission rate for later order snapshots only")
            .Produces<CommissionRateDto>().WithProblems(WriteProblems);
        commission.MapGet("/history", HistoryAsync).WithName("ListCommissionRateChanges")
            .WithSummary("List recent audited changes of the global commission rate, newest first")
            .Produces<CommissionRateChangeDto[]>().WithProblems([ApiProblems.ValidationFailed, .. ReadProblems]);
    }

    private static async Task<IResult> ReadAsync(ShahmDbContext db, CancellationToken ct) =>
        TypedResults.Ok(await db.Set<CommissionSettings>().AsNoTracking().Where(s => s.Id == CommissionSettings.SingletonId)
            .Select(s => new CommissionRateDto(s.CommissionRateBps, s.UpdatedAt)).SingleAsync(ct));

    private static async Task<IResult> UpdateAsync(UpdateCommissionRateRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, AuditWriter audit, TimeProvider clock)
    {
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var errors = new Dictionary<string, string[]>();
        if (body.CommissionRateBps is null) errors["commissionRateBps"] = ["commission_rate_required"];
        else if (!CommissionRules.IsSupportedRate(body.CommissionRateBps.Value)) errors["commissionRateBps"] = ["commission_rate_out_of_range"];
        if (body.ExpectedUpdatedAt is null) errors["expectedUpdatedAt"] = ["expected_updated_at_required"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var rateBps = body.CommissionRateBps!.Value;
        var expected = Microseconds(body.ExpectedUpdatedAt!.Value);
        var actor = http.Current();
        return await runner.RunAsync(http, actor.UserId, CommandType, new { rateBps, expected }, async ct =>
        {
            var settings = await db.Set<CommissionSettings>()
                .FromSql($"SELECT * FROM finance.commission_settings WHERE id = {CommissionSettings.SingletonId} FOR UPDATE").SingleAsync(ct);
            if (Microseconds(settings.UpdatedAt) != expected)
                return ApiFailure.Field(ApiProblems.ConcurrentUpdate, "expectedUpdatedAt", "commission_changed");
            var previous = settings.CommissionRateBps;
            if (previous == rateBps)
                return ApiFailure.Field(ApiProblems.ValidationFailed, "commissionRateBps", "commission_rate_unchanged");

            settings.CommissionRateBps = rateBps;
            settings.UpdatedAt = NextVersion(settings.UpdatedAt, clock.GetUtcNow());
            settings.UpdatedByUserId = actor.UserId;
            audit.Add(AuditTypes.CommissionRateChanged, AuditTypes.Success, actor: actor.UserId, session: actor.SessionId,
                resourceType: ResourceType, resourceId: CommissionSettings.SingletonId.ToString(CultureInfo.InvariantCulture),
                changes: new RateChange(new RateStep(previous, rateBps)));
            await db.SaveChangesAsync(ct);
            return new CommandSuccess(StatusCodes.Status200OK, new CommissionRateDto(settings.CommissionRateBps, settings.UpdatedAt));
        });
    }

    private static async Task<IResult> HistoryAsync(HttpContext http, ShahmDbContext db, IAccountNameReader accounts, CancellationToken ct, string? limit = null)
    {
        var take = DefaultHistory;
        if (!string.IsNullOrWhiteSpace(limit) && (!int.TryParse(limit, NumberStyles.None, CultureInfo.InvariantCulture, out take) || take < 1 || take > MaxHistory))
            return ApiProblems.Result(ApiProblems.ValidationFailed, http, new Dictionary<string, string[]> { ["limit"] = ["limit_invalid"] });

        var events = await db.Set<AuditEvent>().AsNoTracking()
            .Where(e => e.EventType == AuditTypes.CommissionRateChanged && e.Outcome == AuditTypes.Success)
            .OrderByDescending(e => e.OccurredAt).ThenBy(e => e.Id)
            .Select(e => new { e.OccurredAt, ActorUserId = e.ActorUserId!.Value, e.Changes }).Take(take).ToListAsync(ct);
        var names = await accounts.ReadAsync(events.Select(e => e.ActorUserId).Distinct().ToArray(), ct);
        return TypedResults.Ok(events.Select(e =>
        {
            var step = JsonSerializer.Deserialize<RateChange>(e.Changes!)!.Rate;
            var admin = names.GetValueOrDefault(e.ActorUserId);
            return new CommissionRateChangeDto(e.OccurredAt, step.From, step.To, e.ActorUserId, admin?.Username, admin?.FullName);
        }).ToArray());
    }

    private static long Microseconds(DateTimeOffset value) => value.UtcTicks / TimeSpan.TicksPerMicrosecond;

    /// <summary>The change time at PostgreSQL's precision, always after the previous version even if the clock stepped back.</summary>
    private static DateTimeOffset NextVersion(DateTimeOffset previous, DateTimeOffset now) =>
        new(Math.Max(Microseconds(now), Microseconds(previous) + 1) * TimeSpan.TicksPerMicrosecond, TimeSpan.Zero);

    /// <summary>The audit payload: <c>{"commissionRateBps":{"from":…,"to":…}}</c>, like the other audited edits.</summary>
    private sealed record RateChange([property: JsonPropertyName("commissionRateBps")] RateStep Rate);

    private sealed record RateStep([property: JsonPropertyName("from")] int From, [property: JsonPropertyName("to")] int To);
}
