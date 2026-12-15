using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Catalogue.Domain;
using Shahm.Modules.Catalogue.Infrastructure;
using Shahm.Modules.Identity.Security;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Catalogue.Features;

/// <summary>One subdivision row of a bundle («اسم التفرع»).</summary>
public sealed record AreaBundleSubdivisionDraft(string? NameAr);

/// <summary>One area card of a bundle: name, optional aliases and notes, nested subdivisions.</summary>
public sealed record AreaBundleAreaDraft(string? NameAr, string?[]? Aliases, string? AdminNotes, AreaBundleSubdivisionDraft?[]? Subdivisions);

/// <summary>«إضافة حزمة مناطق» draft (D-A100): one governorate and its area cards.</summary>
public sealed record AreaBundleDraft(Guid? GovernorateId, AreaBundleAreaDraft?[]? Areas);

/// <summary>Confirm body: the same draft plus the version returned by the preview.</summary>
public sealed record CommitAreaBundleRequest(Guid? GovernorateId, AreaBundleAreaDraft?[]? Areas, string? CatalogueVersion);

/// <summary>
/// A planned subdivision: <c>new</c>, <c>existing</c> (reused unchanged) or <c>error</c>. For display only (2026-12-14):
/// <see cref="ExistingIsActive"/> is the reused record's status (null unless <c>existing</c>); <see cref="MatchedAreaName"/>
/// names the record whose alias the entry matched (<c>alias_only_match</c>), otherwise null.
/// </summary>
public sealed record AreaBundleSubdivisionPlan(string NameAr, string Status, Guid? ExistingAreaId, IReadOnlyList<string> Errors,
    bool? ExistingIsActive = null, string? MatchedAreaName = null);

/// <summary>
/// A planned area. <see cref="DetailsIgnored"/> is true when aliases/notes were given for an existing record (it stays
/// unchanged). <see cref="ExistingIsActive"/> and <see cref="MatchedAreaName"/> as for a subdivision (display only).
/// </summary>
public sealed record AreaBundleAreaPlan(string NameAr, string Status, Guid? ExistingAreaId, bool DetailsIgnored, IReadOnlyList<string> Errors,
    IReadOnlyList<AreaBundleSubdivisionPlan> Subdivisions, bool? ExistingIsActive = null, string? MatchedAreaName = null);

/// <summary>Separate counts for the review step.</summary>
public sealed record AreaBundleCounts(int NewAreas, int NewSubdivisions, int ReusedAreas, int ReusedSubdivisions, int Errors);

/// <summary>
/// «مراجعة حزمة المناطق»: the tree with per-entry status and errors, plus the version the confirm
/// call must send back. Errors are keyed by draft path (for example <c>areas[0].subdivisions[1].nameAr</c>).
/// </summary>
/// <see cref="AliasOwners"/> (display only, 2026-12-14): for each <c>alias_conflict</c> path, the name of the record or draft
/// entry that already uses that alias, so the review can name it without reading the catalogue.
public sealed record AreaBundlePlan(
    Guid GovernorateId, string GovernorateName, bool IsValid, AreaBundleCounts Counts, IReadOnlyList<AreaBundleAreaPlan> Areas,
    IReadOnlyDictionary<string, string[]> Errors, string CatalogueVersion, IReadOnlyDictionary<string, string> AliasOwners);

/// <summary>Receipt after the bundle was written all-or-nothing.</summary>
public sealed record AreaBundleReceipt(Guid GovernorateId, AreaBundleCounts Counts, IReadOnlyList<Guid> CreatedAreaIds);

/// <summary>
/// Area bundles (D-A100). Preview validates and writes nothing. Confirm re-validates under the
/// governorate lock, refuses a changed catalogue with <c>409 preview_outdated</c>, and creates every
/// new row in one transaction. Matching is scoped to siblings; alias-only, ambiguous, repeated and
/// blank entries are errors and are never merged. Existing records are reused unchanged. Areas add
/// no coverage or prices (D-A95).
/// </summary>
public static class AreaBundleEndpoints
{
    /// <summary>Bundles are larger than a single command; 128 KiB fits hundreds of rows.</summary>
    private const long BundleBodyLimit = 128 * 1024;
    private const int MaxEntries = 500;

