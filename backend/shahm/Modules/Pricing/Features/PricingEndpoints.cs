using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Catalogue.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Pricing.Domain;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Pricing.Features;

/// <summary>Set one destination's fee for a Merchant. <see cref="IsActive"/> defaults to true.</summary>
public sealed record PriceRequest(long? DeliveryFeeFils, bool? IsActive);

/// <summary>
/// Coverage change. <c>enable</c>/<c>disable</c> act on <see cref="AreaIds"/>; <c>enable_all_active</c>
/// covers every active catalogue destination («تحديد جميع المناطق»); <c>disable_all</c> removes all
/// coverage («إلغاء تحديد الكل»). None of them adds, changes or removes prices (D-A95).
/// </summary>
public sealed record CoverageRequest(string? Action, Guid[]? AreaIds);

/// <summary>One destination in a Merchant's pricing view, with independent area, coverage and price state.</summary>
public sealed record PricingRowDto(
    Guid AreaId, Guid GovernorateId, Guid? ParentAreaId, string Label, bool AreaActive, bool Covered,
    long? DeliveryFeeFils, bool? PriceActive, bool Orderable);

/// <summary>Unified counters (D-A95) over the same rows the list shows.</summary>
public sealed record PricingCounters(int Destinations, int ActiveDestinations, int Covered, int Priced, int Orderable);

/// <summary>A Merchant's pricing and coverage over every catalogue destination.</summary>
public sealed record MerchantPricingView(Guid MerchantId, PricingCounters Counters, IReadOnlyList<PricingRowDto> Rows);

/// <summary>Result of a coverage change.</summary>
public sealed record CoverageReceipt(Guid MerchantId, int Added, int Removed, int CoveredCount);

/// <summary>
/// Price copy modes (2026-12-08; the prototype's «إكمال الناقص» and «استبدال»). Both add the source's
/// prices for destinations the target has no price for. <see cref="Overwrite"/> also replaces target
/// prices that differ from the source; <see cref="FillMissing"/> keeps them. Neither enables coverage
/// nor removes a target-only price (D-A95). An omitted mode is <see cref="Overwrite"/>, the behaviour
/// of every copy before modes existed.
/// </summary>
public static class PricingCopyModes
{
    /// <summary>Replace differing target prices with the source's.</summary>
    public const string Overwrite = "overwrite";
    /// <summary>Add missing prices only; existing target prices are kept.</summary>
    public const string FillMissing = "fill_missing";
}

/// <summary>Price copy preview input: the source Merchant (must differ from the target) and the optional mode.</summary>
public sealed record PricingCopyDraft(Guid? SourceMerchantId, string? Mode = null);

/// <summary>Price copy confirm input: the source, the plan version returned by the preview, and the same mode.</summary>
public sealed record CommitPricingCopyRequest(Guid? SourceMerchantId, string? PlanVersion, string? Mode = null);

/// <summary>
/// One planned copy row: <c>new</c>, <c>update</c>, <c>same</c>, or <c>kept</c> (fill-missing mode:
/// the target's different price stays).
/// </summary>
public sealed record PricingCopyRow(Guid AreaId, string Label, long SourceFeeFils, bool SourceActive, long? TargetFeeFils, bool? TargetActive, string Change);

/// <summary>
/// Preview of a price copy. Coverage is listed for information only and is never changed.
/// <see cref="Mode"/> and <see cref="Kept"/> were added 2026-12-08; the plan version covers the mode.
/// </summary>
public sealed record PricingCopyPlan(Guid SourceMerchantId, Guid TargetMerchantId, int New, int Updated, int Unchanged, IReadOnlyList<PricingCopyRow> Rows, string PlanVersion,
    string Mode, int Kept);

/// <summary>Result of a confirmed copy.</summary>
public sealed record PricingCopyReceipt(Guid SourceMerchantId, Guid TargetMerchantId, int New, int Updated, int Unchanged, string Mode, int Kept);

/// <summary>
/// One confirmed price copy into this Merchant, read from the audit trail (2026-12-08). Only the
/// counts, mode, source and actor are exposed, never raw audit data. <see cref="Mode"/> and
/// <see cref="Kept"/> are null for copies made before modes existed (they behaved as overwrite).
/// <see cref="SourceStoreName"/> is the source branch's current name.
/// </summary>
public sealed record PricingCopyHistoryEntry(
    DateTimeOffset CopiedAt, Guid? SourceMerchantId, string? SourceStoreName, string? ActorUsername, int New, int Updated, int Unchanged, string? Mode, int? Kept);

