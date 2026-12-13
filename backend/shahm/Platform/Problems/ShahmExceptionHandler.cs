using System.Net.Sockets;
using System.Text.Json;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Shahm.Platform.Problems;

/// <summary>
/// Central exception-to-problem mapping. Unknown failures become a generic <c>internal_error</c>
/// with a trace id; nothing from the exception reaches the response body.
/// </summary>
public sealed class ShahmExceptionHandler(ILogger<ShahmExceptionHandler> logger) : IExceptionHandler
{
    /// <summary>PostgreSQL unique/exclusion constraints that map to a public conflict code.</summary>
    private static readonly Dictionary<string, ProblemKind> KnownConstraints = new(StringComparer.Ordinal)
    {
        ["uq_users_normalized_username"] = ApiProblems.UsernameUnavailable,
        ["pk_username_reservations"] = ApiProblems.UsernameUnavailable,
        ["uq_idempotency_actor_command_key"] = ApiProblems.ConcurrentUpdate,
        // Slice C1 backstops behind the order and account locks.
        ["uq_order_offers_open_order"] = ApiProblems.ConcurrentUpdate,
        ["uq_order_assignments_active_order"] = ApiProblems.OfferUnavailable,
        ["uq_order_assignments_active_captain"] = ApiProblems.OfferUnavailable,
        ["uq_order_assignments_offer"] = ApiProblems.OfferUnavailable,
        ["uq_captain_unrevoked_mobile_session"] = ApiProblems.ConcurrentUpdate,
        ["uq_areas_scoped_normalized_name"] = ApiProblems.AreaNameConflict,
        ["uq_merchants_user"] = ApiProblems.ConcurrentUpdate,
        ["uq_merchant_pickups_merchant"] = ApiProblems.ConcurrentUpdate,
        ["pk_merchant_area_prices"] = ApiProblems.ConcurrentUpdate,
        ["pk_merchant_area_coverage"] = ApiProblems.ConcurrentUpdate,
        // Submissions are serialized by advisory locks first; a race that still reaches these is a retry case.
        ["uq_captain_registration_operation"] = ApiProblems.ConcurrentUpdate,
        ["uq_captain_registration_user"] = ApiProblems.ConcurrentUpdate,
    };

    /// <summary>Named check violations that the application validates first; a race still maps to a stable code.</summary>
    private static readonly Dictionary<string, ProblemKind> KnownChecks = new(StringComparer.Ordinal)
    {
        ["ck_areas_single_level"] = ApiProblems.ConcurrentUpdate,
    };

    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception exception, CancellationToken ct)
    {
        // A disconnected client is not a server defect; no response can be written.
        if (exception is OperationCanceledException && http.RequestAborted.IsCancellationRequested)
        {
            logger.LogDebug("Request cancelled by the client.");
            return true;
        }
        if (http.Response.HasStarted) return false;

        var kind = Classify(exception);
        if (kind == ApiProblems.InternalError)
            logger.LogError(exception, "Unhandled failure on {Method} {Path}.", http.Request.Method, http.Request.Path.Value);
        else if (kind == ApiProblems.ServiceUnavailable)
            logger.LogWarning("Dependency unavailable on {Method} {Path}: {ExceptionType}.", http.Request.Method, http.Request.Path.Value, exception.GetType().Name);

        await ApiProblems.WriteAsync(http, kind);
        return true;
    }

    internal static ProblemKind Classify(Exception exception) => exception switch
    {
        BadHttpRequestException bad => bad.StatusCode switch
        {
            StatusCodes.Status413PayloadTooLarge => ApiProblems.PayloadTooLarge,
            StatusCodes.Status415UnsupportedMediaType => ApiProblems.UnsupportedMediaType,
            _ => ApiProblems.InvalidRequest,
        },
        JsonException => ApiProblems.InvalidRequest,
        DbUpdateConcurrencyException => ApiProblems.ConcurrentUpdate,
        _ when FindPostgres(exception) is { } pg => ClassifyPostgres(pg),
        _ when IsUnavailable(exception) => ApiProblems.ServiceUnavailable,
        _ => ApiProblems.InternalError,
    };

    private static ProblemKind ClassifyPostgres(PostgresException pg) => pg.SqlState switch
    {
        PostgresErrorCodes.UniqueViolation when pg.ConstraintName is { } name && KnownConstraints.TryGetValue(name, out var kind) => kind,
        PostgresErrorCodes.CheckViolation when pg.ConstraintName is { } check && KnownChecks.TryGetValue(check, out var checkKind) => checkKind,
        PostgresErrorCodes.SerializationFailure or PostgresErrorCodes.DeadlockDetected or PostgresErrorCodes.LockNotAvailable => ApiProblems.ConcurrentUpdate,
        PostgresErrorCodes.AdminShutdown or PostgresErrorCodes.CrashShutdown or PostgresErrorCodes.CannotConnectNow
            or PostgresErrorCodes.TooManyConnections or PostgresErrorCodes.QueryCanceled => ApiProblems.ServiceUnavailable,
        _ => ApiProblems.InternalError,
    };

    private static PostgresException? FindPostgres(Exception exception)
    {
        for (var current = exception; current is not null; current = current.InnerException)
            if (current is PostgresException pg) return pg;
        return null;
    }

    /// <summary>True for connection-level failures of the database or its pool.</summary>
    internal static bool IsUnavailable(Exception exception)
    {
        for (var current = exception; current is not null; current = current.InnerException)
        {
            if (current is NpgsqlException { IsTransient: true } or SocketException or TimeoutException) return true;
        }
        return false;
    }
}
