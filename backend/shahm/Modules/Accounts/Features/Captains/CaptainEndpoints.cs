using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Accounts.Features.CreateCaptain;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Orders.Domain;
using Shahm.Modules.Tracking.Domain;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Paging;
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
    decimal? Rating, DateTimeOffset? RatedAt, Guid? RatedByUserId, string? AdminNotes, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt, string CaptainNumber);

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
        captains.MapGet("", ListAsync).WithName("ListCaptains")
            .WithSummary("First ten Captain accounts by full name, then Captain user ID; use the directory for other pages")
            .Produces<AdminCaptainDto[]>().WithProblems(ReadProblems);
        captains.MapGet("/directory", DirectoryAsync).WithName("ListCaptainDirectory")
            .WithSummary("Admin Captain directory: search by name, username, phone or exact code such as KP-0001 (ten rows per page, by full name then Captain user ID)")
            .Produces<TablePage<AdminCaptainDto>>().WithProblems(ReadProblems);
        captains.MapGet("/{captainId}", GetAsync).WithName("GetCaptain").Produces<AdminCaptainDetailDto>().WithProblems(ReadProblems);
        captains.MapPatch("/{captainId}", UpdateProfileAsync).WithName("UpdateCaptain").WithBodyLimit()
            .Produces<AdminCaptainDetailDto>().WithProblems([.. WriteProblems, ApiProblems.UsernameUnavailable]);
        captains.MapPut("/{captainId}/rating", SetRatingAsync).WithName("SetCaptainRating").WithBodyLimit()
            .Produces<AdminCaptainDetailDto>().WithProblems(WriteProblems);
    }

    private static async Task<IResult> ListAsync(ShahmDbContext db, CancellationToken ct) =>
        TypedResults.Ok((await DirectoryRowsAsync(db, null, null, null, 1, ct)).Items);

    private static async Task<IResult> DirectoryAsync(HttpContext http, ShahmDbContext db, CancellationToken ct,
        string? q = null, string? status = null, string? availability = null, string? page = null)
    {
        var errors = new Dictionary<string, string[]>();
        var pageNumber = TablePaging.ParsePage(page, errors);
        if (status is not null and not ("active" or "inactive")) errors["status"] = ["status_invalid"];
        if (availability is not null and not ("available" or "unavailable")) errors["availability"] = ["availability_invalid"];
        var search = RequestHelpers.Clean(q);
        if (search is { Length: > 100 }) errors["q"] = ["q_too_long"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var result = await DirectoryRowsAsync(db, search, status, availability, pageNumber, ct, includeTotal: true);
        return TypedResults.Ok(result);
    }

    private static async Task<TablePage<AdminCaptainDto>> DirectoryRowsAsync(ShahmDbContext db, string? search, string? status,
        string? availability, int page, CancellationToken ct, bool includeTotal = false)
    {
        var source = from c in db.Set<Captain>().AsNoTracking()
                     join u in db.Users on c.UserId equals u.Id
                     join p in db.Set<UserProfile>() on c.UserId equals p.UserId
                     join a in db.Set<CaptainAvailability>() on c.UserId equals a.CaptainUserId
                     join w in db.Set<Wallet>() on c.UserId equals w.CaptainUserId
                     select new
                     {
                         c.UserId, u.UserName, p.FullName, c.PhoneNumber, u.IsActive, a.IsAvailable, w.BalanceFils,
                         c.AdminRating, c.RatedAt, c.CreatedAt, c.CaptainNumber
                     };
        if (status is not null) source = source.Where(c => c.IsActive == (status == "active"));
        if (availability is not null) source = source.Where(c => c.IsAvailable == (availability == "available"));
        if (CaptainNumbers.TryParse(search, out var number))
        {
            // A complete Captain code names one row: an exact match on its unique index, not a text search (D-A120).
            source = source.Where(c => c.CaptainNumber == number);
        }
        else if (search is not null)
        {
            var pattern = TablePaging.Contains(search);
            var digits = PhoneNumbers.SearchDigits(search);
            source = source.Where(c => EF.Functions.ILike(c.UserName!, pattern, "\\")
                || EF.Functions.ILike(c.FullName ?? "", pattern, "\\")
                || (digits.Length > 0 && c.PhoneNumber.Contains(digits)));
        }

        var total = includeTotal ? await source.CountAsync(ct) : (int?)null;
        // Approved order (D-A119): full name, then the Captain user ID, which keeps equal names on stable pages.
        var items = await source.OrderBy(c => EF.Functions.Collate(c.FullName ?? "", TablePaging.NameCollation)).ThenBy(c => c.UserId)
            .Skip(TablePaging.Offset(page)).Take(TablePaging.PageSize)
            .Select(c => new AdminCaptainDto(c.UserId, c.UserName!, c.FullName ?? "", c.PhoneNumber, c.IsActive,
                c.IsAvailable, c.BalanceFils, c.BalanceFils.ToString(), c.BalanceFils > CaptainWalletRules.WorkThresholdFils,
                c.AdminRating, c.RatedAt, c.CreatedAt, CaptainNumbers.Format(c.CaptainNumber))).ToListAsync(ct);
        return TablePaging.Of(items, page, total ?? items.Count);
    }

    private static async Task<IResult> GetAsync(string captainId, HttpContext http, ShahmDbContext db, CancellationToken ct)
    {
        if (RequestHelpers.ParseId(captainId, "captainId", http, out var id) is { } invalid) return invalid;
        var dto = await CaptainViews.Details(db, db.Set<Captain>().AsNoTracking().Where(c => c.UserId == id)).SingleOrDefaultAsync(ct);
        return dto is null ? ApiProblems.Result(ApiProblems.NotFound, http) : TypedResults.Ok(dto);
    }

    private static async Task<IResult> UpdateProfileAsync(string captainId, CaptainProfileRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, IAccountProvisioning identities, AuditWriter audit, TimeProvider clock)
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
            var dto = await CaptainViews.Details(db, db.Set<Captain>().AsNoTracking().Where(c => c.UserId == id)).SingleAsync(ct);
            return new CommandSuccess(StatusCodes.Status200OK, dto);
        });
    }

    private static async Task<IResult> SetRatingAsync(string captainId, CaptainRatingRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, AuditWriter audit, TimeProvider clock)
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
            var dto = await CaptainViews.Details(db, db.Set<Captain>().AsNoTracking().Where(c => c.UserId == id)).SingleAsync(ct);
            return new CommandSuccess(StatusCodes.Status200OK, dto);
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

    private static async Task<IResult> GetAsync(HttpContext http, ShahmDbContext db, CancellationToken ct)
    {
        var userId = http.Current().UserId;
        var d = await CaptainViews.Details(db, db.Set<Captain>().AsNoTracking().Where(c => c.UserId == userId)).SingleOrDefaultAsync(ct);
        if (d is null) return ApiProblems.Result(ApiProblems.NotFound, http);
        // The user's own display number (Slice B §3); shown only in the own-account view.
        var userNumber = await db.Users.Where(u => u.Id == userId).Select(u => u.UserNumber).SingleAsync(ct);
        return TypedResults.Ok(new CaptainProfileDto(d.UserId, d.Username, d.FullName, d.PhoneNumber, d.IsActive, d.IsAvailable, d.WalletBalanceFils, d.WalletBalanceFilsExact,
            d.Rating, d.RatedAt, OrderReferences.FormatUser(userNumber)));
    }
}

