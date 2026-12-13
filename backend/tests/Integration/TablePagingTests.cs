using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Audit;

namespace Shahm.IntegrationTests;

/// <summary>
/// D-A119 on the live lists other than the account directories: ten rows per answer, filters applied in the
/// query before the page is cut, real counts, an empty page past the end, and the order each list had before.
/// </summary>
public sealed class TablePagingTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private sealed record World(SignedIn Admin, Guid Gov, Guid Pickup, Guid Destination, Guid MerchantId, SignedIn Merchant);

    private async Task<World> WorldAsync()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var destination = await factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        var (merchantId, _, username) = await factory.CreateMerchantAsync(admin.AccessToken, pickup);
        await OkAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", admin, new { action = "enable", areaIds = new[] { destination } });
        await OkAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{destination}", admin, new { deliveryFeeFils = 2500, isActive = true });
        using var client = factory.Client();
        return new World(admin, gov, pickup, destination, merchantId, await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.MerchantWeb));
    }

    private async Task<JsonElement> OkAsync(HttpMethod method, string path, SignedIn who, object? body = null)
    {
        var result = await factory.CallAsync(method, path, who.AccessToken, body);
        Assert.True(result.Status == HttpStatusCode.OK, $"{method} {path}: {result.Raw}");
        return result.Body;
    }

    private Task<JsonElement> GetAsync(string path, SignedIn who) => OkAsync(HttpMethod.Get, path, who);

    /// <summary>Creates <paramref name="count"/> orders one second apart through the API; oldest first.</summary>
    private async Task<List<Guid>> OrdersAsync(World w, int count)
    {
        var ids = new List<Guid>();
        for (var i = 0; i < count; i++)
        {
            factory.Clock.Advance(TimeSpan.FromSeconds(1));
            var quote = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", w.Merchant.AccessToken, new { destinationAreaId = w.Destination }, key: "");
            var order = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", w.Merchant.AccessToken,
                new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = w.Destination });
            Assert.True(order.Status == HttpStatusCode.Created, order.Raw);
            ids.Add(order.Body.GetProperty("orderId").GetGuid());
        }
        return ids;
    }

    private static Guid[] Ids(JsonElement page, string id, string list = "items") =>
        [.. page.GetProperty(list).EnumerateArray().Select(r => r.GetProperty(id).GetGuid())];

    /// <summary>The envelope of D-A119: ten-row pages whose count is the rows actually present.</summary>
    private static void AssertPage(JsonElement page, int number, int returned, int total, string list = "items")
    {
        Assert.Equal(number, page.GetProperty("page").GetInt32());
        Assert.Equal(10, page.GetProperty("pageSize").GetInt32());
        Assert.Equal(returned, page.GetProperty("returnedCount").GetInt32());
        Assert.Equal(returned, page.GetProperty(list).GetArrayLength());
        Assert.Equal(total, page.GetProperty("total").GetInt32());
    }

    private async Task AssertInvalidAsync(string path, SignedIn who, string field, string code)
    {
        var result = await factory.CallAsync(HttpMethod.Get, path, who.AccessToken);
        Assert.Equal(HttpStatusCode.BadRequest, result.Status);
        Assert.Equal(code, result.Body.GetProperty("errors").GetProperty(field)[0].GetString());
    }

    [Fact]
    public async Task Order_lists_page_by_ten_filter_before_the_page_and_stay_inside_the_branch()
    {
        var w = await WorldAsync();
        var other = await WorldAsync();
        var ids = await OrdersAsync(w, 12);
        await OrdersAsync(other, 1);
        // The two oldest orders are with a Captain: they are past the first ten rows of the unfiltered list.
        await factory.WithDbAsync(db => db.Set<Order>().Where(o => o.Id == ids[0] || o.Id == ids[1])
            .ExecuteUpdateAsync(s => s.SetProperty(o => o.Status, OrderStatuses.HeadingToPickup)));
        await factory.WithDbAsync(db => db.Set<Order>().Where(o => o.Id == ids[2]).ExecuteUpdateAsync(s => s.SetProperty(o => o.Status, OrderStatuses.Delivered)));
        var newest = ids.AsEnumerable().Reverse().ToArray();

        // Merchant portal: newest first.
        const string own = "/api/v1/merchant/orders/directory";
        var first = await GetAsync(own, w.Merchant);
        AssertPage(first, 1, 10, 12);
        Assert.Equal(newest[..10], Ids(first, "orderId"));
        var second = await GetAsync(own + "?page=2", w.Merchant);
        AssertPage(second, 2, 2, 12);
        Assert.Equal(newest[10..], Ids(second, "orderId"));
        AssertPage(await GetAsync(own + "?page=3", w.Merchant), 3, 0, 12);
        var active = await GetAsync(own + "?group=active", w.Merchant);
        AssertPage(active, 1, 2, 2);
        Assert.Equal([ids[1], ids[0]], Ids(active, "orderId"));
        AssertPage(await GetAsync(own + "?group=waiting", w.Merchant), 1, 9, 9);
        AssertPage(await GetAsync(own, other.Merchant), 1, 1, 1);
        Assert.Equal(newest[..10], Array.ConvertAll([.. (await GetAsync("/api/v1/merchant/orders", w.Merchant)).EnumerateArray()], o => o.GetProperty("orderId").GetGuid()));
        await AssertInvalidAsync(own + "?page=0", w.Merchant, "page", "page_invalid");
        await AssertInvalidAsync(own + "?page=999999999", w.Merchant, "page", "page_too_large");
        await AssertInvalidAsync(own + "?group=late", w.Merchant, "group", "group_invalid");

        // Admin branch history: the same order, ten at most.
        var branch = $"/api/v1/admin/merchants/{w.MerchantId}/orders";
        var history = await GetAsync(branch, w.Admin);
        AssertPage(history, 1, 10, 12);
        Assert.Equal(11, history.GetProperty("open").GetInt32());
        Assert.Equal(newest[..10], Ids(history, "orderId"));
        Assert.Equal(newest[10..], Ids(await GetAsync(branch + "?page=2", w.Admin), "orderId"));
        await AssertInvalidAsync(branch + "?pageSize=11", w.Admin, "pageSize", "pageSize_too_large");

        // Dispatch queue: both branches together, oldest first, waiting orders only.
        const string queue = "/api/v1/admin/orders/directory";
        var page = await GetAsync(queue, w.Admin);
        var total = page.GetProperty("total").GetInt32();
        AssertPage(page, 1, Math.Min(10, total), total);
        var seen = new List<JsonElement>();
        for (var p = 1; p <= (total + 9) / 10; p++) seen.AddRange((await GetAsync($"{queue}?page={p}", w.Admin)).GetProperty("items").EnumerateArray());
        Assert.Equal(total, seen.Select(o => o.GetProperty("orderId").GetGuid()).Distinct().Count());
        var mine = seen.Where(o => o.GetProperty("merchantId").GetGuid() == w.MerchantId).Select(o => o.GetProperty("orderId").GetGuid());
        Assert.Equal(ids[3..], mine);
        Assert.Equal(seen.Select(o => o.GetProperty("createdAt").GetDateTimeOffset()).Order(), seen.Select(o => o.GetProperty("createdAt").GetDateTimeOffset()));
        AssertPage(await GetAsync(queue + "?status=offered_privately", w.Admin), 1, 0, 0);
        Assert.Equal(Ids(page, "orderId"), Array.ConvertAll([.. (await GetAsync("/api/v1/admin/orders", w.Admin)).EnumerateArray()], o => o.GetProperty("orderId").GetGuid()));
        await AssertInvalidAsync(queue + "?status=delivered", w.Admin, "status", "status_invalid");
        await AssertInvalidAsync(queue + "?page=x", w.Admin, "page", "page_invalid");
    }

    [Fact]
    public async Task Registration_queue_pages_by_ten_with_the_real_total_per_status()
    {
        var admin = await factory.AdminAsync();
        const string path = "/api/v1/admin/captain-registration-requests";
        var ids = new List<Guid>();
        for (var i = 0; i < 12; i++)
        {
            factory.Clock.Advance(TimeSpan.FromMinutes(20)); // clear of the public submission limits
            var sent = await CaptainRegistrationTests.SubmitAsync(factory, CaptainRegistrationTests.Body(ApiClient.NewUsername("app")),
                CaptainRegistrationTests.NewProof(), Guid.NewGuid().ToString());
            Assert.True(sent.Status == HttpStatusCode.Created, sent.Raw);
            ids.Add(sent.Body.GetProperty("requestId").GetGuid());
        }
        admin = await factory.AdminAsync();
        var first = await GetAsync(path + "/directory", admin);
        AssertPage(first, 1, 10, 12);
        Assert.Equal(ids[..10], Ids(first, "requestId"));
        var second = await GetAsync(path + "/directory?status=pending&page=2", admin);
        AssertPage(second, 2, 2, 12);
        Assert.Equal(ids[10..], Ids(second, "requestId"));
        Assert.Equal(10, (await GetAsync(path, admin)).GetArrayLength());

        await OkAsync(HttpMethod.Post, $"{path}/{ids[3]}/reject", admin);
        factory.Clock.Advance(TimeSpan.FromSeconds(1));
        await OkAsync(HttpMethod.Post, $"{path}/{ids[0]}/reject", admin);
        AssertPage(await GetAsync(path + "/directory", admin), 1, 10, 10);
        AssertPage(await GetAsync(path + "/directory?page=2", admin), 2, 0, 10);
        var rejected = await GetAsync(path + "/directory?status=rejected", admin);
        AssertPage(rejected, 1, 2, 2);
        Assert.Equal([ids[0], ids[3]], Ids(rejected, "requestId")); // newest decision first
        await AssertInvalidAsync(path + "/directory?status=unknown", admin, "status", "status_invalid");
        await AssertInvalidAsync(path + "/directory?page=-1", admin, "page", "page_invalid");
    }

    [Fact]
    public async Task Offer_candidates_page_by_ten_with_eligible_captains_first_and_a_search()
    {
        var w = await WorldAsync();
        var order = (await OrdersAsync(w, 1))[0];
        var tag = ApiClient.NewUsername("pick");
        Guid ready = default;
        for (var i = 0; i < 12; i++)
        {
            var username = $"{tag}_{i}";
            var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", w.Admin.AccessToken,
                new { username, password = ApiClient.StrongPassword, fullName = $"كابتن {i:00}", phoneNumber = $"07911100{i:00}" });
            Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
            if (i != 11) continue;
            // Only the last one by name can take work; it must still lead the first page.
            ready = created.Body.GetProperty("userId").GetGuid();
            using var client = factory.Client();
            var session = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
            await OkAsync(HttpMethod.Put, "/api/v1/captain/availability", session, new { isAvailable = true });
            await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/location", session.AccessToken, new
            {
                latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude, accuracyMeters = 20, capturedAt = factory.Clock.GetUtcNow(),
            }, key: "");
        }
        var path = $"/api/v1/admin/orders/{order}/offer-candidates";
        var first = await GetAsync($"{path}?q={tag}", w.Admin);
        AssertPage(first, 1, 10, 12, "candidates");
        Assert.Equal(1, first.GetProperty("eligibleTotal").GetInt32());
        Assert.True(first.GetProperty("offerable").GetBoolean());
        Assert.Equal(ready, Ids(first, "captainUserId", "candidates")[0]);
        var second = await GetAsync($"{path}?q={tag}&page=2", w.Admin);
        AssertPage(second, 2, 2, 12, "candidates");
        Assert.Empty(Ids(first, "captainUserId", "candidates").Intersect(Ids(second, "captainUserId", "candidates")));
        AssertPage(await GetAsync($"{path}?q={Uri.EscapeDataString("٠٧٩١١١٠٠٠٣")}", w.Admin), 1, 1, 1, "candidates");
        AssertPage(await GetAsync($"{path}?q={Uri.EscapeDataString("%")}", w.Admin), 1, 0, 0, "candidates");
        await AssertInvalidAsync($"{path}?page=0", w.Admin, "page", "page_invalid");
        await AssertInvalidAsync($"{path}?q={new string('a', 101)}", w.Admin, "q", "q_too_long");
    }

    [Fact]
    public async Task Pricing_table_pages_by_ten_with_catalogue_counters_and_the_same_rows_as_the_full_list()
    {
        var w = await WorldAsync();
        var tag = "حي" + Guid.NewGuid().ToString("N")[..6];
        var parent = await factory.CreateAreaAsync(w.Admin.AccessToken, w.Gov, tag + " أ");
        for (var i = 0; i < 10; i++) await factory.CreateAreaAsync(w.Admin.AccessToken, w.Gov, $"تفرع {9 - i}", parentId: parent);
        var stopped = await factory.CreateAreaAsync(w.Admin.AccessToken, w.Gov, tag + " ب", active: false);
        await OkAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{w.MerchantId}/coverage", w.Admin, new { action = "enable", areaIds = new[] { parent, stopped } });
        await OkAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{w.MerchantId}/pricing/{parent}", w.Admin, new { deliveryFeeFils = 1500, isActive = false });
        await OkAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{w.MerchantId}/pricing/{stopped}", w.Admin, new { deliveryFeeFils = 1500, isActive = true });

        var full = await GetAsync($"/api/v1/admin/merchants/{w.MerchantId}/pricing", w.Admin);
        var rows = full.GetProperty("rows").EnumerateArray().ToList();
        var path = $"/api/v1/admin/merchants/{w.MerchantId}/pricing/directory";

        // Every page together is exactly the full list, row for row, with the same counters.
        var paged = new List<JsonElement>();
        for (var p = 1; p <= (rows.Count + 9) / 10; p++)
        {
            var page = await GetAsync($"{path}?page={p}", w.Admin);
            AssertPage(page, p, Math.Min(10, rows.Count - (p - 1) * 10), rows.Count);
            Assert.Equal(full.GetProperty("counters").GetRawText(), page.GetProperty("counters").GetRawText());
            paged.AddRange(page.GetProperty("items").EnumerateArray());
        }
        Assert.Equal(rows.Select(r => r.GetRawText()), paged.Select(r => r.GetRawText()));

        // The search reads the whole label, so a parent's name finds its subdivisions.
        AssertPage(await GetAsync($"{path}?q={Uri.EscapeDataString(tag)}", w.Admin), 1, 10, 12);
        AssertPage(await GetAsync($"{path}?q={Uri.EscapeDataString(tag)}&page=2", w.Admin), 2, 2, 12);
        AssertPage(await GetAsync($"{path}?q={Uri.EscapeDataString("_")}", w.Admin), 1, 0, 0);
        foreach (var (filter, keep) in new (string, Func<JsonElement, bool>)[]
        {
            ("covered", r => r.GetProperty("covered").GetBoolean()),
            ("uncovered", r => !r.GetProperty("covered").GetBoolean()),
            ("priced", r => r.GetProperty("priceActive").ValueKind == JsonValueKind.True),
            ("unpriced", r => r.GetProperty("priceActive").ValueKind != JsonValueKind.True),
            ("orderable", r => r.GetProperty("orderable").GetBoolean()),
        })
        {
            var expected = rows.Where(keep).Select(r => r.GetProperty("areaId").GetGuid()).ToArray();
            var page = await GetAsync($"{path}?filter={filter}", w.Admin);
            AssertPage(page, 1, Math.Min(10, expected.Length), expected.Length);
            Assert.Equal(expected.Take(10), Ids(page, "areaId"));
            Assert.Equal(rows.Count, page.GetProperty("counters").GetProperty("destinations").GetInt32());
        }
        await AssertInvalidAsync(path + "?filter=cheap", w.Admin, "filter", "filter_invalid");
        await AssertInvalidAsync(path + "?page=0", w.Admin, "page", "page_invalid");
        Assert.Equal(HttpStatusCode.NotFound, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{Guid.NewGuid()}/pricing/directory", w.Admin.AccessToken)).Status);
    }

    [Fact]
    public async Task Price_copy_history_pages_by_ten_newest_first()
    {
        var w = await WorldAsync();
        var start = factory.Clock.GetUtcNow();
        await factory.WithDbAsync(async db =>
        {
            for (var i = 0; i < 11; i++)
                db.Add(new AuditEvent
                {
                    Id = Guid.NewGuid(), EventType = AuditTypes.PricesCopied, Outcome = AuditTypes.Success, ResourceType = "merchant",
                    ResourceId = w.MerchantId.ToString("D"), OccurredAt = start.AddSeconds(i), Changes = $$"""{"new":{{i}},"updated":0,"unchanged":0}""",
                });
            return await db.SaveChangesAsync();
        });
        var path = $"/api/v1/admin/merchants/{w.MerchantId}/pricing/copy-history";
        var first = await GetAsync(path + "/directory", w.Admin);
        AssertPage(first, 1, 10, 11);
        Assert.Equal(Enumerable.Range(1, 10).Reverse(), first.GetProperty("items").EnumerateArray().Select(h => h.GetProperty("new").GetInt32()));
        AssertPage(await GetAsync(path + "/directory?page=2", w.Admin), 2, 1, 11);
        Assert.Equal(10, (await GetAsync(path, w.Admin)).GetArrayLength());
        await AssertInvalidAsync(path + "?limit=11", w.Admin, "limit", "limit_invalid");
        await AssertInvalidAsync(path + "/directory?page=0", w.Admin, "page", "page_invalid");
    }

    [Fact]
    public async Task A_name_search_with_a_digit_does_not_match_every_phone_with_that_digit()
    {
        var w = await WorldAsync();
        var tag = "مطعم" + Guid.NewGuid().ToString("N")[..6] + " 7";
        await factory.WithDbAsync(db => db.Set<Merchant>().Where(m => m.Id == w.MerchantId).ExecuteUpdateAsync(s => s.SetProperty(m => m.StoreName, tag)));
        await factory.CreateMerchantAsync(w.Admin.AccessToken, w.Pickup); // its phone also contains a 7
        var found = await GetAsync($"/api/v1/admin/merchants/directory?q={Uri.EscapeDataString(tag)}", w.Admin);
        Assert.Equal([w.MerchantId], Ids(found, "merchantId"));
        Assert.Equal(1, found.GetProperty("total").GetInt32());
    }
}
