using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Features.BootstrapAdmin;
using Shahm.Modules.Identity.Security;
using Shahm.Platform.Persistence;

namespace Shahm.IntegrationTests;

/// <summary>First-Admin bootstrap: creation, repeat safety, conflicts and concurrency, then a real Admin flow.</summary>
public sealed class BootstrapTests : IAsyncLifetime
{
    private readonly ShahmApiFactory _factory = new();
    public ValueTask InitializeAsync() => _factory.InitializeAsync();
    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    private async Task<BootstrapResult> BootstrapAsync(string username, string? password)
    {
        using var scope = _factory.Services.CreateScope();
        var service = ActivatorUtilities.CreateInstance<BootstrapAdminService>(scope.ServiceProvider);
        return await service.RunAsync(username, _ => Task.FromResult(password), CancellationToken.None);
    }

    [Fact]
    public async Task Bootstrap_is_concurrency_safe_repeat_safe_and_produces_a_working_admin()
    {
        var results = await Task.WhenAll(Enumerable.Range(0, 3).Select(_ => BootstrapAsync("shahm_admin", ApiClient.StrongPassword)));
        Assert.Single(results, r => r.Status == BootstrapStatus.Created);
        Assert.All(results, r => Assert.Contains(r.Status, new[] { BootstrapStatus.Created, BootstrapStatus.AlreadyBootstrapped }));
        var adminRole = ShahmRoles.SeedIds[ShahmRoles.Admin];
        Assert.Equal(1, await _factory.WithDbAsync(db => db.UserRoles.CountAsync(r => r.RoleId == adminRole)));

        var id = results.Single(r => r.Status == BootstrapStatus.Created).UserId!.Value;
        var hashBefore = await _factory.PasswordHashAsync(id);
        var repeat = await BootstrapAsync("SHAHM_ADMIN", "CompletelyOther88_");
        Assert.Equal(BootstrapStatus.AlreadyBootstrapped, repeat.Status);
        Assert.Equal(hashBefore, await _factory.PasswordHashAsync(id));

        // Finding (a): the offline bootstrap goes through IAccountProvisioning and so reserves the
        // username in every profile; a repeat never adds a second reservation.
        var reservations = await _factory.WithDbAsync(db => db.Set<UsernameReservation>().Where(r => r.UserId == id).Select(r => r.NormalizedUsername).ToListAsync());
        Assert.Equal(["shahm_admin"], reservations);

        var different = await BootstrapAsync("another_admin", ApiClient.StrongPassword);
        Assert.Equal(BootstrapStatus.ConflictDifferentAdmin, different.Status);
        Assert.Equal(1, await _factory.WithDbAsync(db => db.UserRoles.CountAsync(r => r.RoleId == adminRole)));

        // The bootstrapped Admin uses the normal login, session and authorization path.
        using var client = _factory.Client();
        var admin = await client.LoginAsync("shahm_admin", ApiClient.StrongPassword, ClientTypes.AdminWeb);
        using var me = await client.SendAsync(ApiClient.Authorized(HttpMethod.Get, "/api/v1/auth/me", admin.AccessToken));
        Assert.Equal(ShahmRoles.Admin, JsonDocument.Parse(await me.Content.ReadAsStringAsync()).RootElement.GetProperty("role").GetString());
        using var create = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username = ApiClient.NewUsername("first"), password = ApiClient.StrongPassword, fullName = "First Captain", phoneNumber = "0791111111" }, Guid.NewGuid().ToString()));
        Assert.Equal(HttpStatusCode.Created, create.StatusCode);
    }

    [Fact]
    public async Task Bootstrap_never_takes_over_an_existing_non_admin_and_validates_input()
    {
        await using var fresh = new ShahmApiFactory();
        await fresh.InitializeAsync();
        var merchantName = ApiClient.NewUsername("taken");
        var merchantId = await fresh.SeedAccountAsync(ShahmRoles.Merchant, merchantName);
        using var scope = fresh.Services.CreateScope();
        var service = ActivatorUtilities.CreateInstance<BootstrapAdminService>(scope.ServiceProvider);

        var takeover = await service.RunAsync(merchantName.ToUpperInvariant(), _ => Task.FromResult<string?>(ApiClient.StrongPassword), CancellationToken.None);
        Assert.Equal(BootstrapStatus.ConflictExistingAccount, takeover.Status);
        var roles = await fresh.WithDbAsync(db => db.UserRoles.Where(r => r.UserId == merchantId).Select(r => r.RoleId).ToListAsync());
        Assert.Equal([ShahmRoles.SeedIds[ShahmRoles.Merchant]], roles);

        Assert.Equal(BootstrapStatus.UsernameInvalid, (await service.RunAsync("ad", _ => Task.FromResult<string?>(ApiClient.StrongPassword), CancellationToken.None)).Status);
        Assert.Equal(BootstrapStatus.PasswordRejected, (await service.RunAsync("shahm_admin", _ => Task.FromResult<string?>("too short"), CancellationToken.None)).Status);
        Assert.Equal(BootstrapStatus.PasswordMissing, (await service.RunAsync("shahm_admin", _ => Task.FromResult<string?>(null), CancellationToken.None)).Status);
        Assert.False(await fresh.WithDbAsync(db => db.UserRoles.AnyAsync(r => r.RoleId == ShahmRoles.SeedIds[ShahmRoles.Admin])));
    }
}

