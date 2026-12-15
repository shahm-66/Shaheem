using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Platform.Audit;

namespace Shahm.IntegrationTests;

/// <summary>
/// Live Admin Merchant management (2026-12-08): the paged directory with labels and order totals, the
/// detail, guarded profile edits, both status meanings, legacy pickups, rename, branch order reads,
/// price copy modes and copy history. Every record is synthetic and created through the real API.
/// </summary>
public sealed class AdminMerchantManagementTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private sealed record Catalogue(SignedIn Admin, Guid Gov, string GovName, Guid Area, string AreaName, Guid Sub, string SubName, Guid Destination);

    /// <summary>A governorate with an area, a subdivision of it and a delivery destination, all uniquely named.</summary>
    private async Task<Catalogue> CatalogueAsync()
    {
        var admin = await factory.AdminAsync();
        var tag = Guid.NewGuid().ToString("N")[..6];
        var govName = "محافظة " + tag;
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken, govName);
        var areaName = "منطقة " + tag;
        var area = await factory.CreateAreaAsync(admin.AccessToken, gov, areaName);
        var subName = "تفرع " + tag;
        var sub = await factory.CreateAreaAsync(admin.AccessToken, gov, subName, parentId: area);
        var destination = await factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + tag);
        return new Catalogue(admin, gov, govName, area, areaName, sub, subName, destination);
    }

    private static object Body(string username, Guid areaId, string storeName, string phone = "0791234567", string category = "restaurant") => new
    {
        storeName, categoryCode = category, phoneNumber = phone, username, password = ApiClient.StrongPassword,
        pickup = new { areaId, latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude, source = "openstreetmap" },
    };

    private Task<ApiResult> CreateAsync(SignedIn admin, object body, string? key = null) =>
        factory.CallAsync(HttpMethod.Post, "/api/v1/admin/merchants", admin.AccessToken, body, key);

    private Task<ApiResult> DirectoryAsync(SignedIn admin, string query) =>
        factory.CallAsync(HttpMethod.Get, "/api/v1/admin/merchants/directory" + query, admin.AccessToken);

    private static List<Guid> Ids(ApiResult page) => [.. page.Body.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("merchantId").GetGuid())];

    [Fact]
    public async Task Create_then_directory_detail_and_the_new_branch_signs_in_to_its_own_account()
    {
        var c = await CatalogueAsync();
        var username = ApiClient.NewUsername("dir");
        var store = "مخبز الحارة " + Guid.NewGuid().ToString("N")[..6];
        var created = await CreateAsync(c.Admin, Body(username, c.Sub, store, phone: "0781234500"));
        Assert.Equal(HttpStatusCode.Created, created.Status);
        var id = created.Body.GetProperty("merchantId").GetGuid();
        Assert.Equal($"/api/v1/admin/merchants/{id}", created.Headers.Location!.OriginalString);
        Assert.DoesNotContain("password", created.Raw, StringComparison.OrdinalIgnoreCase);
        ApiClient.AssertNoPassword(created.Raw);

        // The committed row is in the directory, found by name, phone (Arabic-Indic digits), area, parent area and governorate.
        foreach (var q in new[] { store, "٠٧٨١٢٣٤٥٠٠", c.SubName, c.AreaName, c.GovName })
        {
            var page = await DirectoryAsync(c.Admin, "?q=" + Uri.EscapeDataString(q));
            Assert.True(page.Status == HttpStatusCode.OK, page.Raw);
            Assert.Contains(id, Ids(page));
        }
        var row = (await DirectoryAsync(c.Admin, "?q=" + Uri.EscapeDataString(store))).Body.GetProperty("items")[0];
        Assert.Equal("مطاعم", row.GetProperty("categoryLabel").GetString());
        Assert.Equal($"{c.AreaName} › {c.SubName}", row.GetProperty("pickupAreaLabel").GetString());
        Assert.Equal(c.GovName, row.GetProperty("pickupGovernorateName").GetString());
        Assert.Equal(0, row.GetProperty("orderCount").GetInt32());
        Assert.True(row.GetProperty("merchantActive").GetBoolean());
        Assert.True(row.GetProperty("loginActive").GetBoolean());

        // Detail: the same labels, the stored point, the username; never a credential.
        var detail = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{id}", c.Admin.AccessToken);
        Assert.Equal(username, detail.Body.GetProperty("username").GetString());
        Assert.Equal(c.GovName, detail.Body.GetProperty("pickupGovernorateName").GetString());
        Assert.Equal(CatalogueFixtures.Latitude, detail.Body.GetProperty("pickup").GetProperty("latitude").GetDouble(), 6);
        Assert.DoesNotContain("password", detail.Raw, StringComparison.OrdinalIgnoreCase);

        // The new branch signs in, reads its own account, and cannot order until coverage and prices exist.
        using var client = factory.Client();
        var merchant = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        var own = await factory.CallAsync(HttpMethod.Get, "/api/v1/merchant/account", merchant.AccessToken);
        Assert.Equal(id, own.Body.GetProperty("merchantId").GetGuid());
        var destinations = await factory.CallAsync(HttpMethod.Get, "/api/v1/merchant/destinations", merchant.AccessToken);
        Assert.False(destinations.Body.GetProperty("orderingAvailable").GetBoolean());
        Assert.Contains("no_orderable_destination", destinations.Body.GetProperty("blockers").EnumerateArray().Select(b => b.GetString()));
    }

    [Fact]
    public async Task Directory_filters_counts_and_pages_are_stable_and_validated()
    {
        var c = await CatalogueAsync();
        var tag = "فلتر" + Guid.NewGuid().ToString("N")[..6];
        var ids = new List<Guid>();
        for (var i = 0; i < 3; i++)
        {
            factory.Clock.Advance(TimeSpan.FromSeconds(1)); // distinct creation times
            var r = await CreateAsync(c.Admin, Body(ApiClient.NewUsername("pg"), c.Area, $"{tag} {i}", category: i == 2 ? "sweets_shop" : "restaurant"));
            Assert.True(r.Status == HttpStatusCode.Created, r.Raw);
            ids.Add(r.Body.GetProperty("merchantId").GetGuid());
        }
        // A legacy category needs review.
        await factory.WithDbAsync(db => db.Set<Merchant>().Where(m => m.Id == ids[0]).ExecuteUpdateAsync(m => m.SetProperty(x => x.CategoryCode, "cafe")));

        var all = await DirectoryAsync(c.Admin, $"?q={Uri.EscapeDataString(tag)}");
        Assert.Equal(3, all.Body.GetProperty("total").GetInt32());
        Assert.True(all.Body.GetProperty("provisioningEnabled").GetBoolean());
        Assert.True(all.Body.GetProperty("allMerchants").GetInt32() >= 3);
        Assert.Equal(ids, Ids(all)); // by store name
        Assert.Equal(3, all.Body.GetProperty("returnedCount").GetInt32());

        // Page size 1: three pages, no overlap, nothing skipped, then an empty page.
        var seen = new List<Guid>();
        for (var p = 1; p <= 4; p++)
        {
            var page = await DirectoryAsync(c.Admin, $"?q={Uri.EscapeDataString(tag)}&page={p}&pageSize=1");
            Assert.Equal(3, page.Body.GetProperty("total").GetInt32());
            Assert.Equal(p <= 3 ? 1 : 0, page.Body.GetProperty("returnedCount").GetInt32());
            seen.AddRange(Ids(page));
        }
        Assert.Equal(ids, seen);

        Assert.Equal([ids[2]], Ids(await DirectoryAsync(c.Admin, $"?q={Uri.EscapeDataString(tag)}&categoryCode=sweets_shop")));
        Assert.Equal([ids[0]], Ids(await DirectoryAsync(c.Admin, $"?q={Uri.EscapeDataString(tag)}&categoryCode=review")));
        await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{ids[1]}", c.Admin.AccessToken,
            new { storeName = $"{tag} 1", categoryCode = "restaurant", phoneNumber = "0791234567", isActive = false });
        Assert.Equal([ids[1]], Ids(await DirectoryAsync(c.Admin, $"?q={Uri.EscapeDataString(tag)}&status=inactive")));
        Assert.Equal(2, (await DirectoryAsync(c.Admin, $"?q={Uri.EscapeDataString(tag)}&status=active")).Body.GetProperty("total").GetInt32());

        // LIKE wildcards are literal; bad paging and filters are field errors.
        Assert.Equal(0, (await DirectoryAsync(c.Admin, "?q=" + Uri.EscapeDataString(tag + "%"))).Body.GetProperty("total").GetInt32());
        foreach (var (query, field) in new[] { ("?page=0", "page"), ("?pageSize=11", "pageSize"), ("?pageSize=x", "pageSize"), ("?status=paused", "status") })
        {
            var bad = await DirectoryAsync(c.Admin, query);
            Assert.Equal(HttpStatusCode.BadRequest, bad.Status);
            Assert.True(bad.Body.GetProperty("errors").TryGetProperty(field, out _), bad.Raw);
        }
        // The original array response is capped at ten rows.
        var array = await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/merchants", c.Admin.AccessToken);
        Assert.Equal(JsonValueKind.Array, array.Body.ValueKind);
        Assert.InRange(array.Body.GetArrayLength(), 1, 10);
    }

    [Fact]
    public async Task Duplicate_reserved_concurrent_and_replayed_creates_keep_one_account()
    {
        var c = await CatalogueAsync();
        var username = "Branch_" + Guid.NewGuid().ToString("N")[..8];
        var first = await CreateAsync(c.Admin, Body(username, c.Area, "متجر مكرر"));
        Assert.Equal(HttpStatusCode.Created, first.Status);
        // Case-insensitive duplicate.
        Assert.Equal("username_unavailable", (await CreateAsync(c.Admin, Body(username.ToLowerInvariant(), c.Area, "آخر"))).Code);

        // A previously used (renamed-away) name stays reserved.
        var id = first.Body.GetProperty("merchantId").GetGuid();
        var renamed = await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{id}/username", c.Admin.AccessToken, new { username = username + "_new" });
        Assert.Equal(HttpStatusCode.OK, renamed.Status);
        Assert.Equal("username_unavailable", (await CreateAsync(c.Admin, Body(username, c.Area, "يحاول الاسم القديم"))).Code);

        // Concurrent creation of one free name: exactly one branch.
        var contested = ApiClient.NewUsername("race");
        var racers = await Task.WhenAll(
            CreateAsync(c.Admin, Body(contested, c.Area, "سباق 1")),
            CreateAsync(c.Admin, Body(contested.ToUpperInvariant(), c.Area, "سباق 2")));
        Assert.Single(racers, r => r.Status == HttpStatusCode.Created);
        Assert.Contains(racers.Single(r => r.Status != HttpStatusCode.Created).Code, new[] { "username_unavailable", "concurrent_update" });
        Assert.Equal(1, await factory.WithDbAsync(db => db.Users.CountAsync(u => u.NormalizedUserName == contested.ToLowerInvariant())));

        // A lost response: the same key and body replay the original 201; a different body is a conflict; one branch exists.
        var key = Guid.NewGuid().ToString();
        var lost = ApiClient.NewUsername("lost");
        var original = await CreateAsync(c.Admin, Body(lost, c.Area, "متجر الرد المفقود"), key);
        var replay = await CreateAsync(c.Admin, Body(lost, c.Area, "متجر الرد المفقود"), key);
        Assert.Equal(HttpStatusCode.Created, replay.Status);
        Assert.Equal("true", replay.Headers.GetValues("Idempotent-Replayed").Single());
        Assert.Equal(original.Body.GetProperty("merchantId").GetGuid(), replay.Body.GetProperty("merchantId").GetGuid());
        Assert.Equal(original.Headers.Location, replay.Headers.Location);
        Assert.Equal("idempotency_conflict", (await CreateAsync(c.Admin, Body(lost, c.Area, "اسم آخر"), key)).Code);
        Assert.Equal(1, await factory.WithDbAsync(db => db.Set<Merchant>().CountAsync(m => m.StoreName == "متجر الرد المفقود")));
    }

    [Fact]
    public async Task Refused_creates_write_nothing_and_validation_covers_every_required_field()
    {
        var c = await CatalogueAsync();
        var offGov = await factory.CreateGovernorateAsync(c.Admin.AccessToken, active: false);
        var offChain = await factory.CreateAreaAsync(c.Admin.AccessToken, offGov, "منطقة محافظة موقوفة");
        var weak = ApiClient.NewUsername("weak");
        var policy = await CreateAsync(c.Admin, new
        {
            storeName = "متجر كلمة ضعيفة", categoryCode = "restaurant", phoneNumber = "0791234567", username = weak, password = "123",
            pickup = new { areaId = c.Area, latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude, source = "openstreetmap" },
        });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, policy.Status);
        Assert.Equal("password_policy_violation", policy.Code);
        Assert.DoesNotContain("123\"", policy.Raw);

        var chain = await CreateAsync(c.Admin, Body(ApiClient.NewUsername("chain"), offChain, "سلسلة موقوفة"));
        Assert.Equal("area_inactive", chain.Body.GetProperty("errors").GetProperty("pickup.areaId")[0].GetString());

        var blank = await CreateAsync(c.Admin, new { storeName = " ", categoryCode = "", phoneNumber = "", username = "", password = "", pickup = new { areaId = (Guid?)null } });
        var errors = blank.Body.GetProperty("errors");
        foreach (var field in new[] { "storeName", "categoryCode", "phoneNumber", "username", "password", "pickup.areaId", "pickup" })
            Assert.True(errors.TryGetProperty(field, out _), $"missing {field}: {blank.Raw}");

        // No orphan identity, reservation, Merchant, pickup or audit row for any refused request.
        Assert.Equal(0, await factory.WithDbAsync(db => db.Users.CountAsync(u => u.NormalizedUserName == weak.ToLowerInvariant())));
        Assert.Equal(0, await factory.WithDbAsync(db => db.Set<UsernameReservation>().CountAsync(r => r.NormalizedUsername == weak)));
        Assert.Equal(0, await factory.WithDbAsync(db => db.Set<Merchant>().CountAsync(m => m.StoreName == "متجر كلمة ضعيفة" || m.StoreName == "سلسلة موقوفة")));
        Assert.Equal(0, await factory.WithDbAsync(db => db.Set<MerchantPickupLocation>().CountAsync(p => p.AreaId == offChain)));
        Assert.Equal(0, await factory.WithDbAsync(db => db.Set<AuditEvent>().CountAsync(e => e.EventType == AuditTypes.AccountCreated && e.ResourceType == "merchant"
            && !db.Set<Merchant>().Any(m => m.Id.ToString() == e.ResourceId))));
    }

    [Fact]
    public async Task Every_new_route_is_Admin_only()
    {
        var c = await CatalogueAsync();
        var target = await factory.CreateMerchantAsync(c.Admin.AccessToken, c.Area);
        using var client = factory.Client();
        var merchant = await client.LoginAsync(target.Username, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        var captainName = ApiClient.NewUsername("cap");
        await factory.SeedAccountAsync(ShahmRoles.Captain, captainName);
        var captain = await client.LoginAsync(captainName, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        var routes = new (HttpMethod Method, string Path, object? Body)[]
        {
            (HttpMethod.Get, "/api/v1/admin/merchants/directory", null),
            (HttpMethod.Get, $"/api/v1/admin/merchants/{target.MerchantId}", null),
            (HttpMethod.Get, $"/api/v1/admin/merchants/{target.MerchantId}/orders", null),
            (HttpMethod.Get, $"/api/v1/admin/merchants/{target.MerchantId}/pricing/copy-history", null),
            (HttpMethod.Put, $"/api/v1/admin/merchants/{target.MerchantId}/username", new { username = ApiClient.NewUsername("x") }),
        };
        foreach (var (method, path, body) in routes)
        {
            Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(method, path, merchant.AccessToken, body)).Status);
            Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(method, path, captain.AccessToken, body)).Status);
            using var anonymous = await client.SendAsync(new HttpRequestMessage(method, path));
            Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        }
        var unknown = Guid.NewGuid();
        Assert.Equal(HttpStatusCode.NotFound, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{unknown}/orders", c.Admin.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{unknown}/pricing/copy-history", c.Admin.AccessToken)).Status);
    }

    [Fact]
    public async Task Stale_profile_edits_are_refused_and_the_two_statuses_stay_separate()
    {
        var c = await CatalogueAsync();
        var m = await factory.CreateMerchantAsync(c.Admin.AccessToken, c.Area);
        var detail = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{m.MerchantId}", c.Admin.AccessToken);
        var seenAt = detail.Body.GetProperty("updatedAt").GetDateTimeOffset();
        object Profile(bool active, DateTimeOffset? expected, string name = "متجر محدث") =>
            new { storeName = name, categoryCode = "restaurant", phoneNumber = "0791234567", isActive = active, expectedUpdatedAt = expected };

        // Another Admin disables the branch commercially; a stale form saved afterwards is refused instead of re-enabling it.
        factory.Clock.Advance(TimeSpan.FromSeconds(1));
        var disabled = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{m.MerchantId}", c.Admin.AccessToken, Profile(false, seenAt));
        Assert.Equal(HttpStatusCode.OK, disabled.Status);
        var stale = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{m.MerchantId}", c.Admin.AccessToken, Profile(true, seenAt, "اسم قديم"));
        Assert.Equal(HttpStatusCode.Conflict, stale.Status);
        Assert.Equal("concurrent_update", stale.Code);
        Assert.Equal("merchant_changed", stale.Body.GetProperty("errors").GetProperty("expectedUpdatedAt")[0].GetString());
        var after = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{m.MerchantId}", c.Admin.AccessToken);
        Assert.False(after.Body.GetProperty("merchantActive").GetBoolean());
        Assert.Equal("متجر محدث", after.Body.GetProperty("storeName").GetString());

        // Commercially disabled: sign-in still works, quoting is refused with the blocker.
        using var client = factory.Client();
        var session = await client.LoginAsync(m.Username, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        var quote = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", session.AccessToken, new { destinationAreaId = c.Destination }, key: "");
        Assert.Equal("ordering_unavailable", quote.Code);
        Assert.Contains("merchant_inactive", quote.Body.GetProperty("errors").GetProperty("ordering").EnumerateArray().Select(e => e.GetString()));

        // Login access is the Identity status: disabling it revokes sessions but leaves the commercial flag alone.
        var fresh = after.Body.GetProperty("updatedAt").GetDateTimeOffset();
        var reenabled = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{m.MerchantId}", c.Admin.AccessToken, Profile(true, fresh));
        Assert.Equal(HttpStatusCode.OK, reenabled.Status);
        var locked = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{m.UserId}/status", c.Admin.AccessToken, new { isActive = false });
        Assert.Equal(HttpStatusCode.OK, locked.Status);
        Assert.True(locked.Body.GetProperty("revokedSessions").GetInt32() >= 1);
        var afterLock = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{m.MerchantId}", c.Admin.AccessToken);
        Assert.False(afterLock.Body.GetProperty("loginActive").GetBoolean());
        Assert.True(afterLock.Body.GetProperty("merchantActive").GetBoolean());
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CallAsync(HttpMethod.Get, "/api/v1/merchant/account", session.AccessToken)).Status);
        using var refused = await client.SendAsync(ApiClient.LoginRequest(m.Username, ApiClient.StrongPassword, ClientTypes.MerchantWeb, ShahmApiFactory.AdminOrigin));
        Assert.Equal(HttpStatusCode.Unauthorized, refused.StatusCode);
    }

    [Fact]
    public async Task An_older_branch_without_a_pickup_is_shown_honestly_and_can_be_given_one()
    {
        var c = await CatalogueAsync();
        var m = await factory.CreateMerchantAsync(c.Admin.AccessToken, c.Area);
        await factory.WithDbAsync(async db =>
        {
            await db.Set<MerchantPickupLocation>().Where(p => p.MerchantId == m.MerchantId).ExecuteDeleteAsync();
            return await db.Set<Merchant>().Where(x => x.Id == m.MerchantId).ExecuteUpdateAsync(x => x.SetProperty(y => y.CategoryCode, (string?)null));
        });
        var detail = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{m.MerchantId}", c.Admin.AccessToken);
        Assert.Equal(JsonValueKind.Null, detail.Body.GetProperty("pickup").ValueKind);
        Assert.Equal(JsonValueKind.Null, detail.Body.GetProperty("pickupAreaLabel").ValueKind);
        Assert.Equal(JsonValueKind.Null, detail.Body.GetProperty("categoryLabel").ValueKind);
        Assert.False(detail.Body.GetProperty("categorySelectable").GetBoolean());

        var given = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{m.MerchantId}/pickup", c.Admin.AccessToken,
            new { areaId = c.Sub, latitude = 31.96, longitude = 35.91, source = "openstreetmap" });
        Assert.True(given.Status == HttpStatusCode.OK, given.Raw);
        Assert.Equal(c.Sub, given.Body.GetProperty("pickup").GetProperty("areaId").GetGuid());
        Assert.Equal($"{c.AreaName} › {c.SubName}", given.Body.GetProperty("pickupAreaLabel").GetString());
        Assert.True(await factory.WithDbAsync(db => db.Set<AuditEvent>().AnyAsync(e => e.EventType == AuditTypes.MerchantPickupUpdated && e.ResourceId == m.MerchantId.ToString())));
        // Its null category is still preserved by an unrelated edit.
        var keep = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{m.MerchantId}", c.Admin.AccessToken,
            new { storeName = "فرع قديم", categoryCode = (string?)null, phoneNumber = "0791234567", isActive = true });
        Assert.Equal(HttpStatusCode.OK, keep.Status);
    }

    [Fact]
    public async Task Rename_keeps_the_ids_reserves_the_old_name_and_maps_conflicts()
    {
        var c = await CatalogueAsync();
        var m = await factory.CreateMerchantAsync(c.Admin.AccessToken, c.Area);
        var other = await factory.CreateMerchantAsync(c.Admin.AccessToken, c.Area);
        var numberBefore = await factory.WithDbAsync(db => db.Users.Where(u => u.Id == m.UserId).Select(u => u.UserNumber).SingleAsync());
        var newName = ApiClient.NewUsername("ren");
        var path = $"/api/v1/admin/merchants/{m.MerchantId}/username";

        var renamed = await factory.CallAsync(HttpMethod.Put, path, c.Admin.AccessToken, new { username = newName });
        Assert.Equal(HttpStatusCode.OK, renamed.Status);
        Assert.Equal(newName, renamed.Body.GetProperty("username").GetString());
        Assert.Equal(m.UserId, renamed.Body.GetProperty("userId").GetGuid());
        Assert.Equal(numberBefore, await factory.WithDbAsync(db => db.Users.Where(u => u.Id == m.UserId).Select(u => u.UserNumber).SingleAsync()));
        Assert.True(await factory.WithDbAsync(db => db.Set<UsernameReservation>().AnyAsync(r => r.NormalizedUsername == m.Username.ToLowerInvariant() && r.UserId == m.UserId)));

        // A case-only change is allowed; another account's name (any case) is refused; bad input is a field error.
        var cased = await factory.CallAsync(HttpMethod.Put, path, c.Admin.AccessToken, new { username = newName.ToUpperInvariant() });
        Assert.Equal(HttpStatusCode.OK, cased.Status);
        Assert.Equal("username_unavailable", (await factory.CallAsync(HttpMethod.Put, path, c.Admin.AccessToken, new { username = other.Username.ToUpperInvariant() })).Code);
        Assert.Equal(HttpStatusCode.BadRequest, (await factory.CallAsync(HttpMethod.Put, path, c.Admin.AccessToken, new { username = "" })).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{Guid.NewGuid()}/username", c.Admin.AccessToken, new { username = ApiClient.NewUsername("n") })).Status);

        // The new name signs in; the old one does not; the audit row names no credential.
        using var client = factory.Client();
        await client.LoginAsync(newName, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        using var old = await client.SendAsync(ApiClient.LoginRequest(m.Username, ApiClient.StrongPassword, ClientTypes.MerchantWeb, ShahmApiFactory.AdminOrigin));
        Assert.Equal(HttpStatusCode.Unauthorized, old.StatusCode);
        var changes = await factory.WithDbAsync(db => db.Set<AuditEvent>().Where(e => e.EventType == AuditTypes.UsernameChanged && e.ResourceId == m.MerchantId.ToString()).Select(e => e.Changes).ToListAsync());
        Assert.NotEmpty(changes);
        Assert.All(changes, ch => Assert.DoesNotContain("password", ch!, StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public async Task Branch_orders_counts_and_snapshots_are_separate_per_branch_and_survive_edits()
    {
        var c = await CatalogueAsync();
        var a = await factory.CreateMerchantAsync(c.Admin.AccessToken, c.Area);
        var b = await factory.CreateMerchantAsync(c.Admin.AccessToken, c.Area);
        await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{a.MerchantId}/coverage", c.Admin.AccessToken, new { action = "enable", areaIds = new[] { c.Destination } });
        await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{a.MerchantId}/pricing/{c.Destination}", c.Admin.AccessToken, new { deliveryFeeFils = 2500 });
        using var client = factory.Client();
        var session = await client.LoginAsync(a.Username, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        var numbers = new List<string>();
        for (var i = 0; i < 3; i++)
        {
            factory.Clock.Advance(TimeSpan.FromSeconds(1));
            var quote = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", session.AccessToken, new { destinationAreaId = c.Destination }, key: "");
            var order = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", session.AccessToken,
                new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = c.Destination, customerName = "عميل", customerPhone = "0791112223" });
            Assert.True(order.Status == HttpStatusCode.Created, order.Raw);
            numbers.Add(order.Body.GetProperty("orderNumber").GetString()!);
        }

        // Edits after the orders: price, store name and pickup change; the stored snapshots do not.
        await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{a.MerchantId}/pricing/{c.Destination}", c.Admin.AccessToken, new { deliveryFeeFils = 4000 });
        await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{a.MerchantId}", c.Admin.AccessToken, new { storeName = "اسم بعد الطلبات", categoryCode = "restaurant", phoneNumber = "0791234567", isActive = true });
        await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{a.MerchantId}/pickup", c.Admin.AccessToken, new { areaId = c.Sub, latitude = 31.97, longitude = 35.92, source = "openstreetmap" });

        var page = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{a.MerchantId}/orders?pageSize=2", c.Admin.AccessToken);
        Assert.Equal(HttpStatusCode.OK, page.Status);
        Assert.Equal(3, page.Body.GetProperty("total").GetInt32());
        Assert.Equal(3, page.Body.GetProperty("open").GetInt32());
        var items = page.Body.GetProperty("items").EnumerateArray().ToList();
        Assert.Equal([numbers[2], numbers[1]], items.Select(i => i.GetProperty("orderNumber").GetString()));
        Assert.All(items, i =>
        {
            Assert.StartsWith("SH-", i.GetProperty("orderNumber").GetString());
            Assert.Equal(2500, i.GetProperty("deliveryFeeFils").GetInt64());
            Assert.Equal("pending_dispatch", i.GetProperty("status").GetString());
            Assert.False(i.TryGetProperty("customerPhone", out _));
            Assert.False(i.TryGetProperty("customerName", out _));
        });
        var second = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{a.MerchantId}/orders?page=2&pageSize=2", c.Admin.AccessToken);
        Assert.Equal([numbers[0]], second.Body.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("orderNumber").GetString()));
        Assert.Equal(1, await factory.WithDbAsync(db => db.Database.SqlQuery<int>($"SELECT count(DISTINCT merchant_name_snapshot)::int AS \"Value\" FROM orders.orders WHERE merchant_id = {a.MerchantId}").SingleAsync()));

        // The detail and directory carry the same totals; branch B has none and sees none of A's.
        var detail = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{a.MerchantId}", c.Admin.AccessToken);
        Assert.Equal(3, detail.Body.GetProperty("orderCount").GetInt32());
        Assert.Equal(3, detail.Body.GetProperty("openOrderCount").GetInt32());
        var other = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{b.MerchantId}/orders", c.Admin.AccessToken);
        Assert.Equal(0, other.Body.GetProperty("total").GetInt32());
        Assert.Empty(other.Body.GetProperty("items").EnumerateArray());
        var row = (await DirectoryAsync(c.Admin, "?q=" + Uri.EscapeDataString("اسم بعد الطلبات"))).Body.GetProperty("items")[0];
        Assert.Equal(3, row.GetProperty("orderCount").GetInt32());
        Assert.Equal(HttpStatusCode.BadRequest, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{a.MerchantId}/orders?pageSize=51", c.Admin.AccessToken)).Status);
    }

    [Fact]
    public async Task Copy_modes_are_bound_to_the_preview_never_touch_coverage_and_appear_in_history()
    {
        var c = await CatalogueAsync();
        var extra = await factory.CreateAreaAsync(c.Admin.AccessToken, c.Gov, "إضافية " + Guid.NewGuid().ToString("N")[..6]);
        var targetOnly = await factory.CreateAreaAsync(c.Admin.AccessToken, c.Gov, "هدف فقط " + Guid.NewGuid().ToString("N")[..6]);
        var source = await factory.CreateMerchantAsync(c.Admin.AccessToken, c.Area);
        var target = await factory.CreateMerchantAsync(c.Admin.AccessToken, c.Area);
        async Task Price(Guid merchant, Guid area, long fee) =>
            Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchant}/pricing/{area}", c.Admin.AccessToken, new { deliveryFeeFils = fee })).Status);
        await Price(source.MerchantId, c.Destination, 3000);
        await Price(source.MerchantId, extra, 2000);
        await Price(target.MerchantId, c.Destination, 2500); // differs from the source
        await Price(target.MerchantId, targetOnly, 1500);
        await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{source.MerchantId}/coverage", c.Admin.AccessToken, new { action = "enable", areaIds = new[] { c.Destination, extra } });
        var copyBase = $"/api/v1/admin/merchants/{target.MerchantId}/pricing/copy";

        // fill_missing: the different target price is kept, the missing one is added.
        var fill = await factory.CallAsync(HttpMethod.Post, copyBase + "/preview", c.Admin.AccessToken, new { sourceMerchantId = source.MerchantId, mode = "fill_missing" });
        Assert.Equal("fill_missing", fill.Body.GetProperty("mode").GetString());
        Assert.Equal(1, fill.Body.GetProperty("new").GetInt32());
        Assert.Equal(1, fill.Body.GetProperty("kept").GetInt32());
        Assert.Equal(0, fill.Body.GetProperty("updated").GetInt32());
        var version = fill.Body.GetProperty("planVersion").GetString();
        // The fill preview cannot confirm an overwrite (the version covers the mode).
        var crossed = await factory.CallAsync(HttpMethod.Post, copyBase, c.Admin.AccessToken, new { sourceMerchantId = source.MerchantId, planVersion = version, mode = "overwrite" });
        Assert.Equal("preview_outdated", crossed.Code);
        var committed = await factory.CallAsync(HttpMethod.Post, copyBase, c.Admin.AccessToken, new { sourceMerchantId = source.MerchantId, planVersion = version, mode = "fill_missing" });
        Assert.Equal(HttpStatusCode.OK, committed.Status);
        var pricing = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{target.MerchantId}/pricing", c.Admin.AccessToken);
        long? Fee(Guid area) => pricing.Body.GetProperty("rows").EnumerateArray().Where(r => r.GetProperty("areaId").GetGuid() == area)
            .Select(r => r.GetProperty("deliveryFeeFils").ValueKind == JsonValueKind.Null ? (long?)null : r.GetProperty("deliveryFeeFils").GetInt64()).Single();
        Assert.Equal(2500, Fee(c.Destination));
        Assert.Equal(2000, Fee(extra));
        Assert.Equal(1500, Fee(targetOnly));
        Assert.Equal(0, pricing.Body.GetProperty("counters").GetProperty("covered").GetInt32()); // coverage never copied

        // A stale overwrite preview is refused after a price change; a fresh one replaces the differing price only.
        // One fake-clock second separates the two copies: the history orders by time, and two copies at the same
        // instant would fall back to the random id and make "newest first" below flaky.
        factory.Clock.Advance(TimeSpan.FromSeconds(1));
        var over =await factory.CallAsync(HttpMethod.Post, copyBase + "/preview", c.Admin.AccessToken, new { sourceMerchantId = source.MerchantId, mode = "overwrite" });
        Assert.Equal(1, over.Body.GetProperty("updated").GetInt32());
        await Price(source.MerchantId, extra, 2500);
        Assert.Equal("preview_outdated", (await factory.CallAsync(HttpMethod.Post, copyBase, c.Admin.AccessToken,
            new { sourceMerchantId = source.MerchantId, planVersion = over.Body.GetProperty("planVersion").GetString(), mode = "overwrite" })).Code);
        // Without a mode the server keeps its original (overwrite) behaviour.
        var legacy = await factory.CallAsync(HttpMethod.Post, copyBase + "/preview", c.Admin.AccessToken, new { sourceMerchantId = source.MerchantId });
        Assert.Equal("overwrite", legacy.Body.GetProperty("mode").GetString());
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Post, copyBase, c.Admin.AccessToken,
            new { sourceMerchantId = source.MerchantId, planVersion = legacy.Body.GetProperty("planVersion").GetString() })).Status);
        pricing = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{target.MerchantId}/pricing", c.Admin.AccessToken);
        Assert.Equal(3000, Fee(c.Destination));
        Assert.Equal(2500, Fee(extra));
        Assert.Equal(1500, Fee(targetOnly));
        Assert.Equal("mode_invalid", (await factory.CallAsync(HttpMethod.Post, copyBase + "/preview", c.Admin.AccessToken, new { sourceMerchantId = source.MerchantId, mode = "replace_all" }))
            .Body.GetProperty("errors").GetProperty("mode")[0].GetString());

        // History: newest first, bounded, the source's current name; an older audit row without a mode is reported honestly.
        await factory.WithDbAsync(async db =>
        {
            db.Set<AuditEvent>().Add(new AuditEvent
            {
                Id = Guid.NewGuid(), EventType = AuditTypes.PricesCopied, Outcome = AuditTypes.Success, ResourceType = "merchant",
                ResourceId = target.MerchantId.ToString("D"), OccurredAt = factory.Clock.GetUtcNow().AddDays(-1),
                Changes = JsonSerializer.Serialize(new { sourceMerchantId = source.MerchantId, New = 4, Updated = 1, Unchanged = 0 }),
            });
            return await db.SaveChangesAsync();
        });
        var history = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{target.MerchantId}/pricing/copy-history?limit=10", c.Admin.AccessToken);
        Assert.Equal(HttpStatusCode.OK, history.Status);
        var entries = history.Body.EnumerateArray().ToList();
        Assert.Equal(3, entries.Count);
        Assert.Equal("overwrite", entries[0].GetProperty("mode").GetString());
        Assert.Equal("fill_missing", entries[1].GetProperty("mode").GetString());
        Assert.Equal(1, entries[1].GetProperty("kept").GetInt32());
        Assert.Equal(JsonValueKind.Null, entries[2].GetProperty("mode").ValueKind);
        Assert.Equal(4, entries[2].GetProperty("new").GetInt32());
        Assert.All(entries, e => Assert.Equal(source.MerchantId, e.GetProperty("sourceMerchantId").GetGuid()));
        Assert.DoesNotContain("changes", history.Raw, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(HttpStatusCode.BadRequest, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{target.MerchantId}/pricing/copy-history?limit=51", c.Admin.AccessToken)).Status);
    }

    [Fact]
    public async Task A_copy_after_a_quote_never_changes_the_quoted_fee()
    {
        var c = await CatalogueAsync();
        var source = await factory.CreateMerchantAsync(c.Admin.AccessToken, c.Area);
        var target = await factory.CreateMerchantAsync(c.Admin.AccessToken, c.Area);
        await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{target.MerchantId}/coverage", c.Admin.AccessToken, new { action = "enable", areaIds = new[] { c.Destination } });
        await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{target.MerchantId}/pricing/{c.Destination}", c.Admin.AccessToken, new { deliveryFeeFils = 2000 });
        await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{source.MerchantId}/pricing/{c.Destination}", c.Admin.AccessToken, new { deliveryFeeFils = 5000 });
        using var client = factory.Client();
        var session = await client.LoginAsync(target.Username, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        var quote = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", session.AccessToken, new { destinationAreaId = c.Destination }, key: "");
        Assert.Equal(2000, quote.Body.GetProperty("deliveryFeeFils").GetInt64());

        var preview = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/merchants/{target.MerchantId}/pricing/copy/preview", c.Admin.AccessToken, new { sourceMerchantId = source.MerchantId, mode = "overwrite" });
        await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/merchants/{target.MerchantId}/pricing/copy", c.Admin.AccessToken,
            new { sourceMerchantId = source.MerchantId, planVersion = preview.Body.GetProperty("planVersion").GetString(), mode = "overwrite" });
        var order = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", session.AccessToken,
            new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = c.Destination });
        Assert.Equal(HttpStatusCode.Created, order.Status);
        Assert.Equal(2000, order.Body.GetProperty("deliveryFeeFils").GetInt64());
        var next = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", session.AccessToken, new { destinationAreaId = c.Destination }, key: "");
        Assert.Equal(5000, next.Body.GetProperty("deliveryFeeFils").GetInt64());
    }
}
