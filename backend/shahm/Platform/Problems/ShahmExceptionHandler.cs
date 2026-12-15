using Shahm.Platform.Hosting;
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
        // Safe logging (stabilization correction 2026-12-15, F6): the route template, never the path or query (they carry
        // order, Captain and Merchant ids); the trace id for correlation; and the exception's types, PostgreSQL code and
        // constraint name and stack frames, never its message, which may hold key values or request data.
        if (kind == ApiProblems.InternalError)
            logger.LogError("Unhandled failure on {Method} {Route} (trace {TraceId}): {ExceptionDetail}",
                http.Request.Method, RouteLabel(http), TraceId(http), SafeDetail(exception));
        else if (kind == ApiProblems.ServiceUnavailable)
            logger.LogWarning("Dependency unavailable on {Method} {Route} (trace {TraceId}): {ExceptionType}.",
                http.Request.Method, RouteLabel(http), TraceId(http), exception.GetType().Name);

        await ApiProblems.WriteAsync(http, kind);
        return true;
    }

    /// <summary>
    /// The matched endpoint's route template (<c>/api/v1/admin/orders/{orderRef}/private-offer</c>). A request that matched
    /// no endpoint is labelled <c>(no route)</c>: its raw path is never logged.
    /// </summary>
    internal static string RouteLabel(HttpContext http) =>
        // The exception middleware clears the current endpoint before handlers run; its feature keeps the original one.
        ((http.Features.Get<IExceptionHandlerFeature>()?.Endpoint ?? http.GetEndpoint()) as RouteEndpoint)?.RoutePattern.RawText is { Length: > 0 } template
            ? template
            : "(no route)";

    /// <summary>The W3C trace id of the request (not a personal identifier), as in the problem body's <c>traceId</c>.</summary>
    private static string TraceId(HttpContext http) =>
        System.Diagnostics.Activity.Current?.TraceId.ToString() ?? http.TraceIdentifier;

    /// <summary>
    /// What can be logged about an exception without its data: each exception's type (outer to inner), for a PostgreSQL
    /// error its SQLSTATE and constraint name (schema identifiers, never row values), and the stack frames.
    /// </summary>
    internal static string SafeDetail(Exception exception)
    {
        var text = new System.Text.StringBuilder();
        for (var current = exception; current is not null; current = current.InnerException)
        {
            text.Append(current.GetType().FullName);
            if (current is PostgresException pg)
                text.Append(" [sqlstate ").Append(pg.SqlState).Append(pg.ConstraintName is { } c ? ", constraint " + c : "").Append(']');
            text.AppendLine();
            if (current.StackTrace is { } frames) text.AppendLine(frames);
        }
        return text.ToString();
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
        // The persistence backstop of the D-P65 gate: a refused write is a policy answer, never an internal error.
        RealOrdersBlockedException => ApiProblems.OrdersNotEnabled,
        _ when FindPostgres(exception) is { } pg => ClassifyPostgres(pg),
        _ when IsUnavailable(exception) => ApiProblems.ServiceUnavailable,
        _ => ApiProblems.InternalError,
    };

    private static ProblemKind ClassifyPostgres(PostgresException pg) => pg.SqlState switch
    {
        // The database trigger of OrderWriteGuardR11 (D-A129): order work refused on a database not marked synthetic.
        Shahm.Platform.Hosting.OrderWriteRules.RefusalSqlState => ApiProblems.OrdersNotEnabled,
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
