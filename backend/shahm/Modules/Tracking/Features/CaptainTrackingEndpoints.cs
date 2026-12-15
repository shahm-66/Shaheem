using System.Diagnostics;
using Shahm.Platform.Observability;
using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Identity.Infrastructure;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Tracking.Domain;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Tracking.Features;

/// <summary>Availability change: true = Available for new offers.</summary>
public sealed record CaptainAvailabilityRequest(bool? IsAvailable);

/// <summary>The Captain's availability as stored. <see cref="Changed"/> is false when the request repeated the current value.</summary>
public sealed record CaptainAvailabilityDto(bool IsAvailable, DateTimeOffset ChangedAt, bool Changed);

/// <summary>One device fix. <see cref="CapturedAt"/> is device time and only orders samples of one session.</summary>
public sealed record CaptainLocationRequest(double? Latitude, double? Longitude, double? AccuracyMeters, DateTimeOffset? CapturedAt);

/// <summary>
/// Location receipt. <see cref="Accepted"/> is false when the sample was not newer than the stored
/// fix of the same session (it was ignored). <see cref="ReceivedAt"/> is the server time of the fix
/// now stored for this session.
/// </summary>
public sealed record CaptainLocationReceipt(bool Accepted, DateTimeOffset ReceivedAt);

/// <summary>
/// Captain availability and location (Slice C1, D-A117). Availability is separate from the account
/// (D-A87): going Available never activates an account and going unavailable never ends a live trip.
/// The latest fix belongs to the reporting session; the local trial reports foreground fixes while
/// Available.
/// </summary>
public static class CaptainTrackingEndpoints
{
    /// <summary>Command type of an availability change (idempotency scope).</summary>
    public const string AvailabilityCommand = "captain.availability.set";

    /// <summary>A device time more than this far ahead of the server is refused.</summary>
    public static readonly TimeSpan MaxClockAhead = TimeSpan.FromMinutes(2);

    /// <summary>Maps the routes on the Captain group.</summary>
    public static void Map(RouteGroupBuilder captain)
    {
        captain.MapGet("/availability", GetAsync).WithTags("Captain").WithName("GetOwnAvailability")
            .WithSummary("The signed-in Captain's availability for new offers").Produces<CaptainAvailabilityDto>()
            .WithProblems(ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.ServiceUnavailable);
        captain.MapPut("/availability", SetAsync).WithTags("Captain").WithName("SetOwnAvailability").WithBodyLimit()
            .WithSummary("Become Available or unavailable for new offers (never ends a live trip)").Produces<CaptainAvailabilityDto>()
            .WithProblems(ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired,
                ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate,
                ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable);
        captain.MapPut("/location", ReportLocationAsync).WithTags("Captain").WithName("ReportOwnLocation").WithBodyLimit()
            .WithSummary("Report the current session's latest device fix (no Idempotency-Key; older samples are ignored)")
            .Produces<CaptainLocationReceipt>()
            .WithProblems(ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession,
                ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable);
    }

    private static async Task<IResult> GetAsync(HttpContext http, ShahmDbContext db, CancellationToken ct)
    {
        var userId = http.Current().UserId;
        var row = await db.Set<CaptainAvailability>().AsNoTracking().SingleOrDefaultAsync(a => a.CaptainUserId == userId, ct);
        return row is null ? ApiProblems.Result(ApiProblems.NotFound, http) : TypedResults.Ok(new CaptainAvailabilityDto(row.IsAvailable, row.ChangedAt, false));
    }

    private static async Task<IResult> SetAsync(CaptainAvailabilityRequest? body, HttpContext http, IdempotentCommandRunner runner, ShahmDbContext db,
        SessionStore sessions, AuditWriter audit, TimeProvider clock)
    {
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        if (body.IsAvailable is not { } available)
            return ApiProblems.Result(ApiProblems.ValidationFailed, http, new Dictionary<string, string[]> { ["isAvailable"] = ["is_available_required"] });
        var actor = http.Current();
        return await runner.RunAsync(http, actor.UserId, AvailabilityCommand, new { available }, async ct =>
        {
            // Same lock order as offer and acceptance: account row first, then availability.
            await sessions.LockUserForWorkAsync(actor.UserId, ct);
            var row = await db.Set<CaptainAvailability>()
                .FromSql($"SELECT * FROM tracking.captain_availability WHERE captain_user_id = {actor.UserId} FOR UPDATE").SingleOrDefaultAsync(ct);
            if (row is null) return new ApiFailure(ApiProblems.NotFound);
            if (row.IsAvailable == available) return new CommandSuccess(StatusCodes.Status200OK, new CaptainAvailabilityDto(available, row.ChangedAt, false));
            var now = clock.GetUtcNow();
            row.IsAvailable = available;
            row.ChangedAt = now;
            row.ChangedByUserId = actor.UserId;
            audit.Add(AuditTypes.CaptainAvailabilityChanged, AuditTypes.Success, actor: actor.UserId, subject: actor.UserId, session: actor.SessionId,
                resourceType: "captain", resourceId: actor.UserId.ToString("D"), changes: new { isAvailable = new { from = !available, to = available } });
            await db.SaveChangesAsync(ct);
            return new CommandSuccess(StatusCodes.Status200OK, new CaptainAvailabilityDto(available, now, true));
        });
    }

