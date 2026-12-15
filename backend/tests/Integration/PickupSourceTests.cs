using System.Net;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Accounts.Domain;
using Shahm.Platform.Audit;

namespace Shahm.IntegrationTests;

/// <summary>
/// Pickup-point provenance (owner decision A, 2026-12-15, D-A128): every write declares a source; the two Google sources
/// are refused while D-P65 is open; nothing is written on a refusal; the stored source and its author are kept.
/// </summary>
public sealed class PickupSourceTests : IAsyncLifetime
{
    private readonly ShahmApiFactory _factory = new();
    public ValueTask InitializeAsync() => _factory.InitializeAsync();
    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    private static object Body(string username, Guid area, object pickup) => new
    {
        storeName = "متجر " + username, categoryCode = "restaurant", phoneNumber = "0791234567", username,
        password = ApiClient.StrongPassword, pickup,
    };

    private static string FieldCode(ApiResult result, string field) =>
        result.Body.GetProperty("errors").GetProperty(field)[0].GetString()!;

    [Fact]
    public async Task Creation_requires_a_known_declared_source_and_refuses_Google_sources_without_writing()
    {
        var admin = await _factory.AdminAsync();
        var gov = await _factory.CreateGovernorateAsync(admin.AccessToken);
        var area = await _factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        async Task<ApiResult> CreateAsync(string username, string? source) =>
            await _factory.CallAsync(HttpMethod.Post, "/api/v1/admin/merchants", admin.AccessToken, Body(username, area,
                source is null
                    ? new { areaId = area, latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude }
                    : new { areaId = area, latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude, source }));

        var missing = await CreateAsync(ApiClient.NewUsername("mer"), null);
        Assert.Equal((HttpStatusCode.BadRequest, "pickup_source_required"), (missing.Status, FieldCode(missing, "pickup.source")));
        // Exact values only: no case folding, no trimming, and the stored-only legacy value is not declarable.
        foreach (var unknown in new[] { "Manual", " manual", "google", "legacy_unknown", "osm" })
        {
            var result = await CreateAsync(ApiClient.NewUsername("mer"), unknown);
            Assert.Equal((HttpStatusCode.BadRequest, "pickup_source_unknown"), (result.Status, FieldCode(result, "pickup.source")));
        }
        var refusedNames = new List<string>();
        foreach (var google in PickupSources.BlockedUntilDp65)
        {
            var username = ApiClient.NewUsername("mer");
            refusedNames.Add(username);
            var result = await CreateAsync(username, google);
            Assert.Equal(HttpStatusCode.Forbidden, result.Status);
            Assert.Equal("pickup_source_not_permitted", result.Body.GetProperty("code").GetString());
        }
        // A refused creation reserves no username and writes no Merchant or pickup.
        Assert.Equal(0, await _factory.WithDbAsync(db => db.Users.CountAsync(u => refusedNames.Contains(u.UserName!))));
        Assert.Equal(0, await _factory.WithDbAsync(db => db.Set<MerchantPickupLocation>().CountAsync()));

        foreach (var allowed in new[] { PickupSources.OpenStreetMap, PickupSources.Photon, PickupSources.Manual })
        {
            var created = await CreateAsync(ApiClient.NewUsername("mer"), allowed);
            Assert.Equal(HttpStatusCode.Created, created.Status);
            var merchantId = created.Body.GetProperty("merchantId").GetGuid();
            Assert.Equal(allowed, await _factory.WithDbAsync(db => db.Set<MerchantPickupLocation>().Where(p => p.MerchantId == merchantId).Select(p => p.Source).SingleAsync()));
        }
    }

