using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Accounts.Domain;

namespace Shahm.IntegrationTests;

/// <summary>
/// The approved order of the two account directories (D-A119): Captains by full name then user ID, Merchants by store
/// name then branch ID, sorted in SQL with one Arabic collation after the filters and before the page. The wallet list
/// and the branch pickers call these same routes; the older array routes must return the same first rows.
/// </summary>
public sealed class DirectoryNameOrderTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    /// <summary>
    /// Names in the expected order. «مكرر» takes rows 8 to 13, so equal names cross the end of page 1. Byte order
    /// would put «أحمد» before «إبراهيم» and "Zaid" before "adam"; a Latin-first locale would put "adam" first.
    /// </summary>
    private static readonly string[] Expected =
    [
        "آدم", "إبراهيم", "أحمد", "احمد", "بدر", "خالد", "سامي",
        "مكرر", "مكرر", "مكرر", "مكرر", "مكرر", "مكرر",
        "يوسف", "adam", "Adam", "Omar", "Zaid",
    ];

    private sealed record Row(Guid Id, string Name);

    /// <summary>The expected rows: the names above, with equal names in ascending ID order as PostgreSQL compares IDs.</summary>
    private static Row[] InOrder(IEnumerable<Row> rows) =>
        [.. rows.OrderBy(r => Array.IndexOf(Expected, r.Name)).ThenBy(r => r.Id.ToString("D"), StringComparer.Ordinal)];

    private async Task<JsonElement> GetAsync(string path, SignedIn admin)
    {
        var result = await factory.CallAsync(HttpMethod.Get, path, admin.AccessToken);
        Assert.True(result.Status == HttpStatusCode.OK, $"{path}: {result.Raw}");
        return result.Body;
    }

    private static Row[] Rows(JsonElement array, string id, string name) =>
        [.. array.EnumerateArray().Select(r => new Row(r.GetProperty(id).GetGuid(), r.GetProperty(name).GetString()!))];

    /// <summary>Reads pages 1 to 3 and checks the counts, the exact order, and that no row repeats or is missing.</summary>
    private async Task AssertPagesAsync(string path, string id, string name, Row[] expected, SignedIn admin)
    {
        var seen = new List<Row>();
        for (var number = 1; number <= 3; number++)
        {
            var page = await GetAsync($"{path}&page={number}", admin);
            var rows = Rows(page.GetProperty("items"), id, name);
            Assert.Equal(Math.Clamp(expected.Length - (number - 1) * 10, 0, 10), rows.Length);
            Assert.Equal(rows.Length, page.GetProperty("returnedCount").GetInt32());
            Assert.Equal(expected.Length, page.GetProperty("total").GetInt32());
            Assert.Equal(10, page.GetProperty("pageSize").GetInt32());
            seen.AddRange(rows);
        }
        Assert.Equal(expected, seen);
        Assert.Equal(expected.Length, seen.Select(r => r.Id).Distinct().Count());
    }

    [Fact]
    public async Task Captains_sort_by_full_name_then_user_id_in_every_shared_read()
    {
        var admin = await factory.AdminAsync();
        var tag = ApiClient.NewUsername("ord");
        var created = new List<Row>();
        // Created from the last name to the first, so registration order is the reverse of the approved one.
        foreach (var name in Expected.Reverse())
        {
            factory.Clock.Advance(TimeSpan.FromSeconds(1));
            var result = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
                new { username = $"{tag}_{created.Count}", password = ApiClient.StrongPassword, fullName = name, phoneNumber = $"07811000{created.Count:00}" });
            Assert.True(result.Status == HttpStatusCode.Created, result.Raw);
            created.Add(new Row(result.Body.GetProperty("userId").GetGuid(), name));
        }
        var expected = InOrder(created);
        const string directory = "/api/v1/admin/captains/directory";
        await AssertPagesAsync($"{directory}?q={tag}", "userId", "fullName", expected, admin);

        // Filters run before the sort and the page: only the switched-off rows are counted and ordered.
        var off = expected.Where((_, i) => i % 2 == 1).ToArray();
        var offIds = off.Select(r => r.Id).ToArray();
        await factory.WithDbAsync(db => db.Users.Where(u => offIds.Contains(u.Id)).ExecuteUpdateAsync(s => s.SetProperty(u => u.IsActive, false)));
        await AssertPagesAsync($"{directory}?q={tag}&status=inactive", "userId", "fullName", off, admin);

        // The older array route is the first page of the same order, without a filter.
        var first = Rows((await GetAsync(directory, admin)).GetProperty("items"), "userId", "fullName");
        Assert.Equal(10, first.Length);
        Assert.Equal(first, Rows(await GetAsync("/api/v1/admin/captains", admin), "userId", "fullName"));
    }

    [Fact]
    public async Task Merchants_sort_by_store_name_then_branch_id_in_every_shared_read()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        // The search matches the pickup area, so the store names can be exactly the names under test.
        var tag = "ترتيب" + Guid.NewGuid().ToString("N")[..8];
        var area = await factory.CreateAreaAsync(admin.AccessToken, gov, tag);
        var created = new List<Row>();
        foreach (var name in Expected.Reverse())
        {
            factory.Clock.Advance(TimeSpan.FromSeconds(1));
            var result = await factory.CreateMerchantAsync(admin.AccessToken, area);
            await factory.WithDbAsync(db => db.Set<Merchant>().Where(m => m.Id == result.MerchantId).ExecuteUpdateAsync(s => s.SetProperty(m => m.StoreName, name)));
            created.Add(new Row(result.MerchantId, name));
        }
        var expected = InOrder(created);
        const string directory = "/api/v1/admin/merchants/directory";
        var search = $"{directory}?q={Uri.EscapeDataString(tag)}";
        await AssertPagesAsync(search, "merchantId", "storeName", expected, admin);

        var off = expected.Where((_, i) => i % 2 == 1).ToArray();
        var offIds = off.Select(r => r.Id).ToArray();
        await factory.WithDbAsync(db => db.Set<Merchant>().Where(m => offIds.Contains(m.Id)).ExecuteUpdateAsync(s => s.SetProperty(m => m.IsActive, false)));
        await AssertPagesAsync(search + "&status=inactive", "merchantId", "storeName", off, admin);

        var first = Rows((await GetAsync(directory, admin)).GetProperty("items"), "merchantId", "storeName");
        Assert.Equal(10, first.Length);
        Assert.Equal(first, Rows(await GetAsync("/api/v1/admin/merchants", admin), "merchantId", "storeName"));
    }
}