    private static async Task<IResult> ReportLocationAsync(CaptainLocationRequest? body, HttpContext http, ShahmDbContext db, TimeProvider clock, CancellationToken ct)
    {
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var now = clock.GetUtcNow();
        var errors = new Dictionary<string, string[]>();
        if (body.Latitude is not { } lat || !double.IsFinite(lat) || lat is < -90 or > 90) errors["latitude"] = ["latitude_invalid"];
        if (body.Longitude is not { } lng || !double.IsFinite(lng) || lng is < -180 or > 180) errors["longitude"] = ["longitude_invalid"];
        if (body.AccuracyMeters is not { } accuracy || !double.IsFinite(accuracy) || accuracy <= 0) errors["accuracyMeters"] = ["accuracy_invalid"];
        if (body.CapturedAt is not { } captured) errors["capturedAt"] = ["captured_at_required"];
        else if (captured > now + MaxClockAhead) errors["capturedAt"] = ["captured_at_in_future"];
        // (0,0) is the app's "no position" value, never a real fix in Jordan.
        if (errors.Count == 0 && body.Latitude == 0 && body.Longitude == 0) errors["latitude"] = ["location_not_set"];
        if (errors.Count > 0)
        {
            ShahmTelemetry.LocationReports.Add(1, new KeyValuePair<string, object?>("shahm.result", "invalid"));
            return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);
        }

        var actor = http.Current();
        var started = Stopwatch.GetTimestamp();
        // One statement: replace the row for a new session, or for a strictly newer sample of the same session. When it
        // stores the sample it returns the stored time, so the usual report needs no second statement (stabilization
        // 2026-12-15). When it stores nothing (an older or repeated sample, or not a Captain), the current row is read in
        // a separate statement exactly as before: a later statement sees a concurrent first report that this one's
        // snapshot cannot, so that case keeps answering 200, never 404.
        var written = await db.Database.SqlQuery<DateTimeOffset>($"""
            INSERT INTO tracking.captain_latest_locations (captain_user_id, session_id, point, accuracy_m, captured_at, received_at)
            SELECT {actor.UserId}, {actor.SessionId}, ST_SetSRID(ST_MakePoint({body.Longitude!.Value}, {body.Latitude!.Value}), 4326)::geography,
                   {body.AccuracyMeters!.Value}, {body.CapturedAt!.Value}, {now}
            WHERE EXISTS (SELECT 1 FROM accounts.captains WHERE user_id = {actor.UserId})
            ON CONFLICT (captain_user_id) DO UPDATE
               SET session_id = EXCLUDED.session_id, point = EXCLUDED.point, accuracy_m = EXCLUDED.accuracy_m,
                   captured_at = EXCLUDED.captured_at, received_at = EXCLUDED.received_at
             WHERE captain_latest_locations.session_id <> EXCLUDED.session_id
                OR EXCLUDED.captured_at > captain_latest_locations.captured_at
            RETURNING received_at AS "Value"
            """).ToListAsync(ct);
        var stored = written.Count;
        var current = stored > 0 ? written[0] : await db.Set<CaptainLatestLocation>().AsNoTracking()
            .Where(l => l.CaptainUserId == actor.UserId).Select(l => (DateTimeOffset?)l.ReceivedAt).SingleOrDefaultAsync(ct);
        // Metric tags are the result word only: never the Captain, the session or the coordinates.
        var result = new KeyValuePair<string, object?>("shahm.result", current is null ? "not_captain" : stored > 0 ? "stored" : "ignored");
        ShahmTelemetry.LocationReports.Add(1, result);
        ShahmTelemetry.LocationReportDuration.Record(Stopwatch.GetElapsedTime(started).TotalSeconds, result);
        if (current is null) return ApiProblems.Result(ApiProblems.NotFound, http);
        return TypedResults.Ok(new CaptainLocationReceipt(stored > 0, current.Value));
    }
}
