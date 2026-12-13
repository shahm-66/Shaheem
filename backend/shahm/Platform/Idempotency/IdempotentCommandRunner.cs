using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Platform.Idempotency;

/// <summary>
/// A successful command result that can be stored and replayed. <see cref="StoredBody"/>, when set, is
/// what the replay record keeps instead of <see cref="Body"/>: commands whose answer includes data the
/// caller may lose access to later (customer details shown only to the assigned Captain) store a body
/// without it.
/// </summary>
public sealed record CommandSuccess(int StatusCode, object Body, string? Location = null)
{
    /// <summary>The body kept for replays; null keeps <see cref="Body"/>.</summary>
    public object? StoredBody { get; init; }
}

/// <summary>Either a success to commit or a failure to roll back.</summary>
public sealed class CommandOutcome
{
    private CommandOutcome(CommandSuccess? success, ApiFailure? failure) { Success = success; Failure = failure; }
    public CommandSuccess? Success { get; }
    public ApiFailure? Failure { get; }
    public static implicit operator CommandOutcome(CommandSuccess success) => new(success, null);
    public static implicit operator CommandOutcome(ApiFailure failure) => new(null, failure);
}

/// <summary>
/// Runs an Admin business command exactly once per (actor, command type, Idempotency-Key) (D-A56).
/// The replay record and the command's writes share one transaction: a same-key retry after a lost
/// reply returns the stored result; the same key with a different payload is a conflict; a failed
/// command leaves nothing behind. Concurrent same-key requests wait on the unique index.
/// A command whose answer holds data the caller can lose access to passes <c>replayBody</c>. It gets the
/// stored body and returns the body to send, so a stored body never reaches the caller as it is,
/// whichever version of the command wrote it. Other commands replay the stored body unchanged.
/// </summary>
public sealed class IdempotentCommandRunner(ShahmDbContext db, CommandFingerprint fingerprints, TimeProvider clock)
{
    public const string HeaderName = "Idempotency-Key";
    public const string ReplayHeaderName = "Idempotent-Replayed";

    public async Task<IResult> RunAsync(HttpContext http, Guid actorUserId, string commandType, object fingerprintInput,
        Func<CancellationToken, Task<CommandOutcome>> execute, Func<JsonNode?, CancellationToken, Task<object>>? replayBody = null)
    {
        var ct = http.RequestAborted;
        if (!TryReadKey(http, out var key)) return ApiProblems.Result(ApiProblems.InvalidIdempotencyKey, http);

        var fingerprint = fingerprints.Compute(commandType, fingerprintInput);
        var recordId = Guid.NewGuid();
        var now = clock.GetUtcNow();

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var inserted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO system.idempotency_records (id, actor_user_id, operation_key, command_type, request_fingerprint, processing_state, created_at)
            VALUES ({recordId}, {actorUserId}, {key}, {commandType}, {fingerprint}, 'processing', {now})
            ON CONFLICT (actor_user_id, command_type, operation_key) DO NOTHING
            """, ct);

        if (inserted == 0)
        {
            var existing = await db.Set<IdempotencyRecord>().AsNoTracking()
                .SingleAsync(r => r.ActorUserId == actorUserId && r.CommandType == commandType && r.OperationKey == key, ct);
            await tx.RollbackAsync(ct);
            if (!string.Equals(existing.RequestFingerprint, fingerprint, StringComparison.Ordinal))
                return ApiProblems.Result(ApiProblems.IdempotencyConflict, http);
            if (existing is { ProcessingState: "completed", ResponseCode: { } code, ResponsePayload: { } payload })
            {
                var stored = JsonNode.Parse(payload)!;
                object? body = replayBody is null ? stored["body"] : await replayBody(stored["body"], ct);
                http.Response.Headers[ReplayHeaderName] = "true";
                return Respond(http, code, body, (string?)stored["location"]);
            }
            return ApiProblems.Result(ApiProblems.ConcurrentUpdate, http);
        }

        var outcome = await execute(ct);
        if (outcome.Failure is { } failure)
        {
            await tx.RollbackAsync(ct);
            db.ChangeTracker.Clear();
            return ApiProblems.Result(failure.Kind, http, failure.Errors);
        }

        var success = outcome.Success!;
        var toStore = new JsonObject
        {
            ["location"] = success.Location,
            ["body"] = JsonSerializer.SerializeToNode(success.StoredBody ?? success.Body, (success.StoredBody ?? success.Body).GetType(), JsonSerializerOptions.Web),
        };
        var record = await db.Set<IdempotencyRecord>().SingleAsync(r => r.Id == recordId, ct);
        record.ProcessingState = "completed";
        record.CompletedAt = clock.GetUtcNow();
        record.ResponseCode = (short)success.StatusCode;
        record.ResponsePayload = toStore.ToJsonString();
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return Respond(http, success.StatusCode, success.Body, success.Location);
    }

    private static IResult Respond(HttpContext http, int status, object? body, string? location)
    {
        if (location is not null) http.Response.Headers.Location = location;
        return TypedResults.Json(body, statusCode: status);
    }

    /// <summary>Exactly one header value holding a UUID; stored in canonical lower-case form.</summary>
    private static bool TryReadKey(HttpContext http, out string key)
    {
        key = "";
        var values = http.Request.Headers[HeaderName];
        if (values.Count != 1 || !Guid.TryParse(values[0], out var parsed) || parsed == Guid.Empty) return false;
        key = parsed.ToString("D");
        return true;
    }
}
