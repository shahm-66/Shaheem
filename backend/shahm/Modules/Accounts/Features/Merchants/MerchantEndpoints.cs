using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Catalogue.Domain;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Orders.Contracts;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Paging;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Accounts.Features.Merchants;

/// <summary>
/// Pickup coordinates as sent by clients: latitude/longitude in WGS 84, never (0,0), and the declared
/// <see cref="Source"/> of the coordinates (required; one of <see cref="PickupSources.Declarable"/>, D-A128).
/// </summary>
public sealed record PickupInput(Guid? AreaId, double? Latitude, double? Longitude, string? Source = null);

/// <summary>Admin creates a Merchant branch with its single sign-in account and pickup point.</summary>
public sealed record CreateMerchantRequest(string? StoreName, string? CategoryCode, string? PhoneNumber, string? Username, string? Password, PickupInput? Pickup)
{
    /// <summary>Records print every property by default; a password must never reach a log that way.</summary>
    public override string ToString() => nameof(CreateMerchantRequest);
}

/// <summary>
/// Merchant profile edit: the full editable set. Activation here is commercial, not the sign-in status.
/// <see cref="ExpectedUpdatedAt"/> (optional, 2026-12-08) is the <c>updatedAt</c> the client last read:
/// when sent and the branch changed since, the edit is refused with <c>409 concurrent_update</c>
/// (field <c>expectedUpdatedAt</c>: <c>merchant_changed</c>), so a stale form cannot revert a newer
/// change such as the commercial status. Omitted keeps the earlier last-write-wins behaviour.
/// </summary>
public sealed record MerchantProfileRequest(string? StoreName, string? CategoryCode, string? PhoneNumber, bool? IsActive, DateTimeOffset? ExpectedUpdatedAt = null);

/// <summary>Admin rename of a Merchant account (2026-12-08). The user id and number stay; the old name stays reserved.</summary>
public sealed record MerchantUsernameRequest(string? Username);

/// <summary>
/// Pickup edit: area, exact coordinates and their declared source (D-A128). The source may be omitted only when the
/// coordinates equal the stored point exactly (an area-only edit): the stored provenance is then kept, never replaced by a
/// default (D-A129). A new or moved point needs a declared source.
/// </summary>
public sealed record MerchantPickupRequest(Guid? AreaId, double? Latitude, double? Longitude, string? Source = null);

/// <summary>Pickup as returned to Admin and to the owning Merchant.</summary>
public sealed record PickupDto(Guid AreaId, Guid GovernorateId, double Latitude, double Longitude, bool IsActive, DateTimeOffset UpdatedAt);

/// <summary>
/// Admin view of a Merchant. <see cref="CategorySelectable"/> false means a legacy code (or null)
/// that Admin should replace with one of the four categories. Never includes credentials.
/// Added 2026-12-08 (additive): <see cref="CategoryLabel"/> (the catalogue's Arabic name, null when
/// the code is null or unknown), the pickup's <see cref="PickupAreaLabel"/> («منطقة › تفرع») and
/// <see cref="PickupGovernorateName"/> (null without a pickup), and the branch's order totals
/// (<see cref="OpenOrderCount"/>: neither delivered nor cancelled).
/// </summary>
public sealed record AdminMerchantDto(
    Guid MerchantId, Guid UserId, string Username, string StoreName, string? CategoryCode, bool CategorySelectable,
    string StorePhoneNumber, bool MerchantActive, bool LoginActive, PickupDto? Pickup, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt,
    string? CategoryLabel, string? PickupAreaLabel, string? PickupGovernorateName, int OrderCount, int OpenOrderCount);

/// <summary>
/// One page of the Admin Merchant directory (2026-12-08). <see cref="Total"/> counts the rows matching
/// the filters; <see cref="AllMerchants"/> counts every branch, so the screen can say «n من m».
/// <see cref="ProvisioningEnabled"/> tells the screen whether this environment maps branch creation and
/// username changes at all (never under Staging), so it can say so before the Admin tries.
/// </summary>
public sealed record AdminMerchantDirectory(IReadOnlyList<AdminMerchantDto> Items, int Total, int AllMerchants, int Page, int PageSize, int ReturnedCount,
    bool ProvisioningEnabled);