/// <summary>Error contract, routing, OpenAPI, migrations and log hygiene on a shared database.</summary>
public sealed class ContractTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    [Fact]
    public async Task Unknown_route_and_wrong_method_return_problems()
    {
        using var client = factory.Client();
        using var missing = await client.GetAsync("/api/v1/does-not-exist");
        await missing.AssertProblemAsync(HttpStatusCode.NotFound, "not_found");
        using var wrongMethod = await client.GetAsync("/api/v1/auth/login");
        await wrongMethod.AssertProblemAsync(HttpStatusCode.MethodNotAllowed, "method_not_allowed");
        Assert.Contains("POST", wrongMethod.Content.Headers.Allow);
    }

    [Fact]
    public async Task No_public_registration_or_framework_identity_routes_exist()
    {
        using var client = factory.Client();
        foreach (var path in new[] { "/register", "/api/v1/auth/register", "/login", "/api/v1/auth/forgotPassword", "/manage/info" })
        {
            using var response = await client.PostAsync(path, new StringContent("{}", System.Text.Encoding.UTF8, "application/json"));
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        }
        // Merchant creation exists (R2) but is an Admin command, never a public registration route.
        using var merchants = await client.PostAsync("/api/v1/admin/merchants", new StringContent("{}", System.Text.Encoding.UTF8, "application/json"));
        await merchants.AssertProblemAsync(HttpStatusCode.Unauthorized, "authentication_required");
    }

    [Fact]
    public async Task OpenApi_publishes_the_error_matrix_and_only_the_enabled_routes()
    {
        using var client = factory.Client();
        var doc = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json")).RootElement;
        var codes = doc.GetProperty("info").GetProperty("x-shahm-error-codes").EnumerateArray().Select(e => e.GetProperty("code").GetString()).ToList();
        foreach (var code in new[] { "invalid_credentials", "invalid_refresh_token", "csrf_failed", "username_unavailable", "rate_limited", "service_unavailable",
                     "ordering_unavailable", "quote_expired", "quote_already_used", "offer_unavailable", "captain_not_eligible", "order_not_dispatchable", "captain_arrived", "order_cancelled", "order_not_cancellable" })
            Assert.Contains(code, codes);
        var paths = doc.GetProperty("paths").EnumerateObject().Select(p => p.Name).OrderBy(p => p).ToList();
        Assert.Equal(
            ["/api/v1/admin/accounts/{userId}/password-reset", "/api/v1/admin/accounts/{userId}/status",
             "/api/v1/admin/areas", "/api/v1/admin/areas/{areaId}", "/api/v1/admin/areas/bundles", "/api/v1/admin/areas/bundles/preview", "/api/v1/admin/areas/directory",
             "/api/v1/admin/captain-registration-requests", "/api/v1/admin/captain-registration-requests/{requestId}/approve",
             "/api/v1/admin/captain-registration-requests/{requestId}/reject", "/api/v1/admin/captain-registration-requests/directory",
             "/api/v1/admin/captain-registration-requests/summary",
             "/api/v1/admin/captains", "/api/v1/admin/captains/{captainId}", "/api/v1/admin/captains/{captainId}/debits",
             "/api/v1/admin/captains/{captainId}/offer-eligibility", "/api/v1/admin/captains/{captainId}/rating", "/api/v1/admin/captains/{captainId}/recharges",
             "/api/v1/admin/captains/directory",
             "/api/v1/admin/governorates", "/api/v1/admin/governorates/{governorateId}", "/api/v1/admin/merchant-categories",
             "/api/v1/admin/merchants", "/api/v1/admin/merchants/{merchantId}", "/api/v1/admin/merchants/{merchantId}/coverage",
             "/api/v1/admin/merchants/{merchantId}/delivery-quotes", "/api/v1/admin/merchants/{merchantId}/orderable-areas", "/api/v1/admin/merchants/{merchantId}/orders",
             "/api/v1/admin/merchants/{merchantId}/pickup", "/api/v1/admin/merchants/{merchantId}/pricing",
             "/api/v1/admin/merchants/{merchantId}/pricing/{areaId}", "/api/v1/admin/merchants/{merchantId}/pricing/copy",
             "/api/v1/admin/merchants/{merchantId}/pricing/copy-history", "/api/v1/admin/merchants/{merchantId}/pricing/copy-history/directory",
             "/api/v1/admin/merchants/{merchantId}/pricing/copy/preview", "/api/v1/admin/merchants/{merchantId}/pricing/directory",
             "/api/v1/admin/merchants/{merchantId}/summary", "/api/v1/admin/merchants/{merchantId}/username", "/api/v1/admin/merchants/directory",
             "/api/v1/admin/orders", "/api/v1/admin/orders/{orderRef}/offer-candidates", "/api/v1/admin/orders/{orderRef}/private-offer",
             "/api/v1/admin/orders/directory", "/api/v1/admin/orders/external", "/api/v1/admin/point-address-lookups",
             "/api/v1/auth/login", "/api/v1/auth/logout", "/api/v1/auth/me", "/api/v1/auth/refresh",
             "/api/v1/captain/availability", "/api/v1/captain/location", "/api/v1/captain/offers", "/api/v1/captain/offers/{offerId}/accept",
             "/api/v1/captain/orders/{orderRef}", "/api/v1/captain/orders/{orderRef}/arrival", "/api/v1/captain/orders/active", "/api/v1/captain/profile", "/api/v1/captain/registration-requests",
             "/api/v1/captain/registration-requests/{requestId}/status",
             "/api/v1/merchant/account", "/api/v1/merchant/delivery-quotes", "/api/v1/merchant/destinations", "/api/v1/merchant/orders",
             "/api/v1/merchant/orders/{orderRef}", "/api/v1/merchant/orders/{orderRef}/cancel",
             "/api/v1/merchant/orders/directory"],
            paths.Where(p => p.StartsWith("/api/", StringComparison.Ordinal)).ToList());

        // Every API operation publishes its own error mapping; logout includes the browser CSRF rejection.
        foreach (var path in doc.GetProperty("paths").EnumerateObject().Where(p => p.Name.StartsWith("/api/", StringComparison.Ordinal)))
            foreach (var operation in path.Value.EnumerateObject())
                Assert.True(operation.Value.TryGetProperty("x-shahm-error-codes", out _), $"{operation.Name} {path.Name} has no x-shahm-error-codes");
        var logout = doc.GetProperty("paths").GetProperty("/api/v1/auth/logout").GetProperty("post");
        var logoutCodes = logout.GetProperty("x-shahm-error-codes").EnumerateArray()
            .Select(e => (e.GetProperty("code").GetString(), e.GetProperty("status").GetInt32())).ToList();
        Assert.Contains(("csrf_failed", 403), logoutCodes);
        Assert.Contains(("invalid_request", 400), logoutCodes);
        Assert.True(logout.GetProperty("responses").TryGetProperty("403", out _));
    }

    [Fact]
    public async Task OpenApi_documents_security_and_contract_headers_from_route_metadata()
    {
        using var client = factory.Client();
        var doc = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json")).RootElement;
        var scheme = doc.GetProperty("components").GetProperty("securitySchemes").GetProperty("bearer");
        Assert.Equal("http", scheme.GetProperty("type").GetString());
        Assert.Equal("bearer", scheme.GetProperty("scheme").GetString());

        JsonElement Op(string path, string method) => doc.GetProperty("paths").GetProperty(path).GetProperty(method);
        List<string> Headers(JsonElement op) => op.TryGetProperty("parameters", out var ps)
            ? ps.EnumerateArray().Where(p => p.GetProperty("in").GetString() == "header").Select(p => p.GetProperty("name").GetString()!).ToList()
            : [];

        // Anonymous routes carry no security requirement; every other route needs the Bearer token.
        foreach (var (path, method) in new[] { ("/api/v1/auth/login", "post"), ("/api/v1/auth/refresh", "post"),
                     ("/api/v1/captain/registration-requests", "post"), ("/api/v1/captain/registration-requests/{requestId}/status", "get") })
            Assert.False(Op(path, method).TryGetProperty("security", out _), $"{method} {path} must be anonymous");
        foreach (var (path, method) in new[] { ("/api/v1/auth/me", "get"), ("/api/v1/auth/logout", "post"), ("/api/v1/captain/profile", "get"),
                     ("/api/v1/admin/captain-registration-requests", "get") })
            Assert.True(Op(path, method).TryGetProperty("security", out _), $"{method} {path} must require the Bearer token");

        // Contract headers follow the route's declared problems and markers.
        Assert.Equal(["Idempotency-Key", "X-Shahm-Registration-Proof"], Headers(Op("/api/v1/captain/registration-requests", "post")).Order().ToList());
        Assert.Equal(["X-Shahm-Registration-Proof"], Headers(Op("/api/v1/captain/registration-requests/{requestId}/status", "get")));
        Assert.Equal(["Idempotency-Key"], Headers(Op("/api/v1/admin/captain-registration-requests/{requestId}/approve", "post")));
        Assert.Equal(["X-Shahm-Csrf"], Headers(Op("/api/v1/auth/refresh", "post")));
        Assert.Equal(["X-Shahm-Csrf"], Headers(Op("/api/v1/auth/logout", "post")));
        Assert.Empty(Headers(Op("/api/v1/auth/login", "post")));
        Assert.Empty(Headers(Op("/api/v1/admin/captains", "get")));
        // Admin Merchant management (2026-12-08): writes carry Idempotency-Key; the reads carry none.
        foreach (var (path, method) in new[] { ("/api/v1/admin/merchants", "post"), ("/api/v1/admin/merchants/{merchantId}", "patch"),
                     ("/api/v1/admin/merchants/{merchantId}/pickup", "patch"), ("/api/v1/admin/merchants/{merchantId}/username", "put"),
                     ("/api/v1/admin/merchants/{merchantId}/pricing/copy", "post") })
        {
            Assert.Equal(["Idempotency-Key"], Headers(Op(path, method)));
            Assert.True(Op(path, method).TryGetProperty("security", out _), $"{method} {path} must require the Bearer token");
        }
        foreach (var path in new[] { "/api/v1/admin/merchants/directory", "/api/v1/admin/merchants/{merchantId}/orders", "/api/v1/admin/merchants/{merchantId}/pricing/copy-history" })
        {
            Assert.Empty(Headers(Op(path, "get")));
            Assert.True(Op(path, "get").TryGetProperty("security", out _), $"get {path} must require the Bearer token");
            Assert.True(Op(path, "get").GetProperty("responses").TryGetProperty("200", out _));
            Assert.True(Op(path, "get").GetProperty("responses").TryGetProperty("403", out _));
        }
        Assert.True(Op("/api/v1/admin/merchants", "post").GetProperty("responses").TryGetProperty("201", out _));
        Assert.Contains("username_unavailable", Op("/api/v1/admin/merchants/{merchantId}/username", "put").GetProperty("x-shahm-error-codes").EnumerateArray().Select(e => e.GetProperty("code").GetString()));
        Assert.Contains("preview_outdated", Op("/api/v1/admin/merchants/{merchantId}/pricing/copy", "post").GetProperty("x-shahm-error-codes").EnumerateArray().Select(e => e.GetProperty("code").GetString()));
        Assert.Equal("Sign in", Op("/api/v1/auth/login", "post").GetProperty("summary").GetString());

        // Every route that reads or writes a coordinate (Google Maps audit, 2026-12-13): name, tag, summary,
        // Bearer, success schema, refusals and, for commands, the Idempotency-Key.
        foreach (var (path, method, name, tag, success, command, codes) in new (string, string, string, string, string, bool, string[])[]
        {
            ("/api/v1/captain/orders/active", "get", "GetActiveOrder", "Captain", "200", false, []),
            ("/api/v1/captain/orders/{orderRef}", "get", "GetAssignedOrder", "Captain", "200", false, ["not_found"]),
            ("/api/v1/captain/offers/{offerId}/accept", "post", "AcceptOffer", "Captain", "200", true, ["offer_unavailable", "captain_not_eligible"]),
            ("/api/v1/captain/orders/{orderRef}/arrival", "post", "RecordPickupArrival", "Captain", "200", true, ["not_found"]),
            ("/api/v1/captain/location", "put", "ReportOwnLocation", "Captain", "200", false, ["validation_failed"]),
            ("/api/v1/admin/merchants/{merchantId}/pickup", "patch", "UpdateMerchantPickup", "Admin merchants", "200", true, ["validation_failed"]),
            ("/api/v1/admin/orders/external", "post", "CreateAdminExternalOrder", "Admin external orders", "201", true, ["validation_failed"]),
            ("/api/v1/admin/point-address-lookups", "post", "LookupPointAddress", "Admin locations", "200", false,
                ["validation_failed", "rate_limited", "address_lookup_failed", "address_lookup_unavailable", "address_lookup_quota_exhausted"]),
        })
        {
            var op = Op(path, method);
            Assert.Equal((name, tag), (op.GetProperty("operationId").GetString(), op.GetProperty("tags")[0].GetString()));
            Assert.False(string.IsNullOrWhiteSpace(op.GetProperty("summary").GetString()), name);
            Assert.True(op.TryGetProperty("security", out _), name);
            Assert.True(op.GetProperty("responses").GetProperty(success).GetProperty("content").GetProperty("application/json").TryGetProperty("schema", out _), name);
            Assert.Equal(command ? ["Idempotency-Key"] : [], Headers(op));
            var declared = op.GetProperty("x-shahm-error-codes").EnumerateArray().Select(e => e.GetProperty("code").GetString()).ToList();
            foreach (var code in codes.Concat(["authentication_required", "invalid_session", "forbidden"]))
                Assert.True(declared.Contains(code), $"{name} must declare {code}");
        }

        // The spec never names the Staging team-access header or carries a credential.
        var raw = doc.GetRawText();
        Assert.DoesNotContain("X-Shahm-Team-Access", raw);
    }

    [Fact]
    public async Task Swagger_ui_is_served_locally_over_the_generated_document()
    {
        using var client = factory.Client();
        using var index = await client.GetAsync("/swagger/index.html");
        Assert.Equal(HttpStatusCode.OK, index.StatusCode);
        Assert.Contains("swagger-ui", await index.Content.ReadAsStringAsync());
        var config = await client.GetStringAsync("/swagger/index.js");
        Assert.Contains("/openapi/v1.json", config);
    }

    [Fact]
    public async Task Migration_is_repeatable_and_creates_the_named_keys()
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        await db.Database.MigrateAsync(); // A second deployment of the same migration is a no-op.
        Assert.Empty(await db.Database.GetPendingMigrationsAsync());
        var indexes = await db.Database.SqlQuery<string>($"SELECT indexname AS \"Value\" FROM pg_indexes WHERE schemaname IN ('auth','accounts','finance','tracking','system')").ToListAsync();
        foreach (var name in new[] { "uq_users_normalized_username", "uq_captain_unrevoked_mobile_session", "uq_refresh_tokens_token_hash",
                     "pk_username_reservations", "uq_idempotency_actor_command_key", "uq_user_roles_single_role", "uq_wallets_captain" })
            Assert.Contains(name, indexes);
        var cascades = await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM information_schema.referential_constraints WHERE delete_rule = 'CASCADE'").SingleAsync();
        Assert.Equal(0, cascades);
    }

    [Fact]
    public async Task Logs_never_contain_submitted_passwords_or_refresh_tokens()
    {
        const string secret = "LogProbeSecret5521_";
        var username = ApiClient.NewUsername("log");
        await factory.SeedAccountAsync(ShahmRoles.Captain, username, secret);
        using var client = factory.Client();
        using (await client.SendAsync(ApiClient.LoginRequest(username, secret + "x", ClientTypes.CaptainMobile))) { }
        var session = await client.LoginAsync(username, secret, ClientTypes.CaptainMobile);
        using var rotated = await client.SendAsync(ApiClient.NativeRefresh(session.RefreshToken!));
        using (await client.SendAsync(ApiClient.NativeRefresh(session.RefreshToken!))) { }

        var all = string.Join("\n", factory.Logs);
        Assert.NotEmpty(factory.Logs);
        ApiClient.AssertNoPassword(all, secret);
        Assert.DoesNotContain(session.RefreshToken!, all);
        Assert.DoesNotContain(session.AccessToken, all);
        Assert.DoesNotContain(factory.SigningKey, all);
    }
}

