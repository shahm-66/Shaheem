using System.Net;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Hosting.Internal;
using Microsoft.Extensions.Options;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Platform.Hosting;

namespace Shahm.IntegrationTests;

/// <summary>Settings shared by the Staging host tests (values mirror appsettings.Staging.json).</summary>
internal static class StagingSettings
{
    /// <summary>A hosted (HTTPS) Admin origin for Staging hosts.</summary>
    public const string StagingOrigin = "https://admin.staging.example";

    public static Dictionary<string, string?> Valid(string teamDigest, bool provisioning = false)
    {
        var settings = new Dictionary<string, string?>
        {
            ["Auth:PolicyProfile"] = "staging",
            ["Auth:Approvals:StagingScopeAuthorization"] = "test-staging-scope-reference",
            ["Auth:Jwt:Issuer"] = "shahm-staging-api",
            ["Auth:Jwt:Audience"] = "shahm-staging-clients",
            ["TeamAccess:Members:0:Name"] = "tester",
            ["TeamAccess:Members:0:TokenSha256"] = teamDigest,
            // Hosted browser origins are HTTPS only (startup guard, D-A128).
            ["Auth:Browser:AllowedOrigins:0"] = StagingOrigin,
        };
        if (provisioning) settings["Auth:Approvals:StagingProvisioningAuthorization"] = "test-staging-provisioning-reference";
        return settings;
    }
}

/// <summary>
/// The real host in Staging with the Captain provisioning authorization: Captain creation is mapped,
/// Merchant creation is not, because that authorization is scoped to synthetic Captain accounts.
/// </summary>
public sealed class StagingProvisioningScopeTests : IAsyncLifetime
{
    private static readonly (string Token, string Digest) Team = ApiClient.NewTeamToken();
    private readonly ShahmApiFactory _factory = new()
    {
        EnvironmentName = "Staging",
        // The OpenAPI document is served on a hosted server only when explicitly enabled behind team access (D-A128).
        Overrides = new(StagingSettings.Valid(Team.Digest, provisioning: true)) { [HostedConfigurationGuard.OpenApiBehindTeamAccessKey] = "true" },
    };

    public ValueTask InitializeAsync() => _factory.InitializeAsync();
    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task Staging_provisioning_authorization_maps_Captain_creation_only()
    {
        using var client = _factory.Client();
        using var request = new HttpRequestMessage(HttpMethod.Get, "/openapi/v1.json");
        request.Headers.Add(ApiClient.TeamAccessHeader, Team.Token);
        using var openApi = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.OK, openApi.StatusCode);
        var paths = JsonDocument.Parse(await openApi.Content.ReadAsStringAsync()).RootElement.GetProperty("paths");
        Assert.True(paths.GetProperty("/api/v1/admin/captains").TryGetProperty("post", out _));
        Assert.False(paths.GetProperty("/api/v1/admin/merchants").TryGetProperty("post", out _));
        // The Merchant rename writes username reservations: gated with Merchant creation (2026-12-08). Reads stay mapped.
        Assert.False(paths.TryGetProperty("/api/v1/admin/merchants/{merchantId}/username", out _));
        Assert.True(paths.TryGetProperty("/api/v1/admin/merchants/directory", out _));
        Assert.True(paths.TryGetProperty("/api/v1/admin/merchants/{merchantId}/orders", out _));
        // Self-registration (D-A103) needs its own approved hosted rollout: never mapped under the staging profile.
        Assert.False(paths.TryGetProperty("/api/v1/captain/registration-requests", out _));
        Assert.False(paths.TryGetProperty("/api/v1/admin/captain-registration-requests", out _));

