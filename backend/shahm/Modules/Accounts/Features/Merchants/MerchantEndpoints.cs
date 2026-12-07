using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Catalogue.Domain;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Accounts.Features.Merchants;

/// <summary>Pickup coordinates as sent by clients: latitude/longitude in WGS 84, never (0,0).</summary>
public sealed record PickupInput(Guid? AreaId, double? Latitude, double? Longitude);

/// <summary>Admin creates a Merchant branch with its single sign-in account and pickup point.</summary>
public sealed record CreateMerchantRequest(string? StoreName, string? CategoryCode, string? PhoneNumber, string? Username, string? Password, PickupInput? Pickup);

/// <summary>Merchant profile edit: the full editable set. Activation here is commercial, not the sign-in status.</summary>
public sealed record MerchantProfileRequest(string? StoreName, string? CategoryCode, string? PhoneNumber, bool? IsActive);

/// <summary>Pickup edit: area and exact coordinates.</summary>
public sealed record MerchantPickupRequest(Guid? AreaId, double? Latitude, double? Longitude);

/// <summary>Pickup as returned to Admin and to the owning Merchant.</summary>
public sealed record PickupDto(Guid AreaId, Guid GovernorateId, double Latitude, double Longitude, bool IsActive, DateTimeOffset UpdatedAt);

/// <summary>
/// Admin view of a Merchant. <see cref="CategorySelectable"/> false means a legacy code (or null)
/// that Admin should replace with one of the four categories. Never includes credentials.
/// </summary>
public sealed record AdminMerchantDto(
    Guid MerchantId, Guid UserId, string Username, string StoreName, string? CategoryCode, bool CategorySelectable,
    string StorePhoneNumber, bool MerchantActive, bool LoginActive, PickupDto? Pickup, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt);

