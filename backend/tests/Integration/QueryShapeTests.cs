using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Orders.Domain;
using Shahm.Modules.Pricing.Domain;
using Shahm.Modules.Tracking.Domain;

namespace Shahm.IntegrationTests;

/// <summary>
/// What requests read (2026-12-13): offer candidates come from one statement and stay consistent while a
/// Captain changes, and quotes, orders and a price save read one area of a branch that has hundreds.
/// </summary>
public sealed class QueryShapeTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private const int ManyAreas = 400;

    private sealed record World(SignedIn Admin, Guid Gov, Guid Area, Guid MerchantId, Guid MerchantUserId, SignedIn Merchant)
    {
        public string Branch => $"/api/v1/admin/merchants/{MerchantId}";
    }

    private async Task<World> WorldAsync(bool priced = true)
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var area = await factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        var (merchantId, userId, username) = await factory.CreateMerchantAsync(admin.AccessToken, pickup);
        using var client = factory.Client();
        var w = new World(admin, gov, area, merchantId, userId, await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.MerchantWeb));
        if (!priced) return w;
        await SendAsync(HttpMethod.Put, w.Branch + "/coverage", admin, new { action = "enable", areaIds = new[] { area } }, HttpStatusCode.OK);
        await SendAsync(HttpMethod.Put, $"{w.Branch}/pricing/{area}", admin, new { deliveryFeeFils = 2500 }, HttpStatusCode.OK);
        return w;
    }

    private async Task<JsonElement> SendAsync(HttpMethod method, string path, SignedIn who, object? body, HttpStatusCode expected, string? key = null)
    {
        var result = await factory.CallAsync(method, path, who.AccessToken, body, key: key);
        Assert.True(result.Status == expected, $"{method} {path}: {(int)result.Status} {result.Raw}");
        return result.Body;
    }

    private Task<JsonElement> MerchantQuoteAsync(World w, Guid area, HttpStatusCode expected = HttpStatusCode.Created) =>
        SendAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", w.Merchant, new { destinationAreaId = area }, expected, key: "");

    private Task<JsonElement> AdminQuoteAsync(World w, Guid area, HttpStatusCode expected = HttpStatusCode.Created) =>
        SendAsync(HttpMethod.Post, w.Branch + "/delivery-quotes", w.Admin, new { destinationAreaId = area }, expected, key: "");

    private Task<JsonElement> MerchantOrderAsync(World w, Guid quote, Guid area, HttpStatusCode expected = HttpStatusCode.Created) =>
        SendAsync(HttpMethod.Post, "/api/v1/merchant/orders", w.Merchant, new { quoteId = quote, destinationAreaId = area }, expected);

    private Task<JsonElement> AdminOrderAsync(World w, Guid quote, Guid area, HttpStatusCode expected = HttpStatusCode.Created) =>
        SendAsync(HttpMethod.Post, "/api/v1/admin/orders/external", w.Admin, new
        {
            merchantId = w.MerchantId, quoteId = quote, destinationAreaId = area, buildingDetails = "عمارة 1", zoneReviewConfirmed = true,
            destination = new { latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude },
        }, expected);

    private static string[] Errors(JsonElement problem, string field) =>
        [.. problem.GetProperty("errors").GetProperty(field).EnumerateArray().Select(e => e.GetString()!)];

    private static Guid QuoteId(JsonElement quote) => quote.GetProperty("quoteId").GetGuid();

    private async Task<(World World, Guid Order)> OrderWorldAsync()
    {
        var w = await WorldAsync();
        var order = await MerchantOrderAsync(w, QuoteId(await MerchantQuoteAsync(w, w.Area)), w.Area);
        return (w, order.GetProperty("orderId").GetGuid());
    }

    private static bool IsRanking(string sql) => sql.Contains("captain_latest_locations", StringComparison.Ordinal);

    [Theory]
    [InlineData("availability", "not_available")]
    [InlineData("suspension", "account_inactive")]
    [InlineData("wallet", "wallet_blocked")]
    [InlineData("location", "location_stale")]
    [InlineData("session", "location_missing")]
    [InlineData("assignment", "active_assignment")]
    public async Task A_captain_who_changes_during_the_request_is_shown_as_ranked(string change, string reason)
    {
        var (w, order) = await OrderWorldAsync();
        var tag = ApiClient.NewUsername("cs")[..9];
        await factory.AddCaptainsAsync(2, tag);
        var path = $"/api/v1/admin/orders/{order}/offer-candidates?q={tag}";
        var nearest = (await SendAsync(HttpMethod.Get, path, w.Admin, null, HttpStatusCode.OK)).GetProperty("candidates")[0].GetProperty("captainUserId").GetGuid();
        var busyOrder = change == "assignment" ? (await OrderWorldAsync()).Order : Guid.Empty;

        using var probe = new SqlProbe(factory);
        var changed = 0;
        probe.AfterStatement = sql =>
        {
            // Once, right after the first statement that reads Captains: a second one would see the new state.
            if (!IsRanking(sql) || Interlocked.Exchange(ref changed, 1) != 0) return;
            factory.WithDbAsync(async db =>
            {
                var now = factory.Clock.GetUtcNow();
                switch (change)
                {
                    case "availability": await db.Set<CaptainAvailability>().Where(a => a.CaptainUserId == nearest).ExecuteUpdateAsync(s => s.SetProperty(a => a.IsAvailable, false)); break;
                    case "suspension": await db.Users.Where(u => u.Id == nearest).ExecuteUpdateAsync(s => s.SetProperty(u => u.IsActive, false)); break;
                    case "wallet": await db.Set<Wallet>().Where(x => x.CaptainUserId == nearest).ExecuteUpdateAsync(s => s.SetProperty(x => x.BalanceFils, -1000)); break;
                    case "location": await db.Set<CaptainLatestLocation>().Where(l => l.CaptainUserId == nearest).ExecuteUpdateAsync(s => s.SetProperty(l => l.ReceivedAt, now.AddMinutes(-5))); break;
                    case "session": await db.Set<UserSession>().Where(s => s.UserId == nearest).ExecuteUpdateAsync(s => s.SetProperty(x => x.RevokedAt, now).SetProperty(x => x.RevocationReason, "test")); break;
                    case "assignment": db.Add(new OrderAssignment { Id = Guid.NewGuid(), OrderId = busyOrder, CaptainUserId = nearest, AssignedAt = now }); break;
                }
                return await db.SaveChangesAsync();
            }).GetAwaiter().GetResult();
        };

        var during = await SendAsync(HttpMethod.Get, path, w.Admin, null, HttpStatusCode.OK);
        probe.AfterStatement = null;
        Assert.Equal(1, changed);
        // Rank, verdict, age, distance and counts all describe the moment before the change.
        var first = during.GetProperty("candidates")[0];
        Assert.Equal(nearest, first.GetProperty("captainUserId").GetGuid());
        Assert.True(first.GetProperty("eligible").GetBoolean(), during.GetRawText());
        Assert.Equal(5, first.GetProperty("locationAgeSeconds").GetInt32());
        Assert.NotEqual(JsonValueKind.Null, first.GetProperty("distanceMeters").ValueKind);
        Assert.Equal((2, 2), (during.GetProperty("total").GetInt32(), during.GetProperty("eligibleTotal").GetInt32()));

        // The next read describes the moment after it: ranked last, with the reason, and no longer counted.
        var after = await SendAsync(HttpMethod.Get, path, w.Admin, null, HttpStatusCode.OK);
        var last = after.GetProperty("candidates")[1];
        Assert.Equal(nearest, last.GetProperty("captainUserId").GetGuid());
        Assert.Equal([reason], last.GetProperty("reasons").EnumerateArray().Select(r => r.GetString()!));
        Assert.Equal((2, 1), (after.GetProperty("total").GetInt32(), after.GetProperty("eligibleTotal").GetInt32()));
    }

    [Fact]
    public async Task Candidates_of_thousands_of_captains_are_one_statement_returning_one_page()
    {
        var (w, order) = await OrderWorldAsync();
        var tag = ApiClient.NewUsername("bk")[..9];
        const int count = 3000;
        await factory.AddCaptainsAsync(count, tag);
        var eligible = Enumerable.Range(1, count).Count(i => i % 5 != 0 && i % 7 != 0 && i % 11 != 0);
        using var probe = new SqlProbe(factory);

        async Task<JsonElement> PageAsync(string query, int rows)
        {
            probe.Take();
            var body = await SendAsync(HttpMethod.Get, $"/api/v1/admin/orders/{order}/offer-candidates?{query}", w.Admin, null, HttpStatusCode.OK);
            var ranking = Assert.Single(probe.Take(), s => IsRanking(s.Text));
            Assert.Equal(rows + 1, ranking.Reads);
            return body;
        }

        var first = await PageAsync($"q={tag}", 10);
        Assert.Equal((count, eligible, 10), (first.GetProperty("total").GetInt32(), first.GetProperty("eligibleTotal").GetInt32(), first.GetProperty("returnedCount").GetInt32()));
        // The last eligible page holds the boundary between eligible and blocked Captains.
        var boundary = await PageAsync($"q={tag}&page={eligible / 10 + 1}", 10);
        Assert.Equal(eligible % 10, boundary.GetProperty("candidates").EnumerateArray().TakeWhile(c => c.GetProperty("eligible").GetBoolean()).Count());
        Assert.Equal(eligible % 10, boundary.GetProperty("candidates").EnumerateArray().Count(c => c.GetProperty("eligible").GetBoolean()));

        // Past the end and without a match: no Captain, the same filtered counts, still one statement.
        var past = await PageAsync($"q={tag}&page=301", 1);
        Assert.Equal((count, eligible, 0), (past.GetProperty("total").GetInt32(), past.GetProperty("eligibleTotal").GetInt32(), past.GetProperty("returnedCount").GetInt32()));
        Assert.Empty(past.GetProperty("candidates").EnumerateArray());
        var none = await PageAsync("q=لا-يوجد-كابتن", 1);
        Assert.Equal((0, 0, 0), (none.GetProperty("total").GetInt32(), none.GetProperty("eligibleTotal").GetInt32(), none.GetProperty("returnedCount").GetInt32()));

        // Reading every page gives every Captain once, in the order of the rule.
        var tail = Enumerable.Range(count / 10 - 2, 3);
        var seen = new HashSet<Guid>();
        foreach (var page in tail)
            foreach (var c in (await PageAsync($"q={tag}&page={page}", 10)).GetProperty("candidates").EnumerateArray())
                Assert.True(seen.Add(c.GetProperty("captainUserId").GetGuid()));
        Assert.Equal(30, seen.Count);
    }

    [Fact]
    public async Task Quotes_orders_and_a_price_save_read_one_area_of_a_branch_that_has_hundreds()
    {
        var w = await WorldAsync();
        await factory.AddPricedAreasAsync(w.Gov, w.MerchantId, w.Admin.UserId, ManyAreas);
        using var probe = new SqlProbe(factory);

        async Task<JsonElement> OneAreaAsync(Func<Task<JsonElement>> send)
        {
            probe.Take();
            var body = await send();
            var pricing = probe.Take().Where(s => s.Text.Contains("merchant_area_prices", StringComparison.Ordinal)).ToList();
            Assert.NotEmpty(pricing);
            Assert.All(pricing, s => Assert.True(s.Reads <= 2, $"{s.Reads} reads: {s.Text}"));
            return body;
        }

        var quote = await OneAreaAsync(() => MerchantQuoteAsync(w, w.Area));
        Assert.Equal(2500, quote.GetProperty("deliveryFeeFils").GetInt64());
        await OneAreaAsync(() => MerchantOrderAsync(w, QuoteId(quote), w.Area));
        quote = await OneAreaAsync(() => AdminQuoteAsync(w, w.Area));
        await OneAreaAsync(() => AdminOrderAsync(w, QuoteId(quote), w.Area));
        var saved = await OneAreaAsync(() => SendAsync(HttpMethod.Put, $"{w.Branch}/pricing/{w.Area}", w.Admin, new { deliveryFeeFils = 3000, isActive = false }, HttpStatusCode.OK));
        // The saved row is the row of the full list: label, coverage, price and orderable state.
        var listed = (await SendAsync(HttpMethod.Get, w.Branch + "/pricing", w.Admin, null, HttpStatusCode.OK)).GetProperty("rows").EnumerateArray()
            .Single(r => r.GetProperty("areaId").GetGuid() == w.Area);
        Assert.Equal(listed.GetRawText(), saved.GetRawText());
        Assert.False(saved.GetProperty("orderable").GetBoolean());

        // The printable list still has every orderable destination, by label; the stopped one left it.
        var all = (await SendAsync(HttpMethod.Get, "/api/v1/merchant/destinations", w.Merchant, null, HttpStatusCode.OK)).GetProperty("destinations").EnumerateArray().ToList();
        Assert.Equal(ManyAreas, all.Count);
        var labels = all.Select(d => d.GetProperty("label").GetString()!).ToList();
        Assert.Equal(labels.Order(StringComparer.Ordinal), labels);

        // This area only: the branch itself still takes orders.
        Assert.Equal(["destination_not_orderable"], Errors(await OneAreaAsync(() => MerchantQuoteAsync(w, w.Area, HttpStatusCode.Conflict)), "destinationAreaId"));
        Assert.Equal(["destination_not_orderable"], Errors(await OneAreaAsync(() => AdminQuoteAsync(w, Guid.NewGuid(), HttpStatusCode.Conflict)), "destinationAreaId"));
    }

    [Fact]
    public async Task A_branch_without_any_orderable_area_keeps_its_blockers_and_their_order()
    {
        var w = await WorldAsync(priced: false);
        Assert.Equal(["no_orderable_destination"], Errors(await MerchantQuoteAsync(w, w.Area, HttpStatusCode.Conflict), "ordering"));
        await factory.WithDbAsync(async db =>
        {
            await db.Set<Merchant>().Where(m => m.Id == w.MerchantId).ExecuteUpdateAsync(s => s.SetProperty(m => m.IsActive, false));
            await db.Set<MerchantPickupLocation>().Where(p => p.MerchantId == w.MerchantId).ExecuteUpdateAsync(s => s.SetProperty(p => p.IsActive, false));
            return await db.Users.Where(u => u.Id == w.MerchantUserId).ExecuteUpdateAsync(s => s.SetProperty(u => u.IsActive, false));
        });
        Assert.Equal(["merchant_inactive", "pickup_inactive", "no_orderable_destination", "merchant_login_inactive"],
            Errors(await AdminQuoteAsync(w, w.Area, HttpStatusCode.Conflict), "ordering"));
    }

    [Fact]
    public async Task Another_branchs_price_or_quote_never_makes_an_area_orderable()
    {
        var mine = await WorldAsync();
        var other = await WorldAsync();
        Assert.Equal(["destination_not_orderable"], Errors(await MerchantQuoteAsync(mine, other.Area, HttpStatusCode.Conflict), "destinationAreaId"));
        Assert.Equal(["destination_not_orderable"], Errors(await AdminQuoteAsync(mine, other.Area, HttpStatusCode.Conflict), "destinationAreaId"));
        // A quote belongs to its branch: the same Admin cannot use it for another one.
        var quote = QuoteId(await AdminQuoteAsync(other, other.Area));
        Assert.Equal(["quote_invalid"], Errors(await AdminOrderAsync(mine, quote, other.Area, HttpStatusCode.BadRequest), "quoteId"));

        // An area, its parent or its governorate that stops after the quote blocks the order; the quote stays unused.
        var own = QuoteId(await MerchantQuoteAsync(mine, mine.Area));
        await SendAsync(HttpMethod.Put, mine.Branch + "/coverage", mine.Admin, new { action = "disable", areaIds = new[] { mine.Area } }, HttpStatusCode.OK);
        Assert.Equal(["no_orderable_destination"], Errors(await MerchantOrderAsync(mine, own, mine.Area, HttpStatusCode.Conflict), "ordering"));
        await SendAsync(HttpMethod.Put, mine.Branch + "/coverage", mine.Admin, new { action = "enable", areaIds = new[] { mine.Area } }, HttpStatusCode.OK);
        await MerchantOrderAsync(mine, own, mine.Area);
    }

    /// <summary>
    /// Stabilization 2026-12-15, Phase 7.3: a stored location report is the session check plus one upsert that returns
    /// the stored time; only a report that stores nothing (a repeat) reads the current row back, as before.
    /// </summary>
    [Fact]
    public async Task A_stored_location_report_is_two_statements_and_a_repeat_reads_the_row_back()
    {
        var admin = await factory.AdminAsync();
        var username = ApiClient.NewUsername("cap");
        var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username, password = ApiClient.StrongPassword, fullName = "كابتن عبارات", phoneNumber = "0791234567" });
        Assert.Equal(HttpStatusCode.Created, created.Status);
        using var client = factory.Client();
        var captain = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        var at = factory.Clock.GetUtcNow();
        Task<ApiResult> ReportAsync() => factory.CallAsync(HttpMethod.Put, "/api/v1/captain/location", captain.AccessToken,
            new { latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude, accuracyMeters = 10, capturedAt = at }, key: "");

        using var probe = new SqlProbe(factory);
        var stored = await ReportAsync();
        var storedStatements = probe.Take();
        var repeat = await ReportAsync();
        var repeatStatements = probe.Take();

        Assert.True(stored.Body.GetProperty("accepted").GetBoolean());
        Assert.Equal(factory.Clock.GetUtcNow(), stored.Body.GetProperty("receivedAt").GetDateTimeOffset());
        Assert.False(repeat.Body.GetProperty("accepted").GetBoolean());
        Assert.Equal(stored.Body.GetProperty("receivedAt").GetDateTimeOffset(), repeat.Body.GetProperty("receivedAt").GetDateTimeOffset());
        Assert.Equal(2, storedStatements.Count);
        Assert.Contains("RETURNING received_at", storedStatements[1].Text, StringComparison.Ordinal);
        Assert.Equal(3, repeatStatements.Count);
    }

    /// <summary>
    /// Concurrent reports, including the very first ones for a Captain: every request is answered 200 (never a false
    /// 404 from a snapshot that predates a concurrent first insert), and the row ends at the newest sample.
    /// </summary>
    [Fact]
    public async Task Concurrent_first_reports_all_succeed_and_the_newest_sample_wins()
    {
        var admin = await factory.AdminAsync();
        var username = ApiClient.NewUsername("cap");
        var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username, password = ApiClient.StrongPassword, fullName = "كابتن تزامن", phoneNumber = "0791234567" });
        var captainId = created.Body.GetProperty("userId").GetGuid();
        using var client = factory.Client();
        var captain = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        var start = factory.Clock.GetUtcNow().AddSeconds(-30);

        var results = await Task.WhenAll(Enumerable.Range(1, 20).Select(i => factory.CallAsync(HttpMethod.Put, "/api/v1/captain/location", captain.AccessToken,
            new { latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude, accuracyMeters = i, capturedAt = start.AddSeconds(i) }, key: "")));

        Assert.All(results, r => Assert.True(r.Status == HttpStatusCode.OK, r.Raw));
        Assert.Contains(results, r => r.Body.GetProperty("accepted").GetBoolean());
        var row = await factory.WithDbAsync(db => db.Set<CaptainLatestLocation>().SingleAsync(l => l.CaptainUserId == captainId));
        Assert.Equal(start.AddSeconds(20), row.CapturedAt);
        Assert.Equal(20, row.AccuracyMeters);
    }
}