/// <summary>Throttling with deliberately small limits.</summary>
public sealed class RateLimitTests : IAsyncLifetime
{
    private readonly ShahmApiFactory _factory = new()
    {
        Overrides = new()
        {
            ["Auth:RateLimits:LoginPerIpPermits"] = "6",
            ["Auth:RateLimits:LoginPerUsernamePermits"] = "2",
            ["Auth:RateLimits:WindowSeconds"] = "3600",
        },
    };

    public ValueTask InitializeAsync() => _factory.InitializeAsync();
    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task Per_username_then_per_address_limits_apply_equally_to_real_and_unknown_accounts()
    {
        var real = ApiClient.NewUsername("real");
        await _factory.SeedAccountAsync(ShahmRoles.Captain, real);
        using var client = _factory.Client();

        foreach (var name in new[] { real, ApiClient.NewUsername("ghost") })
        {
            for (var i = 0; i < 2; i++)
            {
                using var attempt = await client.SendAsync(ApiClient.LoginRequest(name, "wrong password attempt", ClientTypes.CaptainMobile));
                await attempt.AssertProblemAsync(HttpStatusCode.Unauthorized, "invalid_credentials");
            }
            using var throttled = await client.SendAsync(ApiClient.LoginRequest(name, ApiClient.StrongPassword, ClientTypes.CaptainMobile));
            await throttled.AssertProblemAsync(HttpStatusCode.TooManyRequests, "rate_limited");
            Assert.True(throttled.Headers.RetryAfter is not null);
        }

        // Six attempts used from this address: the network budget now rejects any username.
        using var network = await client.SendAsync(ApiClient.LoginRequest(ApiClient.NewUsername("any"), ApiClient.StrongPassword, ClientTypes.CaptainMobile));
        await network.AssertProblemAsync(HttpStatusCode.TooManyRequests, "rate_limited");
        Assert.True(network.Headers.RetryAfter is not null);
    }
}

