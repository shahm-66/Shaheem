using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Infrastructure;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Tracking.Contracts;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Paging;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Accounts.Features.CaptainRegistration;

/// <summary>
/// One row of the Admin review queue: the review data only. Never carries password, hash, proof,
/// fingerprint or operation id.
/// </summary>
public sealed record AdminCaptainRegistrationDto(
    Guid RequestId, string FullName, string PhoneNumber, string Username, string Status,
    DateTimeOffset SubmittedAt, DateTimeOffset? DecidedAt);

/// <summary>How many Captain registration requests wait for a decision; a count only, no applicant data.</summary>
public sealed record AdminCaptainRegistrationSummary(int Pending);

/// <summary>
/// Result of an approve/reject call. <see cref="Changed"/> is false when the request already carried
/// the same decision (a repeated identical intent, possibly by another Admin): nothing was written
/// and <see cref="ReviewedByUserId"/> names the Admin whose decision stands.
/// </summary>
public sealed record AdminCaptainRegistrationDecision(
    Guid RequestId, string Status, bool Changed, DateTimeOffset? DecidedAt, Guid? ReviewedByUserId, Guid? CaptainUserId);

/// <summary>
/// Admin review of Captain registrations (D-A103). Admin-only (the group's policy); the reviewer is
/// always the authenticated session. Decisions use the Admin <c>Idempotency-Key</c> convention and
/// lock the request row (<c>FOR UPDATE</c>) first: the first valid decision wins, a repeated identical
/// decision returns <c>200</c> with <c>changed: false</c>, and the opposite decision answers
/// <c>409 registration_already_decided</c> with the standing state in <c>errors.status</c>.
/// </summary>
public static class AdminCaptainRegistrationEndpoints
{
    private static readonly ProblemKind[] DecisionProblems =
    [
        ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession,
        ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.IdempotencyConflict, ApiProblems.RegistrationAlreadyDecided,
        ApiProblems.ConcurrentUpdate, ApiProblems.ServiceUnavailable,
    ];

    /// <summary>Maps the routes on the Admin group.</summary>
    public static void Map(RouteGroupBuilder admin)
    {
        var group = admin.MapGroup("/captain-registration-requests").WithTags("Admin captain registrations");
        group.MapGet("", ListAsync).WithName("ListCaptainRegistrations").Produces<AdminCaptainRegistrationDto[]>()
            .WithSummary("First ten Captain registration requests of a status; use the directory for other pages")
            .WithProblems(ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.ServiceUnavailable);
        group.MapGet("/directory", DirectoryAsync).WithName("ListCaptainRegistrationDirectory").Produces<TablePage<AdminCaptainRegistrationDto>>()
            .WithSummary("One page of Captain registration requests, ten rows each (`?status=pending|approved|rejected&page=`)")
            .WithProblems(ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.ServiceUnavailable);
        group.MapGet("/summary", SummaryAsync).WithName("GetCaptainRegistrationSummary").Produces<AdminCaptainRegistrationSummary>()
            .WithSummary("The number of pending Captain registration requests, without the requests (dashboard)")
            .WithProblems(ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.ServiceUnavailable);
        group.MapPost("/{requestId}/approve", (string requestId, HttpContext http, [AsParameters] DecisionServices s) => DecideAsync(requestId, approve: true, http, s))
            .WithName("ApproveCaptainRegistration").Produces<AdminCaptainRegistrationDecision>().WithProblems(DecisionProblems)
            .WithSummary("Approve a registration request: activates the Captain account");
        group.MapPost("/{requestId}/reject", (string requestId, HttpContext http, [AsParameters] DecisionServices s) => DecideAsync(requestId, approve: false, http, s))
            .WithName("RejectCaptainRegistration").Produces<AdminCaptainRegistrationDecision>().WithProblems(DecisionProblems)
            .WithSummary("Reject a registration request");
    }

