using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Orders.Contracts;
using Shahm.Modules.Tracking.Domain;
using Shahm.Platform.Audit;
using Shahm.Platform.Idempotency;

namespace Shahm.IntegrationTests;

/// <summary>Admin account commands: Captain provisioning, idempotency, reset, status and role enforcement.</summary>
public sealed class AdminAccountTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private async Task<SignedIn> AdminAsync()
    {
        var username = ApiClient.NewUsername("adm");
        await factory.SeedAccountAsync(ShahmRoles.Admin, username);
        using var client = factory.Client();
        return await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.AdminWeb);
    }

    private static object CaptainBody(string username, string password = ApiClient.StrongPassword) =>
        new { username, password, fullName = "Captain Test Name", phoneNumber = "٠٧٩ 123 4567" };

    private async Task<HttpResponseMessage> CreateCaptainAsync(string accessToken, object body, string? key = null)
    {
        using var client = factory.Client();
        return await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, "/api/v1/admin/captains", accessToken, body, key ?? Guid.NewGuid().ToString()));
    }

    [Fact]
    public async Task Create_captain_provisions_every_record_atomically_and_captain_can_sign_in()
    {
        var admin = await AdminAsync();
        var username = ApiClient.NewUsername("newcap");
        using var response = await CreateCaptainAsync(admin.AccessToken, CaptainBody(username));

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement;
        var id = body.GetProperty("userId").GetGuid();
        Assert.Equal($"/api/v1/admin/captains/{id}", response.Headers.Location!.OriginalString);
        Assert.Equal("0791234567", body.GetProperty("phoneNumber").GetString());
        Assert.False(body.GetProperty("isAvailable").GetBoolean());
        Assert.Equal(0, body.GetProperty("walletBalanceFils").GetInt64());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("rating").ValueKind);
        Assert.DoesNotContain(body.EnumerateObject(), p => p.Name.Contains("password", StringComparison.OrdinalIgnoreCase));

        await factory.WithDbAsync(async db =>
        {
            Assert.True(await db.Users.AnyAsync(u => u.Id == id && u.IsActive && u.CreatedByUserId == admin.UserId));
            Assert.Equal(ShahmRoles.SeedIds[ShahmRoles.Captain], await db.UserRoles.Where(r => r.UserId == id).Select(r => r.RoleId).SingleAsync());
            Assert.Equal("Captain Test Name", await db.Set<UserProfile>().Where(p => p.UserId == id).Select(p => p.FullName).SingleAsync());
            Assert.True(await db.Set<Captain>().AnyAsync(c => c.UserId == id && c.PhoneNumber == "0791234567"));
            Assert.Equal(0, await db.Set<Wallet>().Where(w => w.CaptainUserId == id).Select(w => w.BalanceFils).SingleAsync());
            Assert.False(await db.Set<CaptainAvailability>().Where(a => a.CaptainUserId == id).Select(a => a.IsAvailable).SingleAsync());
            Assert.True(await db.Set<UsernameReservation>().AnyAsync(r => r.UserId == id && r.NormalizedUsername == username.ToLowerInvariant()));
            Assert.True(await db.Set<AuditEvent>().AnyAsync(e => e.SubjectUserId == id && e.EventType == "account.created" && e.ActorUserId == admin.UserId));
            var stored = await db.Set<IdempotencyRecord>().Where(r => r.ActorUserId == admin.UserId).Select(r => r.ResponsePayload).SingleAsync();
            Assert.DoesNotContain(ApiClient.StrongPassword, stored);
            return 0;
        });

        using var client = factory.Client();
        var captain = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        Assert.Equal(id, captain.UserId);
    }

    [Fact]
    public async Task Same_key_replays_different_payload_conflicts_and_missing_key_is_rejected()
    {
        var admin = await AdminAsync();
        var key = Guid.NewGuid().ToString();
        var username = ApiClient.NewUsername("idem");

        using var first = await CreateCaptainAsync(admin.AccessToken, CaptainBody(username), key);
        using var replay = await CreateCaptainAsync(admin.AccessToken, CaptainBody(username), key);
        Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        Assert.Equal(HttpStatusCode.Created, replay.StatusCode);
        Assert.Equal("true", replay.Headers.GetValues("Idempotent-Replayed").Single());
        // jsonb storage normalizes key order, so the replay is compared as JSON values, not bytes.
        Assert.True(System.Text.Json.Nodes.JsonNode.DeepEquals(
            System.Text.Json.Nodes.JsonNode.Parse(await first.Content.ReadAsStringAsync()),
            System.Text.Json.Nodes.JsonNode.Parse(await replay.Content.ReadAsStringAsync())));
        Assert.Equal(first.Headers.Location, replay.Headers.Location);

        using var changed = await CreateCaptainAsync(admin.AccessToken, CaptainBody(username, "a different strong passphrase"), key);
        await changed.AssertProblemAsync(HttpStatusCode.Conflict, "idempotency_conflict");

        using var client = factory.Client();
        using var noKey = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken, CaptainBody(ApiClient.NewUsername())));
        await noKey.AssertProblemAsync(HttpStatusCode.BadRequest, "invalid_idempotency_key");
        using var badKey = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken, CaptainBody(ApiClient.NewUsername()), "not-a-uuid"));
        await badKey.AssertProblemAsync(HttpStatusCode.BadRequest, "invalid_idempotency_key");

        Assert.Equal(1, await factory.WithDbAsync(db => db.Users.CountAsync(u => u.NormalizedUserName == username.ToLowerInvariant())));
    }

    [Fact]
    public async Task Concurrent_same_key_requests_create_one_captain()
    {
        var admin = await AdminAsync();
        var key = Guid.NewGuid().ToString();
        var username = ApiClient.NewUsername("race");
        var responses = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => CreateCaptainAsync(admin.AccessToken, CaptainBody(username), key)));
        try
        {
            var ids = new HashSet<Guid>();
            foreach (var r in responses)
            {
                Assert.Equal(HttpStatusCode.Created, r.StatusCode);
                ids.Add(JsonDocument.Parse(await r.Content.ReadAsStringAsync()).RootElement.GetProperty("userId").GetGuid());
            }
            Assert.Single(ids);
        }
        finally { foreach (var r in responses) r.Dispose(); }
        Assert.Equal(1, await factory.WithDbAsync(db => db.Users.CountAsync(u => u.NormalizedUserName == username.ToLowerInvariant())));
    }

    [Fact]
    public async Task Concurrent_provisioning_of_one_username_yields_one_account_and_a_conflict()
    {
        var admin = await AdminAsync();
        var username = ApiClient.NewUsername("dup");
        var responses = await Task.WhenAll(
            CreateCaptainAsync(admin.AccessToken, CaptainBody(username)),
            CreateCaptainAsync(admin.AccessToken, CaptainBody(username.ToUpperInvariant())));
        try
        {
            Assert.Single(responses, r => r.StatusCode == HttpStatusCode.Created);
            await responses.Single(r => r.StatusCode != HttpStatusCode.Created).AssertProblemAsync(HttpStatusCode.Conflict, "username_unavailable");
        }
        finally { foreach (var r in responses) r.Dispose(); }
    }

    [Fact]
    public async Task Username_is_never_reused_even_in_different_case()
    {
        var admin = await AdminAsync();
        var username = "Ahmad_" + Guid.NewGuid().ToString("N")[..6];
        using var first = await CreateCaptainAsync(admin.AccessToken, CaptainBody(username));
        Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        using var again = await CreateCaptainAsync(admin.AccessToken, CaptainBody(username.ToLowerInvariant()));
        var problem = await again.AssertProblemAsync(HttpStatusCode.Conflict, "username_unavailable");
        Assert.Equal("username_unavailable", problem.GetProperty("errors").GetProperty("username")[0].GetString());
    }

    [Theory]
    [InlineData("short pass", "password_too_short")]
    [InlineData("passwordpasswordpassword", "password_too_common")]
    [InlineData("aaaaaaaaaaaaaaaaaaaa", "password_too_common")]
    public async Task Password_policy_is_enforced_on_create(string password, string code)
    {
        var admin = await AdminAsync();
        using var response = await CreateCaptainAsync(admin.AccessToken, CaptainBody(ApiClient.NewUsername("pw"), password));
        var problem = await response.AssertProblemAsync(HttpStatusCode.UnprocessableEntity, "password_policy_violation");
        Assert.Contains(code, problem.GetProperty("errors").GetProperty("password").EnumerateArray().Select(e => e.GetString()));
    }

    [Fact]
    public async Task Password_containing_the_username_is_rejected_and_invalid_fields_report_codes()
    {
        var admin = await AdminAsync();
        var username = ApiClient.NewUsername("nm");
        using var contains = await CreateCaptainAsync(admin.AccessToken, CaptainBody(username, "my " + username + " passphrase"));
        var problem = await contains.AssertProblemAsync(HttpStatusCode.UnprocessableEntity, "password_policy_violation");
        Assert.Contains("password_contains_username", problem.GetProperty("errors").GetProperty("password").EnumerateArray().Select(e => e.GetString()));

        using var invalid = await CreateCaptainAsync(admin.AccessToken, new { username = "x-", password = "", fullName = " ", phoneNumber = "123" });
        var fields = (await invalid.AssertProblemAsync(HttpStatusCode.BadRequest, "validation_failed")).GetProperty("errors");
        Assert.Equal("username_length", fields.GetProperty("username")[0].GetString());
        Assert.Equal("password_required", fields.GetProperty("password")[0].GetString());
        Assert.Equal("full_name_required", fields.GetProperty("fullName")[0].GetString());
        Assert.Equal("phone_invalid", fields.GetProperty("phoneNumber")[0].GetString());
    }

    [Fact]
    public async Task Merchant_and_captain_sessions_are_forbidden_from_admin_commands()
    {
        var target = await factory.SeedAccountAsync(ShahmRoles.Captain, ApiClient.NewUsername("tgt"));
        var merchantName = ApiClient.NewUsername("mer");
        var captainName = ApiClient.NewUsername("cap");
        await factory.SeedAccountAsync(ShahmRoles.Merchant, merchantName);
        await factory.SeedAccountAsync(ShahmRoles.Captain, captainName);
        using var client = factory.Client();
        var merchant = await client.LoginAsync(merchantName, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        var captain = await client.LoginAsync(captainName, ApiClient.StrongPassword, ClientTypes.CaptainMobile);

        foreach (var token in new[] { merchant.AccessToken, captain.AccessToken })
        {
            using var status = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, $"/api/v1/admin/accounts/{target}/status", token, new { isActive = false }, Guid.NewGuid().ToString()));
            await status.AssertProblemAsync(HttpStatusCode.Forbidden, "forbidden");
            using var create = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, "/api/v1/admin/captains", token, CaptainBody(ApiClient.NewUsername()), Guid.NewGuid().ToString()));
            await create.AssertProblemAsync(HttpStatusCode.Forbidden, "forbidden");
        }
        Assert.True(await factory.WithDbAsync(db => db.Users.Where(u => u.Id == target).Select(u => u.IsActive).SingleAsync()));
    }

    [Fact]
    public async Task Password_reset_revokes_sessions_invalidates_old_password_and_is_audited_without_secrets()
    {
        var admin = await AdminAsync();
        var username = ApiClient.NewUsername("rst");
        var target = await factory.SeedAccountAsync(ShahmRoles.Captain, username);
        using var client = factory.Client();
        var captain = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        const string newPassword = "brand new river passphrase 2026";

        using var reset = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, $"/api/v1/admin/accounts/{target}/password-reset", admin.AccessToken, new { newPassword }, Guid.NewGuid().ToString()));
        Assert.Equal(HttpStatusCode.OK, reset.StatusCode);
        var receipt = JsonDocument.Parse(await reset.Content.ReadAsStringAsync()).RootElement;
        Assert.Equal(1, receipt.GetProperty("revokedSessions").GetInt32());
        Assert.DoesNotContain(newPassword, receipt.GetRawText());

        using var oldAccess = await client.SendAsync(ApiClient.Authorized(HttpMethod.Get, "/api/v1/auth/me", captain.AccessToken));
        await oldAccess.AssertProblemAsync(HttpStatusCode.Unauthorized, "invalid_session");
        using var oldRefresh = await client.SendAsync(ApiClient.NativeRefresh(captain.RefreshToken!));
        await oldRefresh.AssertProblemAsync(HttpStatusCode.Unauthorized, "invalid_refresh_token");
        using var oldPassword = await client.SendAsync(ApiClient.LoginRequest(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile));
        await oldPassword.AssertProblemAsync(HttpStatusCode.Unauthorized, "invalid_credentials");
        await client.LoginAsync(username, newPassword, ClientTypes.CaptainMobile);

        // Load the row first: concatenating a jsonb column in SQL would coerce '' to json and fail.
        var audit = await factory.WithDbAsync(db => db.Set<AuditEvent>().Where(e => e.SubjectUserId == target && e.EventType == "account.password_reset").Select(e => new { e.Changes, e.Reason }).SingleAsync());
        var auditText = audit.Changes + audit.Reason;
        Assert.DoesNotContain(newPassword, auditText ?? "");
        var stored = await factory.WithDbAsync(db => db.Set<IdempotencyRecord>().Where(r => r.CommandType == "admin.account.password_reset" && r.ActorUserId == admin.UserId).SingleAsync());
        Assert.DoesNotContain(newPassword, stored.ResponsePayload!);
        Assert.Equal(64, stored.RequestFingerprint.Length);
    }

    [Fact]
    public async Task Password_reset_targets_only_existing_merchant_or_captain_accounts()
    {
        var admin = await AdminAsync();
        var otherAdmin = await factory.SeedAccountAsync(ShahmRoles.Admin, ApiClient.NewUsername("adm2"));
        using var client = factory.Client();
        var body = new { newPassword = "another strong passphrase" };

        using var adminTarget = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, $"/api/v1/admin/accounts/{otherAdmin}/password-reset", admin.AccessToken, body, Guid.NewGuid().ToString()));
        await adminTarget.AssertProblemAsync(HttpStatusCode.NotFound, "account_not_found");
        using var missing = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, $"/api/v1/admin/accounts/{Guid.NewGuid()}/password-reset", admin.AccessToken, body, Guid.NewGuid().ToString()));
        await missing.AssertProblemAsync(HttpStatusCode.NotFound, "account_not_found");
        using var badId = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, "/api/v1/admin/accounts/not-a-guid/password-reset", admin.AccessToken, body, Guid.NewGuid().ToString()));
        await badId.AssertProblemAsync(HttpStatusCode.BadRequest, "validation_failed");
        using var weak = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, $"/api/v1/admin/accounts/{await factory.SeedAccountAsync(ShahmRoles.Merchant, ApiClient.NewUsername("w"))}/password-reset", admin.AccessToken, new { newPassword = "123456789012345" }, Guid.NewGuid().ToString()));
        await weak.AssertProblemAsync(HttpStatusCode.UnprocessableEntity, "password_policy_violation");
    }

    [Fact]
    public async Task Suspension_revokes_sessions_blocks_sign_in_and_reactivation_keeps_captain_unavailable()
    {
        var admin = await AdminAsync();
        using var client = factory.Client();
        var username = ApiClient.NewUsername("sus");
        using var created = await CreateCaptainAsync(admin.AccessToken, CaptainBody(username));
        var id = JsonDocument.Parse(await created.Content.ReadAsStringAsync()).RootElement.GetProperty("userId").GetGuid();
        var captain = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);

        using var suspend = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, $"/api/v1/admin/accounts/{id}/status", admin.AccessToken, new { isActive = false, reason = "documents expired" }, Guid.NewGuid().ToString()));
        Assert.Equal(HttpStatusCode.OK, suspend.StatusCode);
        var receipt = JsonDocument.Parse(await suspend.Content.ReadAsStringAsync()).RootElement;
        Assert.True(receipt.GetProperty("changed").GetBoolean());
        Assert.Equal(1, receipt.GetProperty("revokedSessions").GetInt32());

        using var oldAccess = await client.SendAsync(ApiClient.Authorized(HttpMethod.Get, "/api/v1/auth/me", captain.AccessToken));
        await oldAccess.AssertProblemAsync(HttpStatusCode.Unauthorized, "invalid_session");
        using var login = await client.SendAsync(ApiClient.LoginRequest(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile));
        await login.AssertProblemAsync(HttpStatusCode.Unauthorized, "invalid_credentials");

        using var activate = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, $"/api/v1/admin/accounts/{id}/status", admin.AccessToken, new { isActive = true }, Guid.NewGuid().ToString()));
        Assert.Equal(HttpStatusCode.OK, activate.StatusCode);
        await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        Assert.False(await factory.WithDbAsync(db => db.Set<CaptainAvailability>().Where(a => a.CaptainUserId == id).Select(a => a.IsAvailable).SingleAsync()));

        using var noChange = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, $"/api/v1/admin/accounts/{id}/status", admin.AccessToken, new { isActive = true }, Guid.NewGuid().ToString()));
        Assert.False(JsonDocument.Parse(await noChange.Content.ReadAsStringAsync()).RootElement.GetProperty("changed").GetBoolean());
    }
}

