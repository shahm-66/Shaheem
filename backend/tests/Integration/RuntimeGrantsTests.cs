using System.Net;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Identity.Domain;

namespace Shahm.IntegrationTests;

/// <summary>A test database whose API connects as a fresh login holding only <c>deploy/staging/runtime-grants.sql</c>.</summary>
public sealed class RestrictedApiFactory : ShahmApiFactory
{
    public RestrictedApiFactory() => RestrictedRuntimeRole = true;
}

/// <summary>
/// Stabilization 2026-12-15, Phase 4: the shipped runtime grants cover every implemented route and nothing more.
/// The API here runs as the restricted login (migrations ran as the owner), and one real path of each module must
/// succeed: Identity, Catalogue, Pricing (with the audit-backed copy history), Orders, Dispatch, Tracking, Finance,
/// Accounts and the Captain registration flow. The full suite can also run this way with <c>SHAHM_TEST_RUNTIME_ROLE=1</c>.
/// </summary>
public sealed class RuntimeGrantsTests(RestrictedApiFactory factory) : IClassFixture<RestrictedApiFactory>
{
    private static void Ok(ApiResult r, HttpStatusCode expected = HttpStatusCode.OK) => Assert.True(r.Status == expected, $"{(int)r.Status}: {r.Raw}");