/// <summary>An orderable destination as the Merchant sees it (no Admin data).</summary>
public sealed record DestinationDto(Guid AreaId, string Label, long DeliveryFeeFils);

/// <summary>
/// The Merchant's orderable destinations. When <see cref="OrderingAvailable"/> is false the
/// <see cref="Blockers"/> say why (computed from state, never stored; D-A87 style).
/// </summary>
public sealed record MerchantDestinations(bool OrderingAvailable, IReadOnlyList<string> Blockers, IReadOnlyList<DestinationDto> Destinations);

/// <summary>
/// A branch's current ordering state. <see cref="Destinations"/> lists every orderable destination even
/// when a blocker makes ordering unavailable; callers decide whether to expose it.
/// </summary>
internal sealed record OrderingState(bool Available, IReadOnlyList<string> Blockers, IReadOnlyList<DestinationDto> Destinations, MerchantPickupLocation? Pickup);

/// <summary>
/// Per-Merchant prices and coverage (D-A95). Area activity, coverage and price are independent;
/// a destination is orderable only with an active area chain, coverage and an active positive price.
/// Prices are full fixed fees in 500-fils steps with no inheritance to subdivisions.
/// </summary>
public static class PricingEndpoints
{
    private static readonly ProblemKind[] ReadProblems =
        [ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.ServiceUnavailable];

    private static readonly ProblemKind[] WriteProblems =
        [ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable];

    /// <summary>Maps the Admin pricing routes.</summary>
    public static void MapAdmin(RouteGroupBuilder admin)
    {
        var pricing = admin.MapGroup("/merchants/{merchantId}").WithTags("Admin pricing");
        pricing.MapGet("/pricing", GetPricingAsync).WithName("GetMerchantPricing").Produces<MerchantPricingView>().WithProblems(ReadProblems);
        pricing.MapPut("/pricing/{areaId}", SetPriceAsync).WithName("SetMerchantPrice").WithBodyLimit()
            .Produces<PricingRowDto>().WithProblems(WriteProblems);
        pricing.MapPut("/coverage", SetCoverageAsync).WithName("SetMerchantCoverage").WithBodyLimit(64 * 1024)
            .Produces<CoverageReceipt>().WithProblems(WriteProblems);
        pricing.MapPost("/pricing/copy/preview", PreviewCopyAsync).WithName("PreviewPricingCopy").WithBodyLimit()
            .Produces<PricingCopyPlan>().WithProblems(ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable);
        pricing.MapPost("/pricing/copy", CommitCopyAsync).WithName("CommitPricingCopy").WithBodyLimit()
            .Produces<PricingCopyReceipt>().WithProblems([.. WriteProblems, ApiProblems.PreviewOutdated]);
        pricing.MapGet("/pricing/copy-history", CopyHistoryAsync).WithName("ListPricingCopyHistory")
            .WithSummary("The latest confirmed price copies into this Merchant (limit, default 20, at most 50)")
            .Produces<PricingCopyHistoryEntry[]>().WithProblems(ReadProblems);
    }

    /// <summary>Largest copy history read.</summary>
    public const int MaxHistory = 50;

    /// <summary>Maps the Merchant destinations read.</summary>
    public static void MapMerchant(RouteGroupBuilder merchant) =>
        merchant.MapGet("/destinations", GetDestinationsAsync).WithTags("Merchant").WithName("GetOwnDestinations").Produces<MerchantDestinations>()
            .WithProblems(ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.ServiceUnavailable);

    // ---- Reads ---------------------------------------------------------------------------------

    private static async Task<IResult> GetPricingAsync(string merchantId, HttpContext http, ShahmDbContext db, CancellationToken ct)
    {
        if (RequestHelpers.ParseId(merchantId, "merchantId", http, out var id) is { } invalid) return invalid;
        if (!await db.Set<Merchant>().AnyAsync(m => m.Id == id, ct)) return ApiProblems.Result(ApiProblems.NotFound, http);
        var rows = await RowsAsync(db, id, ct);
        var counters = new PricingCounters(rows.Count, rows.Count(r => r.AreaActive), rows.Count(r => r.Covered),
            rows.Count(r => r.PriceActive == true), rows.Count(r => r.Orderable));
        return TypedResults.Ok(new MerchantPricingView(id, counters, rows));
    }