/// <summary>Uses replaced module ports, so it runs in its own host and database.</summary>
public sealed class AdminAccountGuardTests : IAsyncLifetime
{
    private static readonly HashSet<Guid> CaptainsOnDelivery = [];
    private readonly ShahmApiFactory _factory = new()
    {
        TestServices = services =>
        {
            services.RemoveAll<ICaptainActiveDeliveryReader>();
            services.AddScoped<ICaptainActiveDeliveryReader, FakeDeliveries>();
        },
    };

    public ValueTask InitializeAsync() => _factory.InitializeAsync();
    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task Captain_with_active_delivery_cannot_be_suspended_and_nothing_changes()
    {
        var adminName = ApiClient.NewUsername("adm");
        await _factory.SeedAccountAsync(ShahmRoles.Admin, adminName);
        var captainName = ApiClient.NewUsername("busy");
        var captainId = await _factory.SeedAccountAsync(ShahmRoles.Captain, captainName);
        lock (CaptainsOnDelivery) CaptainsOnDelivery.Add(captainId);
        using var client = _factory.Client();
        var admin = await client.LoginAsync(adminName, ApiClient.StrongPassword, ClientTypes.AdminWeb);
        var captain = await client.LoginAsync(captainName, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        var key = Guid.NewGuid().ToString();

        using var refused = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, $"/api/v1/admin/accounts/{captainId}/status", admin.AccessToken, new { isActive = false }, key));
        await refused.AssertProblemAsync(HttpStatusCode.Conflict, "account_has_active_delivery");