        // The Merchant directory says so itself, so the Admin screen can explain the missing actions beforehand.
        var username = ApiClient.NewUsername("adm");
        await _factory.SeedAccountAsync(ShahmRoles.Admin, username);
        using var login = ApiClient.LoginRequest(username, ApiClient.StrongPassword, ClientTypes.AdminWeb, StagingSettings.StagingOrigin);
        login.Headers.Add(ApiClient.TeamAccessHeader, Team.Token);
        using var signedIn = await client.SendAsync(login);
        Assert.Equal(HttpStatusCode.OK, signedIn.StatusCode);
        var token = JsonDocument.Parse(await signedIn.Content.ReadAsStringAsync()).RootElement.GetProperty("accessToken").GetString()!;
        using var directory = ApiClient.Authorized(HttpMethod.Get, "/api/v1/admin/merchants/directory", token);
        directory.Headers.Add(ApiClient.TeamAccessHeader, Team.Token);
        using var answer = await client.SendAsync(directory);
        Assert.Equal(HttpStatusCode.OK, answer.StatusCode);
        Assert.False(JsonDocument.Parse(await answer.Content.ReadAsStringAsync()).RootElement.GetProperty("provisioningEnabled").GetBoolean());
    }
}

/// <summary>
/// The real host in the Staging environment: team access is mandatory, and the OpenAPI document is not served unless
/// <c>OpenApi:ServeBehindTeamAccess</c> is set (owner decision 2026-12-15, D-A128; before, it was served by default).
/// </summary>
public sealed class StagingHostTests : IAsyncLifetime
{
    private static readonly (string Token, string Digest) Team = ApiClient.NewTeamToken();
    // Staging connects as the restricted runtime login (runtime-grants.sql), as the real Staging does: since F2
    // (2026-12-15) readiness outside Development/Testing refuses an over-privileged login such as the owner.
    private readonly ShahmApiFactory _factory = new() { EnvironmentName = "Staging", RestrictedRuntimeRole = true, Overrides = StagingSettings.Valid(Team.Digest) };

    public ValueTask InitializeAsync() => _factory.InitializeAsync();
    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task Staging_gates_everything_but_health_and_keeps_provisioning_off_without_its_authorization()
    {
        using var client = _factory.Client();
        using (var live = await client.GetAsync("/health/ready")) Assert.Equal(HttpStatusCode.OK, live.StatusCode);
        using (var doc = await client.GetAsync("/openapi/v1.json")) await doc.AssertProblemAsync(HttpStatusCode.Forbidden, "team_access_denied");
        // Swagger UI is local only: gated like everything else, and not served even with a team token.
        using (var ui = await client.GetAsync("/swagger/index.html")) await ui.AssertProblemAsync(HttpStatusCode.Forbidden, "team_access_denied");
        using (var uiWithTeam = new HttpRequestMessage(HttpMethod.Get, "/swagger/index.html"))
        {
            uiWithTeam.Headers.Add(ApiClient.TeamAccessHeader, Team.Token);
            using var ui = await client.SendAsync(uiWithTeam);
            Assert.Equal(HttpStatusCode.NotFound, ui.StatusCode);
        }

        // Not served by default, even with a team token.
        using var docWithTeam = new HttpRequestMessage(HttpMethod.Get, "/openapi/v1.json");
        docWithTeam.Headers.Add(ApiClient.TeamAccessHeader, Team.Token);
        using var openApi = await client.SendAsync(docWithTeam);
        Assert.Equal(HttpStatusCode.NotFound, openApi.StatusCode);

        var admin = ApiClient.NewUsername("adm");
        await _factory.SeedAccountAsync(ShahmRoles.Admin, admin);
        using var login = ApiClient.LoginRequest(admin, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        login.Headers.Add(ApiClient.TeamAccessHeader, Team.Token);
        using var denied = await client.SendAsync(login);
        await denied.AssertProblemAsync(HttpStatusCode.Unauthorized, "invalid_credentials"); // Wrong portal: Auth still applies.
    }
}

/// <summary>Misconfigured Staging hosts refuse to start (fail closed).</summary>
public sealed class StagingStartupRefusalTests
{
    private static Exception StartFails(Dictionary<string, string?> overrides)
    {
        overrides["ConnectionStrings:Shahm"] = "Host=127.0.0.1;Port=1;Database=none";
        using var factory = new ShahmApiFactory { EnvironmentName = "Staging", CreateDatabase = false, Overrides = overrides };
        return Assert.ThrowsAny<Exception>(() => factory.CreateClient());
    }