/// <summary>
/// Merchant provisioning and administration (D-A53, D-A94). Creation is one transaction: identity,
/// Merchant role, username reservation (via <see cref="IAccountProvisioning"/>), Merchant row and
/// pickup point. Create is mapped only when account provisioning is enabled, like Captain creation.
/// </summary>
public static class AdminMerchantEndpoints
{
    private static readonly ProblemKind[] ReadProblems =
        [ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.ServiceUnavailable];

    private static readonly ProblemKind[] WriteProblems =
        [ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable];

    /// <summary>Maps list/detail/update/pickup routes (always) and create (only with provisioning enabled).</summary>
    public static void Map(RouteGroupBuilder admin, bool provisioningEnabled)
    {
        var merchants = admin.MapGroup("/merchants").WithTags("Admin merchants");
        merchants.MapGet("", ListAsync).WithName("ListMerchants")
            .WithSummary("First ten Merchant branches as an array, by store name then branch ID")
            .Produces<AdminMerchantDto[]>().WithProblems(ReadProblems);
        merchants.MapGet("/directory", DirectoryAsync).WithName("ListMerchantDirectory")
            .WithSummary("Searchable, filterable, paged Merchant directory, by store name then branch ID (q, categoryCode, status, page, pageSize)")
            .Produces<AdminMerchantDirectory>().WithProblems(ReadProblems);
        merchants.MapGet("/{merchantId}", GetAsync).WithName("GetMerchant")
            .WithSummary("One Merchant branch with labels, both statuses and order totals")
            .Produces<AdminMerchantDto>().WithProblems(ReadProblems);
        merchants.MapPatch("/{merchantId}", UpdateAsync).WithName("UpdateMerchant").WithBodyLimit()
            .WithSummary("Edit store name, category, phone and the commercial status (optionally guarded by expectedUpdatedAt)")
            .Produces<AdminMerchantDto>().WithProblems(WriteProblems);
        merchants.MapPatch("/{merchantId}/pickup", UpdatePickupAsync).WithName("UpdateMerchantPickup").WithBodyLimit()
            .WithSummary("Set the pickup area, point and declared source (creates it for an older branch that has none)")
            .WithDescription("source is required: google_places, google_map_tap, openstreetmap, photon or manual. Both Google sources answer 403 pickup_source_not_permitted while D-P65 is open (D-A128).")
            .Produces<AdminMerchantDto>().WithProblems([.. WriteProblems, ApiProblems.PickupSourceNotPermitted]);
        if (provisioningEnabled)
        {
            merchants.MapPost("", CreateAsync).WithName("CreateMerchant").WithBodyLimit()
                .WithSummary("Create a Merchant branch with its sign-in account and pickup point in one transaction")
                .Produces<AdminMerchantDto>(StatusCodes.Status201Created)
                .WithProblems([.. WriteProblems.Where(k => k != ApiProblems.NotFound), ApiProblems.UsernameUnavailable, ApiProblems.PasswordPolicyViolation,
                    ApiProblems.PickupSourceNotPermitted]);
            // Renaming writes a permanent username reservation, so it follows the Merchant provisioning
            // gate (D-P45 mechanism still open; never mapped under the staging profile).
            merchants.MapPut("/{merchantId}/username", RenameAsync).WithName("RenameMerchantAccount").WithBodyLimit()
                .WithSummary("Change the branch's sign-in username; the old name stays reserved and the user id is unchanged")
                .Produces<AdminMerchantDto>().WithProblems([.. WriteProblems, ApiProblems.UsernameUnavailable]);
        }
    }

    /// <summary>Largest directory page.</summary>
    public const int MaxPageSize = TablePaging.PageSize;
    /// <summary>Directory page size when none is given.</summary>
    public const int DefaultPageSize = MaxPageSize;
    /// <summary>The <c>categoryCode</c> filter value for a null or non-selectable (legacy) category.</summary>
    public const string ReviewCategoryFilter = "review";

    private static async Task<IResult> ListAsync(ShahmDbContext db, IMerchantOrderReader orders, CancellationToken ct) =>
        TypedResults.Ok(await PageRowsAsync(db, orders, db.Set<Merchant>().AsNoTracking(), 1, DefaultPageSize, ct));

