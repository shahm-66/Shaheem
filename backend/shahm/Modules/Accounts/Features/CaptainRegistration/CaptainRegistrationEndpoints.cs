using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Domain;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Accounts.Features.CaptainRegistration;

/// <summary>
/// The four agreed fields of a Captain self-registration (D-A103). Unknown members (role, status,
/// flags, reviewer…) are refused with <c>400 invalid_request</c> instead of being silently ignored.
/// </summary>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CaptainRegistrationSubmission(string? FullName, string? PhoneNumber, string? Username, string? Password)
{
    /// <summary>Records print every property by default; a password must never reach a log that way.</summary>
    public override string ToString() => nameof(CaptainRegistrationSubmission);
}

/// <summary>
/// Submission receipt. Carries no secret: the applicant already holds its proof. <see cref="StatusPath"/>
/// is the only resource the proof unlocks.
/// </summary>
public sealed record CaptainRegistrationReceipt(Guid RequestId, string Status, DateTimeOffset SubmittedAt, string StatusPath);

/// <summary>The applicant's own status: the state and its server times only.</summary>
public sealed record CaptainRegistrationStatusDto(Guid RequestId, string Status, DateTimeOffset SubmittedAt, DateTimeOffset? DecidedAt);

/// <summary>
/// Anonymous applicant routes (D-A103):
/// <list type="bullet">
/// <item><c>POST /api/v1/captain/registration-requests</c> creates one pending request. It needs an
/// <c>Idempotency-Key</c> (the client's stable operation id) and the client-generated
/// <c>X-Shahm-Registration-Proof</c>. A retry with the same key, proof and body replays the receipt
/// (<c>Idempotent-Replayed: true</c>); the same key with another proof or body is
/// <c>409 idempotency_conflict</c>. Concurrent submissions are serialized per operation id and per
/// username, so a lost response can never create a second identity.</item>
/// <item><c>GET /api/v1/captain/registration-requests/{requestId}/status</c> returns the state only to
/// the holder of that request's proof; an unknown id and a wrong proof answer the same
/// <c>401 invalid_registration_proof</c>.</item>
/// </list>
/// Neither route issues a session, token or cookie: after approval the Captain signs in normally.
/// </summary>
public static class CaptainRegistrationEndpoints
{
    public const string SubmitRateLimit = "captain-registration-submit";
    public const string StatusRateLimit = "captain-registration-status";
    private const string Command = "captain.registration.submit";
    private const int MaxFullNameLength = 100;

    /// <summary>Maps the routes on the API root group (outside the Captain-only group).</summary>
    public static void Map(RouteGroupBuilder api)
    {
        var group = api.MapGroup("/captain/registration-requests").WithTags("Captain registration").AllowAnonymous();

        group.MapPost("", SubmitAsync)
            .RequireRateLimiting(SubmitRateLimit).WithBodyLimit()
            .WithName("SubmitCaptainRegistration").Produces<CaptainRegistrationReceipt>(StatusCodes.Status201Created)
            .WithSummary("Submit a Captain registration request (D-A103)")
            .WithDescription("Anonymous. Exactly `{fullName, phoneNumber, username, password}`. `Idempotency-Key` is the client's operation id and `X-Shahm-Registration-Proof` a client-generated secret (32+ random bytes, base64url) that later proves ownership of the request. A retry with the same key, proof and body replays the receipt. Creates an inactive identity with no role or session until an Admin approves.")
            .WithProblems(
                ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.InvalidRegistrationProof,
                ApiProblems.UsernameUnavailable, ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate, ApiProblems.PayloadTooLarge,
                ApiProblems.UnsupportedMediaType, ApiProblems.PasswordPolicyViolation, ApiProblems.RateLimited, ApiProblems.ServiceUnavailable);

        group.MapGet("/{requestId}/status", StatusAsync)
            .RequireRateLimiting(StatusRateLimit)
            .WithName("GetCaptainRegistrationStatus").Produces<CaptainRegistrationStatusDto>()
            .WithSummary("Read a registration request's status with its proof")
            .WithDescription("Anonymous with `X-Shahm-Registration-Proof`. An unknown id, a malformed id and a wrong or missing proof all answer `401 invalid_registration_proof`, on purpose.")
            .WithProblems(ApiProblems.InvalidRegistrationProof, ApiProblems.RateLimited, ApiProblems.ServiceUnavailable);
    }

    /// <summary>The status resource of a request; the only path a proof unlocks.</summary>
    public static string StatusPath(Guid requestId) => $"/api/v1/captain/registration-requests/{requestId:D}/status";

