using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Npgsql;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Dispatch.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Hosting;
using Shahm.Platform.Persistence;

namespace Shahm.IntegrationTests;

/// <summary>
/// Stabilization correction 2026-12-15, F1 (D-P65 stays open): on a Production-profile host using the restricted runtime
/// login, no caller can create or advance an order. A Testing host on the same database prepares synthetic orders in
/// every state (local synthetic environments are allowed); the Production host then tries each command Codex reproduced,
/// plus caller-side bypass attempts, and nothing changes. Quotes, reads, cancellation and non-order commands still work.
/// </summary>
public sealed class RealOrderGateTests : IAsyncLifetime
{
    private readonly RestrictedApiFactory _setup = new();
    private ShahmApiFactory? _production;

    private sealed record World(Guid Gov, Guid Destination, Guid MerchantId, string MerchantUser, Guid CaptainId, string CaptainUser,
        string Pending, string Offered, Guid OfferId, string Accepted, string Cancellable);

    public async ValueTask InitializeAsync()
    {
        await _setup.InitializeAsync();
        // A second process on the same database, Production profile, API connection = the restricted runtime login.
        _production = new ShahmApiFactory
        {
            EnvironmentName = "Production",
            CreateDatabase = false,
            Overrides = new()
            {
                ["ConnectionStrings:Shahm"] = new NpgsqlConnectionStringBuilder(_setup.ConnectionString) { Username = _setup.RuntimeRole, Password = null }.ConnectionString,
                ["Auth:PolicyProfile"] = "synthetic-test-profile",
                ["Auth:Approvals:SessionPolicyDecision"] = "synthetic-test-reference",
                ["Auth:Approvals:PasswordPolicyDecision"] = "D-P53",
                ["Auth:Approvals:UsernameReservationDecision"] = "synthetic-test-reference",
            },
        };
    }

    public async ValueTask DisposeAsync()
    {
        if (_production is not null) await _production.DisposeAsync();
        await _setup.DisposeAsync();
    }

