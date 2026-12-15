using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Accounts.Features.CreateCaptain;
using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Tracking.Contracts;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Accounts.Features.Captains;

/// <summary>
/// Captain profile edit (D-A101): name, phone and username only. There is deliberately no password
/// field; password reset is the separate <c>/admin/accounts/{userId}/password-reset</c> action.
/// </summary>
public sealed record CaptainProfileRequest(string? Username, string? FullName, string? PhoneNumber);

/// <summary>
/// Current rating out of 5 and internal notes (D-A86). <see cref="Rating"/> null means "not rated";
/// 0 is a real value. Both fields are always sent (set semantics).
/// </summary>
public sealed record CaptainRatingRequest(decimal? Rating, string? AdminNotes);

/// <summary>
/// Admin detail of a Captain: <see cref="AdminCaptainDto"/> plus Admin-only rating metadata and notes.
/// Never includes password data.
/// </summary>
public sealed record AdminCaptainDetailDto(
    Guid UserId, string Username, string FullName, string PhoneNumber, bool IsActive, bool IsAvailable, long WalletBalanceFils, string WalletBalanceFilsExact, bool WalletAllowsNewWork,
    decimal? Rating, DateTimeOffset? RatedAt, Guid? RatedByUserId, string? AdminNotes, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt);

/// <summary>The signed-in Captain's own profile («حسابي»). Shows the rating, never the Admin notes (D-A86).</summary>
public sealed record CaptainProfileDto(
    Guid UserId, string Username, string FullName, string PhoneNumber, bool IsActive, bool IsAvailable, long WalletBalanceFils, string WalletBalanceFilsExact,
    decimal? Rating, DateTimeOffset? RatedAt, string UserNumber);

/// <summary>
/// Admin Captain reads and edits (D-A86, D-A101). The detail route is the target of the
/// <c>Location</c> header returned by Captain creation.
/// </summary>
public static class AdminCaptainEndpoints
{
    private const int MaxFullNameLength = 100;
    private const int MaxNotesLength = 2000;

    private static readonly ProblemKind[] ReadProblems =
        [ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.ServiceUnavailable];

    private static readonly ProblemKind[] WriteProblems =
        [ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable];

    /// <summary>Maps the routes on the Admin group.</summary>
    public static void Map(RouteGroupBuilder admin)
    {
        var captains = admin.MapGroup("/captains").WithTags("Admin captains");
        captains.MapGet("", ListAsync).WithName("ListCaptains").Produces<AdminCaptainDto[]>().WithProblems(ReadProblems);
        captains.MapGet("/{captainId}", GetAsync).WithName("GetCaptain").Produces<AdminCaptainDetailDto>().WithProblems(ReadProblems);
        captains.MapPatch("/{captainId}", UpdateProfileAsync).WithName("UpdateCaptain").WithBodyLimit()
            .Produces<AdminCaptainDetailDto>().WithProblems([.. WriteProblems, ApiProblems.UsernameUnavailable]);
        captains.MapPut("/{captainId}/rating", SetRatingAsync).WithName("SetCaptainRating").WithBodyLimit()
            .Produces<AdminCaptainDetailDto>().WithProblems(WriteProblems);
    }

    private static async Task<IResult> ListAsync(CaptainViews captains, CancellationToken ct)
    {
        var rows = (await captains.ListAsync(ct)).OrderBy(c => c.Username, StringComparer.Ordinal);
        // The list uses the creation DTO shape, which never carries Admin notes.
        return TypedResults.Ok(rows.Select(d => new AdminCaptainDto(d.UserId, d.Username, d.FullName, d.PhoneNumber, d.IsActive,
            d.IsAvailable, d.WalletBalanceFils, d.WalletBalanceFilsExact, d.WalletAllowsNewWork, d.Rating, d.RatedAt, d.CreatedAt)).ToList());
    }

    private static async Task<IResult> GetAsync(string captainId, HttpContext http, CaptainViews captains, CancellationToken ct)
    {
        if (RequestHelpers.ParseId(captainId, "captainId", http, out var id) is { } invalid) return invalid;
        var dto = await captains.FindAsync(id, ct);
        return dto is null ? ApiProblems.Result(ApiProblems.NotFound, http) : TypedResults.Ok(dto);
    }