/// <summary>The signed-in Merchant's own account. No Admin-only data and no credentials.</summary>
public sealed record MerchantAccountDto(Guid MerchantId, string Username, string StoreName, string? CategoryCode, string StorePhoneNumber, bool MerchantActive, PickupDto? Pickup, string UserNumber);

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
        merchants.MapGet("", ListAsync).WithName("ListMerchants").Produces<AdminMerchantDto[]>().WithProblems(ReadProblems);
        merchants.MapGet("/{merchantId}", GetAsync).WithName("GetMerchant").Produces<AdminMerchantDto>().WithProblems(ReadProblems);
        merchants.MapPatch("/{merchantId}", UpdateAsync).WithName("UpdateMerchant").WithBodyLimit()
            .Produces<AdminMerchantDto>().WithProblems(WriteProblems);
        merchants.MapPatch("/{merchantId}/pickup", UpdatePickupAsync).WithName("UpdateMerchantPickup").WithBodyLimit()
            .Produces<AdminMerchantDto>().WithProblems(WriteProblems);
        if (provisioningEnabled)
            merchants.MapPost("", CreateAsync).WithName("CreateMerchant").WithBodyLimit()
                .Produces<AdminMerchantDto>(StatusCodes.Status201Created)
                .WithProblems([.. WriteProblems.Where(k => k != ApiProblems.NotFound), ApiProblems.UsernameUnavailable, ApiProblems.PasswordPolicyViolation]);
    }

    private static async Task<IResult> ListAsync(ShahmDbContext db, CancellationToken ct) =>
        TypedResults.Ok(await MerchantViews.ListAsync(db, db.Set<Merchant>().AsNoTracking(), ct));

    private static async Task<IResult> GetAsync(string merchantId, HttpContext http, ShahmDbContext db, CancellationToken ct)
    {
        if (RequestHelpers.ParseId(merchantId, "merchantId", http, out var id) is { } invalid) return invalid;
        var dto = await MerchantViews.SingleOrDefaultAsync(db, db.Set<Merchant>().AsNoTracking().Where(m => m.Id == id), ct);
        return dto is null ? ApiProblems.Result(ApiProblems.NotFound, http) : TypedResults.Ok(dto);
    }

    private static async Task<IResult> CreateAsync(CreateMerchantRequest? body, HttpContext http, IdempotentCommandRunner runner,
        ShahmDbContext db, IAccountProvisioning identities, AuditWriter audit)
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
        }
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var pickup = body.Pickup!;
        var actor = http.Current();
        var fingerprint = new { username = UsernameRules.Normalize(username), body.Password, storeName, phone, category, pickup.AreaId, pickup.Latitude, pickup.Longitude };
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
                IsActive = true, CreatedAt = now, UpdatedAt = now, UpdatedByUserId = actor.UserId,
            });
            audit.Add(AuditTypes.AccountCreated, AuditTypes.Success, actor: actor.UserId, subject: identity.UserId, session: actor.SessionId,
                resourceType: "merchant", resourceId: merchant.Id.ToString("D"));
            await db.SaveChangesAsync(ct);

            var dto = (await MerchantViews.SingleOrDefaultAsync(db, db.Set<Merchant>().AsNoTracking().Where(m => m.Id == merchant.Id), ct))!;
            return new CommandSuccess(StatusCodes.Status201Created, dto, $"/api/v1/admin/merchants/{merchant.Id:D}");
        });
    }

    private static async Task<IResult> UpdateAsync(string merchantId, MerchantProfileRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, AuditWriter audit, TimeProvider clock)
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
        var actor = http.Current();
        return await runner.RunAsync(http, actor.UserId, "admin.merchant.update", new { id, storeName, phone, category, active }, async ct =>
        {
            var merchant = await db.Set<Merchant>().FromSql($"SELECT * FROM accounts.merchants WHERE id = {id} FOR UPDATE").SingleOrDefaultAsync(ct);
            if (merchant is null) return new ApiFailure(ApiProblems.NotFound);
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
            var dto = (await MerchantViews.SingleOrDefaultAsync(db, db.Set<Merchant>().AsNoTracking().Where(m => m.Id == id), ct))!;
            return new CommandSuccess(StatusCodes.Status200OK, dto);
        });
    }

    private static async Task<IResult> UpdatePickupAsync(string merchantId, MerchantPickupRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, AuditWriter audit, TimeProvider clock)
    {
        if (RequestHelpers.ParseId(merchantId, "merchantId", http, out var id) is { } invalid) return invalid;
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var errors = new Dictionary<string, string[]>();
        if (body.AreaId is null) errors["areaId"] = ["area_required"];
        if (MerchantRules.ValidateCoordinates(body.Latitude, body.Longitude) is { } coordError) errors["coordinates"] = [coordError];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var areaId = body.AreaId!.Value;
        var (lat, lng) = (body.Latitude!.Value, body.Longitude!.Value);
        var actor = http.Current();
        return await runner.RunAsync(http, actor.UserId, "admin.merchant.pickup", new { id, areaId, lat, lng }, async ct =>
        {
            var merchant = await db.Set<Merchant>().FromSql($"SELECT * FROM accounts.merchants WHERE id = {id} FOR UPDATE").SingleOrDefaultAsync(ct);
            if (merchant is null) return new ApiFailure(ApiProblems.NotFound);
            var pickup = await db.Set<MerchantPickupLocation>().SingleAsync(p => p.MerchantId == id, ct);
            if (pickup.AreaId != areaId && await PickupAreaErrorAsync(db, areaId, ct) is { } areaFailure) return areaFailure;

            var point = MerchantRules.ToPoint(lat, lng);
            if (pickup.AreaId != areaId || !pickup.PickupPoint.EqualsExact(point))
            {
                // Later orders keep their own pickup snapshot; changing the point never rewrites history (D-A94).
                audit.Add(AuditTypes.MerchantPickupUpdated, AuditTypes.Success, actor: actor.UserId, subject: merchant.UserId, session: actor.SessionId,
                    resourceType: "merchant", resourceId: id.ToString("D"),
                    changes: new { areaId = new { from = pickup.AreaId, to = areaId }, coordinatesChanged = !pickup.PickupPoint.EqualsExact(point) });
                pickup.AreaId = areaId;
                pickup.PickupPoint = point;
                pickup.UpdatedAt = clock.GetUtcNow();
                pickup.UpdatedByUserId = actor.UserId;
                await db.SaveChangesAsync(ct);
            }
            var dto = (await MerchantViews.SingleOrDefaultAsync(db, db.Set<Merchant>().AsNoTracking().Where(m => m.Id == id), ct))!;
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

/// <summary><c>GET /api/v1/merchant/account</c>: ownership comes only from the session's user id.</summary>
public static class MerchantAccountEndpoint
{
    /// <summary>Maps the route on the Merchant group.</summary>
    public static void Map(RouteGroupBuilder merchant) =>
        merchant.MapGet("/account", GetAsync).WithTags("Merchant").WithName("GetOwnMerchantAccount").Produces<MerchantAccountDto>()
            .WithProblems(ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.ServiceUnavailable);

    private static async Task<IResult> GetAsync(HttpContext http, ShahmDbContext db, CancellationToken ct)
    {
        var userId = http.Current().UserId;
        var admin = await MerchantViews.SingleOrDefaultAsync(db, db.Set<Merchant>().AsNoTracking().Where(m => m.UserId == userId), ct);
        if (admin is null) return ApiProblems.Result(ApiProblems.NotFound, http);
        // The user's own display number (Slice B §3); shown only in the own-account view.
        var userNumber = await db.Users.Where(u => u.Id == userId).Select(u => u.UserNumber).SingleAsync(ct);
        return TypedResults.Ok(new MerchantAccountDto(admin.MerchantId, admin.Username, admin.StoreName, admin.CategoryCode, admin.StorePhoneNumber,
            admin.MerchantActive, admin.Pickup, OrderReferences.FormatUser(userNumber)));
    }
}

/// <summary>
/// Projection shared by the Admin and Merchant reads. The pickup point is read whole and split into
/// latitude/longitude in memory, because PostGIS has no <c>ST_X</c>/<c>ST_Y</c> for geography.
/// </summary>
internal static class MerchantViews
{
    /// <summary>Raw row before the point is split into coordinates.</summary>
    internal sealed record Row(
        Guid MerchantId, Guid UserId, string Username, string StoreName, string? CategoryCode, bool CategorySelectable,
        string StorePhoneNumber, bool MerchantActive, bool LoginActive, Guid? PickupAreaId, Guid? GovernorateId,
        NetTopologySuite.Geometries.Point? Point, bool? PickupActive, DateTimeOffset? PickupUpdatedAt, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt);

    private static IQueryable<Row> Rows(ShahmDbContext db, IQueryable<Merchant> source) =>
        from m in source
        join u in db.Users on m.UserId equals u.Id
        join p in db.Set<MerchantPickupLocation>() on m.Id equals p.MerchantId into pickups
        from p in pickups.DefaultIfEmpty()
        join a in db.Set<Area>() on p.AreaId equals a.Id into areas
        from a in areas.DefaultIfEmpty()
        select new Row(
            m.Id, m.UserId, u.UserName!, m.StoreName, m.CategoryCode,
            db.Set<MerchantCategory>().Any(c => c.Code == m.CategoryCode && c.IsSelectable),
            m.StorePhoneNumber, m.IsActive, u.IsActive,
            p == null ? null : p.AreaId, a == null ? null : a.GovernorateId,
            p == null ? null : p.PickupPoint, p == null ? null : p.IsActive, p == null ? null : p.UpdatedAt,
            m.CreatedAt, m.UpdatedAt);

    private static AdminMerchantDto ToDto(Row r) => new(
        r.MerchantId, r.UserId, r.Username, r.StoreName, r.CategoryCode, r.CategorySelectable, r.StorePhoneNumber, r.MerchantActive, r.LoginActive,
        r.Point is null ? null : new PickupDto(r.PickupAreaId!.Value, r.GovernorateId!.Value, r.Point.Y, r.Point.X, r.PickupActive!.Value, r.PickupUpdatedAt!.Value),
        r.CreatedAt, r.UpdatedAt);

    /// <summary>All Merchants of <paramref name="source"/>, ordered by store name.</summary>
    public static async Task<List<AdminMerchantDto>> ListAsync(ShahmDbContext db, IQueryable<Merchant> source, CancellationToken ct) =>
        [.. (await Rows(db, source).ToListAsync(ct)).OrderBy(r => r.StoreName, StringComparer.Ordinal).Select(ToDto)];

    /// <summary>The single Merchant of <paramref name="source"/>, or null.</summary>
    public static async Task<AdminMerchantDto?> SingleOrDefaultAsync(ShahmDbContext db, IQueryable<Merchant> source, CancellationToken ct) =>
        await Rows(db, source).SingleOrDefaultAsync(ct) is { } row ? ToDto(row) : null;
}