    [Fact]
    public void Staging_without_team_tokens_refuses_to_start()
    {
        var settings = StagingSettings.Valid(ApiClient.NewTeamToken().Digest);
        settings.Remove("TeamAccess:Members:0:Name");
        settings.Remove("TeamAccess:Members:0:TokenSha256");
        Assert.Contains("TeamAccess:Members", StartFails(settings).ToString());
    }

    [Fact]
    public void Staging_without_the_owner_scope_authorization_refuses_to_start()
    {
        var settings = StagingSettings.Valid(ApiClient.NewTeamToken().Digest);
        settings["Auth:Approvals:StagingScopeAuthorization"] = "";
        Assert.Contains("StagingScopeAuthorization", StartFails(settings).ToString());
    }

    [Fact]
    public void The_local_test_profile_cannot_run_in_staging()
    {
        var settings = StagingSettings.Valid(ApiClient.NewTeamToken().Digest);
        settings["Auth:PolicyProfile"] = "local-test";
        Assert.Contains("local-test auth policy profile is allowed only in a local development run", StartFails(settings).ToString());
    }
}

/// <summary>Direct checks of the policy and team access validators.</summary>
public sealed class StagingPolicyValidatorTests
{
    private static HostingEnvironment Env(string name) => new() { EnvironmentName = name };

    private static IConfiguration Config(params (string Key, string Value)[] values) =>
        new ConfigurationBuilder().AddInMemoryCollection(values.Select(v => new KeyValuePair<string, string?>(v.Key, v.Value))).Build();

    /// <summary>A host's services without a network server (the listener layer of local development mode does not apply).</summary>
    private static IServiceProvider Services(HostingEnvironment environment, IConfiguration configuration) =>
        new ServiceCollection().AddSingleton<IHostEnvironment>(environment).AddSingleton(configuration).BuildServiceProvider();

    private static AuthOptions Staging(Action<AuthOptions>? change = null)
    {
        var o = new AuthOptions
        {
            PolicyProfile = "staging",
            Session = new() { Mode = "fixed", LifetimeDays = 30 },
            Password = new() { MinCodePoints = 8, MaxCodePoints = 128 },
        };
        o.Approvals.StagingScopeAuthorization = "owner-reference";
        change?.Invoke(o);
        return o;
    }

    [Fact]
    public void Staging_profile_is_valid_only_in_the_staging_environment_with_its_authorization()
    {
        Assert.Empty(AuthOptionsValidator.PolicyErrors(Staging(), Env("Staging"), localDevelopment: false));
        Assert.Contains(AuthOptionsValidator.PolicyErrors(Staging(), Env("Production"), localDevelopment: false), e => e.Contains("only in the Staging environment"));
        Assert.Contains(AuthOptionsValidator.PolicyErrors(Staging(), Env("Development"), localDevelopment: false), e => e.Contains("only in the Staging environment"));
        Assert.Contains(AuthOptionsValidator.PolicyErrors(Staging(o => o.Approvals.StagingScopeAuthorization = " "), Env("Staging"), localDevelopment: false),
            e => e.Contains("StagingScopeAuthorization"));
    }

    [Fact]
    public void Product_decision_fields_neither_satisfy_nor_are_required_by_the_staging_profile()
    {
        var withDecisionsOnly = Staging(o =>
        {
            o.Approvals.StagingScopeAuthorization = "";
            o.Approvals.SessionPolicyDecision = "D-X";
            o.Approvals.PasswordPolicyDecision = "D-Y";
            o.Approvals.UsernameReservationDecision = "D-Z";
        });
        Assert.NotEmpty(AuthOptionsValidator.PolicyErrors(withDecisionsOnly, Env("Staging"), localDevelopment: false));
        Assert.False(withDecisionsOnly.AccountProvisioningEnabled);
        Assert.False(Staging().AccountProvisioningEnabled);
        Assert.True(Staging(o => o.Approvals.StagingProvisioningAuthorization = "owner-reference").AccountProvisioningEnabled);
        // The Staging provisioning authorization is scoped to Captains: it never enables Merchant creation.
        Assert.False(Staging(o => o.Approvals.StagingProvisioningAuthorization = "owner-reference").MerchantProvisioningEnabled);
        Assert.True(new AuthOptions { PolicyProfile = "local-test" }.MerchantProvisioningEnabled);
    }

