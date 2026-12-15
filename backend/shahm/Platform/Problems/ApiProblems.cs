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
    /// <summary>
    /// Order creation and progression are refused on this deployment while D-P65 is open (<c>RealOrderGate</c>): only the
    /// local synthetic environments allow them. Reads, quotes and cancellation are unaffected.
    /// </summary>
    public static readonly ProblemKind OrdersNotEnabled = new("orders_not_enabled", 403, "Order operations are not enabled on this deployment.");
    /// <summary>The declared pickup-point source may not be stored while D-P65 is open (Google Places, Google map tap; D-A128).</summary>
    public static readonly ProblemKind PickupSourceNotPermitted = new("pickup_source_not_permitted", 403, "Pickup points from this source cannot be stored yet.");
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
    /// <summary>The offer is expired, withdrawn or already accepted (Slice C1); another Captain's offer is <c>not_found</c>.</summary>
    public static readonly ProblemKind OfferUnavailable = new("offer_unavailable", 409, "The offer is no longer available.");
    /// <summary>The Captain fails the dispatch eligibility rule; <c>errors.reasons</c> lists the computed reasons (D-A87).</summary>
    public static readonly ProblemKind CaptainNotEligible = new("captain_not_eligible", 409, "The Captain is not eligible for new work.");
    /// <summary>The order cannot be offered in its current state; <c>errors.status</c> carries the effective status.</summary>
    public static readonly ProblemKind OrderNotDispatchable = new("order_not_dispatchable", 409, "The order cannot be offered in its current state.");
    /// <summary>The Captain already arrived at the pickup, so the Merchant can no longer cancel (Slice C2, D-A91).</summary>
    public static readonly ProblemKind CaptainArrived = new("captain_arrived", 409, "The Captain has already arrived at the pickup.");
    /// <summary>The order was cancelled; nothing else can change it (Slice C2).</summary>
    public static readonly ProblemKind OrderCancelled = new("order_cancelled", 409, "The order was cancelled.");
    /// <summary>The order is picked up or finished and cannot be cancelled (Slice C2).</summary>
    public static readonly ProblemKind OrderNotCancellable = new("order_not_cancellable", 409, "The order can no longer be cancelled.");
    public static readonly ProblemKind PayloadTooLarge = new("payload_too_large", 413, "The request body is too large.");
    public static readonly ProblemKind UnsupportedMediaType = new("unsupported_media_type", 415, "The request media type is not supported.");
    public static readonly ProblemKind PasswordPolicyViolation = new("password_policy_violation", 422, "The password does not meet the policy.");
    public static readonly ProblemKind RateLimited = new("rate_limited", 429, "Too many requests. Try again later.");
    public static readonly ProblemKind InternalError = new("internal_error", 500, "An unexpected error occurred.");
    /// <summary>The address provider timed out, failed or sent an unreadable answer. A later try may work.</summary>
    public static readonly ProblemKind AddressLookupFailed = new("address_lookup_failed", 502, "The address lookup failed. Try again later.");
    /// <summary>The address provider is not configured here, or it refused this server's key.</summary>
    public static readonly ProblemKind AddressLookupUnavailable = new("address_lookup_unavailable", 503, "Address lookup is not available.");
    /// <summary>The address provider's quota is used up. This is not the caller's own limit (<c>rate_limited</c>).</summary>
    public static readonly ProblemKind AddressLookupQuotaExhausted = new("address_lookup_quota_exhausted", 503, "The address lookup quota is exhausted.");
    public static readonly ProblemKind ServiceUnavailable = new("service_unavailable", 503, "The service is temporarily unavailable.");

    /// <summary>Every kind, for the OpenAPI error matrix and contract tests.</summary>
    public static readonly IReadOnlyList<ProblemKind> All =
    [
        InvalidRequest, ValidationFailed, InvalidIdempotencyKey, InvalidCredentials, AuthenticationRequired,
        InvalidSession, InvalidRefreshToken, InvalidRegistrationProof, Forbidden, CsrfFailed, TeamAccessDenied, OrdersNotEnabled, PickupSourceNotPermitted, AccountNotFound, NotFound, MethodNotAllowed,
        UsernameUnavailable, IdempotencyConflict, AccountHasActiveDelivery, AreaNameConflict, PreviewOutdated, RegistrationAlreadyDecided, OrderingUnavailable, QuoteExpired, QuoteAlreadyUsed, ConcurrentUpdate, OfferUnavailable, CaptainNotEligible, OrderNotDispatchable, CaptainArrived, OrderCancelled, OrderNotCancellable, PayloadTooLarge,
        UnsupportedMediaType, PasswordPolicyViolation, RateLimited, InternalError,
        AddressLookupFailed, AddressLookupUnavailable, AddressLookupQuotaExhausted,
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