    /// <summary>Every catalogue destination with this Merchant's coverage and price, ordered by label.</summary>
    private static async Task<List<PricingRowDto>> RowsAsync(ShahmDbContext db, Guid merchantId, CancellationToken ct)
    {
        var areas = await Destinations(db).ToListAsync(ct);
        var covered = (await db.Set<MerchantAreaCoverage>().Where(c => c.MerchantId == merchantId).Select(c => c.AreaId).ToListAsync(ct)).ToHashSet();
        var prices = await db.Set<MerchantAreaPrice>().AsNoTracking().Where(p => p.MerchantId == merchantId).ToDictionaryAsync(p => p.AreaId, ct);
        return [.. areas.Select(a =>
        {
            prices.TryGetValue(a.AreaId, out var price);
            var isCovered = covered.Contains(a.AreaId);
            var orderable = a.ChainActive && isCovered && price is { IsActive: true, DeliveryFeeFils: > 0 };
            return new PricingRowDto(a.AreaId, a.GovernorateId, a.ParentAreaId, a.Label, a.ChainActive, isCovered, price?.DeliveryFeeFils, price?.IsActive, orderable);
        }).OrderBy(r => r.Label, StringComparer.Ordinal)];
    }

    /// <summary>
    /// A destination with its display label and whether the area, its parent and its governorate are
    /// all active. A property-initialized class (not a positional record) so EF can filter on it.
    /// </summary>
    private sealed class DestinationRow
    {
        /// <summary>Destination id.</summary>
        public Guid AreaId { get; init; }
        /// <summary>Governorate of the destination.</summary>
        public Guid GovernorateId { get; init; }
        /// <summary>Parent area for a subdivision; null for a top-level area.</summary>
        public Guid? ParentAreaId { get; init; }
        /// <summary>Display label, for example «خلدا › الحي الشرقي».</summary>
        public string Label { get; init; } = "";
        /// <summary>True when the area, its parent (if any) and its governorate are all active.</summary>
        public bool ChainActive { get; init; }
    }

    private static IQueryable<DestinationRow> Destinations(ShahmDbContext db) =>
        from a in db.Set<Area>().AsNoTracking()
        join g in db.Set<Governorate>() on a.GovernorateId equals g.Id
        join p in db.Set<Area>() on a.ParentAreaId equals p.Id into parents
        from p in parents.DefaultIfEmpty()
        select new DestinationRow
        {
            AreaId = a.Id,
            GovernorateId = a.GovernorateId,
            ParentAreaId = a.ParentAreaId,
            // «خلدا › الحي الشرقي»: the label Merchant, Captain and Admin all see (web areaLabel).
            Label = p == null ? a.NameAr : p.NameAr + " › " + a.NameAr,
            ChainActive = a.IsActive && g.IsActive && (p == null || p.IsActive),
        };

    private static async Task<IResult> GetDestinationsAsync(HttpContext http, ShahmDbContext db, CancellationToken ct)
    {
        var userId = http.Current().UserId;
        var merchant = await db.Set<Merchant>().AsNoTracking().SingleOrDefaultAsync(m => m.UserId == userId, ct);
        if (merchant is null) return ApiProblems.Result(ApiProblems.NotFound, http);
        var state = await EvaluateOrderingAsync(db, merchant, ct);
        return TypedResults.Ok(new MerchantDestinations(state.Available, state.Blockers, state.Available ? state.Destinations : []));
    }

