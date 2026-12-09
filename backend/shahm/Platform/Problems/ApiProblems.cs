using System.Diagnostics;
using Microsoft.AspNetCore.Mvc;

namespace Shahm.Platform.Problems;

/// <summary>One entry of the stable error-code matrix (RFC 9457 <c>type</c>, <c>status</c>, <c>title</c>, <c>code</c>).</summary>
public sealed record ProblemKind(string Code, int Status, string Title)
{
    /// <summary>Stable type URI, e.g. <c>urn:shahm:problem:invalid-credentials</c>.</summary>
    public string Type => "urn:shahm:problem:" + Code.Replace('_', '-');
}

/// <summary>
/// The SHAHM API error-code matrix. Titles are safe, fixed English strings; clients map
/// <c>code</c> to their Arabic copy. Bodies never echo credentials or database details.
/// </summary>
public static class ApiProblems
{
    public static readonly ProblemKind InvalidRequest = new("invalid_request", 400, "The request is malformed.");
    public static readonly ProblemKind ValidationFailed = new("validation_failed", 400, "One or more fields are invalid.");
    public static readonly ProblemKind InvalidIdempotencyKey = new("invalid_idempotency_key", 400, "A valid Idempotency-Key header is required.");
    public static readonly ProblemKind InvalidCredentials = new("invalid_credentials", 401, "Sign-in failed");
    public static readonly ProblemKind AuthenticationRequired = new("authentication_required", 401, "Authentication is required.");
    public static readonly ProblemKind InvalidSession = new("invalid_session", 401, "The session is no longer valid.");
    public static readonly ProblemKind InvalidRefreshToken = new("invalid_refresh_token", 401, "The refresh credential is not valid.");
    /// <summary>
    /// The registration proof is missing, malformed or does not match the request (D-A103). An unknown
    /// request id answers the same, so a guessed reference reveals nothing.
    /// </summary>
    public static readonly ProblemKind InvalidRegistrationProof = new("invalid_registration_proof", 401, "The registration proof is not valid.");
    public static readonly ProblemKind Forbidden = new("forbidden", 403, "You do not have permission for this action.");
    public static readonly ProblemKind CsrfFailed = new("csrf_failed", 403, "The request origin could not be verified.");
    public static readonly ProblemKind TeamAccessDenied = new("team_access_denied", 403, "Team access is required for this environment.");
    public static readonly ProblemKind AccountNotFound = new("account_not_found", 404, "The account was not found.");
    public static readonly ProblemKind NotFound = new("not_found", 404, "The resource was not found.");
    public static readonly ProblemKind MethodNotAllowed = new("method_not_allowed", 405, "The HTTP method is not allowed for this resource.");
    public static readonly ProblemKind UsernameUnavailable = new("username_unavailable", 409, "The username is not available.");
    public static readonly ProblemKind IdempotencyConflict = new("idempotency_conflict", 409, "The Idempotency-Key was already used with a different request.");
    public static readonly ProblemKind AccountHasActiveDelivery = new("account_has_active_delivery", 409, "The Captain has an active delivery.");
    /// <summary>An area name or alias collides with a sibling in the same governorate and parent (D-A94/D-A100).</summary>
    public static readonly ProblemKind AreaNameConflict = new("area_name_conflict", 409, "The area name or alias is already used by a sibling area.");
    /// <summary>A confirmed preview (area bundle, price copy) no longer matches the current data; preview again.</summary>
    public static readonly ProblemKind PreviewOutdated = new("preview_outdated", 409, "The data changed since the preview. Preview again before confirming.");
    /// <summary>The registration request already carries the opposite terminal decision (first decision wins).</summary>
    public static readonly ProblemKind RegistrationAlreadyDecided = new("registration_already_decided", 409, "The registration request was already decided.");
    /// <summary>
    /// The branch cannot order now, or not to the chosen destination (Slice B). <c>errors.ordering</c>
    /// lists the blockers, or <c>errors.destinationAreaId</c> holds <c>destination_not_orderable</c>.
    /// </summary>
    public static readonly ProblemKind OrderingUnavailable = new("ordering_unavailable", 409, "Ordering is not available for this branch or destination.");
    /// <summary>The delivery quote expired. Request a new quote and show its fee before confirming again.</summary>
    public static readonly ProblemKind QuoteExpired = new("quote_expired", 409, "The delivery quote has expired. Request a new quote.");
    /// <summary>The delivery quote was already used by another order. Request a new quote for a new order.</summary>
    public static readonly ProblemKind QuoteAlreadyUsed = new("quote_already_used", 409, "The delivery quote was already used.");
    public static readonly ProblemKind ConcurrentUpdate = new("concurrent_update", 409, "The resource was changed concurrently. Retry the request.");
    public static readonly ProblemKind PayloadTooLarge = new("payload_too_large", 413, "The request body is too large.");
    public static readonly ProblemKind UnsupportedMediaType = new("unsupported_media_type", 415, "The request media type is not supported.");
    public static readonly ProblemKind PasswordPolicyViolation = new("password_policy_violation", 422, "The password does not meet the policy.");
    public static readonly ProblemKind RateLimited = new("rate_limited", 429, "Too many requests. Try again later.");
    public static readonly ProblemKind InternalError = new("internal_error", 500, "An unexpected error occurred.");
    public static readonly ProblemKind ServiceUnavailable = new("service_unavailable", 503, "The service is temporarily unavailable.");

