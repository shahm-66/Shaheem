using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Platform.Audit;

namespace Shahm.IntegrationTests;

/// <summary>R2 Merchant provisioning, own-account isolation, legacy categories and pickup rules (D-A53, D-A94).</summary>
public sealed class MerchantTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private async Task<(SignedIn Admin, Guid Gov, Guid Area)> SetupAsync()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var area = await factory.CreateAreaAsync(admin.AccessToken, gov, "الشميساني");
        return (admin, gov, area);
    }

    [Fact]
    public async Task Create_merchant_writes_identity_reservation_merchant_and_geography_pickup_in_one_transaction()
    {
        var (admin, gov, area) = await SetupAsync();
        var username = ApiClient.NewUsername("mer");
        var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/merchants", admin.AccessToken, CatalogueFixtures.MerchantBody(username, area));
        Assert.Equal(HttpStatusCode.Created, created.Status);
        var merchantId = created.Body.GetProperty("merchantId").GetGuid();
        var userId = created.Body.GetProperty("userId").GetGuid();
        Assert.DoesNotContain(created.Body.EnumerateObject(), p => p.Name.Contains("password", StringComparison.OrdinalIgnoreCase));
        Assert.Equal(gov, created.Body.GetProperty("pickup").GetProperty("governorateId").GetGuid());
        Assert.Equal(CatalogueFixtures.Latitude, created.Body.GetProperty("pickup").GetProperty("latitude").GetDouble(), 6);

        // Location resolves to the Admin detail.
        var location = created.Headers.Location!.OriginalString;
        Assert.Equal($"/api/v1/admin/merchants/{merchantId}", location);
        var detail = await factory.CallAsync(HttpMethod.Get, location, admin.AccessToken);
        Assert.Equal(HttpStatusCode.OK, detail.Status);
        Assert.Equal(username, detail.Body.GetProperty("username").GetString());

        await factory.WithDbAsync(async db =>
        {
            Assert.Equal(ShahmRoles.SeedIds[ShahmRoles.Merchant], await db.UserRoles.Where(r => r.UserId == userId).Select(r => r.RoleId).SingleAsync());
            Assert.True(await db.Set<UsernameReservation>().AnyAsync(r => r.UserId == userId && r.NormalizedUsername == username.ToLowerInvariant()));
            var wkt = await db.Database.SqlQuery<string>(
                $"SELECT ST_AsText(pickup_point) AS \"Value\" FROM accounts.merchant_pickup_locations WHERE merchant_id = {merchantId}").SingleAsync();
            Assert.Equal($"POINT({CatalogueFixtures.Longitude} {CatalogueFixtures.Latitude})", wkt);
            Assert.True(await db.Set<AuditEvent>().AnyAsync(e => e.EventType == "account.created" && e.ResourceType == "merchant" && e.SubjectUserId == userId));
            return 0;
        });

        // The username is reserved: a second Merchant (or Captain) with the same name is refused.
        var again = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/merchants", admin.AccessToken, CatalogueFixtures.MerchantBody(username.ToUpperInvariant(), area));
        Assert.Equal("username_unavailable", again.Code);
    }

    [Fact]
    public async Task Create_merchant_refuses_null_island_inactive_area_legacy_category_and_non_admins()
    {
        var (admin, gov, area) = await SetupAsync();
        var inactive = await factory.CreateAreaAsync(admin.AccessToken, gov, "منطقة معطلة", active: false);
        var names = Enumerable.Range(0, 5).Select(_ => ApiClient.NewUsername("bad")).ToArray();
        var cases = new (object Body, string Field, string Code)[]
        {
            (CatalogueFixtures.MerchantBody(names[0], area, latitude: 0, longitude: 0), "pickup", "coordinates_null_island"),
            (CatalogueFixtures.MerchantBody(names[1], area, latitude: 95), "pickup", "coordinates_out_of_range"),
            (CatalogueFixtures.MerchantBody(names[2], inactive), "pickup.areaId", "area_inactive"),
            (CatalogueFixtures.MerchantBody(names[3], area, category: "cafe"), "categoryCode", "category_not_selectable"),
            (CatalogueFixtures.MerchantBody(names[4], area, category: "unknown"), "categoryCode", "category_unknown"),
        };
        foreach (var (body, field, code) in cases)
        {
            var result = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/merchants", admin.AccessToken, body);
            Assert.Equal(HttpStatusCode.BadRequest, result.Status);
            Assert.Equal(code, result.Body.GetProperty("errors").GetProperty(field)[0].GetString());
        }
        // Nothing was written for any refused request: no identity and no reservation.
        Assert.Equal(0, await factory.WithDbAsync(db => db.Users.CountAsync(u => names.Contains(u.UserName!))));
        Assert.Equal(0, await factory.WithDbAsync(db => db.Set<UsernameReservation>().CountAsync(r => names.Contains(r.NormalizedUsername))));

        // The database also refuses (0,0) when the application is bypassed.
        var valid = await factory.CreateMerchantAsync(admin.AccessToken, area);
        var error = await factory.WithDbAsync(async db =>
        {
            try
            {
                await db.Database.ExecuteSqlAsync($"UPDATE accounts.merchant_pickup_locations SET pickup_point = 'SRID=4326;POINT(0 0)'::geography WHERE merchant_id = {valid.MerchantId}");
                return null;
            }
            catch (Npgsql.PostgresException e) { return e.ConstraintName; }
        });
        Assert.Equal("ck_merchant_pickups_not_null_island", error);

        var captainName = ApiClient.NewUsername("cap");
        await factory.SeedAccountAsync(ShahmRoles.Captain, captainName);
        using var client = factory.Client();
        var captain = await client.LoginAsync(captainName, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        var forbidden = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/merchants", captain.AccessToken, CatalogueFixtures.MerchantBody(ApiClient.NewUsername("m"), area));
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.Status);
    }

    [Fact]
    public async Task Merchant_signs_in_and_reads_only_its_own_branch()
    {
        var (admin, _, area) = await SetupAsync();
        var first = await factory.CreateMerchantAsync(admin.AccessToken, area);
        var second = await factory.CreateMerchantAsync(admin.AccessToken, area);

        using var client = factory.Client();
        var signedIn = await client.LoginAsync(first.Username, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        var own = await factory.CallAsync(HttpMethod.Get, "/api/v1/merchant/account", signedIn.AccessToken);
        Assert.Equal(HttpStatusCode.OK, own.Status);
        Assert.Equal(first.MerchantId, own.Body.GetProperty("merchantId").GetGuid());
        Assert.NotEqual(second.MerchantId, own.Body.GetProperty("merchantId").GetGuid());
        Assert.False(own.Body.TryGetProperty("userId", out _));

        // A Merchant can call no Admin route, including another branch's detail.
        var otherBranch = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{second.MerchantId}", signedIn.AccessToken);
        Assert.Equal(HttpStatusCode.Forbidden, otherBranch.Status);
        // The Admin role cannot use the Merchant routes.
        var adminOnMerchant = await factory.CallAsync(HttpMethod.Get, "/api/v1/merchant/account", admin.AccessToken);
        Assert.Equal(HttpStatusCode.Forbidden, adminOnMerchant.Status);
        // Wrong portal: a Merchant cannot sign in as a Captain client.
        using var wrongPortal = await client.SendAsync(ApiClient.LoginRequest(first.Username, ApiClient.StrongPassword, ClientTypes.CaptainMobile));
        Assert.Equal(HttpStatusCode.Unauthorized, wrongPortal.StatusCode);
    }

    [Fact]
    public async Task Legacy_and_null_categories_are_preserved_until_replaced_by_a_selectable_one()
    {
        var (admin, _, area) = await SetupAsync();
        var legacy = await factory.CreateMerchantAsync(admin.AccessToken, area);
        var uncategorized = await factory.CreateMerchantAsync(admin.AccessToken, area);
        await factory.WithDbAsync(async db =>
        {
            await db.Set<Merchant>().Where(m => m.Id == legacy.MerchantId).ExecuteUpdateAsync(m => m.SetProperty(x => x.CategoryCode, "cafe"));
            await db.Set<Merchant>().Where(m => m.Id == uncategorized.MerchantId).ExecuteUpdateAsync(m => m.SetProperty(x => x.CategoryCode, (string?)null));
            return 0;
        });

        var detail = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{legacy.MerchantId}", admin.AccessToken);
        Assert.Equal("cafe", detail.Body.GetProperty("categoryCode").GetString());
        Assert.False(detail.Body.GetProperty("categorySelectable").GetBoolean());

        object Profile(string? category, string name = "اسم جديد") => new { storeName = name, categoryCode = category, phoneNumber = "0790000000", isActive = true };
        // Unrelated edit with the stored legacy value/null keeps it.
        var keepLegacy = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{legacy.MerchantId}", admin.AccessToken, Profile("cafe"));
        Assert.Equal("cafe", keepLegacy.Body.GetProperty("categoryCode").GetString());
        var keepNull = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{uncategorized.MerchantId}", admin.AccessToken, Profile(null));
        Assert.Equal(JsonValueKind.Null, keepNull.Body.GetProperty("categoryCode").ValueKind);
        // Switching to another legacy code is refused; a selectable code is accepted and is final.
        var otherLegacy = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{legacy.MerchantId}", admin.AccessToken, Profile("bakery"));
        Assert.Equal("category_not_selectable", otherLegacy.Body.GetProperty("errors").GetProperty("categoryCode")[0].GetString());
        var replaced = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{legacy.MerchantId}", admin.AccessToken, Profile("sweets_shop"));
        Assert.Equal("sweets_shop", replaced.Body.GetProperty("categoryCode").GetString());
        var backToNull = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{legacy.MerchantId}", admin.AccessToken, Profile(null));
        Assert.Equal("category_required", backToNull.Body.GetProperty("errors").GetProperty("categoryCode")[0].GetString());
    }

    [Fact]
    public async Task Merchant_activity_is_separate_from_login_and_pickup_edits_are_validated_and_audited()
    {
        var (admin, gov, area) = await SetupAsync();
        var merchant = await factory.CreateMerchantAsync(admin.AccessToken, area);
        var deactivate = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{merchant.MerchantId}", admin.AccessToken,
            new { storeName = "متجر", categoryCode = "restaurant", phoneNumber = "0791234567", isActive = false });
        Assert.False(deactivate.Body.GetProperty("merchantActive").GetBoolean());
        Assert.True(deactivate.Body.GetProperty("loginActive").GetBoolean());
        using (var client = factory.Client())
            await client.LoginAsync(merchant.Username, ApiClient.StrongPassword, ClientTypes.MerchantWeb); // Sign-in still works.

        var nextArea = await factory.CreateAreaAsync(admin.AccessToken, gov, "العبدلي");
        var moved = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{merchant.MerchantId}/pickup", admin.AccessToken,
            new { areaId = nextArea, latitude = 31.96, longitude = 35.91, source = "manual" });
        Assert.Equal(HttpStatusCode.OK, moved.Status);
        Assert.Equal(nextArea, moved.Body.GetProperty("pickup").GetProperty("areaId").GetGuid());
        var nullIsland = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{merchant.MerchantId}/pickup", admin.AccessToken,
            new { areaId = nextArea, latitude = 0, longitude = 0, source = "manual" });
        Assert.Equal("coordinates_null_island", nullIsland.Body.GetProperty("errors").GetProperty("coordinates")[0].GetString());
        Assert.True(await factory.WithDbAsync(db => db.Set<AuditEvent>().AnyAsync(e => e.EventType == "merchant.pickup_updated" && e.ResourceId == merchant.MerchantId.ToString())));
    }
}