    /// <summary>
    /// The single eligibility rule for a Merchant branch, shared by the destinations read and order
    /// creation (quotes and submissions): commercial activity, an active pickup point, and destinations
    /// with an active area chain, coverage and an active positive price. Blockers are computed, never stored.
    /// </summary>
    internal static async Task<OrderingState> EvaluateOrderingAsync(ShahmDbContext db, Merchant merchant, CancellationToken ct)
    {
        var blockers = new List<string>();
        if (!merchant.IsActive) blockers.Add("merchant_inactive");
        var pickup = await db.Set<MerchantPickupLocation>().AsNoTracking().SingleOrDefaultAsync(p => p.MerchantId == merchant.Id, ct);
        if (pickup is null) blockers.Add("pickup_missing");
        else if (!pickup.IsActive) blockers.Add("pickup_inactive");

        var rows = await RowsAsync(db, merchant.Id, ct);
        var destinations = rows.Where(r => r.Orderable).Select(r => new DestinationDto(r.AreaId, r.Label, r.DeliveryFeeFils!.Value)).ToList();
        if (destinations.Count == 0) blockers.Add("no_orderable_destination");
        return new OrderingState(blockers.Count == 0, blockers, destinations, pickup);
    }

    // ---- Price and coverage commands ------------------------------------------------------------

    private static async Task<IResult> SetPriceAsync(string merchantId, string areaId, PriceRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, AuditWriter audit, TimeProvider clock)
    {
        if (RequestHelpers.ParseId(merchantId, "merchantId", http, out var mid) is { } invalidMerchant) return invalidMerchant;
        if (RequestHelpers.ParseId(areaId, "areaId", http, out var aid) is { } invalidArea) return invalidArea;
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        if (FeeRules.Validate(body.DeliveryFeeFils) is { } feeError)
            return ApiProblems.Result(ApiProblems.ValidationFailed, http, new Dictionary<string, string[]> { ["deliveryFeeFils"] = [feeError] });

        var fee = body.DeliveryFeeFils!.Value;
        var active = body.IsActive ?? true;
        var actor = http.Current();
        return await runner.RunAsync(http, actor.UserId, "admin.pricing.set_price", new { mid, aid, fee, active }, async ct =>
        {
            if (await LockMerchantAsync(db, mid, ct) is null) return new ApiFailure(ApiProblems.NotFound);
            if (!await db.Set<Area>().AnyAsync(a => a.Id == aid, ct)) return new ApiFailure(ApiProblems.NotFound);
            var price = await db.Set<MerchantAreaPrice>().SingleOrDefaultAsync(p => p.MerchantId == mid && p.AreaId == aid, ct);
            var now = clock.GetUtcNow();
            if (price is null || price.DeliveryFeeFils != fee || price.IsActive != active)
            {
                audit.Add(AuditTypes.PriceSet, AuditTypes.Success, actor: actor.UserId, session: actor.SessionId, resourceType: "merchant", resourceId: mid.ToString("D"),
                    changes: new { areaId = aid, deliveryFeeFils = new { from = price?.DeliveryFeeFils, to = fee }, isActive = new { from = price?.IsActive, to = active } });
                if (price is null)
                {
                    price = new MerchantAreaPrice { MerchantId = mid, AreaId = aid };
                    db.Add(price);
                }
                price.DeliveryFeeFils = fee;
                price.IsActive = active;
                price.UpdatedAt = now;
                price.UpdatedByUserId = actor.UserId;
                await db.SaveChangesAsync(ct);
            }
            var row = (await RowsAsync(db, mid, ct)).Single(r => r.AreaId == aid);
            return new CommandSuccess(StatusCodes.Status200OK, row);
        });
    }