    /// <summary>Every kind, for the OpenAPI error matrix and contract tests.</summary>
    public static readonly IReadOnlyList<ProblemKind> All =
    [
        InvalidRequest, ValidationFailed, InvalidIdempotencyKey, InvalidCredentials, AuthenticationRequired,
        InvalidSession, InvalidRefreshToken, InvalidRegistrationProof, Forbidden, CsrfFailed, TeamAccessDenied, AccountNotFound, NotFound, MethodNotAllowed,
        UsernameUnavailable, IdempotencyConflict, AccountHasActiveDelivery, AreaNameConflict, PreviewOutdated, RegistrationAlreadyDecided, OrderingUnavailable, QuoteExpired, QuoteAlreadyUsed, ConcurrentUpdate, PayloadTooLarge,
        UnsupportedMediaType, PasswordPolicyViolation, RateLimited, InternalError,
        ServiceUnavailable,
    ];

    /// <summary>Builds the RFC 9457 body. <paramref name="errors"/> maps field names to safe error codes.</summary>
    public static ProblemDetails Create(ProblemKind kind, HttpContext http, IReadOnlyDictionary<string, string[]>? errors = null)
    {
        var problem = new ProblemDetails { Type = kind.Type, Title = kind.Title, Status = kind.Status };
        problem.Extensions["code"] = kind.Code;
        problem.Extensions["traceId"] = Activity.Current?.Id ?? http.TraceIdentifier;
        if (errors is { Count: > 0 }) problem.Extensions["errors"] = errors;
        return problem;
    }

    /// <summary>An endpoint result carrying <c>application/problem+json</c>.</summary>
    public static IResult Result(ProblemKind kind, HttpContext http, IReadOnlyDictionary<string, string[]>? errors = null) =>
        TypedResults.Problem(Create(kind, http, errors));

    /// <summary>Writes a problem directly, for middleware and authentication events.</summary>
    public static Task WriteAsync(HttpContext http, ProblemKind kind, IReadOnlyDictionary<string, string[]>? errors = null)
    {
        http.Response.StatusCode = kind.Status;
        return http.Response.WriteAsJsonAsync(Create(kind, http, errors), (System.Text.Json.JsonSerializerOptions?)null, "application/problem+json");
    }
}

/// <summary>
/// A failure returned by a feature handler. Endpoints turn it into a problem response; the
/// handler's transaction is rolled back.
/// </summary>
public sealed class ApiFailure(ProblemKind kind, IReadOnlyDictionary<string, string[]>? errors = null)
{
    public ProblemKind Kind { get; } = kind;
    public IReadOnlyDictionary<string, string[]>? Errors { get; } = errors;

    public static ApiFailure Field(ProblemKind kind, string field, params string[] codes) =>
        new(kind, new Dictionary<string, string[]> { [field] = codes });
}