    private static async Task<IResult> DirectoryAsync(HttpContext http, ShahmDbContext db, IMerchantOrderReader orders, IOptions<AuthOptions> auth, CancellationToken ct,
        string? q = null, string? categoryCode = null, string? status = null, string? page = null, string? pageSize = null)
    {
        var errors = new Dictionary<string, string[]>();
        var pageNumber = TablePaging.ParsePage(page, errors);
        var size = TablePaging.ParsePositive(pageSize, DefaultPageSize, MaxPageSize, "pageSize", errors);
        var statusFilter = RequestHelpers.Clean(status);
        if (statusFilter is not null and not ("active" or "inactive")) errors["status"] = ["status_invalid"];
        var search = RequestHelpers.Clean(q);
        if (search is { Length: > 100 }) errors["q"] = ["q_too_long"];
        var category = RequestHelpers.Clean(categoryCode);
        if (category is { Length: > CatalogueLimits.CategoryCodeMaxLength }) errors["categoryCode"] = ["category_unknown"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var all = db.Set<Merchant>().AsNoTracking();
        var source = all;
        if (statusFilter is not null) source = source.Where(m => m.IsActive == (statusFilter == "active"));
        if (category == ReviewCategoryFilter)
            source = source.Where(m => m.CategoryCode == null || !db.Set<MerchantCategory>().Any(c => c.Code == m.CategoryCode && c.IsSelectable));
        else if (category is not null)
            source = source.Where(m => m.CategoryCode == category);
        if (search is not null)
        {
            var pattern = TablePaging.Contains(search);
            var digits = PhoneNumbers.SearchDigits(search);
            var areas = db.Set<Area>();
            // Name, phone (also typed with Arabic-Indic digits) or the pickup's area, parent area or governorate.
            source = source.Where(m =>
                EF.Functions.ILike(m.StoreName, pattern, "\\")
                || (digits.Length > 0 && m.StorePhoneNumber.Contains(digits))
                || db.Set<MerchantPickupLocation>().Any(p => p.MerchantId == m.Id && areas.Any(a => a.Id == p.AreaId && (
                    EF.Functions.ILike(a.NameAr, pattern, "\\")
                    || areas.Any(parent => parent.Id == a.ParentAreaId && EF.Functions.ILike(parent.NameAr, pattern, "\\"))
                    || db.Set<Governorate>().Any(g => g.Id == a.GovernorateId && EF.Functions.ILike(g.NameAr, pattern, "\\"))))));
        }

        var total = await source.CountAsync(ct);
        var allCount = statusFilter is null && category is null && search is null ? total : await all.CountAsync(ct);
        var rows = await PageRowsAsync(db, orders, source, pageNumber, size, ct);
        return TypedResults.Ok(new AdminMerchantDirectory(rows, total, allCount, pageNumber, size, rows.Count, auth.Value.MerchantProvisioningEnabled));
    }

    private static async Task<IReadOnlyList<AdminMerchantDto>> PageRowsAsync(ShahmDbContext db, IMerchantOrderReader orders,
        IQueryable<Merchant> source, int page, int size, CancellationToken ct)
    {
        // Approved order (D-A119): store name, then the branch ID, which keeps equal names on stable pages.
        var ids = await source.OrderBy(m => EF.Functions.Collate(m.StoreName, TablePaging.NameCollation)).ThenBy(m => m.Id)
            .Skip((page - 1) * size).Take(size).Select(m => m.Id).ToListAsync(ct);
        var rows = await MerchantViews.ListAsync(db, orders, db.Set<Merchant>().AsNoTracking().Where(m => ids.Contains(m.Id)), ct);
        var byId = rows.ToDictionary(r => r.MerchantId);
        return ids.Where(byId.ContainsKey).Select(id => byId[id]).ToList();
    }

    private static async Task<IResult> GetAsync(string merchantId, HttpContext http, ShahmDbContext db, IMerchantOrderReader orders, CancellationToken ct)
    {
        if (RequestHelpers.ParseId(merchantId, "merchantId", http, out var id) is { } invalid) return invalid;
        var dto = await MerchantViews.SingleOrDefaultAsync(db, orders, db.Set<Merchant>().AsNoTracking().Where(m => m.Id == id), ct);
        return dto is null ? ApiProblems.Result(ApiProblems.NotFound, http) : TypedResults.Ok(dto);
    }

    private static async Task<IResult> RenameAsync(string merchantId, MerchantUsernameRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, IAccountProvisioning identities, IMerchantOrderReader orders, AuditWriter audit)
    {
        if (RequestHelpers.ParseId(merchantId, "merchantId", http, out var id) is { } invalid) return invalid;
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var username = UsernameRules.Canonicalize(body.Username);
        if (UsernameRules.Validate(username) is { } usernameError)
            return ApiProblems.Result(ApiProblems.ValidationFailed, http, new Dictionary<string, string[]> { ["username"] = [usernameError] });

        var actor = http.Current();
        return await runner.RunAsync(http, actor.UserId, "admin.merchant.rename", new { id, username }, async ct =>
        {
            var merchant = await db.Set<Merchant>().FromSql($"SELECT * FROM accounts.merchants WHERE id = {id} FOR UPDATE").SingleOrDefaultAsync(ct);
            if (merchant is null) return new ApiFailure(ApiProblems.NotFound);
            var oldUsername = await db.Users.Where(u => u.Id == merchant.UserId).Select(u => u.UserName!).SingleAsync(ct);
            // Same rule as the Captain rename (D-A97): the old name stays reserved; a name reserved by anyone else is refused.
            var (renamed, failure) = await identities.RenameAsync(merchant.UserId, username, ct);
            if (failure is not null) return failure;
            if (renamed)
            {
                audit.Add(AuditTypes.UsernameChanged, AuditTypes.Success, actor: actor.UserId, subject: merchant.UserId, session: actor.SessionId,
                    resourceType: "merchant", resourceId: id.ToString("D"), changes: new { username = new { from = oldUsername, to = username } });
                await db.SaveChangesAsync(ct);
            }
            var dto = (await MerchantViews.SingleOrDefaultAsync(db, orders, db.Set<Merchant>().AsNoTracking().Where(m => m.Id == id), ct))!;
            return new CommandSuccess(StatusCodes.Status200OK, dto);
        });
    }

    private static async Task<IResult> CreateAsync(CreateMerchantRequest? body, HttpContext http, IdempotentCommandRunner runner,
        ShahmDbContext db, IAccountProvisioning identities, IMerchantOrderReader orders, AuditWriter audit)
    {
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var username = UsernameRules.Canonicalize(body.Username);
        var storeName = body.StoreName?.Trim() ?? "";
        var phone = PhoneNumbers.Normalize(body.PhoneNumber);
        var category = body.CategoryCode?.Trim();
        var errors = new Dictionary<string, string[]>();
        if (UsernameRules.Validate(username) is { } usernameError) errors["username"] = [usernameError];
        if (string.IsNullOrEmpty(body.Password)) errors["password"] = ["password_required"];
        ValidateProfile(storeName, phone, errors);
        if (string.IsNullOrEmpty(category)) errors["categoryCode"] = ["category_required"];
        if (body.Pickup is null) errors["pickup"] = ["pickup_required"];
        else
        {
            if (body.Pickup.AreaId is null) errors["pickup.areaId"] = ["area_required"];
            if (MerchantRules.ValidateCoordinates(body.Pickup.Latitude, body.Pickup.Longitude) is { } coordError) errors["pickup"] = [coordError];
            if (PickupSources.Validate(body.Pickup.Source) is { } sourceError) errors["pickup.source"] = [sourceError];
        }
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var pickup = body.Pickup!;
        // D-P65 open: a declared Google source is refused before anything is reserved or written (D-A128).
        if (PickupSources.IsBlocked(pickup.Source!)) return ApiProblems.Result(ApiProblems.PickupSourceNotPermitted, http);
        var actor = http.Current();
        var fingerprint = new { username = UsernameRules.Normalize(username), body.Password, storeName, phone, category, pickup.AreaId, pickup.Latitude, pickup.Longitude, pickup.Source };
        return await runner.RunAsync(http, actor.UserId, "admin.merchant.create", fingerprint, async ct =>
        {
            if (await CategoryErrorAsync(db, category!, currentCode: null, ct) is { } categoryFailure) return categoryFailure;
            if (await PickupAreaErrorAsync(db, pickup.AreaId!.Value, ct) is { } areaFailure) return areaFailure;

            // Merchant accounts have no personal name field in V1; the store name lives on the Merchant row.
            var (identity, failure) = await identities.CreateAsync(username, body.Password!, ShahmRoles.Merchant, null, actor.UserId, ct);
            if (failure is not null) return failure;

            var now = identity!.CreatedAt;
            var merchant = new Merchant
            {
                Id = Guid.NewGuid(), UserId = identity.UserId, StoreName = storeName, CategoryCode = category, StorePhoneNumber = phone!,
                IsActive = true, CreatedAt = now, UpdatedAt = now, CreatedByUserId = actor.UserId,
            };
            db.Add(merchant);
            db.Add(new MerchantPickupLocation
            {
                Id = Guid.NewGuid(), MerchantId = merchant.Id, AreaId = pickup.AreaId!.Value,
                PickupPoint = MerchantRules.ToPoint(pickup.Latitude!.Value, pickup.Longitude!.Value),
                IsActive = true, CreatedAt = now, UpdatedAt = now, UpdatedByUserId = actor.UserId, Source = pickup.Source!,
            });
            // The declared pickup source is recorded with its author (the audit actor), never the coordinates.
            audit.Add(AuditTypes.AccountCreated, AuditTypes.Success, actor: actor.UserId, subject: identity.UserId, session: actor.SessionId,
                resourceType: "merchant", resourceId: merchant.Id.ToString("D"), changes: new { pickupSource = pickup.Source });
            await db.SaveChangesAsync(ct);

            var dto = (await MerchantViews.SingleOrDefaultAsync(db, orders, db.Set<Merchant>().AsNoTracking().Where(m => m.Id == merchant.Id), ct))!;
            return new CommandSuccess(StatusCodes.Status201Created, dto, $"/api/v1/admin/merchants/{merchant.Id:D}");
        });
    }

    private static async Task<IResult> UpdateAsync(string merchantId, MerchantProfileRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, IMerchantOrderReader orders, AuditWriter audit, TimeProvider clock)
    {
        if (RequestHelpers.ParseId(merchantId, "merchantId", http, out var id) is { } invalid) return invalid;
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var storeName = body.StoreName?.Trim() ?? "";
        var phone = PhoneNumbers.Normalize(body.PhoneNumber);
        var category = RequestHelpers.Clean(body.CategoryCode);
        var errors = new Dictionary<string, string[]>();
        ValidateProfile(storeName, phone, errors);
        if (body.IsActive is null) errors["isActive"] = ["is_active_required"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var active = body.IsActive!.Value;
        var expected = body.ExpectedUpdatedAt;
        var actor = http.Current();
        // The guard is part of the fingerprint only when sent, so earlier callers keep their exact fingerprint.
        object fingerprint = expected is null
            ? new { id, storeName, phone, category, active }
            : new { id, storeName, phone, category, active, expected = expected.Value.ToUniversalTime().ToString("O") };
        return await runner.RunAsync(http, actor.UserId, "admin.merchant.update", fingerprint, async ct =>
        {
            var merchant = await db.Set<Merchant>().FromSql($"SELECT * FROM accounts.merchants WHERE id = {id} FOR UPDATE").SingleOrDefaultAsync(ct);
            if (merchant is null) return new ApiFailure(ApiProblems.NotFound);
            // PostgreSQL keeps microseconds; compare at that precision so a value read back from the API matches.
            if (expected is { } seen && Microseconds(seen) != Microseconds(merchant.UpdatedAt))
                return ApiFailure.Field(ApiProblems.ConcurrentUpdate, "expectedUpdatedAt", "merchant_changed");
            // A stored legacy code (or null) is preserved when sent back unchanged; any new value must be selectable.
            if (category != merchant.CategoryCode)
            {
                if (category is null) return ApiFailure.Field(ApiProblems.ValidationFailed, "categoryCode", "category_required");
                if (await CategoryErrorAsync(db, category, merchant.CategoryCode, ct) is { } categoryFailure) return categoryFailure;
            }

            var changes = new Dictionary<string, object?>();
            if (merchant.StoreName != storeName) changes["storeName"] = new { from = merchant.StoreName, to = storeName };
            if (merchant.CategoryCode != category) changes["categoryCode"] = new { from = merchant.CategoryCode, to = category };
            if (merchant.StorePhoneNumber != phone) changes["storePhoneNumber"] = new { from = merchant.StorePhoneNumber, to = phone };
            if (merchant.IsActive != active) changes["merchantActive"] = new { from = merchant.IsActive, to = active };
            if (changes.Count > 0)
            {
                merchant.StoreName = storeName;
                merchant.CategoryCode = category;
                merchant.StorePhoneNumber = phone!;
                merchant.IsActive = active;
                merchant.UpdatedAt = clock.GetUtcNow();
                audit.Add(AuditTypes.MerchantUpdated, AuditTypes.Success, actor: actor.UserId, subject: merchant.UserId, session: actor.SessionId,
                    resourceType: "merchant", resourceId: id.ToString("D"), changes: changes);
                await db.SaveChangesAsync(ct);
            }
            var dto = (await MerchantViews.SingleOrDefaultAsync(db, orders, db.Set<Merchant>().AsNoTracking().Where(m => m.Id == id), ct))!;
            return new CommandSuccess(StatusCodes.Status200OK, dto);
        });
    }

    private static long Microseconds(DateTimeOffset value) => value.UtcTicks / 10;

    private static async Task<IResult> UpdatePickupAsync(string merchantId, MerchantPickupRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, IMerchantOrderReader orders, AuditWriter audit, TimeProvider clock)
    {
        if (RequestHelpers.ParseId(merchantId, "merchantId", http, out var id) is { } invalid) return invalid;
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var errors = new Dictionary<string, string[]>();
        if (body.AreaId is null) errors["areaId"] = ["area_required"];
        if (MerchantRules.ValidateCoordinates(body.Latitude, body.Longitude) is { } coordError) errors["coordinates"] = [coordError];
        // Omitted is checked against the stored point below; anything sent must be a declarable value.
        if (body.Source is not null && PickupSources.Validate(body.Source) is { } sourceError) errors["source"] = [sourceError];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);
        var declared = body.Source;
        // D-P65 open: a declared Google source is refused before any lock or write (D-A128).
        if (declared is not null && PickupSources.IsBlocked(declared)) return ApiProblems.Result(ApiProblems.PickupSourceNotPermitted, http);

        var areaId = body.AreaId!.Value;
        var (lat, lng) = (body.Latitude!.Value, body.Longitude!.Value);
        var actor = http.Current();
        return await runner.RunAsync(http, actor.UserId, "admin.merchant.pickup", new { id, areaId, lat, lng, source = declared }, async ct =>
        {
            var merchant = await db.Set<Merchant>().FromSql($"SELECT * FROM accounts.merchants WHERE id = {id} FOR UPDATE").SingleOrDefaultAsync(ct);
            if (merchant is null) return new ApiFailure(ApiProblems.NotFound);
            var pickup = await db.Set<MerchantPickupLocation>().SingleOrDefaultAsync(p => p.MerchantId == id, ct);
            var point = MerchantRules.ToPoint(lat, lng);
            var now = clock.GetUtcNow();
            // No declaration: allowed only for the unchanged stored point, whose recorded provenance (even legacy_unknown) stays.
            if (declared is null && (pickup is null || !pickup.PickupPoint.EqualsExact(point)))
                return ApiFailure.Field(ApiProblems.ValidationFailed, "source", "pickup_source_required");
            var source = declared ?? pickup!.Source;
            if (pickup is null)
            {
                // An older branch created before pickups were required: this edit gives it its first pickup.
                if (await PickupAreaErrorAsync(db, areaId, ct) is { } newAreaFailure) return newAreaFailure;
                db.Add(new MerchantPickupLocation
                {
                    Id = Guid.NewGuid(), MerchantId = id, AreaId = areaId, PickupPoint = point,
                    IsActive = true, CreatedAt = now, UpdatedAt = now, UpdatedByUserId = actor.UserId, Source = source,
                });
                audit.Add(AuditTypes.MerchantPickupUpdated, AuditTypes.Success, actor: actor.UserId, subject: merchant.UserId, session: actor.SessionId,
                    resourceType: "merchant", resourceId: id.ToString("D"),
                    changes: new { areaId = new { from = (Guid?)null, to = areaId }, coordinatesChanged = true, created = true,
                        source = new { from = (string?)null, to = source } });
                await db.SaveChangesAsync(ct);
                var created = (await MerchantViews.SingleOrDefaultAsync(db, orders, db.Set<Merchant>().AsNoTracking().Where(m => m.Id == id), ct))!;
                return new CommandSuccess(StatusCodes.Status200OK, created);
            }
            if (pickup.AreaId != areaId && await PickupAreaErrorAsync(db, areaId, ct) is { } areaFailure) return areaFailure;

            if (pickup.AreaId != areaId || !pickup.PickupPoint.EqualsExact(point) || pickup.Source != source)
            {
                // Later orders keep their own pickup snapshot; changing the point never rewrites history (D-A94).
                // A new declaration for the same point (e.g. a legacy point re-confirmed) is a change of its own, audited.
                audit.Add(AuditTypes.MerchantPickupUpdated, AuditTypes.Success, actor: actor.UserId, subject: merchant.UserId, session: actor.SessionId,
                    resourceType: "merchant", resourceId: id.ToString("D"),
                    changes: new { areaId = new { from = pickup.AreaId, to = areaId }, coordinatesChanged = !pickup.PickupPoint.EqualsExact(point),
                        source = new { from = pickup.Source, to = source } });
                pickup.AreaId = areaId;
                pickup.PickupPoint = point;
                pickup.Source = source;
                pickup.UpdatedAt = now;
                pickup.UpdatedByUserId = actor.UserId;
                await db.SaveChangesAsync(ct);
            }
            var dto = (await MerchantViews.SingleOrDefaultAsync(db, orders, db.Set<Merchant>().AsNoTracking().Where(m => m.Id == id), ct))!;
            return new CommandSuccess(StatusCodes.Status200OK, dto);
        });
    }

    private static void ValidateProfile(string storeName, string? phone, Dictionary<string, string[]> errors)
    {
        if (storeName.Length == 0) errors["storeName"] = ["store_name_required"];
        else if (storeName.Length > MerchantRules.StoreNameMaxLength) errors["storeName"] = ["store_name_too_long"];
        if (phone is null) errors["phoneNumber"] = ["phone_invalid"];
    }

    /// <summary>A new category value must be one of the selectable codes; legacy codes are never selectable.</summary>
    private static async Task<ApiFailure?> CategoryErrorAsync(ShahmDbContext db, string code, string? currentCode, CancellationToken ct)
    {
        var row = await db.Set<MerchantCategory>().AsNoTracking().SingleOrDefaultAsync(c => c.Code == code, ct);
        if (row is null) return ApiFailure.Field(ApiProblems.ValidationFailed, "categoryCode", "category_unknown");
        if (!row.IsSelectable && code != currentCode) return ApiFailure.Field(ApiProblems.ValidationFailed, "categoryCode", "category_not_selectable");
        return null;
    }

    /// <summary>The pickup area must exist and be selectable for new use: it, its parent and its governorate active.</summary>
    private static async Task<ApiFailure?> PickupAreaErrorAsync(ShahmDbContext db, Guid areaId, CancellationToken ct)
    {
        var area = await (from a in db.Set<Area>().AsNoTracking()
                          join g in db.Set<Governorate>() on a.GovernorateId equals g.Id
                          where a.Id == areaId
                          select new
                          {
                              a.IsActive,
                              GovernorateActive = g.IsActive,
                              ParentActive = a.ParentAreaId == null || db.Set<Area>().Any(p => p.Id == a.ParentAreaId && p.IsActive),
                          }).SingleOrDefaultAsync(ct);
        if (area is null) return ApiFailure.Field(ApiProblems.ValidationFailed, "pickup.areaId", "area_not_found");
        if (!area.IsActive || !area.GovernorateActive || !area.ParentActive) return ApiFailure.Field(ApiProblems.ValidationFailed, "pickup.areaId", "area_inactive");
        return null;
    }
}