    private static async Task<IResult> SetCoverageAsync(string merchantId, CoverageRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, AuditWriter audit, TimeProvider clock)
    {
        if (RequestHelpers.ParseId(merchantId, "merchantId", http, out var mid) is { } invalid) return invalid;
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var action = body.Action?.Trim();
        var ids = (body.AreaIds ?? []).Distinct().ToArray();
        var errors = new Dictionary<string, string[]>();
        switch (action)
        {
            case "enable" or "disable" when ids.Length == 0: errors["areaIds"] = ["area_ids_required"]; break;
            case "enable" or "disable": break;
            case "enable_all_active" or "disable_all" when ids.Length > 0: errors["areaIds"] = ["area_ids_not_allowed"]; break;
            case "enable_all_active" or "disable_all": break;
            default: errors["action"] = ["action_invalid"]; break;
        }
        if (ids.Length > 2000) errors["areaIds"] = ["area_ids_too_many"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var actor = http.Current();
        return await runner.RunAsync(http, actor.UserId, "admin.pricing.coverage", new { mid, action, ids }, async ct =>
        {
            if (await LockMerchantAsync(db, mid, ct) is null) return new ApiFailure(ApiProblems.NotFound);
            var current = (await db.Set<MerchantAreaCoverage>().Where(c => c.MerchantId == mid).Select(c => c.AreaId).ToListAsync(ct)).ToHashSet();
            Guid[] toAdd = [], toRemove = [];
            switch (action)
            {
                case "enable":
                    var existing = (await db.Set<Area>().Where(a => ids.Contains(a.Id)).Select(a => a.Id).ToListAsync(ct)).ToHashSet();
                    if (existing.Count != ids.Length) return ApiFailure.Field(ApiProblems.ValidationFailed, "areaIds", "area_not_found");
                    toAdd = [.. ids.Where(i => !current.Contains(i))];
                    break;
                case "disable":
                    toRemove = [.. ids.Where(current.Contains)];
                    break;
                case "enable_all_active":
                    // Every active catalogue destination, never a client-side search result (D-A95).
                    var active = await Destinations(db).Where(d => d.ChainActive).Select(d => d.AreaId).ToListAsync(ct);
                    toAdd = [.. active.Where(i => !current.Contains(i))];
                    break;
                case "disable_all":
                    toRemove = [.. current];
                    break;
            }
            var now = clock.GetUtcNow();
            foreach (var areaId in toAdd)
                db.Add(new MerchantAreaCoverage { MerchantId = mid, AreaId = areaId, EnabledAt = now, EnabledByUserId = actor.UserId });
            if (toRemove.Length > 0)
                await db.Set<MerchantAreaCoverage>().Where(c => c.MerchantId == mid && toRemove.Contains(c.AreaId)).ExecuteDeleteAsync(ct);
            if (toAdd.Length + toRemove.Length > 0)
                audit.Add(AuditTypes.CoverageChanged, AuditTypes.Success, actor: actor.UserId, session: actor.SessionId, resourceType: "merchant",
                    resourceId: mid.ToString("D"), changes: new { action, added = toAdd, removed = toRemove });
            await db.SaveChangesAsync(ct);
            var count = current.Count + toAdd.Length - toRemove.Length;
            return new CommandSuccess(StatusCodes.Status200OK, new CoverageReceipt(mid, toAdd.Length, toRemove.Length, count));
        });
    }

    // ---- Price copy ------------------------------------------------------------------------------

    private static async Task<IResult> PreviewCopyAsync(string merchantId, PricingCopyDraft? body, HttpContext http, ShahmDbContext db, CancellationToken ct)
    {
        if (RequestHelpers.ParseId(merchantId, "merchantId", http, out var target) is { } invalid) return invalid;
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var errors = CopySourceError(body.SourceMerchantId, target) ?? [];
        var mode = CopyMode(body.Mode, errors);
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);
        var source = body.SourceMerchantId!.Value;
        if (await db.Set<Merchant>().CountAsync(m => m.Id == source || m.Id == target, ct) != 2) return ApiProblems.Result(ApiProblems.NotFound, http);
        return TypedResults.Ok(await CopyPlanAsync(db, source, target, mode, ct));
    }

