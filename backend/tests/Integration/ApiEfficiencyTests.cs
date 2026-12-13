using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NetTopologySuite.Geometries;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Orders.Domain;
using Shahm.Modules.Tracking.Domain;

namespace Shahm.IntegrationTests;

/// <summary>
/// The reads that replaced full downloads (2026-12-13): counts without rows, the orderable-area lookup, the
/// copy preview flag, and Captain candidates ranked by PostgreSQL. Each test also pins the exact fields.
/// </summary>
public sealed class ApiEfficiencyTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private sealed record World(SignedIn Admin, Guid Gov, Guid Destination, Guid MerchantId, SignedIn Merchant)
    {
        public string Branch => $"/api/v1/admin/merchants/{MerchantId}";
    }

    private async Task<World> WorldAsync()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var destination = await factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        var (merchantId, _, username) = await factory.CreateMerchantAsync(admin.AccessToken, pickup);
        using var client = factory.Client();
        var w = new World(admin, gov, destination, merchantId, await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.MerchantWeb));
        await CoverAsync(w, destination);
        await PriceAsync(w, destination);
        return w;
    }

    private async Task<JsonElement> OkAsync(HttpMethod method, string path, SignedIn who, object? body = null)
    {
        var result = await factory.CallAsync(method, path, who.AccessToken, body);
        Assert.True(result.Status == HttpStatusCode.OK, $"{method} {path}: {result.Raw}");
        return result.Body;
    }

    private Task<JsonElement> GetAsync(string path, SignedIn who) => OkAsync(HttpMethod.Get, path, who);

    private Task CoverAsync(World w, params Guid[] areas) =>
        OkAsync(HttpMethod.Put, w.Branch + "/coverage", w.Admin, new { action = "enable", areaIds = areas });

    private Task PriceAsync(World w, Guid area, long fee = 2500, bool active = true) =>
        OkAsync(HttpMethod.Put, $"{w.Branch}/pricing/{area}", w.Admin, new { deliveryFeeFils = fee, isActive = active });

    private static string[] Fields(JsonElement e) => [.. e.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal)];

    private async Task<string> FieldErrorAsync(string path, SignedIn who, string field)
    {
        var result = await factory.CallAsync(HttpMethod.Get, path, who.AccessToken);
        Assert.Equal(HttpStatusCode.BadRequest, result.Status);
        return result.Body.GetProperty("errors").GetProperty(field)[0].GetString()!;
    }

    [Fact]
    public async Task Registration_summary_counts_pending_requests_and_returns_nothing_else()
    {
        var admin = await factory.AdminAsync();
        const string path = "/api/v1/admin/captain-registration-requests";
        var before = (await GetAsync(path + "/summary", admin)).GetProperty("pending").GetInt32();
        await factory.WithDbAsync(async db =>
        {
            var now = factory.Clock.GetUtcNow();
            for (var i = 0; i < 12; i++)
            {
                var username = ApiClient.NewUsername("reg");
                var user = new ShahmUser { Id = Guid.NewGuid(), UserName = username, NormalizedUserName = username, PasswordHash = "x", SecurityStamp = "x", IsActive = false, CreatedAt = now, UpdatedAt = now };
                db.Add(user);
                db.Add(new CaptainRegistrationRequest
                {
                    Id = Guid.NewGuid(), UserId = user.Id, FullName = "متقدم", PhoneNumber = "0791234567", Status = i == 0 ? CaptainRegistrationStatuses.Rejected : CaptainRegistrationStatuses.Pending,
                    SubmittedAt = now, DecidedAt = i == 0 ? now : null, ReviewedByUserId = i == 0 ? admin.UserId : null,
                    SubmissionOperationId = Guid.NewGuid(), SubmissionFingerprint = new string('a', 64), ProofDigest = new string('b', 64),
                });
            }
            return await db.SaveChangesAsync();
        });

        var summary = await GetAsync(path + "/summary", admin);
        Assert.Equal(["pending"], Fields(summary));
        Assert.Equal(before + 11, summary.GetProperty("pending").GetInt32());
        // The same number as the review queue's total.
        Assert.Equal((await GetAsync(path + "/directory", admin)).GetProperty("total").GetInt32(), summary.GetProperty("pending").GetInt32());
    }

    [Fact]
    public async Task Merchant_summary_carries_the_branch_and_the_same_counters_without_pricing_rows()
    {
        var w = await WorldAsync();
        await PriceAsync(w, await factory.CreateAreaAsync(w.Admin.AccessToken, w.Gov, "غير مغطاة"));
        await CoverAsync(w, await factory.CreateAreaAsync(w.Admin.AccessToken, w.Gov, "بلا سعر"));

        var summary = await GetAsync(w.Branch + "/summary", w.Admin);
        Assert.Equal(["merchant", "pricing"], Fields(summary));
        Assert.Equal((await GetAsync(w.Branch, w.Admin)).GetRawText(), summary.GetProperty("merchant").GetRawText());
        Assert.Equal((await GetAsync(w.Branch + "/pricing", w.Admin)).GetProperty("counters").GetRawText(), summary.GetProperty("pricing").GetRawText());
        Assert.Equal((2, 2, 1), (summary.GetProperty("pricing").GetProperty("covered").GetInt32(),
            summary.GetProperty("pricing").GetProperty("priced").GetInt32(), summary.GetProperty("pricing").GetProperty("orderable").GetInt32()));
        Assert.Equal(HttpStatusCode.NotFound, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{Guid.NewGuid()}/summary", w.Admin.AccessToken)).Status);
    }

    [Fact]
    public async Task Orderable_areas_filter_before_the_page_so_every_eligible_area_is_reachable()
    {
        var w = await WorldAsync();
        var other = await WorldAsync();
        var tag = "حي" + Guid.NewGuid().ToString("N")[..6];
        async Task<Guid> AreaAsync(string name, bool covered = true, bool? priceActive = true, bool active = true)
        {
            var id = await factory.CreateAreaAsync(w.Admin.AccessToken, w.Gov, $"{tag} {name}", active: active);
            if (covered) await CoverAsync(w, id);
            if (priceActive is { } on) await PriceAsync(w, id, active: on);
            return id;
        }
        // Five areas that sort first but cannot be ordered to: they must not use up the first page.
        await AreaAsync("00 متوقفة", active: false);
        await AreaAsync("01 غير مغطاة", covered: false);
        await AreaAsync("02 بلا سعر", priceActive: null);
        await AreaAsync("03 سعر موقوف", priceActive: false);
        var elsewhere = await factory.CreateAreaAsync(w.Admin.AccessToken, w.Gov, $"{tag} 04 لفرع آخر");
        await CoverAsync(other, elsewhere);
        await PriceAsync(other, elsewhere);
        var eligible = new List<Guid>();
        for (var i = 10; i < 22; i++) eligible.Add(await AreaAsync($"{i}"));

        var path = w.Branch + "/orderable-areas";
        var q = "?q=" + Uri.EscapeDataString(tag);
        var first = await GetAsync(path + q, w.Admin);
        var second = await GetAsync(path + q + "&page=2", w.Admin);
        Assert.Equal((10, 12, 10), (first.GetProperty("returnedCount").GetInt32(), first.GetProperty("total").GetInt32(), first.GetProperty("pageSize").GetInt32()));
        Guid[] Ids(JsonElement p) => [.. p.GetProperty("items").EnumerateArray().Select(r => r.GetProperty("areaId").GetGuid())];
        Assert.Equal(eligible, [.. Ids(first), .. Ids(second)]);
        Assert.All(first.GetProperty("items").EnumerateArray(), r => Assert.Equal(["areaId", "label"], Fields(r)));

        // The last eligible area is past page one, and a search finds it on page one.
        Assert.DoesNotContain(eligible[^1], Ids(first));
        Assert.Equal([eligible[^1]], Ids(await GetAsync($"{path}?q={Uri.EscapeDataString(tag + " 21")}", w.Admin)));

        // Without a search: exactly the full list's orderable rows, in the same order, and only this branch's.
        var full = (await GetAsync(w.Branch + "/pricing", w.Admin)).GetProperty("rows").EnumerateArray()
            .Where(r => r.GetProperty("orderable").GetBoolean()).Select(r => r.GetProperty("areaId").GetGuid());
        Assert.Equal(full, (await factory.AllRowsAsync(path, w.Admin.AccessToken)).Select(r => r.GetProperty("areaId").GetGuid()));
        Assert.DoesNotContain(elsewhere, full);
        Assert.Empty(Ids(await GetAsync(path + "?q=%25", w.Admin)));
        Assert.Equal("page_invalid", await FieldErrorAsync(path + "?page=0", w.Admin, "page"));
        Assert.Equal("q_too_long", await FieldErrorAsync($"{path}?q={new string('a', 101)}", w.Admin, "q"));
        Assert.Equal(HttpStatusCode.NotFound, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{Guid.NewGuid()}/orderable-areas", w.Admin.AccessToken)).Status);
    }

    [Fact]
    public async Task Copy_preview_says_which_destinations_the_target_takes_orders_for_without_changing_the_plan()
    {
        var target = await WorldAsync();
        var source = await WorldAsync();
        var uncovered = await factory.CreateAreaAsync(target.Admin.AccessToken, target.Gov, "مسعّرة بلا تغطية");
        await PriceAsync(target, uncovered);
        await PriceAsync(source, uncovered, active: false);
        await PriceAsync(source, target.Destination, active: false);
        async Task<JsonElement> PreviewAsync() => await OkAsync(HttpMethod.Post, target.Branch + "/pricing/copy/preview", target.Admin, new { sourceMerchantId = source.MerchantId });

        var plan = await PreviewAsync();
        var flags = plan.GetProperty("rows").EnumerateArray().ToDictionary(r => r.GetProperty("areaId").GetGuid(), r => r.GetProperty("targetOrderable").GetBoolean());
        Assert.True(flags[target.Destination]);
        Assert.False(flags[uncovered]);
        Assert.False(flags[source.Destination]); // The target has neither coverage nor a price there.
        Assert.All(plan.GetProperty("rows").EnumerateArray(), r => Assert.NotEqual("", r.GetProperty("label").GetString()));

        // Coverage changes the flag, not the plan: a preview made before it can still be confirmed.
        await CoverAsync(target, uncovered);
        var again = await PreviewAsync();
        Assert.True(again.GetProperty("rows").EnumerateArray().Single(r => r.GetProperty("areaId").GetGuid() == uncovered).GetProperty("targetOrderable").GetBoolean());
        Assert.Equal(plan.GetProperty("planVersion").GetString(), again.GetProperty("planVersion").GetString());
    }

    /// <summary>One Captain's stored facts and what the rule must answer. <c>East</c> is the offset from the pickup in degrees.</summary>
    private sealed record Fact(string Name, string[] Reasons, double? East = 0.01, double AgeSeconds = 0, double Accuracy = 20, long? Balance = 0,
        bool Active = true, bool? Available = true, bool SessionLive = true, bool Assigned = false, bool BlankName = false);

    [Fact]
    public async Task Candidates_ranked_by_the_database_match_the_eligibility_rule_distance_and_ties()
    {
        var w = await WorldAsync();
        var order = await OrderAsync(w);
        var busyOrder = await OrderAsync(w);
        var tag = ApiClient.NewUsername("rk")[..9];
        Fact[] facts =
        [
            new("ب متعادل", []), new("أ متعادل", []), new("ج متعادل", []), // Same point: name decides.
            new("قريب", [], East: 0.001), new("بعيد", [], East: 0.2), new("أقرب", [], East: 0),
            new("حد العمر", [], AgeSeconds: 90), new("حد الدقة", [], Accuracy: 100), new("حد الرصيد", [], Balance: -999),
            new("قديم", ["location_stale"], AgeSeconds: 90.000001), new("غير دقيق", ["location_inaccurate"], Accuracy: 100.5),
            new("رصيد موقوف", ["wallet_blocked"], Balance: -1000), new("بلا محفظة", ["wallet_missing"], Balance: null),
            new("موقوف", ["account_inactive"], Active: false), new("غير متاح", ["not_available"], Available: false), new("بلا حالة", ["not_available"], Available: null),
            new("بلا موقع", ["location_missing"], East: null), new("جلسة منتهية", ["location_missing"], SessionLive: false),
            new("مشغول", ["active_assignment"], Assigned: true),
            new("", ["not_available", "location_missing", "wallet_blocked"], East: null, Available: false, Balance: -5000, BlankName: true),
            new("كل الأسباب", ["account_inactive", "not_available", "location_stale", "location_inaccurate", "wallet_blocked"], AgeSeconds: 500, Accuracy: 400, Active: false, Available: false, Balance: -2000),
        ];
        var ids = new Dictionary<Guid, (Fact Fact, string Name)>();
        for (var i = 0; i < facts.Length; i++)
        {
            var username = $"{tag}_{i:00}";
            var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", w.Admin.AccessToken,
                new { username, password = ApiClient.StrongPassword, fullName = facts[i].BlankName ? "مؤقت" : facts[i].Name, phoneNumber = "0791234567" });
            Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
            ids[created.Body.GetProperty("userId").GetGuid()] = (facts[i], facts[i].BlankName ? username : facts[i].Name);
        }
        var now = factory.Clock.GetUtcNow();
        await factory.WithDbAsync(async db =>
        {
            foreach (var (id, (f, _)) in ids)
            {
                await db.Users.Where(u => u.Id == id).ExecuteUpdateAsync(s => s.SetProperty(u => u.IsActive, f.Active));
                if (f.BlankName) await db.Set<UserProfile>().Where(p => p.UserId == id).ExecuteUpdateAsync(s => s.SetProperty(p => p.FullName, "  "));
                if (f.Available is { } available) await db.Set<CaptainAvailability>().Where(a => a.CaptainUserId == id).ExecuteUpdateAsync(s => s.SetProperty(a => a.IsAvailable, available));
                else await db.Set<CaptainAvailability>().Where(a => a.CaptainUserId == id).ExecuteDeleteAsync();
                if (f.Balance is { } balance) await db.Set<Wallet>().Where(x => x.CaptainUserId == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.BalanceFils, balance));
                else await db.Set<Wallet>().Where(x => x.CaptainUserId == id).ExecuteDeleteAsync();
                if (f.East is { } east)
                {
                    var session = new UserSession
                    {
                        Id = Guid.NewGuid(), UserId = id, ClientType = ClientTypes.CaptainMobile, CreatedAt = now.AddDays(-1), ExpiresAt = now.AddDays(1),
                        RevokedAt = f.SessionLive ? null : now, RevocationReason = f.SessionLive ? null : "test",
                    };
                    db.Add(session);
                    db.Add(new CaptainLatestLocation
                    {
                        CaptainUserId = id, SessionId = session.Id, AccuracyMeters = f.Accuracy, CapturedAt = now, ReceivedAt = now - TimeSpan.FromMicroseconds(f.AgeSeconds * 1_000_000),
                        Point = new Point(CatalogueFixtures.Longitude + east, CatalogueFixtures.Latitude) { SRID = 4326 },
                    });
                }
                if (f.Assigned) db.Add(new OrderAssignment { Id = Guid.NewGuid(), OrderId = busyOrder, CaptainUserId = id, AssignedAt = now });
            }
            return await db.SaveChangesAsync();
        });

        // The reference: the rule and formula applied row by row, as the list did before the database ranked it.
        int? Distance(Fact f) => f.East is { } east && f.SessionLive ? (int)Math.Round(Haversine(CatalogueFixtures.Latitude, CatalogueFixtures.Longitude, CatalogueFixtures.Longitude + east)) : null;
        var expected = ids.OrderByDescending(c => c.Value.Fact.Reasons.Length == 0).ThenBy(c => Distance(c.Value.Fact) ?? int.MaxValue)
            .ThenBy(c => c.Value.Name, StringComparer.Ordinal).ThenBy(c => c.Key).ToList();

        var path = $"/api/v1/admin/orders/{order}/offer-candidates?q={tag}";
        var rows = new List<JsonElement>();
        for (var page = 1; page <= 4; page++) // Page four is past the end: no rows, the same counts.
        {
            var body = await GetAsync($"{path}&page={page}", w.Admin);
            Assert.Equal((facts.Length, facts.Count(f => f.Reasons.Length == 0)), (body.GetProperty("total").GetInt32(), body.GetProperty("eligibleTotal").GetInt32()));
            Assert.Equal(page switch { 1 or 2 => 10, 3 => facts.Length - 20, _ => 0 }, body.GetProperty("returnedCount").GetInt32());
            rows.AddRange(body.GetProperty("candidates").EnumerateArray());
        }
        Assert.Equal(expected.Select(c => c.Value.Name), rows.Select(r => r.GetProperty("fullName").GetString()));
        foreach (var (row, (id, (fact, _))) in rows.Zip(expected))
        {
            Assert.Equal(id, row.GetProperty("captainUserId").GetGuid());
            Assert.Equal(fact.Reasons, row.GetProperty("reasons").EnumerateArray().Select(r => r.GetString()!));
            Assert.Equal(fact.Reasons.Length == 0, row.GetProperty("eligible").GetBoolean());
            Assert.Equal(Distance(fact), row.GetProperty("distanceMeters").ValueKind == JsonValueKind.Null ? null : row.GetProperty("distanceMeters").GetInt32());
            Assert.Equal(Distance(fact) is null ? null : (int?)fact.AgeSeconds, row.GetProperty("locationAgeSeconds").ValueKind == JsonValueKind.Null ? null : row.GetProperty("locationAgeSeconds").GetInt32());
            // Only what the dialog shows: no coordinates, accuracy, report time or wallet balance.
            Assert.Equal(["captainUserId", "distanceMeters", "eligible", "fullName", "locationAgeSeconds", "reasons", "username"], Fields(row));
        }
    }

    private async Task<Guid> OrderAsync(World w)
    {
        var quote = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", w.Merchant.AccessToken, new { destinationAreaId = w.Destination }, key: "");
        var order = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", w.Merchant.AccessToken,
            new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = w.Destination });
        Assert.True(order.Status == HttpStatusCode.Created, order.Raw);
        return order.Body.GetProperty("orderId").GetGuid();
    }

    /// <summary>Great-circle metres along one latitude, on the 6,371 km sphere of D-A117.</summary>
    private static double Haversine(double lat, double lng1, double lng2)
    {
        double Rad(double d) => d * Math.PI / 180;
        var a = Math.Pow(Math.Cos(Rad(lat)), 2) * Math.Pow(Math.Sin(Rad(lng2 - lng1) / 2), 2);
        return 2 * 6_371_000 * Math.Asin(Math.Min(1, Math.Sqrt(a)));
    }
}