        Assert.True(await _factory.WithDbAsync(db => db.Users.Where(u => u.Id == captainId).Select(u => u.IsActive).SingleAsync()));
        using var stillValid = await client.SendAsync(ApiClient.Authorized(HttpMethod.Get, "/api/v1/auth/me", captain.AccessToken));
        Assert.Equal(HttpStatusCode.OK, stillValid.StatusCode);
        // The refusal is not stored for replay: once the delivery ends, the same key can succeed.
        Assert.Equal(0, await _factory.WithDbAsync(db => db.Set<IdempotencyRecord>().CountAsync(r => r.OperationKey == key)));
    }

    [Fact]
    public async Task A_failure_in_any_provisioning_step_rolls_back_the_whole_account()
    {
        await using var failing = new ShahmApiFactory
        {
            TestServices = services =>
            {
                services.RemoveAll<ICaptainWalletProvisioner>();
                services.AddScoped<ICaptainWalletProvisioner, ThrowingWallets>();
            },
        };
        await failing.InitializeAsync();
        var adminName = ApiClient.NewUsername("adm");
        await failing.SeedAccountAsync(ShahmRoles.Admin, adminName);
        using var client = failing.Client();
        var admin = await client.LoginAsync(adminName, ApiClient.StrongPassword, ClientTypes.AdminWeb);
        var username = ApiClient.NewUsername("half");

        using var response = await client.SendAsync(ApiClient.Authorized(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username, password = ApiClient.StrongPassword, fullName = "Half Made", phoneNumber = "0790000000" }, Guid.NewGuid().ToString()));
        var problem = await response.AssertProblemAsync(HttpStatusCode.InternalServerError, "internal_error");
        Assert.DoesNotContain("wallet", problem.GetRawText(), StringComparison.OrdinalIgnoreCase);

        await failing.WithDbAsync(async db =>
        {
            var normalized = username.ToLowerInvariant();
            Assert.False(await db.Users.AnyAsync(u => u.NormalizedUserName == normalized));
            Assert.False(await db.Set<UsernameReservation>().AnyAsync(r => r.NormalizedUsername == normalized));
            Assert.Equal(1, await db.Set<UserProfile>().CountAsync()); // Only the Admin's profile.
            Assert.Equal(0, await db.Set<Captain>().CountAsync());
            Assert.Equal(0, await db.Set<IdempotencyRecord>().CountAsync());
            return 0;
        });
    }

    private sealed class FakeDeliveries : ICaptainActiveDeliveryReader
    {
        public Task<bool> HasActiveDeliveryAsync(Guid captainUserId, CancellationToken ct)
        {
            lock (CaptainsOnDelivery) return Task.FromResult(CaptainsOnDelivery.Contains(captainUserId));
        }
    }

    private sealed class ThrowingWallets : ICaptainWalletProvisioner
    {
        public Task<CaptainWalletSummary> ProvisionAsync(Guid captainUserId, DateTimeOffset now, CancellationToken ct) =>
            throw new InvalidOperationException("Simulated wallet failure.");
    }
}