    /// <summary>Maps the routes on the Admin group.</summary>
    public static void Map(RouteGroupBuilder admin)
    {
        var bundles = admin.MapGroup("/areas/bundles").WithTags("Admin catalogue");
        bundles.MapPost("/preview", PreviewAsync).WithName("PreviewAreaBundle").WithBodyLimit(BundleBodyLimit)
            .Produces<AreaBundlePlan>()
            .WithProblems(ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable);
        bundles.MapPost("", CommitAsync).WithName("CommitAreaBundle").WithBodyLimit(BundleBodyLimit)
            .Produces<AreaBundleReceipt>(StatusCodes.Status201Created)
            .WithProblems(ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.IdempotencyConflict, ApiProblems.PreviewOutdated, ApiProblems.AreaNameConflict, ApiProblems.ConcurrentUpdate, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.ServiceUnavailable);
    }

    private static async Task<IResult> PreviewAsync(AreaBundleDraft? body, HttpContext http, ShahmDbContext db, AreaNames names, CancellationToken ct)
    {
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        if (ShapeErrors(body.GovernorateId, body.Areas) is { } shape) return ApiProblems.Result(ApiProblems.ValidationFailed, http, shape);
        var plan = await PlanAsync(db, names, body.GovernorateId!.Value, body.Areas!, ct);
        return plan is null
            ? ApiProblems.Result(ApiProblems.ValidationFailed, http, new Dictionary<string, string[]> { ["governorateId"] = ["governorate_not_found"] })
            : TypedResults.Ok(plan);
    }

    private static async Task<IResult> CommitAsync(CommitAreaBundleRequest? body, HttpContext http, IdempotentCommandRunner runner,
        ShahmDbContext db, AreaNames names, AuditWriter audit, TimeProvider clock)
    {
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        var shape = ShapeErrors(body.GovernorateId, body.Areas) ?? [];
        if (string.IsNullOrWhiteSpace(body.CatalogueVersion)) shape["catalogueVersion"] = ["catalogue_version_required"];
        if (shape.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, shape);

        var governorateId = body.GovernorateId!.Value;
        var actor = http.Current();
        var fingerprint = new { governorateId, areas = body.Areas, version = body.CatalogueVersion };
        return await runner.RunAsync(http, actor.UserId, "admin.area_bundle.create", fingerprint, async ct =>
        {
            await names.LockGovernorateAsync(governorateId, ct);
            var plan = await PlanAsync(db, names, governorateId, body.Areas!, ct);
            if (plan is null) return ApiFailure.Field(ApiProblems.ValidationFailed, "governorateId", "governorate_not_found");
            // A changed catalogue shows the refreshed summary instead of writing (D-A100).
            if (!string.Equals(plan.CatalogueVersion, body.CatalogueVersion, StringComparison.Ordinal)) return new ApiFailure(ApiProblems.PreviewOutdated);
            if (!plan.IsValid) return new ApiFailure(ApiProblems.ValidationFailed, plan.Errors);

            var now = clock.GetUtcNow();
            var created = new List<Guid>();
            for (var i = 0; i < plan.Areas.Count; i++)
            {
                var areaPlan = plan.Areas[i];
                var draft = body.Areas![i]!;
                Guid areaId;
                if (areaPlan.Status == "new")
                {
                    var (aliases, _) = AreaInput.CleanAliases(draft.Aliases);
                    var area = new Area
                    {
                        Id = Guid.NewGuid(), GovernorateId = governorateId, NameAr = areaPlan.NameAr, Aliases = aliases,
                        AdminNotes = RequestHelpers.Clean(draft.AdminNotes), IsActive = true, CreatedAt = now, UpdatedAt = now,
                    };
                    db.Add(area);
                    created.Add(area.Id);
                    areaId = area.Id;
                }
                else areaId = areaPlan.ExistingAreaId!.Value;

                foreach (var sub in areaPlan.Subdivisions.Where(s => s.Status == "new"))
                {
                    var child = new Area
                    {
                        Id = Guid.NewGuid(), GovernorateId = governorateId, ParentAreaId = areaId, NameAr = sub.NameAr,
                        IsActive = true, CreatedAt = now, UpdatedAt = now,
                    };
                    db.Add(child);
                    created.Add(child.Id);
                }
            }
            audit.Add(AuditTypes.AreaBundleCreated, AuditTypes.Success, actor: actor.UserId, session: actor.SessionId,
                resourceType: "governorate", resourceId: governorateId.ToString("D"),
                changes: new { plan.Counts.NewAreas, plan.Counts.NewSubdivisions, plan.Counts.ReusedAreas, plan.Counts.ReusedSubdivisions, createdAreaIds = created });
            await db.SaveChangesAsync(ct);
            return new CommandSuccess(StatusCodes.Status201Created, new AreaBundleReceipt(governorateId, plan.Counts, created),
                $"/api/v1/admin/areas?governorateId={governorateId:D}");
        });
    }