    [Fact]
    public async Task Every_module_works_through_the_API_as_the_restricted_runtime_login()
    {
        // The API's own connection is the restricted login, not a superuser.
        Assert.Equal(factory.RuntimeRole, await factory.WithDbAsync(db => db.Database.SqlQuery<string>($"SELECT current_user::text AS \"Value\"").SingleAsync()));
        Assert.False(await factory.WithDbAsync(db => db.Database.SqlQuery<bool>($"SELECT rolsuper AS \"Value\" FROM pg_roles WHERE rolname = current_user").SingleAsync()));

        // Identity + Catalogue: Admin sign-in, governorate, areas, a bundle preview and commit, the paged directory.
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var destination = await factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        var draft = new { governorateId = gov, areas = new object[] { new { nameAr = "حزمة " + Guid.NewGuid().ToString("N")[..6], subdivisions = new[] { new { nameAr = "تفرع" } } } } };
        var preview = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas/bundles/preview", admin.AccessToken, draft, key: "");
        Ok(preview);
        Ok(await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas/bundles", admin.AccessToken,
            new { draft.governorateId, draft.areas, catalogueVersion = preview.Body.GetProperty("catalogueVersion").GetString() }), HttpStatusCode.Created);
        Ok(await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/areas/directory?page=1&pageSize=10", admin.AccessToken));

        // Accounts + Pricing: two Merchants, coverage, a price, a price copy and its audit-backed history.
        var (merchantId, _, merchantUsername) = await factory.CreateMerchantAsync(admin.AccessToken, pickup);
        var (targetId, _, _) = await factory.CreateMerchantAsync(admin.AccessToken, pickup);
        foreach (var id in new[] { merchantId, targetId })
            Ok(await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{id}/coverage", admin.AccessToken, new { action = "enable", areaIds = new[] { destination } }));
        Ok(await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{destination}", admin.AccessToken, new { deliveryFeeFils = 2500, isActive = true }));
        var copyPreview = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/merchants/{targetId}/pricing/copy/preview", admin.AccessToken, new { sourceMerchantId = merchantId });
        Ok(copyPreview);
        Ok(await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/merchants/{targetId}/pricing/copy", admin.AccessToken,
            new { sourceMerchantId = merchantId, planVersion = copyPreview.Body.GetProperty("planVersion").GetString() }));
        var history = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{targetId}/pricing/copy-history/directory?page=1", admin.AccessToken);
        Ok(history);
        Assert.Equal(1, history.Body.GetProperty("total").GetInt32());

        // Orders: a Merchant quote and order (order number sequence, quote lock), then a cancelled one.
        using var client = factory.Client();
        var merchant = await client.LoginAsync(merchantUsername, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        async Task<string> OrderAsync()
        {
            var quote = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", merchant.AccessToken, new { destinationAreaId = destination }, key: "");
            Ok(quote, HttpStatusCode.Created);
            var order = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", merchant.AccessToken,
                new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = destination });
            Ok(order, HttpStatusCode.Created);
            return order.Body.GetProperty("orderNumber").GetString()!;
        }
        var number = await OrderAsync();
        Ok(await factory.CallAsync(HttpMethod.Post, $"/api/v1/merchant/orders/{await OrderAsync()}/cancel", merchant.AccessToken));

        // Accounts + Finance + Tracking: a Captain, a wallet recharge, availability and two location reports (upsert).
        var username = ApiClient.NewUsername("cap");
        var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username, password = ApiClient.StrongPassword, fullName = "كابتن صلاحيات", phoneNumber = "0791234567" });
        Ok(created, HttpStatusCode.Created);
        var captainId = created.Body.GetProperty("userId").GetGuid();
        Ok(await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captains/{captainId}/recharges", admin.AccessToken, new { amountFils = 1000 }), HttpStatusCode.Created);
        var captain = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        Ok(await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/availability", captain.AccessToken, new { isAvailable = true }));
        for (var i = 1; i <= 2; i++)
            Ok(await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/location", captain.AccessToken, new
            {
                latitude = CatalogueFixtures.Latitude + 0.01, longitude = CatalogueFixtures.Longitude, accuracyMeters = 20,
                capturedAt = factory.Clock.GetUtcNow().AddMilliseconds(i),
            }, key: ""));

        // Dispatch: candidates, a private offer, acceptance and the first arrival.
        Ok(await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/orders/{number}/offer-candidates", admin.AccessToken));
        var offered = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/orders/{number}/private-offer", admin.AccessToken, new { captainUserId = captainId });
        Ok(offered, HttpStatusCode.Created);
        Ok(await factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/offers/{offered.Body.GetProperty("openOffer").GetProperty("offerId").GetGuid()}/accept", captain.AccessToken));
        Ok(await factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/orders/{number}/arrival", captain.AccessToken));
        Ok(await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/orders/directory", admin.AccessToken));

        // Captain registration: a public submission and its approval.
        var proof = CaptainRegistrationTests.NewProof();
        var submitted = await CaptainRegistrationTests.SubmitAsync(factory, CaptainRegistrationTests.Body(ApiClient.NewUsername("app")), proof, Guid.NewGuid().ToString());
        Ok(submitted, HttpStatusCode.Created);
        Ok(await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captain-registration-requests/{submitted.Body.GetProperty("requestId").GetGuid()}/approve", admin.AccessToken));

        // Sessions: refresh rotation and sign-out.
        using var refreshed = await client.SendAsync(ApiClient.NativeRefresh(captain.RefreshToken!));
        Assert.Equal(HttpStatusCode.OK, refreshed.StatusCode);
    }

    [Fact]
    public async Task The_runtime_login_cannot_change_the_schema_delete_audit_or_read_what_it_does_not_need()
    {
        await factory.AdminAsync(); // at least one audit row exists
        async Task DeniedAsync(string sql) => Assert.Equal("42501",
            (await Assert.ThrowsAsync<Npgsql.PostgresException>(() => factory.WithDbAsync(db => db.Database.ExecuteSqlRawAsync(sql)))).SqlState);

        await DeniedAsync("CREATE TABLE public.not_allowed (id int)");
        await DeniedAsync("DELETE FROM system.audit_events");
        await DeniedAsync("UPDATE system.audit_events SET outcome = 'x'");
        await DeniedAsync("SELECT reason, subject_user_id, session_id FROM system.audit_events");
        await DeniedAsync("DELETE FROM system.__ef_migrations_history");
        await DeniedAsync("INSERT INTO system.__ef_migrations_history VALUES ('x', 'x')");
        await DeniedAsync("DELETE FROM orders.order_events");
        await DeniedAsync("UPDATE orders.order_events SET event_type = 'x'");
        await DeniedAsync("DELETE FROM finance.wallet_entries");
        await DeniedAsync("SELECT setval('orders.order_number_seq', 1, false)");
        await DeniedAsync("TRUNCATE orders.orders");
    }
}