    private static async Task<IResult> CommitCopyAsync(string merchantId, CommitPricingCopyRequest? body, HttpContext http,
        IdempotentCommandRunner runner, ShahmDbContext db, AuditWriter audit, TimeProvider clock)
    {
        if (RequestHelpers.ParseId(merchantId, "merchantId", http, out var target) is { } invalid) return invalid;
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var errors = CopySourceError(body.SourceMerchantId, target) ?? [];
        if (string.IsNullOrWhiteSpace(body.PlanVersion)) errors["planVersion"] = ["plan_version_required"];
        var mode = CopyMode(body.Mode, errors);
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var source = body.SourceMerchantId!.Value;
        var actor = http.Current();
        // The mode is fingerprinted only when sent, so a pre-mode caller keeps its exact fingerprint.
        object fingerprint = body.Mode is null ? new { source, target, body.PlanVersion } : new { source, target, body.PlanVersion, mode };
        return await runner.RunAsync(http, actor.UserId, "admin.pricing.copy", fingerprint, async ct =>
        {
            // Lock both Merchants in a fixed order so concurrent copies cannot deadlock.
            foreach (var id in new[] { source, target }.Order())
                if (await LockMerchantAsync(db, id, ct) is null) return new ApiFailure(ApiProblems.NotFound);
            var plan = await CopyPlanAsync(db, source, target, mode, ct);
            if (!string.Equals(plan.PlanVersion, body.PlanVersion, StringComparison.Ordinal)) return new ApiFailure(ApiProblems.PreviewOutdated);

            var now = clock.GetUtcNow();
            var targetPrices = await db.Set<MerchantAreaPrice>().Where(p => p.MerchantId == target).ToDictionaryAsync(p => p.AreaId, ct);
            foreach (var row in plan.Rows.Where(r => r.Change is "new" or "update"))
            {
                // An independent snapshot: the target row is its own record, later source edits do not follow it.
                if (!targetPrices.TryGetValue(row.AreaId, out var price))
                {
                    price = new MerchantAreaPrice { MerchantId = target, AreaId = row.AreaId };
                    db.Add(price);
                }
                price.DeliveryFeeFils = row.SourceFeeFils;
                price.IsActive = row.SourceActive;
                price.UpdatedAt = now;
                price.UpdatedByUserId = actor.UserId;
            }
            audit.Add(AuditTypes.PricesCopied, AuditTypes.Success, actor: actor.UserId, session: actor.SessionId, resourceType: "merchant",
                resourceId: target.ToString("D"), changes: new { sourceMerchantId = source, plan.New, plan.Updated, plan.Unchanged, plan.Mode, plan.Kept });
            await db.SaveChangesAsync(ct);
            return new CommandSuccess(StatusCodes.Status200OK, new PricingCopyReceipt(source, target, plan.New, plan.Updated, plan.Unchanged, plan.Mode, plan.Kept));
        });
    }

    private static Dictionary<string, string[]>? CopySourceError(Guid? source, Guid target) =>
        source is null ? new() { ["sourceMerchantId"] = ["source_required"] }
        : source == target ? new() { ["sourceMerchantId"] = ["source_same_as_target"] }
        : null;

    /// <summary>Reads the copy mode; null means <see cref="PricingCopyModes.Overwrite"/> (the original behaviour).</summary>
    private static string CopyMode(string? raw, Dictionary<string, string[]> errors)
    {
        var mode = RequestHelpers.Clean(raw);
        if (mode is null) return PricingCopyModes.Overwrite;
        if (mode is PricingCopyModes.Overwrite or PricingCopyModes.FillMissing) return mode;
        errors["mode"] = ["mode_invalid"];
        return PricingCopyModes.Overwrite;
    }

    /// <summary>
    /// Plans copying the source's price rows onto the target under <paramref name="mode"/>. Target rows
    /// without a source row stay as they are, and coverage is never touched (D-A95). The plan version
    /// covers both price tables and the mode, so a preview made for one mode cannot confirm another.
    /// </summary>
    private static async Task<PricingCopyPlan> CopyPlanAsync(ShahmDbContext db, Guid source, Guid target, string mode, CancellationToken ct)
    {
        var labels = await Destinations(db).ToDictionaryAsync(d => d.AreaId, d => d.Label, ct);
        var prices = await db.Set<MerchantAreaPrice>().AsNoTracking().Where(p => p.MerchantId == source || p.MerchantId == target).ToListAsync(ct);
        var targetByArea = prices.Where(p => p.MerchantId == target).ToDictionary(p => p.AreaId);
        var rows = prices.Where(p => p.MerchantId == source).Select(s =>
        {
            targetByArea.TryGetValue(s.AreaId, out var t);
            var change = t is null ? "new"
                : t.DeliveryFeeFils == s.DeliveryFeeFils && t.IsActive == s.IsActive ? "same"
                : mode == PricingCopyModes.FillMissing ? "kept" : "update";
            return new PricingCopyRow(s.AreaId, labels.GetValueOrDefault(s.AreaId, ""), s.DeliveryFeeFils, s.IsActive, t?.DeliveryFeeFils, t?.IsActive, change);
        }).OrderBy(r => r.Label, StringComparer.Ordinal).ToList();
        var lines = prices.Select(p => $"{p.MerchantId:N}|{p.AreaId:N}|{p.DeliveryFeeFils}|{p.IsActive}");
        // The original version string is kept for overwrite, so a pre-mode preview still confirms.
        var version = PlanVersion.Compute(mode == PricingCopyModes.Overwrite ? lines : lines.Append("mode|" + mode));
        return new PricingCopyPlan(source, target, rows.Count(r => r.Change == "new"), rows.Count(r => r.Change == "update"),
            rows.Count(r => r.Change == "same"), rows, version, mode, rows.Count(r => r.Change == "kept"));
    }