    private static async Task<IResult> SubmitAsync(CaptainRegistrationSubmission? body, HttpContext http, ShahmDbContext db,
        IAccountProvisioning identities, CommandFingerprint fingerprints, RegistrationHashGate gate, AuditWriter audit)
    {
        var ct = http.RequestAborted;
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        if (!TryReadOperationId(http, out var operationId)) return ApiProblems.Result(ApiProblems.InvalidIdempotencyKey, http);
        if (RegistrationProof.Read(http) is not { } proof) return ApiProblems.Result(ApiProblems.InvalidRegistrationProof, http);

        var username = UsernameRules.Canonicalize(body.Username);
        var fullName = body.FullName?.Trim() ?? "";
        var phone = PhoneNumbers.Normalize(body.PhoneNumber);
        var errors = new Dictionary<string, string[]>();
        if (fullName.Length == 0) errors["fullName"] = ["full_name_required"];
        else if (fullName.Length > MaxFullNameLength) errors["fullName"] = ["full_name_too_long"];
        if (phone is null) errors["phoneNumber"] = ["phone_invalid"];
        if (UsernameRules.Validate(username) is { } usernameError) errors["username"] = [usernameError];
        if (string.IsNullOrEmpty(body.Password)) errors["password"] = ["password_required"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var normalized = UsernameRules.Normalize(username);
        // Keyed HMAC (never the password itself): a replay must repeat the exact same body.
        var fingerprint = fingerprints.Compute(Command, new { username = normalized, body.Password, fullName, phone });
        var proofDigest = RegistrationProof.Digest(proof);

        // Fast replay path (no hashing, no lock) for a retry after a lost response.
        var known = await db.Set<CaptainRegistrationRequest>().AsNoTracking().SingleOrDefaultAsync(r => r.SubmissionOperationId == operationId, ct);
        if (known is not null) return ReplayOrConflict(http, known, proof, fingerprint);

        using var slot = await gate.TryEnterAsync(ct);
        if (slot is null)
        {
            http.Response.Headers.RetryAfter = "1";
            return ApiProblems.Result(ApiProblems.ServiceUnavailable, http);
        }

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        // One lock order for every submission: operation id, then username. A concurrent duplicate of the
        // same operation waits and then replays; a concurrent claim of the same name sees the reservation.
        await AdvisoryLockAsync(db, "captain-registration-operation:" + operationId.ToString("D"), ct);
        var raced = await db.Set<CaptainRegistrationRequest>().AsNoTracking().SingleOrDefaultAsync(r => r.SubmissionOperationId == operationId, ct);
        if (raced is not null)
        {
            await tx.RollbackAsync(ct);
            return ReplayOrConflict(http, raced, proof, fingerprint);
        }
        await AdvisoryLockAsync(db, "account-username:" + normalized, ct);

        var (identity, failure) = await identities.CreatePendingAsync(username, body.Password!, ct);
        if (failure is not null)
        {
            await tx.RollbackAsync(ct);
            db.ChangeTracker.Clear();
            return ApiProblems.Result(failure.Kind, http, failure.Errors);
        }

        var request = new CaptainRegistrationRequest
        {
            Id = Guid.NewGuid(),
            UserId = identity!.UserId,
            FullName = fullName,
            PhoneNumber = phone!,
            Status = CaptainRegistrationStatuses.Pending,
            SubmittedAt = identity.CreatedAt,
            SubmissionOperationId = operationId,
            SubmissionFingerprint = fingerprint,
            ProofDigest = proofDigest,
        };
        db.Set<CaptainRegistrationRequest>().Add(request);
        audit.Add(AuditTypes.CaptainRegistrationSubmitted, AuditTypes.Success, subject: identity.UserId,
            resourceType: "captain_registration", resourceId: request.Id.ToString("D"));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return Receipt(http, request, replayed: false);
    }

    private static async Task<IResult> StatusAsync(string requestId, HttpContext http, ShahmDbContext db)
    {
        var ct = http.RequestAborted;
        http.Response.Headers.CacheControl = "no-store";
        var proof = RegistrationProof.Read(http);
        if (!Guid.TryParse(requestId, out var id) || proof is null) return ApiProblems.Result(ApiProblems.InvalidRegistrationProof, http);

        var row = await db.Set<CaptainRegistrationRequest>().AsNoTracking().Where(r => r.Id == id)
            .Select(r => new { r.Status, r.SubmittedAt, r.DecidedAt, r.ProofDigest }).SingleOrDefaultAsync(ct);
        // An unknown id still pays one digest comparison, and both failures answer identically.
        var digest = row?.ProofDigest ?? new string('0', 64);
        if (!RegistrationProof.Matches(digest, proof) || row is null) return ApiProblems.Result(ApiProblems.InvalidRegistrationProof, http);

        return TypedResults.Ok(new CaptainRegistrationStatusDto(id, row.Status, row.SubmittedAt, row.DecidedAt));
    }

    private static IResult ReplayOrConflict(HttpContext http, CaptainRegistrationRequest existing, string proof, string fingerprint)
    {
        // Bound to the same proof and the same body; anything else is a reused key, never a replay.
        if (!RegistrationProof.Matches(existing.ProofDigest, proof) || !string.Equals(existing.SubmissionFingerprint, fingerprint, StringComparison.Ordinal))
            return ApiProblems.Result(ApiProblems.IdempotencyConflict, http);
        return Receipt(http, existing, replayed: true);
    }

    private static IResult Receipt(HttpContext http, CaptainRegistrationRequest request, bool replayed)
    {
        var path = StatusPath(request.Id);
        http.Response.Headers.CacheControl = "no-store";
        http.Response.Headers.Location = path;
        if (replayed) http.Response.Headers[IdempotentCommandRunner.ReplayHeaderName] = "true";
        return TypedResults.Json(new CaptainRegistrationReceipt(request.Id, request.Status, request.SubmittedAt, path), statusCode: StatusCodes.Status201Created);
    }

    /// <summary>Exactly one UUID <c>Idempotency-Key</c> value, as for Admin commands.</summary>
    private static bool TryReadOperationId(HttpContext http, out Guid operationId)
    {
        operationId = Guid.Empty;
        var values = http.Request.Headers[IdempotentCommandRunner.HeaderName];
        return values.Count == 1 && Guid.TryParse(values[0], out operationId) && operationId != Guid.Empty;
    }

    /// <summary>Transaction-scoped PostgreSQL advisory lock on a text key.</summary>
    private static Task AdvisoryLockAsync(ShahmDbContext db, string key, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", ct);
}