/// <summary>PostgreSQL unreachable: auth fails closed with 503, never as a bad password.</summary>
public sealed class DatastoreUnavailableTests : IAsyncLifetime
{
    private readonly ShahmApiFactory _factory = new()
    {
        Overrides = new() { ["ConnectionStrings:Shahm"] = "Host=127.0.0.1;Port=1;Database=none;Username=none;Timeout=2" },
        CreateDatabase = false,
    };

    public ValueTask InitializeAsync() => ValueTask.CompletedTask;
    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task Login_and_protected_calls_return_service_unavailable()
    {
        using var client = _factory.Client();
        using var login = await client.SendAsync(ApiClient.LoginRequest("someone_valid", ApiClient.StrongPassword, ClientTypes.CaptainMobile));
        await login.AssertProblemAsync(HttpStatusCode.ServiceUnavailable, "service_unavailable");

        var issuer = _factory.Services.GetRequiredService<AccessTokenIssuer>();
        var (token, _) = issuer.Issue(Guid.NewGuid(), Guid.NewGuid(), ShahmRoles.Admin);
        using var me = await client.SendAsync(ApiClient.Authorized(HttpMethod.Get, "/api/v1/auth/me", token));
        await me.AssertProblemAsync(HttpStatusCode.ServiceUnavailable, "service_unavailable");
        Assert.False(me.Headers.Contains("Set-Cookie"));

        using var ready = await client.GetAsync("/health/ready");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, ready.StatusCode);
        using var live = await client.GetAsync("/health/live");
        Assert.Equal(HttpStatusCode.OK, live.StatusCode);
    }
}