    [Fact]
    public void Policy_values_must_be_configured_explicitly()
    {
        var unset = new AuthOptions { PolicyProfile = "local-test" };
        var errors = AuthOptionsValidator.PolicyErrors(unset, Env("Development"), localDevelopment: true);
        Assert.Contains(errors, e => e.Contains("Auth:Session:Mode"));
        Assert.Contains(errors, e => e.Contains("Auth:Session:LifetimeDays"));
        Assert.Contains(errors, e => e.Contains("Auth:Password:MinCodePoints"));
        Assert.Contains(errors, e => e.Contains("Auth:Password:MaxCodePoints"));

        // D-P53: one policy in every environment, so a profile cannot raise, lower or shorten the bounds.
        Assert.Contains(AuthOptionsValidator.PolicyErrors(Staging(o => o.Password.MinCodePoints = 15), Env("Staging"), localDevelopment: false), e => e.Contains("MinCodePoints must be configured as 8"));
        Assert.Contains(AuthOptionsValidator.PolicyErrors(Staging(o => o.Password.MinCodePoints = 7), Env("Staging"), localDevelopment: false), e => e.Contains("MinCodePoints must be configured as 8"));
        Assert.Contains(AuthOptionsValidator.PolicyErrors(Staging(o => o.Password.MaxCodePoints = 64), Env("Staging"), localDevelopment: false), e => e.Contains("MaxCodePoints must be configured as 128"));
    }

    [Fact]
    public void Team_access_is_mandatory_in_staging_and_digests_must_be_well_formed()
    {
        var validator = new TeamAccessOptionsValidator(Services(Env("Staging"), Config()));
        Assert.True(validator.Validate(null, new TeamAccessOptions()).Failed);
        Assert.True(validator.Validate(null, new TeamAccessOptions { Members = [new() { Name = "a", TokenSha256 = "abc" }] }).Failed);
        Assert.True(validator.Validate(null, new TeamAccessOptions { Members = [new() { Name = "", TokenSha256 = new string('a', 64) }] }).Failed);
        Assert.True(validator.Validate(null, new TeamAccessOptions { Members = [new() { Name = "a", TokenSha256 = new string('a', 64) }] }).Succeeded);
        // D-A128: optional only in a local development run (this Debug test build with the explicit opt-in) and Production;
        // the name Development or Testing alone never makes it optional.
        Assert.True(new TeamAccessOptionsValidator(Services(Env("Development"), Config(("LocalDevelopment:Enabled", "true")))).Validate(null, new TeamAccessOptions()).Succeeded);
        Assert.True(new TeamAccessOptionsValidator(Services(Env("Development"), Config())).Validate(null, new TeamAccessOptions()).Failed);
        Assert.True(new TeamAccessOptionsValidator(Services(Env("Testing"), Config(("LocalDevelopment:Enabled", "false")))).Validate(null, new TeamAccessOptions()).Failed);
        Assert.True(new TeamAccessOptionsValidator(Services(Env("Demo"), Config())).Validate(null, new TeamAccessOptions()).Failed);
        Assert.True(new TeamAccessOptionsValidator(Services(Env("Production"), Config())).Validate(null, new TeamAccessOptions()).Succeeded);
    }

    [Fact]
    public void The_gate_compares_against_every_digest()
    {
        var (token, digest) = ApiClient.NewTeamToken();
        var (other, otherDigest) = ApiClient.NewTeamToken();
        var gate = new TeamAccessGate(Options.Create(new TeamAccessOptions { Members = [new() { Name = "x", TokenSha256 = otherDigest }, new() { Name = "y", TokenSha256 = digest }] }));
        Assert.True(gate.Accepts(token));
        Assert.True(gate.Accepts(other));
        Assert.False(gate.Accepts(token + "x"));
        Assert.False(gate.Accepts(null));
        Assert.False(gate.Accepts(digest));
    }
}