    [Fact]
    public async Task A_pickup_edit_requires_a_source_refuses_Google_and_records_a_changed_declaration()
    {
        var admin = await _factory.AdminAsync();
        var gov = await _factory.CreateGovernorateAsync(admin.AccessToken);
        var area = await _factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var (merchantId, _, _) = await _factory.CreateMerchantAsync(admin.AccessToken, area); // declared openstreetmap
        var path = $"/api/v1/admin/merchants/{merchantId}/pickup";
        Task<ApiResult> EditAsync(object body) => _factory.CallAsync(HttpMethod.Patch, path, admin.AccessToken, body);

        var missing = await EditAsync(new { areaId = area, latitude = 31.96, longitude = 35.91 });
        Assert.Equal((HttpStatusCode.BadRequest, "pickup_source_required"), (missing.Status, FieldCode(missing, "source")));
        foreach (var google in PickupSources.BlockedUntilDp65)
        {
            var refused = await EditAsync(new { areaId = area, latitude = 31.96, longitude = 35.91, source = google });
            Assert.Equal((HttpStatusCode.Forbidden, "pickup_source_not_permitted"), (refused.Status, refused.Body.GetProperty("code").GetString()));
        }
        // Refusals changed nothing: same point, same declaration.
        var stored = await _factory.WithDbAsync(db => db.Set<MerchantPickupLocation>().AsNoTracking().SingleAsync(p => p.MerchantId == merchantId));
        Assert.Equal((CatalogueFixtures.Latitude, PickupSources.OpenStreetMap), (stored.PickupPoint.Y, stored.Source));

        // D-A129: an edit that keeps the stored point may omit the source; the recorded provenance stays (never a default).
        var otherArea = await _factory.CreateAreaAsync(admin.AccessToken, gov, "استلام آخر " + Guid.NewGuid().ToString("N")[..6]);
        var areaOnly = await EditAsync(new { areaId = otherArea, latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude });
        Assert.Equal(HttpStatusCode.OK, areaOnly.Status);
        Assert.Equal(PickupSources.OpenStreetMap, await _factory.WithDbAsync(db => db.Set<MerchantPickupLocation>().Where(p => p.MerchantId == merchantId).Select(p => p.Source).SingleAsync()));
        // A legacy point keeps legacy_unknown on an area-only edit, and moving it still needs a declaration.
        await _factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE accounts.merchant_pickup_locations SET source = 'legacy_unknown' WHERE merchant_id = {merchantId}"));
        Assert.Equal(HttpStatusCode.OK, (await EditAsync(new { areaId = area, latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude })).Status);
        Assert.Equal(PickupSources.LegacyUnknown, await _factory.WithDbAsync(db => db.Set<MerchantPickupLocation>().Where(p => p.MerchantId == merchantId).Select(p => p.Source).SingleAsync()));
        var moved = await EditAsync(new { areaId = area, latitude = 31.97, longitude = 35.92 });
        Assert.Equal((HttpStatusCode.BadRequest, "pickup_source_required"), (moved.Status, FieldCode(moved, "source")));

        // The same point re-declared is a change of its own: stored and audited (from, to), with the Admin as actor.
        var redeclared = await EditAsync(new { areaId = area, latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude, source = PickupSources.Manual });
        Assert.Equal(HttpStatusCode.OK, redeclared.Status);
        Assert.Equal(PickupSources.Manual, await _factory.WithDbAsync(db => db.Set<MerchantPickupLocation>().Where(p => p.MerchantId == merchantId).Select(p => p.Source).SingleAsync()));
        var audit = await _factory.WithDbAsync(db => db.Set<AuditEvent>().AsNoTracking()
            .Where(e => e.EventType == AuditTypes.MerchantPickupUpdated && e.ResourceId == merchantId.ToString()).ToListAsync());
        var change = audit.Single(e => e.Changes!.Contains("\"to\": \"manual\"") || e.Changes.Contains("\"to\":\"manual\""));
        Assert.Equal(admin.UserId, change.ActorUserId);
        // Stored as jsonb (keys reordered), so read it as JSON.
        var source = System.Text.Json.JsonDocument.Parse(change.Changes!).RootElement.GetProperty("source");
        Assert.Equal(("legacy_unknown", "manual"), (source.GetProperty("from").GetString(), source.GetProperty("to").GetString()));
    }
}