    /// <summary>
    /// <c>?status=</c> pending (default) | approved | rejected. Pending rows are oldest first (the queue);
    /// decided rows are newest decision first. At most ten rows per answer (D-A119); <c>total</c> counts
    /// every request of that status.
    /// </summary>
    private static async Task<IResult> DirectoryAsync(string? status, string? page, HttpContext http, ShahmDbContext db, CancellationToken ct)
    {
        var errors = new Dictionary<string, string[]>();
        var pageNumber = TablePaging.ParsePage(page, errors);
        var filter = string.IsNullOrEmpty(status) ? CaptainRegistrationStatuses.Pending : status;
        if (!CaptainRegistrationStatuses.All.Contains(filter))
            errors["status"] = ["status_invalid"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        http.Response.Headers.CacheControl = "no-store";
        var total = await db.Set<CaptainRegistrationRequest>().CountAsync(r => r.Status == filter, ct);
        return TypedResults.Ok(TablePaging.Of(await PageAsync(db, filter, pageNumber, ct), pageNumber, total));
    }

    private static async Task<IResult> SummaryAsync(HttpContext http, ShahmDbContext db, CancellationToken ct)
    {
        http.Response.Headers.CacheControl = "no-store";
        return TypedResults.Ok(new AdminCaptainRegistrationSummary(
            await db.Set<CaptainRegistrationRequest>().CountAsync(r => r.Status == CaptainRegistrationStatuses.Pending, ct)));
    }

    /// <summary>The older array route: the first page only, kept for clients that predate the directory.</summary>
    private static async Task<IResult> ListAsync(string? status, HttpContext http, ShahmDbContext db, CancellationToken ct)
    {
        var filter = string.IsNullOrEmpty(status) ? CaptainRegistrationStatuses.Pending : status;
        if (!CaptainRegistrationStatuses.All.Contains(filter))
            return ApiProblems.Result(ApiProblems.ValidationFailed, http, new Dictionary<string, string[]> { ["status"] = ["status_invalid"] });
        http.Response.Headers.CacheControl = "no-store";
        return TypedResults.Ok(await PageAsync(db, filter, 1, ct));
    }

    private static async Task<IReadOnlyList<AdminCaptainRegistrationDto>> PageAsync(ShahmDbContext db, string filter, int page, CancellationToken ct)
    {
        var rows = from r in db.Set<CaptainRegistrationRequest>().AsNoTracking()
                   join u in db.Users on r.UserId equals u.Id
                   where r.Status == filter
                   select new { r, u.UserName };
        var ordered = filter == CaptainRegistrationStatuses.Pending
            ? rows.OrderBy(x => x.r.SubmittedAt).ThenBy(x => x.r.Id)
            : rows.OrderByDescending(x => x.r.DecidedAt).ThenBy(x => x.r.Id);
        return await ordered.Skip(TablePaging.Offset(page)).Take(TablePaging.PageSize)
            .Select(x => new AdminCaptainRegistrationDto(x.r.Id, x.r.FullName, x.r.PhoneNumber, x.UserName!, x.r.Status, x.r.SubmittedAt, x.r.DecidedAt))
            .ToListAsync(ct);
    }

    private static async Task<IResult> DecideAsync(string requestId, bool approve, HttpContext http, [AsParameters] DecisionServices s)
    {
        if (RequestHelpers.ParseId(requestId, "requestId", http, out var id) is { } invalid) return invalid;
        var actor = http.Current();
        var target = approve ? CaptainRegistrationStatuses.Approved : CaptainRegistrationStatuses.Rejected;
        var command = approve ? "admin.captain_registration.approve" : "admin.captain_registration.reject";

        return await s.Runner.RunAsync(http, actor.UserId, command, new { id }, async ct =>
        {
            var request = await s.Db.Set<CaptainRegistrationRequest>()
                .FromSql($"SELECT * FROM accounts.captain_registration_requests WHERE id = {id} FOR UPDATE").SingleOrDefaultAsync(ct);
            if (request is null) return new ApiFailure(ApiProblems.NotFound);

            if (request.Status == target)
                return new CommandSuccess(StatusCodes.Status200OK, Decision(request, changed: false));
            if (request.Status != CaptainRegistrationStatuses.Pending)
                return ApiFailure.Field(ApiProblems.RegistrationAlreadyDecided, "status", request.Status);

            // Lock order: request row, then the account row (the order sign-in and session writers use after it).
            await s.Sessions.LockUserAsync(request.UserId, ct);
            DateTimeOffset now;
            if (approve)
            {
                now = await s.Identities.ActivatePendingAsync(request.UserId, ShahmRoles.Captain, request.FullName, ct);
                s.Db.Set<Captain>().Add(new Captain { UserId = request.UserId, PhoneNumber = request.PhoneNumber, CreatedAt = now, UpdatedAt = now });
                // Zero balance (no fabricated deposit) and unavailable, exactly as for every new Captain (D-A87).
                await s.Wallets.ProvisionAsync(request.UserId, now, ct);
                await s.Availability.ProvisionAsync(request.UserId, actor.UserId, now, ct);
                s.Audit.Add(AuditTypes.AccountCreated, AuditTypes.Success, actor: actor.UserId, subject: request.UserId, session: actor.SessionId,
                    resourceType: "captain", resourceId: request.UserId.ToString("D"), reason: "captain_registration");
            }
            else
            {
                now = s.Clock.GetUtcNow();
            }
            request.Status = target;
            request.ReviewedByUserId = actor.UserId;
            request.DecidedAt = now;
            s.Audit.Add(approve ? AuditTypes.CaptainRegistrationApproved : AuditTypes.CaptainRegistrationRejected, AuditTypes.Success,
                actor: actor.UserId, subject: request.UserId, session: actor.SessionId,
                resourceType: "captain_registration", resourceId: request.Id.ToString("D"),
                changes: new { status = new { from = CaptainRegistrationStatuses.Pending, to = target } });
            await s.Db.SaveChangesAsync(ct);
            return new CommandSuccess(StatusCodes.Status200OK, Decision(request, changed: true));
        });
    }

    private static AdminCaptainRegistrationDecision Decision(CaptainRegistrationRequest r, bool changed) =>
        new(r.Id, r.Status, changed, r.DecidedAt, r.ReviewedByUserId, r.Status == CaptainRegistrationStatuses.Approved ? r.UserId : null);

    /// <summary>The services one decision needs, bound as a parameter object.</summary>
    public sealed class DecisionServices(
        IdempotentCommandRunner runner, ShahmDbContext db, IAccountProvisioning identities, SessionStore sessions,
        ICaptainWalletProvisioner wallets, ICaptainAvailabilityProvisioner availability, AuditWriter audit, TimeProvider clock)
    {
        public IdempotentCommandRunner Runner { get; } = runner;
        public ShahmDbContext Db { get; } = db;
        public IAccountProvisioning Identities { get; } = identities;
        public SessionStore Sessions { get; } = sessions;
        public ICaptainWalletProvisioner Wallets { get; } = wallets;
        public ICaptainAvailabilityProvisioner Availability { get; } = availability;
        public AuditWriter Audit { get; } = audit;
        public TimeProvider Clock { get; } = clock;
    }
}
