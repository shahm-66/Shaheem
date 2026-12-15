using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Catalogue.Domain;
using Shahm.Modules.Catalogue.Infrastructure;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Pricing.Domain;
using Shahm.Platform.Audit;

namespace Shahm.IntegrationTests;

/// <summary>R2 Catalogue: categories, governorates, areas/subdivisions and area bundles (D-A94, D-A95, D-A100), the seeded
/// governorates (D-A125) and the Admin area counts.</summary>
public sealed class CatalogueTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    [Fact]
    public async Task Categories_are_seeded_in_order_with_legacy_codes_not_selectable_and_admin_only()
    {
        var admin = await factory.AdminAsync();
        var list = await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/merchant-categories", admin.AccessToken);
        Assert.Equal(HttpStatusCode.OK, list.Status);
        var rows = list.Body.EnumerateArray().Select(r => (r.GetProperty("code").GetString(), r.GetProperty("isSelectable").GetBoolean())).ToList();
        Assert.Equal([("restaurant", true), ("sweets_shop", true), ("online_company", true), ("online_page", true)], rows.Take(4));
        Assert.Equal(["cafe", "retail", "grocery", "pharmacy", "bakery", "other"], rows.Skip(4).Select(r => r.Item1));
        Assert.All(rows.Skip(4), r => Assert.False(r.Item2));

        // Category create/edit stays design-only: no write route exists.
        var create = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/merchant-categories", admin.AccessToken, new { code = "x" });
        Assert.Equal(HttpStatusCode.MethodNotAllowed, create.Status);

        var captainName = ApiClient.NewUsername("cap");
        await factory.SeedAccountAsync(ShahmRoles.Captain, captainName);
        using var client = factory.Client();
        var captain = await client.LoginAsync(captainName, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        var denied = await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/merchant-categories", captain.AccessToken);
        Assert.Equal(HttpStatusCode.Forbidden, denied.Status);
    }

    [Fact]
    public async Task Governorate_create_update_are_audited_replayed_and_conflict_on_a_reused_key()
    {
        var admin = await factory.AdminAsync();
        var key = Guid.NewGuid().ToString();
        var first = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/governorates", admin.AccessToken, new { nameAr = "الزرقاء" }, key);
        Assert.Equal(HttpStatusCode.Created, first.Status);
        var id = first.Body.GetProperty("governorateId").GetGuid();
        Assert.Equal($"/api/v1/admin/governorates/{id}", first.Headers.Location!.OriginalString);

        var replay = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/governorates", admin.AccessToken, new { nameAr = "الزرقاء" }, key);
        Assert.Equal(HttpStatusCode.Created, replay.Status);
        Assert.True(replay.Headers.Contains("Idempotent-Replayed"));
        Assert.Equal(id, replay.Body.GetProperty("governorateId").GetGuid());
        var conflict = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/governorates", admin.AccessToken, new { nameAr = "مأدبا" }, key);
        Assert.Equal("idempotency_conflict", conflict.Code);

        var update = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/governorates/{id}", admin.AccessToken, new { nameAr = "الزرقاء", nameEn = "Zarqa", isActive = false });
        Assert.Equal(HttpStatusCode.OK, update.Status);
        Assert.False(update.Body.GetProperty("isActive").GetBoolean());
        var get = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/governorates/{id}", admin.AccessToken);
        Assert.Equal("Zarqa", get.Body.GetProperty("nameEn").GetString());

        Assert.Equal(2, await factory.WithDbAsync(db => db.Set<AuditEvent>().CountAsync(e => e.ResourceId == id.ToString() && e.EventType.StartsWith("catalogue.governorate"))));
        var missing = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/governorates/{Guid.NewGuid()}", admin.AccessToken);
        Assert.Equal("not_found", missing.Code);
        var badId = await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/governorates/not-a-guid", admin.AccessToken);
        Assert.Equal("validation_failed", badId.Code);
    }

    [Fact]
    public async Task Area_names_are_unique_among_siblings_by_normalized_key_and_aliases_never_collide()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var other = await factory.CreateGovernorateAsync(admin.AccessToken);
        var area = await factory.CreateAreaAsync(admin.AccessToken, gov, "الجبيهة", aliases: ["جبيهة"]);

        // Same key after normalization (ة→ه, spaces) among top-level siblings → conflict.
        var dup = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas", admin.AccessToken, new { governorateId = gov, nameAr = "  الجبيهه " });
        Assert.Equal(HttpStatusCode.Conflict, dup.Status);
        Assert.Equal("area_name_conflict", dup.Code);
        Assert.Equal("name_exists", dup.Body.GetProperty("errors").GetProperty("nameAr")[0].GetString());

        // A name equal to a sibling's alias, and an alias equal to a sibling's name, are refused.
        var aliasName = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas", admin.AccessToken, new { governorateId = gov, nameAr = "جبيهه" });
        Assert.Equal("name_matches_alias", aliasName.Body.GetProperty("errors").GetProperty("nameAr")[0].GetString());
        var aliasClash = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas", admin.AccessToken, new { governorateId = gov, nameAr = "صويلح", aliases = new[] { "الجبيهه" } });
        Assert.Equal("alias_conflict", aliasClash.Body.GetProperty("errors").GetProperty("aliases")[0].GetString());

        // Same name is fine under a parent and in another governorate; tatweel is kept (E2 open).
        await factory.CreateAreaAsync(admin.AccessToken, gov, "الجبيهة", parentId: area);
        await factory.CreateAreaAsync(admin.AccessToken, other, "الجبيهة");
        await factory.CreateAreaAsync(admin.AccessToken, gov, "الجبيـهة");

        var child = await factory.WithDbAsync(db => db.Set<Area>().Where(a => a.ParentAreaId == area).Select(a => a.Id).SingleAsync());
        var grandchild = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas", admin.AccessToken, new { governorateId = gov, parentAreaId = child, nameAr = "حي" });
        Assert.Equal("parent_is_subdivision", grandchild.Body.GetProperty("errors").GetProperty("parentAreaId")[0].GetString());
        var crossGov = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas", admin.AccessToken, new { governorateId = other, parentAreaId = area, nameAr = "حي" });
        Assert.Equal("parent_not_found", crossGov.Body.GetProperty("errors").GetProperty("parentAreaId")[0].GetString());

        // Update keeps notes out of the audit text and refuses a rename onto a sibling.
        var update = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/areas/{area}", admin.AccessToken,
            new { nameAr = "الجبيهة", aliases = new[] { "جبيهة", "Jubeiha" }, adminNotes = "ملاحظة داخلية سرية", isActive = true });
        Assert.Equal(HttpStatusCode.OK, update.Status);
        Assert.Equal(1, update.Body.GetProperty("subdivisionCount").GetInt32());
        var audit = await factory.WithDbAsync(db => db.Set<AuditEvent>().Where(e => e.ResourceId == area.ToString() && e.EventType == "catalogue.area_updated").Select(e => e.Changes).SingleAsync());
        Assert.DoesNotContain("سرية", audit);
        var renameOnto = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/areas/{area}", admin.AccessToken, new { nameAr = "الجبيـهة", isActive = true });
        Assert.Equal("area_name_conflict", renameOnto.Code);
    }

    [Fact]
    public async Task Database_enforces_scoped_uniqueness_single_level_and_same_governorate_parent()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var other = await factory.CreateGovernorateAsync(admin.AccessToken);
        var top = await factory.CreateAreaAsync(admin.AccessToken, gov, "طبربور");
        var sub = await factory.CreateAreaAsync(admin.AccessToken, gov, "الحي الشرقي", parentId: top);

        async Task<string?> SqlErrorAsync(FormattableString sql) => await factory.WithDbAsync(async db =>
        {
            try { await db.Database.ExecuteSqlAsync(sql); return null; }
            catch (Npgsql.PostgresException e) { return e.ConstraintName; }
        });
        var now = DateTimeOffset.UtcNow;
        Assert.Equal("uq_areas_scoped_normalized_name", await SqlErrorAsync(
            $"INSERT INTO reference.areas (id, governorate_id, name_ar, is_active, created_at, updated_at) VALUES ({Guid.NewGuid()}, {gov}, ' طبربور', true, {now}, {now})"));
        Assert.Equal("ck_areas_single_level", await SqlErrorAsync(
            $"INSERT INTO reference.areas (id, governorate_id, parent_area_id, name_ar, is_active, created_at, updated_at) VALUES ({Guid.NewGuid()}, {gov}, {sub}, 'حي', true, {now}, {now})"));
        Assert.Equal("fk_areas_parent_within_governorate", await SqlErrorAsync(
            $"INSERT INTO reference.areas (id, governorate_id, parent_area_id, name_ar, is_active, created_at, updated_at) VALUES ({Guid.NewGuid()}, {other}, {top}, 'حي', true, {now}, {now})"));
        var leaf = await factory.CreateAreaAsync(admin.AccessToken, gov, "منطقة بلا تفرعات");
        Assert.Equal("ck_areas_not_own_parent", await SqlErrorAsync($"UPDATE reference.areas SET parent_area_id = id WHERE id = {leaf}"));

        // The SQL key matches the shared R4.1 fixtures.
        var keys = await factory.WithDbAsync(db => db.Database.SqlQuery<string>(
            $"SELECT reference.normalize_area_name(x) AS \"Value\" FROM unnest(ARRAY['  أم  أذينة ', 'AmMAN', 'ΟΣ', 'عَبْدون']) WITH ORDINALITY t(x, n) ORDER BY n").ToListAsync());
        Assert.Equal(["ام اذينه", "amman", "ος", "عَبْدون"], keys);
    }

    [Fact]
    public async Task Bundle_preview_writes_nothing_and_confirm_creates_all_or_nothing_reusing_existing_records()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var existing = await factory.CreateAreaAsync(admin.AccessToken, gov, "خلدا", aliases: ["خلده الغربية"]);
        await factory.CreateAreaAsync(admin.AccessToken, gov, "الحي الشرقي", parentId: existing);

        var draft = new
        {
            governorateId = gov,
            areas = new object[]
            {
                new { nameAr = "خلدا", subdivisions = new[] { new { nameAr = "الحي الشرقي" }, new { nameAr = "الحي الغربي" } } },
                new { nameAr = "تلاع العلي", aliases = new[] { "تلاع" }, adminNotes = "ملاحظة", subdivisions = new[] { new { nameAr = "شارع المدينة" } } },
            },
        };
        var before = await factory.WithDbAsync(db => db.Set<Area>().CountAsync(a => a.GovernorateId == gov));
        var preview = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas/bundles/preview", admin.AccessToken, draft, key: "");
        Assert.Equal(HttpStatusCode.OK, preview.Status);
        Assert.True(preview.Body.GetProperty("isValid").GetBoolean(), preview.Raw);
        var counts = preview.Body.GetProperty("counts");
        Assert.Equal((1, 2, 1, 1), (counts.GetProperty("newAreas").GetInt32(), counts.GetProperty("newSubdivisions").GetInt32(),
            counts.GetProperty("reusedAreas").GetInt32(), counts.GetProperty("reusedSubdivisions").GetInt32()));
        Assert.Equal(before, await factory.WithDbAsync(db => db.Set<Area>().CountAsync(a => a.GovernorateId == gov)));

        var version = preview.Body.GetProperty("catalogueVersion").GetString();
        var key = Guid.NewGuid().ToString();
        var commit = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas/bundles", admin.AccessToken, new { draft.governorateId, draft.areas, catalogueVersion = version }, key);
        Assert.Equal(HttpStatusCode.Created, commit.Status);
        Assert.Equal(3, commit.Body.GetProperty("createdAreaIds").GetArrayLength());
        Assert.Equal(before + 3, await factory.WithDbAsync(db => db.Set<Area>().CountAsync(a => a.GovernorateId == gov)));
        // The reused area is unchanged (its aliases were not replaced).
        Assert.Equal(["خلده الغربية"], await factory.WithDbAsync(db => db.Set<Area>().Where(a => a.Id == existing).Select(a => a.Aliases).SingleAsync()));

        // Double submit with the same key replays the receipt and writes nothing new.
        var again = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas/bundles", admin.AccessToken, new { draft.governorateId, draft.areas, catalogueVersion = version }, key);
        Assert.True(again.Headers.Contains("Idempotent-Replayed"));
        Assert.Equal(before + 3, await factory.WithDbAsync(db => db.Set<Area>().CountAsync(a => a.GovernorateId == gov)));

        // The catalogue changed since that preview: a new key with the old version is refused.
        var stale = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas/bundles", admin.AccessToken,
            new { governorateId = gov, areas = new[] { new { nameAr = "منطقة جديدة" } }, catalogueVersion = version });
        Assert.Equal(HttpStatusCode.Conflict, stale.Status);
        Assert.Equal("preview_outdated", stale.Code);
    }

    [Fact]
    public async Task Bundle_reports_alias_only_ambiguous_repeated_and_blank_entries_and_never_writes_them()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        await factory.CreateAreaAsync(admin.AccessToken, gov, "الصويفية", aliases: ["صويفيه"]);
        await factory.CreateAreaAsync(admin.AccessToken, gov, "عبدون", aliases: ["دير غبار"]);
        await factory.CreateAreaAsync(admin.AccessToken, gov, "دير غبار الجديد", aliases: ["عبدون الجنوبي"]);

        var draft = new
        {
            governorateId = gov,
            areas = new object[]
            {
                new { nameAr = "صويفيه" },                     // alias-only match
                new { nameAr = "المدينة الرياضية" },
                new { nameAr = "المدينه الرياضيه" },            // repeated within the bundle
                new { nameAr = "   " },                         // blank
                new { nameAr = "جديدة", aliases = new[] { "عبدون" } }, // alias equal to an existing name
            },
        };
        var preview = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas/bundles/preview", admin.AccessToken, draft, key: "");
        Assert.False(preview.Body.GetProperty("isValid").GetBoolean());
        var errors = preview.Body.GetProperty("errors");
        Assert.Equal("alias_only_match", errors.GetProperty("areas[0].nameAr")[0].GetString());
        Assert.Equal("repeated_in_bundle", errors.GetProperty("areas[2].nameAr")[0].GetString());
        Assert.Equal("name_required", errors.GetProperty("areas[3].nameAr")[0].GetString());
        Assert.Equal("alias_conflict", errors.GetProperty("areas[4].aliases[0]")[0].GetString());

        var before = await factory.WithDbAsync(db => db.Set<Area>().CountAsync(a => a.GovernorateId == gov));
        var commit = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas/bundles", admin.AccessToken,
            new { draft.governorateId, draft.areas, catalogueVersion = preview.Body.GetProperty("catalogueVersion").GetString() });
        Assert.Equal(HttpStatusCode.BadRequest, commit.Status);
        Assert.Equal("validation_failed", commit.Code);
        Assert.Equal(before, await factory.WithDbAsync(db => db.Set<Area>().CountAsync(a => a.GovernorateId == gov)));
    }

    /// <summary>
    /// D-A125: the list starts with the twelve seeded governorates in the product's order (fixed IDs on a fresh
    /// database), then the ones an Admin added, by name, even when a name would sort before «عمّان».
    /// </summary>
    [Fact]
    public async Task Governorates_list_the_twelve_seeded_ones_in_product_order_then_admin_added_by_name()
    {
        var admin = await factory.AdminAsync();
        var added = await factory.CreateGovernorateAsync(admin.AccessToken, "أ محافظة مضافة " + Guid.NewGuid().ToString("N")[..6]);
        var list = await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/governorates", admin.AccessToken);
        Assert.Equal(HttpStatusCode.OK, list.Status);
        var rows = list.Body.EnumerateArray().Select(g => (Id: g.GetProperty("governorateId").GetGuid(), Name: g.GetProperty("nameAr").GetString()!)).ToList();
        Assert.Equal(GovernorateSeed.Governorates.Select(g => (g.Id, g.NameAr)), rows.Take(12));
        var rest = rows.Skip(12).Select(r => r.Name).ToList();
        Assert.Contains(added, rows.Skip(12).Select(r => r.Id));
        Assert.Equal(rest.OrderBy(n => n, StringComparer.Ordinal), rest);
        Assert.All(list.Body.EnumerateArray().Take(12), g => Assert.True(g.GetProperty("isActive").GetBoolean()));
    }

    /// <summary>
    /// The three area counts match the demo's meaning: direct subdivisions, coverage rows (two branches covering one
    /// area count twice, priced or not), and orders in any status (a cancelled order still counts). A parent does not
    /// add up its subdivision's rows, coverage and orders on one area do not multiply each other, and the whole list
    /// is one SQL statement. The PATCH answer carries the same counts; a new area has zero.
    /// </summary>
    [Fact]
    public async Task Area_counts_are_subdivisions_coverage_rows_and_orders_in_any_status_read_in_one_statement()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await factory.CreateAreaAsync(admin.AccessToken, gov, "استلام");
        var area = await factory.CreateAreaAsync(admin.AccessToken, gov, "منطقة العد");
        var sub = await factory.CreateAreaAsync(admin.AccessToken, gov, "تفرع العد", area);
        var empty = await factory.CreateAreaAsync(admin.AccessToken, gov, "منطقة فارغة");

        var (one, _, oneName) = await factory.CreateMerchantAsync(admin.AccessToken, pickup);
        var (two, _, _) = await factory.CreateMerchantAsync(admin.AccessToken, pickup);
        async Task CoverAsync(Guid merchant, params Guid[] areas) =>
            Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchant}/coverage", admin.AccessToken, new { action = "enable", areaIds = areas })).Status);
        await CoverAsync(one, area, sub);
        await CoverAsync(two, area);
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{one}/pricing/{area}", admin.AccessToken, new { deliveryFeeFils = 2500, isActive = true })).Status);

        using var client = factory.Client();
        var merchant = await client.LoginAsync(oneName, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        async Task<Guid> OrderAsync()
        {
            var quote = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", merchant.AccessToken, new { destinationAreaId = area }, key: "");
            Assert.True(quote.Status == HttpStatusCode.Created, quote.Raw);
            var order = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", merchant.AccessToken,
                new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = area, customerName = "عميل تجريبي" });
            Assert.True(order.Status == HttpStatusCode.Created, order.Raw);
            return order.Body.GetProperty("orderId").GetGuid();
        }
        await OrderAsync();
        var cancelled = await OrderAsync();
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/merchant/orders/{cancelled}/cancel", merchant.AccessToken)).Status);

        using var probe = new SqlProbe(factory);
        probe.Take();
        var list = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/areas?governorateId={gov}", admin.AccessToken);
        Assert.Equal(HttpStatusCode.OK, list.Status);
        Assert.Single(probe.Take(), st => st.Text.Contains("FROM reference.areas"));
        var counts = list.Body.EnumerateArray().ToDictionary(a => a.GetProperty("areaId").GetGuid(),
            a => (a.GetProperty("subdivisionCount").GetInt32(), a.GetProperty("merchantCoverageCount").GetInt32(), a.GetProperty("orderCount").GetInt32()));
        Assert.Equal((1, 2, 2), counts[area]);
        Assert.Equal((0, 1, 0), counts[sub]);
        Assert.Equal((0, 0, 0), counts[empty]);
        Assert.Equal((0, 0, 0), counts[pickup]);

        var detail = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/areas/{area}", admin.AccessToken);
        Assert.Equal(2, detail.Body.GetProperty("orderCount").GetInt32());
        var patch = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/areas/{area}", admin.AccessToken,
            new { nameAr = "منطقة العد", nameEn = (string?)null, aliases = Array.Empty<string>(), adminNotes = "ملاحظة", isActive = true });
        Assert.True(patch.Status == HttpStatusCode.OK, patch.Raw);
        Assert.Equal((1, 2, 2), (patch.Body.GetProperty("subdivisionCount").GetInt32(), patch.Body.GetProperty("merchantCoverageCount").GetInt32(), patch.Body.GetProperty("orderCount").GetInt32()));
        var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas", admin.AccessToken, new { governorateId = gov, nameAr = "منطقة جديدة", isActive = true });
        Assert.Equal((0, 0), (created.Body.GetProperty("merchantCoverageCount").GetInt32(), created.Body.GetProperty("orderCount").GetInt32()));
    }

    /// <summary>A bundle creates areas only (D-A95): no coverage and no price row appears, for any Merchant.</summary>
    [Fact]
    public async Task Bundle_commit_creates_no_coverage_or_price()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var (coverage, prices) = await factory.WithDbAsync(async db => (await db.Set<MerchantAreaCoverage>().CountAsync(), await db.Set<MerchantAreaPrice>().CountAsync()));
        var draft = new { governorateId = gov, areas = new[] { new { nameAr = "حزمة " + Guid.NewGuid().ToString("N")[..6], subdivisions = new[] { new { nameAr = "تفرع" } } } } };
        var preview = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas/bundles/preview", admin.AccessToken, draft, key: "");
        Assert.Equal(HttpStatusCode.OK, preview.Status);
        var commit = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas/bundles", admin.AccessToken,
            new { draft.governorateId, draft.areas, catalogueVersion = preview.Body.GetProperty("catalogueVersion").GetString() });
        Assert.True(commit.Status == HttpStatusCode.Created, commit.Raw);
        Assert.Equal((coverage, prices), await factory.WithDbAsync(async db => (await db.Set<MerchantAreaCoverage>().CountAsync(), await db.Set<MerchantAreaPrice>().CountAsync())));
    }

    /// <summary>
    /// OpenAPI for the ten Catalogue routes the live Delivery Areas page uses: method, path, Bearer security, the
    /// documented error codes, <c>Idempotency-Key</c> on writes only, and the area schema's three integer counts.
    /// </summary>
    [Fact]
    public async Task OpenApi_documents_the_catalogue_routes_and_the_area_counts()
    {
        using var client = factory.Client();
        var doc = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json")).RootElement;
        JsonElement Op(string path, string method) => doc.GetProperty("paths").GetProperty(path).GetProperty(method);
        List<string> Headers(JsonElement op) => op.TryGetProperty("parameters", out var ps)
            ? ps.EnumerateArray().Where(p => p.GetProperty("in").GetString() == "header").Select(p => p.GetProperty("name").GetString()!).ToList()
            : [];
        foreach (var (path, method, success, write) in new[]
        {
            ("/api/v1/admin/governorates", "get", "200", false), ("/api/v1/admin/governorates/{governorateId}", "get", "200", false),
            ("/api/v1/admin/governorates", "post", "201", true), ("/api/v1/admin/governorates/{governorateId}", "patch", "200", true),
            ("/api/v1/admin/areas", "get", "200", false), ("/api/v1/admin/areas/{areaId}", "get", "200", false),
            ("/api/v1/admin/areas/directory", "get", "200", false),
            ("/api/v1/admin/areas", "post", "201", true), ("/api/v1/admin/areas/{areaId}", "patch", "200", true),
            ("/api/v1/admin/areas/bundles/preview", "post", "200", false), ("/api/v1/admin/areas/bundles", "post", "201", true),
        })
        {
            var op = Op(path, method);
            Assert.True(op.TryGetProperty("security", out _), $"{method} {path} must require the Bearer token");
            Assert.True(op.GetProperty("responses").TryGetProperty(success, out _), $"{method} {path} {success}");
            Assert.True(op.GetProperty("responses").TryGetProperty("403", out _), $"{method} {path} 403");
            Assert.True(op.TryGetProperty("x-shahm-error-codes", out _), $"{method} {path} error codes");
            Assert.Equal(write ? ["Idempotency-Key"] : [], Headers(op));
        }
        Assert.Contains("preview_outdated", Op("/api/v1/admin/areas/bundles", "post").GetProperty("x-shahm-error-codes").EnumerateArray().Select(e => e.GetProperty("code").GetString()));
        Assert.Contains("area_name_conflict", Op("/api/v1/admin/areas/{areaId}", "patch").GetProperty("x-shahm-error-codes").EnumerateArray().Select(e => e.GetProperty("code").GetString()));

        var area = doc.GetProperty("components").GetProperty("schemas").GetProperty("AdminAreaDto");
        foreach (var field in new[] { "subdivisionCount", "merchantCoverageCount", "orderCount" })
        {
            Assert.Contains("integer", area.GetProperty("properties").GetProperty(field).GetProperty("type").ToString());
            Assert.Contains(field, area.GetProperty("required").EnumerateArray().Select(r => r.GetString()));
        }
        // The directory page: records plus the minimal parent context; no nested subdivision groups (2026-12-14).
        var schemas = doc.GetProperty("components").GetProperty("schemas");
        var directory = schemas.GetProperty("AdminAreaDirectoryPage").GetProperty("properties");
        foreach (var field in new[] { "items", "page", "pageSize", "returnedCount", "total" }) Assert.True(directory.TryGetProperty(field, out _), field);
        Assert.False(schemas.TryGetProperty("AdminAreaGroupDto", out _));
        Assert.False(directory.TryGetProperty("parents", out _));
        Assert.False(schemas.TryGetProperty("AreaParentContextDto", out _));
        var item = schemas.GetProperty("AdminAreaDirectoryItem").GetProperty("properties");
        Assert.True(item.TryGetProperty("parentAreaNameAr", out _) && item.TryGetProperty("parentAreaIsActive", out _));
        Assert.False(item.TryGetProperty("subdivisions", out _));
        var preview = schemas.GetProperty("AreaBundlePlan").GetProperty("properties");
        Assert.True(preview.TryGetProperty("aliasOwners", out _));
        Assert.True(schemas.GetProperty("AreaBundleAreaPlan").GetProperty("properties").TryGetProperty("existingIsActive", out _));
        // The seeded order is applied by the server; it is not part of the governorate contract.
        Assert.False(doc.GetProperty("components").GetProperty("schemas").GetProperty("GovernorateDto").GetProperty("properties").TryGetProperty("sortOrder", out _));
    }

    /// <summary>Reads every page of the directory for one governorate (and an optional extra query).</summary>
    private async Task<List<JsonElement>> AllDirectoryPagesAsync(string token, Guid gov, string extra = "")
    {
        var pages = new List<JsonElement>();
        for (var page = 1; page <= 20; page++)
        {
            var result = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/areas/directory?governorateId={gov}&page={page}{extra}", token);
            Assert.True(result.Status == HttpStatusCode.OK, result.Raw);
            pages.Add(result.Body);
            if (result.Body.GetProperty("returnedCount").GetInt32() == 0) break;
        }
        return pages;
    }

    private static List<Guid> Ids(JsonElement page) => [.. page.GetProperty("items").EnumerateArray().Select(a => a.GetProperty("areaId").GetGuid())];

    /// <summary>
    /// Codex review (2026-12-14): a page holds at most ten persisted records, areas and subdivisions counted alike. One area
    /// with 25 subdivisions spans three pages (10, 10, 6) with a total of 26; the 26 IDs appear exactly once and the page
    /// sizes add up to the total; no item carries a nested list; each subdivision item carries only its area's name and
    /// status as context (null on the area); a repeated request returns the same order.
    /// </summary>
    [Fact]
    public async Task Area_directory_pages_ten_records_and_continues_a_large_area_across_pages()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var big = await factory.CreateAreaAsync(admin.AccessToken, gov, "منطقة كبيرة");
        var children = new List<Guid>();
        for (var i = 25; i >= 1; i--) children.Add(await factory.CreateAreaAsync(admin.AccessToken, gov, $"تفرع {i:00}", big));
        children.Reverse(); // «تفرع 01» first

        var pages = await AllDirectoryPagesAsync(admin.AccessToken, gov);
        Assert.Equal([10, 10, 6, 0], pages.Select(p => p.GetProperty("returnedCount").GetInt32()));
        Assert.All(pages, p => Assert.Equal(26, p.GetProperty("total").GetInt32()));
        Assert.All(pages, p => Assert.Equal(10, p.GetProperty("pageSize").GetInt32()));
        var seen = pages.SelectMany(Ids).ToList();
        Assert.Equal([big, .. children], seen);
        Assert.Equal(26, seen.Distinct().Count());
        Assert.Equal(26, pages.Sum(p => p.GetProperty("returnedCount").GetInt32()));
        Assert.All(pages, p => Assert.Equal(p.GetProperty("returnedCount").GetInt32(), p.GetProperty("items").GetArrayLength()));
        var allItems = pages.SelectMany(p => p.GetProperty("items").EnumerateArray()).ToList();
        Assert.All(allItems, a => Assert.False(a.TryGetProperty("subdivisions", out _) || a.TryGetProperty("children", out _) || a.TryGetProperty("parents", out _)));
        Assert.All(pages, p => Assert.False(p.TryGetProperty("parents", out _)));
        var root = allItems[0];
        Assert.Equal(25, root.GetProperty("subdivisionCount").GetInt32());
        Assert.Equal((JsonValueKind.Null, JsonValueKind.Null), (root.GetProperty("parentAreaNameAr").ValueKind, root.GetProperty("parentAreaIsActive").ValueKind));
        Assert.All(allItems.Skip(1), c => Assert.Equal((big, "منطقة كبيرة", true),
            (c.GetProperty("parentAreaId").GetGuid(), c.GetProperty("parentAreaNameAr").GetString(), c.GetProperty("parentAreaIsActive").GetBoolean())));
        // Deterministic: the same request on the same data returns the same order.
        Assert.Equal(seen, (await AllDirectoryPagesAsync(admin.AccessToken, gov)).SelectMany(Ids));
        Assert.Equal(5, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/areas/directory?governorateId={gov}&pageSize=5", admin.AccessToken)).Body.GetProperty("returnedCount").GetInt32());
    }

    /// <summary>
    /// Mixed sizes cross page boundaries in tree order (each area, then its subdivisions, by name), with at most ten records
    /// per page and no record twice; the last page is partial and the next one empty.
    /// </summary>
    [Fact]
    public async Task Area_directory_keeps_tree_order_across_mixed_page_boundaries()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var expected = new List<Guid>();
        foreach (var (name, subs) in new[] { ("أ منطقة", 3), ("ب منطقة", 0), ("ت منطقة", 12), ("ث منطقة", 2) })
        {
            var root = await factory.CreateAreaAsync(admin.AccessToken, gov, name);
            expected.Add(root);
            for (var i = 1; i <= subs; i++) expected.Add(await factory.CreateAreaAsync(admin.AccessToken, gov, $"{name} تفرع {i:00}", root));
        }
        var pages = await AllDirectoryPagesAsync(admin.AccessToken, gov);
        Assert.Equal([10, 10, 1, 0], pages.Select(p => p.GetProperty("returnedCount").GetInt32()));
        Assert.All(pages, p => Assert.Equal(21, p.GetProperty("total").GetInt32()));
        Assert.Equal(expected, pages.SelectMany(Ids));
    }

    /// <summary>
    /// Filters choose areas and the total counts the records shown: a search matching only a subdivision (by name or
    /// alias) returns that area and that subdivision only; <c>status</c> filters areas; another governorate never mixes
    /// in; an empty result is an empty page with total 0. At most four statements per request.
    /// </summary>
    [Fact]
    public async Task Area_directory_filters_on_the_server_and_counts_records_in_at_most_four_statements()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var other = await factory.CreateGovernorateAsync(admin.AccessToken);
        var khalda = await factory.CreateAreaAsync(admin.AccessToken, gov, "خلدا");
        var east = await factory.CreateAreaAsync(admin.AccessToken, gov, "الحي الشرقي", khalda, ["الشرقية"]);
        await factory.CreateAreaAsync(admin.AccessToken, gov, "الحي الغربي", khalda);
        var stopped = await factory.CreateAreaAsync(admin.AccessToken, gov, "تلاع العلي", active: false);
        await factory.CreateAreaAsync(admin.AccessToken, other, "خلدا");

        async Task<JsonElement> PageAsync(string query)
        {
            var result = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/areas/directory?governorateId={gov}&{query}", admin.AccessToken);
            Assert.True(result.Status == HttpStatusCode.OK, result.Raw);
            return result.Body;
        }
        foreach (var q in new[] { "الشرقي", "الشرقية" })
        {
            var hit = await PageAsync("q=" + Uri.EscapeDataString(q));
            Assert.Equal(2, hit.GetProperty("total").GetInt32());
            Assert.Equal([khalda, east], Ids(hit));
        }
        Assert.Equal([khalda], Ids(await PageAsync("q=" + Uri.EscapeDataString("خلدا"))));
        Assert.Equal([stopped], Ids(await PageAsync("status=inactive")));
        Assert.Equal(3, (await PageAsync("status=active")).GetProperty("total").GetInt32());
        Assert.Equal(4, (await PageAsync("")).GetProperty("total").GetInt32());
        var none = await PageAsync("q=" + Uri.EscapeDataString("لا شيء"));
        Assert.Equal((0, 0), (none.GetProperty("total").GetInt32(), none.GetProperty("returnedCount").GetInt32()));

        using var probe = new SqlProbe(factory);
        probe.Take();
        await PageAsync("q=" + Uri.EscapeDataString("الحي"));
        Assert.True(probe.Take().Count(st => st.Text.Contains("reference.areas")) <= 4);
    }

    /// <summary>
    /// The bundle preview carries what the review shows (2026-12-14): the reused record's status, the name of the record
    /// whose alias an entry matched, and the owner of a conflicting alias, so the client reads nothing else.
    /// </summary>
    [Fact]
    public async Task Bundle_preview_returns_the_match_status_and_names_the_review_shows()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var stopped = await factory.CreateAreaAsync(admin.AccessToken, gov, "متوقفة", active: false);
        await factory.CreateAreaAsync(admin.AccessToken, gov, "خلدا", aliases: ["الخالدية"]);
        var draft = new
        {
            governorateId = gov,
            areas = new object[]
            {
                new { nameAr = "متوقفة", subdivisions = Array.Empty<object>() },
                new { nameAr = "الخالدية", subdivisions = Array.Empty<object>() },
                new { nameAr = "جديدة", aliases = new[] { "خلدا" }, subdivisions = Array.Empty<object>() },
            },
        };
        var preview = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas/bundles/preview", admin.AccessToken, draft, key: "");
        Assert.Equal(HttpStatusCode.OK, preview.Status);
        var entries = preview.Body.GetProperty("areas");
        Assert.Equal((stopped, false), (entries[0].GetProperty("existingAreaId").GetGuid(), entries[0].GetProperty("existingIsActive").GetBoolean()));
        Assert.Equal("خلدا", entries[1].GetProperty("matchedAreaName").GetString());
        Assert.Equal("خلدا", preview.Body.GetProperty("aliasOwners").GetProperty("areas[2].aliases[0]").GetString());
        Assert.Equal(JsonValueKind.Null, entries[2].GetProperty("existingIsActive").ValueKind);
    }

    /// <summary>Bad paging is refused with the shared codes, never clamped; the route needs an Admin.</summary>
    [Fact]
    public async Task Area_directory_refuses_an_oversized_page_size_and_bad_filters()
    {
        var admin = await factory.AdminAsync();
        foreach (var (query, field, code) in new[] { ("pageSize=11", "pageSize", "pageSize_too_large"), ("page=0", "page", "page_invalid"), ("status=deleted", "status", "status_invalid") })
        {
            var refused = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/areas/directory?{query}", admin.AccessToken);
            Assert.Equal(HttpStatusCode.BadRequest, refused.Status);
            Assert.Equal(code, refused.Body.GetProperty("errors").GetProperty(field)[0].GetString());
        }
        var captainName = ApiClient.NewUsername("cap");
        await factory.SeedAccountAsync(ShahmRoles.Captain, captainName);
        using var client = factory.Client();
        var captain = await client.LoginAsync(captainName, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/areas/directory", captain.AccessToken)).Status);
    }
}