    /// <summary>Request-shape errors that make a plan meaningless.</summary>
    private static Dictionary<string, string[]>? ShapeErrors(Guid? governorateId, AreaBundleAreaDraft?[]? areas)
    {
        var errors = new Dictionary<string, string[]>();
        if (governorateId is null) errors["governorateId"] = ["governorate_required"];
        if (areas is null || areas.Length == 0) errors["areas"] = ["areas_required"];
        else if (areas.Length + areas.Sum(a => a?.Subdivisions?.Length ?? 0) > MaxEntries) errors["areas"] = ["bundle_too_large"];
        return errors.Count > 0 ? errors : null;
    }

    /// <summary>Builds the plan against the current catalogue; null when the governorate does not exist.</summary>
    private static async Task<AreaBundlePlan?> PlanAsync(ShahmDbContext db, AreaNames names, Guid governorateId, AreaBundleAreaDraft?[] drafts, CancellationToken ct)
    {
        var governorate = await db.Set<Governorate>().AsNoTracking().Where(g => g.Id == governorateId).Select(g => g.NameAr).SingleOrDefaultAsync(ct);
        if (governorate is null) return null;
        var keys = await names.KeysAsync(governorateId, ct);

        // Normalize every name and alias of the draft in one round trip.
        var inputs = new List<string>();
        foreach (var a in drafts)
        {
            inputs.Add(a?.NameAr ?? "");
            inputs.AddRange(AreaInput.CleanAliases(a?.Aliases).Aliases);
            foreach (var sub in a?.Subdivisions ?? []) inputs.Add(sub?.NameAr ?? "");
        }
        var normalized = await names.NormalizeAsync(inputs, ct);

        // Slice the keys back per entry so every check can see the whole draft.
        var slices = new List<(string NameKey, string[] AliasKeys, string[] SubKeys)>(drafts.Length);
        var cursor = 0;
        foreach (var a in drafts)
        {
            var nameKey = normalized[cursor++];
            var aliasCount = AreaInput.CleanAliases(a?.Aliases).Aliases.Length;
            var aliasKeysOf = normalized[cursor..(cursor + aliasCount)];
            cursor += aliasCount;
            var subCount = a?.Subdivisions?.Length ?? 0;
            var subKeysOf = normalized[cursor..(cursor + subCount)];
            cursor += subCount;
            slices.Add((nameKey, aliasKeysOf, subKeysOf));
        }

        var errors = new Dictionary<string, string[]>();
        var aliasOwners = new Dictionary<string, string>();
        void Error(string path, string code) => errors[path] = errors.TryGetValue(path, out var list) ? [.. list, code] : [code];

        var topLevel = keys.Where(k => k.ParentAreaId is null).ToList();
        var bundleTopKeys = new Dictionary<string, int>(StringComparer.Ordinal);
        var areas = new List<AreaBundleAreaPlan>();
        int newAreas = 0, newSubs = 0, reusedAreas = 0, reusedSubs = 0;

        for (var i = 0; i < drafts.Length; i++)
        {
            var draft = drafts[i];
            var path = $"areas[{i}]";
            var name = draft?.NameAr?.Trim() ?? "";
            var (nameKey, aliasKeys, subKeysOfDraft) = slices[i];
            var (aliases, aliasError) = AreaInput.CleanAliases(draft?.Aliases);
            var areaErrors = new List<string>();

            if (draft is null) areaErrors.Add("entry_required");
            else if (AreaInput.ValidateName(draft.NameAr) is { } nameError) areaErrors.Add(nameError);
            if (aliasError is not null) Error(path + ".aliases", aliasError);
            if (draft?.AdminNotes?.Trim().Length > CatalogueLimits.NotesMaxLength) Error(path + ".adminNotes", "notes_too_long");

            var status = "new";
            Guid? existingId = null;
            bool? existingActive = null;
            string? matchedName = null;
            if (areaErrors.Count == 0)
            {
                if (!bundleTopKeys.TryAdd(nameKey, i)) areaErrors.Add("repeated_in_bundle");
                else
                {
                    var byName = topLevel.Where(k => k.NameKey == nameKey).ToList();
                    var byAlias = topLevel.Where(k => k.AliasKeys.Contains(nameKey) && k.NameKey != nameKey).ToList();
                    if (byName.Count + byAlias.Count > 1) areaErrors.Add("ambiguous_match");
                    else if (byAlias.Count == 1) { areaErrors.Add("alias_only_match"); matchedName = byAlias[0].NameAr; }
                    else if (byName.Count == 1) { status = "existing"; existingId = byName[0].Id; existingActive = byName[0].IsActive; }
                }
            }
            if (status == "new" && areaErrors.Count == 0)
            {
                var seen = new HashSet<string>(StringComparer.Ordinal) { nameKey };
                for (var j = 0; j < aliasKeys.Length; j++)
                {
                    var key = aliasKeys[j];
                    if (!seen.Add(key)) Error($"{path}.aliases[{j}]", "alias_repeated");
                    else if (topLevel.Any(k => k.NameKey == key || k.AliasKeys.Contains(key))
                        || slices.Where((_, other) => other != i).Any(o => o.NameKey == key || o.AliasKeys.Contains(key)))
                    {
                        Error($"{path}.aliases[{j}]", "alias_conflict");
                        // Who already uses it: an existing area first, otherwise another entry of this bundle.
                        var owner = topLevel.FirstOrDefault(k => k.NameKey == key || k.AliasKeys.Contains(key))?.NameAr
                            ?? drafts.Select((d, other) => (d, other)).Where(x => x.other != i && (slices[x.other].NameKey == key || slices[x.other].AliasKeys.Contains(key)))
                                .Select(x => x.d?.NameAr?.Trim()).FirstOrDefault();
                        if (owner is not null) aliasOwners[$"{path}.aliases[{j}]"] = owner;
                    }
                }
            }
            if (areaErrors.Count > 0) { status = "error"; errors[path + ".nameAr"] = [.. areaErrors]; }

            // Subdivisions are matched only against the existing children of a reused area.
            var existingChildren = existingId is { } parent ? keys.Where(k => k.ParentAreaId == parent).ToList() : [];
            var subKeys = new HashSet<string>(StringComparer.Ordinal);
            var subs = new List<AreaBundleSubdivisionPlan>();
            var subDrafts = draft?.Subdivisions ?? [];
            for (var j = 0; j < subDrafts.Length; j++)
            {
                var sub = subDrafts[j];
                var subPath = $"{path}.subdivisions[{j}].nameAr";
                var subName = sub?.NameAr?.Trim() ?? "";
                var subKey = subKeysOfDraft[j];
                var subErrors = new List<string>();
                var subStatus = "new";
                Guid? subExisting = null;
                bool? subActive = null;
                string? subMatched = null;
                if (sub is null) subErrors.Add("entry_required");
                else if (AreaInput.ValidateName(sub.NameAr) is { } subNameError) subErrors.Add(subNameError);
                else if (!subKeys.Add(subKey)) subErrors.Add("repeated_in_bundle");
                else
                {
                    var byName = existingChildren.Where(k => k.NameKey == subKey).ToList();
                    var byAlias = existingChildren.Where(k => k.AliasKeys.Contains(subKey) && k.NameKey != subKey).ToList();
                    if (byName.Count + byAlias.Count > 1) subErrors.Add("ambiguous_match");
                    else if (byAlias.Count == 1) { subErrors.Add("alias_only_match"); subMatched = byAlias[0].NameAr; }
                    else if (byName.Count == 1) { subStatus = "existing"; subExisting = byName[0].Id; subActive = byName[0].IsActive; }
                }
                if (subErrors.Count > 0) { subStatus = "error"; errors[subPath] = [.. subErrors]; }
                else if (subStatus == "new" && status != "error") newSubs++;
                else if (subStatus == "existing") reusedSubs++;
                subs.Add(new AreaBundleSubdivisionPlan(subName, subStatus, subExisting, subErrors, subActive, subMatched));
            }

            if (status == "new") newAreas++;
            else if (status == "existing") reusedAreas++;
            var detailsIgnored = status == "existing" && (aliases.Length > 0 || RequestHelpers.Clean(draft?.AdminNotes) is not null);
            areas.Add(new AreaBundleAreaPlan(name, status, existingId, detailsIgnored, areaErrors, subs, existingActive, matchedName));
        }

        var counts = new AreaBundleCounts(newAreas, newSubs, reusedAreas, reusedSubs, errors.Values.Sum(v => v.Length));
        var version = PlanVersion.Compute(AreaNames.VersionLines(keys));
        return new AreaBundlePlan(governorateId, governorate, errors.Count == 0, counts, areas, errors, version, aliasOwners);
    }
}