    private static async Task<IResult> UpdateProfileAsync(string captainId, CaptainProfileRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, CaptainViews captains, IAccountProvisioning identities, AuditWriter audit, TimeProvider clock)
    {
        if (RequestHelpers.ParseId(captainId, "captainId", http, out var id) is { } invalid) return invalid;
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var username = UsernameRules.Canonicalize(body.Username);
        var fullName = body.FullName?.Trim() ?? "";
        var phone = PhoneNumbers.Normalize(body.PhoneNumber);
        var errors = new Dictionary<string, string[]>();
        if (UsernameRules.Validate(username) is { } usernameError) errors["username"] = [usernameError];
        if (fullName.Length == 0) errors["fullName"] = ["full_name_required"];
        else if (fullName.Length > MaxFullNameLength) errors["fullName"] = ["full_name_too_long"];
        if (phone is null) errors["phoneNumber"] = ["phone_invalid"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var actor = http.Current();
        return await runner.RunAsync(http, actor.UserId, "admin.captain.update", new { id, username, fullName, phone }, async ct =>
        {
            var captain = await db.Set<Captain>().FromSql($"SELECT * FROM accounts.captains WHERE user_id = {id} FOR UPDATE").SingleOrDefaultAsync(ct);
            if (captain is null) return new ApiFailure(ApiProblems.NotFound);
            var oldUsername = await db.Users.Where(u => u.Id == id).Select(u => u.UserName!).SingleAsync(ct);

            var (renamed, failure) = await identities.RenameAsync(id, username, ct);
            if (failure is not null) return failure;
            var nameChanged = await identities.SetFullNameAsync(id, fullName, ct);
            var phoneChanged = captain.PhoneNumber != phone;
            var now = clock.GetUtcNow();
            if (phoneChanged)
            {
                captain.PhoneNumber = phone!;
                captain.UpdatedAt = now;
            }
            if (renamed)
                audit.Add(AuditTypes.UsernameChanged, AuditTypes.Success, actor: actor.UserId, subject: id, session: actor.SessionId,
                    resourceType: "captain", resourceId: id.ToString("D"), changes: new { username = new { from = oldUsername, to = username } });
            if (nameChanged || phoneChanged)
                audit.Add(AuditTypes.ProfileUpdated, AuditTypes.Success, actor: actor.UserId, subject: id, session: actor.SessionId,
                    resourceType: "captain", resourceId: id.ToString("D"), changes: new { fullNameChanged = nameChanged, phoneChanged });
            await db.SaveChangesAsync(ct);
            return new CommandSuccess(StatusCodes.Status200OK, await captains.GetAsync(id, ct));
        });
    }

    private static async Task<IResult> SetRatingAsync(string captainId, CaptainRatingRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, CaptainViews captains, AuditWriter audit, TimeProvider clock)
    {
        if (RequestHelpers.ParseId(captainId, "captainId", http, out var id) is { } invalid) return invalid;
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var notes = RequestHelpers.Clean(body.AdminNotes);
        var errors = new Dictionary<string, string[]>();
        if (body.Rating is { } r && (r < 0 || r > 5)) errors["rating"] = ["rating_out_of_range"];
        else if (body.Rating is { } p && decimal.Round(p, 2) != p) errors["rating"] = ["rating_precision"];
        if (notes?.Length > MaxNotesLength) errors["adminNotes"] = ["notes_too_long"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var rating = body.Rating;
        var actor = http.Current();
        return await runner.RunAsync(http, actor.UserId, "admin.captain.rating", new { id, rating, notes }, async ct =>
        {
            var captain = await db.Set<Captain>().FromSql($"SELECT * FROM accounts.captains WHERE user_id = {id} FOR UPDATE").SingleOrDefaultAsync(ct);
            if (captain is null) return new ApiFailure(ApiProblems.NotFound);
            var now = clock.GetUtcNow();
            // Rating metadata describes the last real rating change; a notes-only save never touches it (D-A101).
            if (captain.AdminRating != rating)
            {
                audit.Add(AuditTypes.CaptainRatingChanged, AuditTypes.Success, actor: actor.UserId, subject: id, session: actor.SessionId,
                    resourceType: "captain", resourceId: id.ToString("D"), changes: new { rating = new { from = captain.AdminRating, to = rating } });
                captain.AdminRating = rating;
                captain.RatedAt = rating is null ? null : now;
                captain.RatedByUserId = rating is null ? null : actor.UserId;
                captain.UpdatedAt = now;
            }
            if (captain.AdminNotes != notes)
            {
                // The note text is internal and never copied into the audit trail.
                audit.Add(AuditTypes.CaptainNotesChanged, AuditTypes.Success, actor: actor.UserId, subject: id, session: actor.SessionId,
                    resourceType: "captain", resourceId: id.ToString("D"));
                captain.AdminNotes = notes;
                captain.UpdatedAt = now;
            }
            await db.SaveChangesAsync(ct);
            return new CommandSuccess(StatusCodes.Status200OK, await captains.GetAsync(id, ct));
        });
    }
}

/// <summary><c>GET /api/v1/captain/profile</c>: the caller's own profile, resolved from the session.</summary>
public static class CaptainProfileEndpoint
{
    /// <summary>Maps the route on the Captain group.</summary>
    public static void Map(RouteGroupBuilder captain) =>
        captain.MapGet("/profile", GetAsync).WithTags("Captain").WithName("GetOwnCaptainProfile").Produces<CaptainProfileDto>()
            .WithSummary("The signed-in Captain's own profile and Admin-set rating")
            .WithProblems(ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.ServiceUnavailable);

    private static async Task<IResult> GetAsync(HttpContext http, ShahmDbContext db, CaptainViews captains, CancellationToken ct)
    {
        var userId = http.Current().UserId;
        var d = await captains.FindAsync(userId, ct);
        if (d is null) return ApiProblems.Result(ApiProblems.NotFound, http);
        // The user's own display number (Slice B §3); shown only in the own-account view.
        var userNumber = await db.Users.Where(u => u.Id == userId).Select(u => u.UserNumber).SingleAsync(ct);
        return TypedResults.Ok(new CaptainProfileDto(d.UserId, d.Username, d.FullName, d.PhoneNumber, d.IsActive, d.IsAvailable, d.WalletBalanceFils, d.WalletBalanceFilsExact,
            d.Rating, d.RatedAt, UserReferences.Format(userNumber)));
    }
}

/// <summary>
/// Projection shared by the Admin and Captain reads. Account data comes from one joined query; the
/// wallet and availability come from their own modules in one query each, never one per Captain.
/// </summary>
internal sealed class CaptainViews(ShahmDbContext db, ICaptainWalletReader wallets, ICaptainAvailabilityReader availability)
{
    private sealed record Row(Captain Captain, string Username, string FullName, bool IsActive);

    /// <summary>All Captains, in no particular order.</summary>
    public Task<List<AdminCaptainDetailDto>> ListAsync(CancellationToken ct) => DetailsAsync(db.Set<Captain>(), ct);

    /// <summary>One Captain, or null.</summary>
    public async Task<AdminCaptainDetailDto?> FindAsync(Guid captainUserId, CancellationToken ct) =>
        (await DetailsAsync(db.Set<Captain>().Where(c => c.UserId == captainUserId), ct)).SingleOrDefault();

    /// <summary>One Captain that is known to exist.</summary>
    public async Task<AdminCaptainDetailDto> GetAsync(Guid captainUserId, CancellationToken ct) =>
        await FindAsync(captainUserId, ct) ?? throw new InvalidOperationException("The Captain's account, wallet or availability row is missing.");

    private async Task<List<AdminCaptainDetailDto>> DetailsAsync(IQueryable<Captain> source, CancellationToken ct)
    {
        var rows = await (from c in source.AsNoTracking()
                          join u in db.Users on c.UserId equals u.Id
                          join p in db.Set<UserProfile>() on c.UserId equals p.UserId
                          select new Row(c, u.UserName!, p.FullName ?? "", u.IsActive)).ToListAsync(ct);
        Guid[] ids = [.. rows.Select(r => r.Captain.UserId)];
        var balances = await wallets.ReadAsync(ids, ct);
        var available = await availability.ReadAsync(ids, ct);
        // Provisioning writes both rows with the Captain, so a Captain without them is incomplete and not listed.
        return [.. rows.Where(r => balances.ContainsKey(r.Captain.UserId) && available.ContainsKey(r.Captain.UserId))
            .Select(r => ToDto(r, balances[r.Captain.UserId], available[r.Captain.UserId]))];
    }

    private static AdminCaptainDetailDto ToDto(Row r, CaptainWalletSummary wallet, bool isAvailable) => new(
        r.Captain.UserId, r.Username, r.FullName, r.Captain.PhoneNumber, r.IsActive, isAvailable,
        wallet.BalanceFils, wallet.BalanceFilsExact, wallet.AllowsNewWork,
        r.Captain.AdminRating, r.Captain.RatedAt, r.Captain.RatedByUserId, r.Captain.AdminNotes, r.Captain.CreatedAt, r.Captain.UpdatedAt);
}