    private static async Task<IResult> CopyHistoryAsync(string merchantId, HttpContext http, ShahmDbContext db, CancellationToken ct, string? limit = null)
    {
        if (RequestHelpers.ParseId(merchantId, "merchantId", http, out var id) is { } invalid) return invalid;
        var take = 20;
        if (!string.IsNullOrWhiteSpace(limit) && (!int.TryParse(limit, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out take) || take < 1 || take > MaxHistory))
            return ApiProblems.Result(ApiProblems.ValidationFailed, http, new Dictionary<string, string[]> { ["limit"] = ["limit_invalid"] });
        if (!await db.Set<Merchant>().AnyAsync(m => m.Id == id, ct)) return ApiProblems.Result(ApiProblems.NotFound, http);

        var resourceId = id.ToString("D");
        var events = await (from e in db.Set<AuditEvent>().AsNoTracking()
                            where e.EventType == AuditTypes.PricesCopied && e.Outcome == AuditTypes.Success
                                && e.ResourceType == "merchant" && e.ResourceId == resourceId
                            orderby e.OccurredAt descending, e.Id
                            select new { e.OccurredAt, e.ActorUserId, e.Changes }).Take(take).ToListAsync(ct);

        var parsed = events.Select(e => (e.OccurredAt, e.ActorUserId, Copy: CopyChanges.Read(e.Changes))).ToList();
        var sourceIds = parsed.Select(p => p.Copy.SourceMerchantId).OfType<Guid>().Distinct().ToArray();
        var actorIds = parsed.Select(p => p.ActorUserId).OfType<Guid>().Distinct().ToArray();
        var names = await db.Set<Merchant>().AsNoTracking().Where(m => sourceIds.Contains(m.Id)).ToDictionaryAsync(m => m.Id, m => m.StoreName, ct);
        var actors = await db.Users.AsNoTracking().Where(u => actorIds.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.UserName, ct);
        return TypedResults.Ok(parsed.Select(p => new PricingCopyHistoryEntry(
            p.OccurredAt, p.Copy.SourceMerchantId,
            p.Copy.SourceMerchantId is { } sid ? names.GetValueOrDefault(sid) : null,
            p.ActorUserId is { } aid ? actors.GetValueOrDefault(aid) : null,
            p.Copy.New, p.Copy.Updated, p.Copy.Unchanged, p.Copy.Mode, p.Copy.Kept)).ToArray());
    }

    /// <summary>
    /// Reads the allowed fields of a <c>pricing.prices_copied</c> audit row. Older rows were written
    /// with PascalCase count names and no mode; property names are matched case-insensitively.
    /// </summary>
    private sealed record CopyChanges(Guid? SourceMerchantId, int New, int Updated, int Unchanged, string? Mode, int? Kept)
    {
        private static readonly JsonSerializerOptions Options = new() { PropertyNameCaseInsensitive = true };

        public static CopyChanges Read(string? json)
        {
            if (string.IsNullOrEmpty(json)) return new(null, 0, 0, 0, null, null);
            try { return JsonSerializer.Deserialize<CopyChanges>(json, Options) ?? new(null, 0, 0, 0, null, null); }
            catch (JsonException) { return new(null, 0, 0, 0, null, null); }
        }
    }

    /// <summary>Row-locks the Merchant for the rest of the transaction; null when it does not exist.</summary>
    private static async Task<Guid?> LockMerchantAsync(ShahmDbContext db, Guid merchantId, CancellationToken ct)
    {
        var ids = await db.Database.SqlQuery<Guid>($"SELECT id AS \"Value\" FROM accounts.merchants WHERE id = {merchantId} FOR UPDATE").ToListAsync(ct);
        return ids.Count == 0 ? null : ids[0];
    }
}