/// <summary>Projection shared by the Admin and Captain reads.</summary>
internal static class CaptainViews
{
    /// <summary>Joins the Captain rows with user, profile, wallet and availability into the Admin detail shape.</summary>
    public static IQueryable<AdminCaptainDetailDto> Details(ShahmDbContext db, IQueryable<Captain> source) =>
        from c in source
        join u in db.Users on c.UserId equals u.Id
        join p in db.Set<UserProfile>() on c.UserId equals p.UserId
        join w in db.Set<Wallet>() on c.UserId equals w.CaptainUserId
        join a in db.Set<CaptainAvailability>() on c.UserId equals a.CaptainUserId
        select new AdminCaptainDetailDto(
            c.UserId, u.UserName!, p.FullName ?? "", c.PhoneNumber, u.IsActive, a.IsAvailable, w.BalanceFils,
            // Exact signed base-10 text of the stored bigint: preserved legacy balances may exceed 2^53 − 1.
            w.BalanceFils.ToString(),
            // The D-A109 rule, inlined so the database evaluates it (same constant as CaptainWalletRules.AllowsNewWork).
            w.BalanceFils > CaptainWalletRules.WorkThresholdFils,
            c.AdminRating, c.RatedAt, c.RatedByUserId, c.AdminNotes, c.CreatedAt, c.UpdatedAt, CaptainNumbers.Format(c.CaptainNumber));
}