    /// <summary>Synthetic data prepared on the Testing host: orders pending, offered (open offer), accepted and a spare pending one.</summary>
    private async Task<World> WorldAsync()
    {
        var admin = await _setup.AdminAsync();
        var gov = await _setup.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await _setup.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var destination = await _setup.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        var (merchantId, _, merchantUser) = await _setup.CreateMerchantAsync(admin.AccessToken, pickup);
        Assert.Equal(HttpStatusCode.OK, (await _setup.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", admin.AccessToken, new { action = "enable", areaIds = new[] { destination } })).Status);
        Assert.Equal(HttpStatusCode.OK, (await _setup.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{destination}", admin.AccessToken, new { deliveryFeeFils = 2500, isActive = true })).Status);
        using var client = _setup.Client();
        var merchant = await client.LoginAsync(merchantUser, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        async Task<string> OrderAsync()
        {
            var quote = await _setup.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", merchant.AccessToken, new { destinationAreaId = destination }, key: "");
            var order = await _setup.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", merchant.AccessToken, new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = destination });
            Assert.True(order.Status == HttpStatusCode.Created, order.Raw);
            return order.Body.GetProperty("orderNumber").GetString()!;
        }
        async Task<(Guid Id, string User, SignedIn Session)> CaptainAsync()
        {
            var user = ApiClient.NewUsername("cap");
            var created = await _setup.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken, new { username = user, password = ApiClient.StrongPassword, fullName = "كابتن بوابة", phoneNumber = "0791234567" });
            Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
            var session = await client.LoginAsync(user, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
            Assert.Equal(HttpStatusCode.OK, (await _setup.CallAsync(HttpMethod.Put, "/api/v1/captain/availability", session.AccessToken, new { isAvailable = true })).Status);
            Assert.Equal(HttpStatusCode.OK, (await _setup.CallAsync(HttpMethod.Put, "/api/v1/captain/location", session.AccessToken,
                new { latitude = CatalogueFixtures.Latitude + 0.01, longitude = CatalogueFixtures.Longitude, accuracyMeters = 20, capturedAt = _setup.Clock.GetUtcNow() }, key: "")).Status);
            return (created.Body.GetProperty("userId").GetGuid(), user, session);
        }
        async Task<Guid> OfferAsync(string number, Guid captainId)
        {
            var offered = await _setup.CallAsync(HttpMethod.Post, $"/api/v1/admin/orders/{number}/private-offer", admin.AccessToken, new { captainUserId = captainId });
            Assert.True(offered.Status == HttpStatusCode.Created, offered.Raw);
            return offered.Body.GetProperty("openOffer").GetProperty("offerId").GetGuid();
        }

        var pending = await OrderAsync();
        var offeredOrder = await OrderAsync();
        var acceptedOrder = await OrderAsync();
        var cancellable = await OrderAsync();
        var first = await CaptainAsync();
        var second = await CaptainAsync();
        var acceptedOffer = await OfferAsync(acceptedOrder, second.Id);
        Assert.Equal(HttpStatusCode.OK, (await _setup.CallAsync(HttpMethod.Post, $"/api/v1/captain/offers/{acceptedOffer}/accept", second.Session.AccessToken)).Status);
        var openOffer = await OfferAsync(offeredOrder, first.Id);
        return new World(gov, destination, merchantId, merchantUser, first.Id, first.User, pending, offeredOrder, openOffer, acceptedOrder, cancellable);
    }

    private static void Refused(ApiResult r) =>
        Assert.True(r.Status == HttpStatusCode.Forbidden && r.Code == "orders_not_enabled", $"{(int)r.Status}: {r.Raw}");

    private Task<T> Db<T>(Func<ShahmDbContext, Task<T>> query) => _setup.WithDbAsync(query);

    [Fact]
    public async Task On_a_Production_host_no_caller_can_create_or_advance_an_order()
    {
        var w = await WorldAsync();
        var prod = _production!;
        using var client = prod.Client();
        var adminUser = ApiClient.NewUsername("adm");
        await _setup.SeedAccountAsync(ShahmRoles.Admin, adminUser);
        var admin = await client.LoginAsync(adminUser, ApiClient.StrongPassword, ClientTypes.AdminWeb, prod.Origin);
        var merchant = await client.LoginAsync(w.MerchantUser, ApiClient.StrongPassword, ClientTypes.MerchantWeb, prod.Origin);
        var captain = await client.LoginAsync(w.CaptainUser, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        var before = await Db(async db => (Orders: await db.Set<Order>().CountAsync(), Offers: await db.Set<OrderOffer>().CountAsync(),
            Assignments: await db.Set<OrderAssignment>().CountAsync(), Events: await db.Set<OrderEvent>().CountAsync()));

        // Quotes are not orders and hold no Google-derived data: still issued.
        var quote = await prod.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", merchant.AccessToken, new { destinationAreaId = w.Destination }, key: "");
        Assert.Equal(HttpStatusCode.Created, quote.Status);
        var adminQuote = await prod.CallAsync(HttpMethod.Post, $"/api/v1/admin/merchants/{w.MerchantId}/delivery-quotes", admin.AccessToken, new { destinationAreaId = w.Destination }, key: "");
        Assert.Equal(HttpStatusCode.Created, adminQuote.Status);

        // Creation, both channels.
        Refused(await prod.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", merchant.AccessToken,
            new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = w.Destination }));
        Refused(await prod.CallAsync(HttpMethod.Post, "/api/v1/admin/orders/external", admin.AccessToken, new
        {
            merchantId = w.MerchantId, quoteId = adminQuote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = w.Destination, zoneReviewConfirmed = true,
            destination = new { latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude, addressText = "عنوان تجريبي" }, buildingDetails = "بناية تجريبية",
        }));
        // Progression of existing orders: offer, acceptance, arrival.
        Refused(await prod.CallAsync(HttpMethod.Post, $"/api/v1/admin/orders/{w.Pending}/private-offer", admin.AccessToken, new { captainUserId = w.CaptainId }));
        Refused(await prod.CallAsync(HttpMethod.Post, $"/api/v1/captain/offers/{w.OfferId}/accept", captain.AccessToken));
        var assigned = await Db(db => db.Set<OrderAssignment>().Where(a => a.EndedAt == null).Select(a => a.CaptainUserId).SingleAsync());
        var assignedUser = await Db(db => db.Users.Where(u => u.Id == assigned).Select(u => u.UserName!).SingleAsync());
        var assignedSession = await client.LoginAsync(assignedUser, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        Refused(await prod.CallAsync(HttpMethod.Post, $"/api/v1/captain/orders/{w.Accepted}/arrival", assignedSession.AccessToken));

        // No caller-side switch opens it: headers, query values and extra body fields are ignored.
        using (var request = ApiClient.Authorized(HttpMethod.Post, $"/api/v1/admin/orders/{w.Pending}/private-offer?test=true&realOrders=true&dp65=approved", admin.AccessToken,
            new { captainUserId = w.CaptainId, test = true, synthetic = true, realOrders = true }, Guid.NewGuid().ToString()))
        {
            foreach (var header in new[] { "X-Shahm-Test", "X-Shahm-Synthetic", "X-Real-Orders", "X-Shahm-Environment" }) request.Headers.Add(header, "true");
            request.Headers.Add("X-Test-Peer-Address", "127.0.0.1");
            using var response = await client.SendAsync(request);
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            Assert.Equal("orders_not_enabled", (await response.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("code").GetString());
        }

        // Nothing was written.
        var after = await Db(async db => (Orders: await db.Set<Order>().CountAsync(), Offers: await db.Set<OrderOffer>().CountAsync(),
            Assignments: await db.Set<OrderAssignment>().CountAsync(), Events: await db.Set<OrderEvent>().CountAsync()));
        Assert.Equal(before, after);
        Assert.Equal(OfferStatuses.Open, await Db(db => db.Set<OrderOffer>().Where(o => o.Id == w.OfferId).Select(o => o.Status).SingleAsync()));
        Assert.Null(await Db(db => db.Set<Order>().Where(o => o.Status == OrderStatuses.Accepted).Select(o => o.PickupArrivedAt).SingleAsync()));
        Assert.Equal(0, await Db(db => db.Set<OrderEvent>().CountAsync(e => e.EventType == OrderEventTypes.PickupArrived)));

        // Safe reads, cancellation (recovery) and non-order commands still work on the same host.
        Assert.Equal(HttpStatusCode.OK, (await prod.CallAsync(HttpMethod.Get, "/api/v1/admin/orders/directory", admin.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.OK, (await prod.CallAsync(HttpMethod.Get, $"/api/v1/admin/orders/{w.Pending}/offer-candidates", admin.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.OK, (await prod.CallAsync(HttpMethod.Get, "/api/v1/merchant/orders/directory", merchant.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.OK, (await prod.CallAsync(HttpMethod.Get, $"/api/v1/merchant/orders/{w.Pending}", merchant.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.OK, (await prod.CallAsync(HttpMethod.Get, "/api/v1/captain/offers", captain.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.OK, (await prod.CallAsync(HttpMethod.Get, "/api/v1/captain/orders/active", assignedSession.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.OK, (await prod.CallAsync(HttpMethod.Post, $"/api/v1/merchant/orders/{w.Cancellable}/cancel", merchant.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.OK, (await prod.CallAsync(HttpMethod.Put, "/api/v1/captain/availability", captain.AccessToken, new { isAvailable = false })).Status);
        Assert.Equal(HttpStatusCode.OK, (await prod.CallAsync(HttpMethod.Put, "/api/v1/captain/location", captain.AccessToken,
            new { latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude, accuracyMeters = 15, capturedAt = prod.Clock.GetUtcNow().AddSeconds(1) }, key: "")).Status);
        Assert.Equal(HttpStatusCode.OK, (await prod.CallAsync(HttpMethod.Get, $"/api/v1/admin/areas/directory?governorateId={w.Gov}", admin.AccessToken)).Status);
    }

    [Fact]
    public async Task The_persistence_backstop_refuses_an_order_write_that_bypasses_the_routes()
    {
        var w = await WorldAsync();
        var orderId = await Db(db => db.Set<Order>().Where(o => o.Status == OrderStatuses.PendingDispatch).Select(o => o.Id).FirstAsync());
        using var scope = _production!.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        db.Add(new OrderAssignment { Id = Guid.NewGuid(), OrderId = orderId, CaptainUserId = w.CaptainId, AssignedAt = DateTimeOffset.UtcNow });
        await Assert.ThrowsAsync<RealOrdersBlockedException>(() => db.SaveChangesAsync());
        Assert.Equal(1, await Db(d => d.Set<OrderAssignment>().CountAsync()));
    }

    /// <summary>
    /// D-A129: the backstop also covers modifications. On the Production host (no request, EF saves, sync and async)
    /// accepting, offering, arriving, accepting an offer and re-targeting an assignment are refused and change nothing;
    /// withdrawing an offer and cancelling its order is allowed.
    /// </summary>
    [Fact]
    public async Task The_backstop_refuses_modifications_that_advance_orders_and_allows_cancelling()
    {
        var w = await WorldAsync();
        using var scope = _production!.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();

        var pending = await db.Set<Order>().FirstAsync(o => o.Status == OrderStatuses.PendingDispatch);
        pending.Status = OrderStatuses.Accepted;
        await Assert.ThrowsAsync<RealOrdersBlockedException>(() => db.SaveChangesAsync());
        db.ChangeTracker.Clear();
        db.Set<Order>().First(o => o.Id == pending.Id).Status = OrderStatuses.OfferedPrivately;
        Assert.Throws<RealOrdersBlockedException>(() => db.SaveChanges());
        db.ChangeTracker.Clear();

        var accepted = await db.Set<Order>().FirstAsync(o => o.Status == OrderStatuses.Accepted);
        accepted.PickupArrivedAt = DateTimeOffset.UtcNow;
        await Assert.ThrowsAsync<RealOrdersBlockedException>(() => db.SaveChangesAsync());
        db.ChangeTracker.Clear();
        var assignment = await db.Set<OrderAssignment>().FirstAsync(a => a.OrderId == accepted.Id);
        assignment.CaptainUserId = w.CaptainId;
        await Assert.ThrowsAsync<RealOrdersBlockedException>(() => db.SaveChangesAsync());
        db.ChangeTracker.Clear();
        var offer = await db.Set<OrderOffer>().FirstAsync(o => o.Id == w.OfferId);
        offer.Status = OfferStatuses.Accepted;
        await Assert.ThrowsAsync<RealOrdersBlockedException>(() => db.SaveChangesAsync());
        db.ChangeTracker.Clear();

        Assert.Equal(OrderStatuses.PendingDispatch, await Db(d => d.Set<Order>().Where(o => o.Id == pending.Id).Select(o => o.Status).SingleAsync()));
        Assert.Null(await Db(d => d.Set<Order>().Where(o => o.Id == accepted.Id).Select(o => o.PickupArrivedAt).SingleAsync()));
        Assert.Equal(OfferStatuses.Open, await Db(d => d.Set<OrderOffer>().Where(o => o.Id == w.OfferId).Select(o => o.Status).SingleAsync()));

        // Allowed without the gate: withdraw the open offer and cancel its order.
        var open = await db.Set<OrderOffer>().FirstAsync(o => o.Id == w.OfferId);
        open.Status = OfferStatuses.Withdrawn;
        open.WithdrawnAt = DateTimeOffset.UtcNow;
        var offered = await db.Set<Order>().FirstAsync(o => o.Id == open.OrderId);
        offered.Status = OrderStatuses.Cancelled;
        offered.CancelledAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync();
        Assert.Equal(OrderStatuses.Cancelled, await Db(d => d.Set<Order>().Where(o => o.Id == open.OrderId).Select(o => o.Status).SingleAsync()));
    }

    /// <summary>Every static layer, alone, refuses; a Release build refuses even with every other layer met.</summary>
    [Theory]
    [InlineData(true, "Testing", "true", 0, "Host=127.0.0.1", "")]
    [InlineData(true, "Development", "TRUE", 0, "Host=localhost", "")]
    [InlineData(false, "Development", "true", 0, "Host=127.0.0.1", "release_build")]
    [InlineData(false, "Testing", "true", 0, "Host=127.0.0.1", "release_build")]
    [InlineData(true, "Production", "true", 0, "Host=127.0.0.1", "environment")]
    [InlineData(true, "Staging", "true", 0, "Host=127.0.0.1", "environment")]
    [InlineData(true, "development", "true", 0, "Host=127.0.0.1", "environment")]
    [InlineData(true, "", "true", 0, "Host=127.0.0.1", "environment")]
    [InlineData(true, "Testing", null, 0, "Host=127.0.0.1", "opt_in")]
    [InlineData(true, "Testing", "false", 0, "Host=127.0.0.1", "opt_in")]
    [InlineData(true, "Testing", "yes", 0, "Host=127.0.0.1", "opt_in")]
    [InlineData(true, "Testing", "1", 0, "Host=127.0.0.1", "opt_in")]
    [InlineData(true, "Testing", "true", 1, "Host=127.0.0.1", "trusted_proxies")]
    [InlineData(true, "Testing", "true", 0, "Host=postgres", "database_host")]
    [InlineData(true, "Testing", "true", 0, "Host=db.example.com", "database_host")]
    [InlineData(true, "Testing", "true", 0, "Host=10.0.0.5", "database_host")]
    [InlineData(true, "Testing", "true", 0, "Host=127.0.0.1,db.example.com", "database_host")]
    [InlineData(true, "Testing", "true", 0, null, "database_host")]
    [InlineData(false, "Production", null, 2, "Host=db.example.com", "release_build,environment,opt_in,trusted_proxies,database_host")]
    public void Each_static_layer_refuses_on_its_own(bool debugBuild, string environment, string? optIn, int proxies, string? connection, string expected) =>
        Assert.Equal(expected, string.Join(',', RealOrderGate.StaticRefusals(debugBuild, environment, optIn, proxies, connection)));

    [Theory]
    [InlineData("Host=localhost", true)]
    [InlineData("Host=127.0.0.1", true)]
    [InlineData("Host=127.1.2.3", true)]
    [InlineData("Host=::1", true)]
    [InlineData("Host=[::1]", true)]
    [InlineData("Host=/var/run/postgresql", true)]
    [InlineData("Host=localhost,127.0.0.1", true)]
    [InlineData("Host=postgres", false)]
    [InlineData("Host=host.docker.internal", false)]
    [InlineData("Host=192.168.1.10", false)]
    [InlineData("Host=0.0.0.0", false)]
    [InlineData("Host=localhost.example.com", false)]
    public void The_database_must_be_on_this_machine(string connection, bool local) =>
        Assert.Equal(local, RealOrderGate.IsLocalDatabase(connection));

    [Theory]
    [InlineData("http://localhost:5147", true)]
    [InlineData("https://localhost:7185", true)]
    [InlineData("http://127.0.0.1:5000", true)]
    [InlineData("http://[::1]:5000", true)]
    [InlineData("http://unix:/tmp/shahm.sock", true)]
    [InlineData("http://*:10000", false)]
    [InlineData("http://+:80", false)]
    [InlineData("http://0.0.0.0:80", false)]
    [InlineData("http://[::]:80", false)]
    [InlineData("http://192.168.1.5:80", false)]
    [InlineData("http://api.example.com:80", false)]
    [InlineData("not an address", false)]
    public void Only_loopback_listeners_count_as_local(string address, bool local) =>
        Assert.Equal(local, RealOrderGate.IsLoopbackListenAddress(address));

    [Fact]
    public void This_test_build_is_a_Debug_build() =>
        // The integration suite runs a Debug build; Release is proved by backend/scripts/real-order-gate-release.test.sh.
        Assert.True(RealOrderGate.CompiledForSynthetic);
}

/// <summary>
/// B1 request and database layers on a live Testing host where every other layer holds: each bypass attempt gets
/// <c>403 orders_not_enabled</c> and writes no order; the control request succeeds. The runtime login cannot touch the marker.
/// </summary>
public sealed class RealOrderGateLayerTests
{
    private static async Task<(ShahmApiFactory Factory, SignedIn Merchant, Guid Destination)> WorldAsync(ShahmApiFactory factory)
    {
        await factory.InitializeAsync();
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var destination = await factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        var (merchantId, _, merchantUser) = await factory.CreateMerchantAsync(admin.AccessToken, pickup);
        await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", admin.AccessToken, new { action = "enable", areaIds = new[] { destination } });
        await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{destination}", admin.AccessToken, new { deliveryFeeFils = 2500, isActive = true });
        using var client = factory.Client();
        return (factory, await client.LoginAsync(merchantUser, ApiClient.StrongPassword, ClientTypes.MerchantWeb), destination);
    }

    /// <summary>Quotes (always allowed) then tries to create an order with the given extra headers.</summary>
    private static async Task<(HttpStatusCode Status, string? Code)> OrderAsync(ShahmApiFactory factory, SignedIn merchant, Guid destination, params (string Name, string Value)[] headers)
    {
        var quote = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", merchant.AccessToken, new { destinationAreaId = destination }, key: "");
        Assert.Equal(HttpStatusCode.Created, quote.Status);
        using var client = factory.Client();
        using var request = ApiClient.Authorized(HttpMethod.Post, "/api/v1/merchant/orders", merchant.AccessToken,
            new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = destination }, Guid.NewGuid().ToString());
        foreach (var (name, value) in headers)
        {
            if (string.Equals(name, "Host", StringComparison.OrdinalIgnoreCase)) request.Headers.Host = value;
            else request.Headers.TryAddWithoutValidation(name, value);
        }
        using var response = await client.SendAsync(request);
        var raw = await response.Content.ReadAsStringAsync();
        return (response.StatusCode, raw.Length == 0 ? null : JsonDocument.Parse(raw).RootElement.TryGetProperty("code", out var c) ? c.GetString() : null);
    }

    private static readonly (HttpStatusCode, string?) Refused = (HttpStatusCode.Forbidden, "orders_not_enabled");

    [Fact]
    public async Task Every_request_layer_refuses_and_the_local_control_succeeds()
    {
        await using var f = new ShahmApiFactory();
        var (factory, merchant, destination) = await WorldAsync(f);
        Assert.Equal(HttpStatusCode.Created, (await OrderAsync(factory, merchant, destination)).Status);
        Assert.Equal(Refused, await OrderAsync(factory, merchant, destination, ("X-Test-Peer-Address", "10.0.0.5")));
        Assert.Equal(Refused, await OrderAsync(factory, merchant, destination, ("X-Test-Peer-Address", "203.0.113.9")));
        Assert.Equal(Refused, await OrderAsync(factory, merchant, destination, ("X-Test-Peer-Address", "172.17.0.1")));
        Assert.Equal(Refused, await OrderAsync(factory, merchant, destination, ("Host", "api.example.com")));
        Assert.Equal(Refused, await OrderAsync(factory, merchant, destination, ("Host", "shahm-staging.onrender.com")));
        foreach (var header in RealOrderGate.ProxyHeaders)
            Assert.True(await OrderAsync(factory, merchant, destination, (header, "127.0.0.1")) == Refused, header);
        // Only the control order exists: no refused attempt wrote anything.
        Assert.Equal(1, await factory.WithDbAsync(db => db.Set<Order>().CountAsync()));
    }

    [Fact]
    public async Task An_unmarked_database_is_refused()
    {
        await using var f = new ShahmApiFactory { MarkDatabaseSynthetic = false };
        var (factory, merchant, destination) = await WorldAsync(f);
        Assert.Equal(Refused, await OrderAsync(factory, merchant, destination));
        Assert.Equal(0, await factory.WithDbAsync(db => db.Set<Order>().CountAsync()));
    }

    [Fact]
    public async Task A_marker_naming_another_database_is_refused()
    {
        await using var f = new ShahmApiFactory { MarkDatabaseSynthetic = false };
        var (factory, merchant, destination) = await WorldAsync(f);
        var cluster = await ClusterIdAsync();
        await ExecAsync(ShahmApiFactory.ServerConnection, $"COMMENT ON DATABASE \"{factory.DatabaseName}\" IS '{RealOrderGate.MarkerText("shahm_production", cluster)}'");
        Assert.Equal(Refused, await OrderAsync(factory, merchant, destination));
    }

    /// <summary>
    /// D-A128: the marker is bound to the cluster's system identifier, so a database copied to another cluster (a hosted
    /// restore of <c>pg_dump --create</c>, which carries the comment) no longer matches; the v1 format is refused too.
    /// </summary>
    [Fact]
    public async Task A_marker_from_another_cluster_or_the_old_format_is_refused()
    {
        await using var f = new ShahmApiFactory { MarkDatabaseSynthetic = false };
        var (factory, merchant, destination) = await WorldAsync(f);
        var cluster = await ClusterIdAsync();
        var other = cluster == "1" ? "2" : "1";
        foreach (var marker in new[]
                 {
                     RealOrderGate.MarkerText(factory.DatabaseName, other),
                     $"shahm-synthetic-v1:{factory.DatabaseName}",
                     RealOrderGate.MarkerText(factory.DatabaseName, cluster) + " ",
                 })
        {
            await ExecAsync(ShahmApiFactory.ServerConnection, $"COMMENT ON DATABASE \"{factory.DatabaseName}\" IS '{marker}'");
            Assert.Equal(Refused, await OrderAsync(factory, merchant, destination));
        }
        Assert.Equal(0, await factory.WithDbAsync(db => db.Set<Order>().CountAsync()));
    }

    /// <summary>
    /// D-A128: a server listening on a non-loopback address (a Debug image in a container listens on all interfaces) is
    /// refused even when every other layer holds; loopback listeners are allowed.
    /// </summary>
    [Fact]
    public async Task A_listener_on_a_non_loopback_address_is_refused()
    {
        await using var f = new ShahmApiFactory();
        var (factory, merchant, destination) = await WorldAsync(f);
        var addresses = new ServerAddressesFeature();
        factory.Server.Features.Set<IServerAddressesFeature>(addresses);
        addresses.Addresses.Add("http://127.0.0.1:5147");
        Assert.Equal(HttpStatusCode.Created, (await OrderAsync(factory, merchant, destination)).Status);
        foreach (var exposed in new[] { "http://*:10000", "http://0.0.0.0:8080", "http://[::]:8080", "http://192.168.1.20:5147" })
        {
            addresses.Addresses.Clear();
            addresses.Addresses.Add("http://localhost:5147");
            addresses.Addresses.Add(exposed);
            Assert.True(await OrderAsync(factory, merchant, destination) == Refused, exposed);
        }
        Assert.Equal(1, await factory.WithDbAsync(db => db.Set<Order>().CountAsync()));
    }

    [Theory]
    [InlineData("false")]
    [InlineData("yes")]
    [InlineData("")]
    public async Task Without_the_explicit_opt_in_orders_are_refused(string optIn)
    {
        await using var f = new ShahmApiFactory { Overrides = new() { ["LocalSynthetic:Enabled"] = optIn } };
        var (factory, merchant, destination) = await WorldAsync(f);
        Assert.Equal(Refused, await OrderAsync(factory, merchant, destination));
    }

    [Fact]
    public async Task A_configured_trusted_proxy_is_refused()
    {
        await using var f = new ShahmApiFactory { Overrides = new() { ["Network:TrustedProxies:0"] = "127.0.0.1" } };
        var (factory, merchant, destination) = await WorldAsync(f);
        Assert.Equal(Refused, await OrderAsync(factory, merchant, destination));
    }

    [Fact]
    public async Task The_runtime_login_cannot_set_change_or_remove_the_marker()
    {
        await using var factory = new RestrictedApiFactory();
        await factory.InitializeAsync();
        var runtime = new NpgsqlConnectionStringBuilder(factory.ConnectionString) { Username = factory.RuntimeRole, Password = null }.ConnectionString;
        foreach (var sql in new[]
                 {
                     $"COMMENT ON DATABASE \"{factory.DatabaseName}\" IS '{RealOrderGate.MarkerText(factory.DatabaseName, "1")}'",
                     $"COMMENT ON DATABASE \"{factory.DatabaseName}\" IS NULL",
                     $"ALTER DATABASE \"{factory.DatabaseName}\" RENAME TO stolen_name",
                     $"ALTER DATABASE \"{factory.DatabaseName}\" OWNER TO \"{factory.RuntimeRole}\"",
                 })
            Assert.Equal("42501", (await Assert.ThrowsAsync<PostgresException>(() => ExecAsync(runtime, sql))).SqlState);
    }

    private static async Task<string> ClusterIdAsync()
    {
        await using var c = new NpgsqlConnection(ShahmApiFactory.ServerConnection);
        await c.OpenAsync();
        await using var cmd = new NpgsqlCommand("SELECT system_identifier::text FROM pg_control_system()", c);
        return (string)(await cmd.ExecuteScalarAsync())!;
    }

    private static async Task ExecAsync(string connection, string sql)
    {
        await using var c = new NpgsqlConnection(connection);
        await c.OpenAsync();
        await using var cmd = new NpgsqlCommand(sql, c);
        await cmd.ExecuteNonQueryAsync();
    }
}
