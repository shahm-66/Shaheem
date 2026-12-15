using System.Net;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting.Internal;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Platform.Hosting;

namespace Shahm.IntegrationTests;

/// <summary>
/// Owner decision 2026-12-15 (D-A128): "local development" is a Debug build, the Development or Testing environment and
/// the explicit <c>LocalDevelopment:Enabled</c> opt-in, all at once. The environment name alone relaxes nothing.
/// </summary>
public sealed class LocalDevelopmentRuleTests
{
    [Theory]
    [InlineData(true, "Development", "true", "")]
    [InlineData(true, "Testing", " TRUE ", "")]
    [InlineData(false, "Development", "true", "release_build")]
    [InlineData(false, "Testing", "true", "release_build")]
    [InlineData(true, "Staging", "true", "environment")]
    [InlineData(true, "Production", "true", "environment")]
    [InlineData(true, "development", "true", "environment")]
    [InlineData(true, "Development", null, "opt_in")]
    [InlineData(true, "Development", "", "opt_in")]
    [InlineData(true, "Development", "1", "opt_in")]
    [InlineData(true, "Development", "yes", "opt_in")]
    [InlineData(false, "Production", null, "release_build,environment,opt_in")]
    public void Every_layer_is_required(bool debugBuild, string environment, string? optIn, string expected) =>
        Assert.Equal(expected, string.Join(',', LocalDevelopment.Refusals(debugBuild, environment, optIn, [])));

    /// <summary>
    /// D-A129: a network server counts as local only when it is configured to listen on loopback explicitly. Missing,
    /// all-interface (HTTP_PORTS) or LAN addresses fail; Kestrel endpoints take precedence over urls, as in Kestrel.
    /// </summary>
    [Theory]
    [InlineData("http://127.0.0.1:5147", null, null, "")]
    [InlineData("http://localhost:5147;https://localhost:7185", null, null, "")]
    [InlineData("http://[::1]:5147", null, null, "")]
    [InlineData(null, null, null, "listener_unspecified")]
    [InlineData("", null, null, "listener_unspecified")]
    [InlineData("http://0.0.0.0:5147", null, null, "listener_not_loopback")]
    [InlineData("http://*:5147", null, null, "listener_not_loopback")]
    [InlineData("http://+:5147", null, null, "listener_not_loopback")]
    [InlineData("http://[::]:5147", null, null, "listener_not_loopback")]
    [InlineData("http://192.168.1.20:5147", null, null, "listener_not_loopback")]
    [InlineData("http://127.0.0.1:5147;http://0.0.0.0:5148", null, null, "listener_not_loopback")]
    [InlineData(null, "10000", null, "listener_all_interfaces,listener_unspecified")]
    [InlineData("http://127.0.0.1:5147", "10000", null, "listener_all_interfaces")]
    [InlineData(null, null, "http://127.0.0.1:6000", "")]
    [InlineData("http://127.0.0.1:5147", null, "http://0.0.0.0:6000", "listener_not_loopback")]
    [InlineData("http://0.0.0.0:5147", null, "http://127.0.0.1:6000", "")]
    public void Only_explicit_loopback_listeners_count_as_local(string? urls, string? httpPorts, string? endpoint, string expected)
    {
        var config = Config(("urls", urls), ("http_ports", httpPorts), ("Kestrel:Endpoints:Main:Url", endpoint));
        Assert.Equal(expected, string.Join(',', LocalDevelopment.ListenerRefusals(config, networkServer: true)));
        // The in-memory test server has no network listener: the layer does not apply to it.
        Assert.Empty(LocalDevelopment.ListenerRefusals(config, networkServer: false));
    }

    [Fact]
    public void After_start_only_loopback_bound_addresses_keep_local_mode()
    {
        Assert.True(LocalDevelopment.ListensOnLoopbackOnly(["http://127.0.0.1:5147", "http://[::1]:5147"]));
        Assert.False(LocalDevelopment.ListensOnLoopbackOnly(["http://127.0.0.1:5147", "http://[::]:5147"]));
        Assert.False(LocalDevelopment.ListensOnLoopbackOnly([]));
    }

    private static HostingEnvironment Env(string name) => new() { EnvironmentName = name };

    /// <summary>Configuration from key/value pairs; a null value means the key is not set at all.</summary>
    private static IConfiguration Config(params (string Key, string? Value)[] values) =>
        new ConfigurationBuilder().AddInMemoryCollection(values.Where(v => v.Value is not null).Select(v => new KeyValuePair<string, string?>(v.Key, v.Value))).Build();

    private const string HostedOrigin = "https://admin.example";

    /// <summary>Clean hosted and local configurations pass the startup guard.</summary>
    [Fact]
    public void Safe_configurations_start()
    {
        Assert.Empty(HostedConfigurationGuard.Errors(false, true, Env("Production"), Config(("Auth:Browser:AllowedOrigins:0", HostedOrigin))));
        Assert.Empty(HostedConfigurationGuard.Errors(false, true, Env("Staging"),
            Config(("Auth:Browser:AllowedOrigins:0", HostedOrigin), (HostedConfigurationGuard.OpenApiBehindTeamAccessKey, "true"))));
        // A Release build in Development/Testing without local opt-ins is a hosted-style run: allowed to start (with the
        // team gate, no Swagger and no local-test profile).
        Assert.Empty(HostedConfigurationGuard.Errors(false, true, Env("Development"), Config(("Auth:Browser:AllowedOrigins:0", HostedOrigin))));
        Assert.Empty(HostedConfigurationGuard.Errors(true, true, Env("Testing"),
            Config((LocalDevelopment.EnabledKey, "true"), (LocalDevelopment.SyntheticOrdersKey, "true"), ("urls", "http://127.0.0.1:5147"),
                ("Auth:Browser:AllowedOrigins:0", "http://localhost:5173"))));
    }

    /// <summary>D-A129: local opt-ins on a run that would listen beyond loopback, or without explicit listeners, refuse to start.</summary>
    [Theory]
    [InlineData("http://0.0.0.0:5147", null, "true", null, "found: listener_not_loopback")]
    [InlineData(null, "10000", "true", null, "found: listener_all_interfaces")]
    [InlineData(null, null, "true", null, "found: listener_unspecified")]
    [InlineData("http://192.168.1.20:5147", null, null, "true", "found: listener_not_loopback")]
    public void Local_opt_ins_on_a_network_reachable_listener_refuse_to_start(string? urls, string? httpPorts, string? localDev, string? localOrders, string expected)
    {
        var errors = HostedConfigurationGuard.Errors(true, true, Env("Development"), Config(
            ("urls", urls), ("http_ports", httpPorts), (LocalDevelopment.EnabledKey, localDev), (LocalDevelopment.SyntheticOrdersKey, localOrders),
            ("Auth:Browser:AllowedOrigins:0", "https://admin.example")));
        Assert.Contains(errors, e => e.Contains("Local opt-ins require the API to listen on loopback only", StringComparison.Ordinal) && e.Contains(expected, StringComparison.Ordinal));
    }

    /// <summary>Each unsafe hosted configuration is refused at startup with a reason naming the setting.</summary>
    [Theory]
    [InlineData(true, "Staging", "", "", "", HostedOrigin, "A Debug build may run only in Development or Testing")]
    [InlineData(true, "Production", "", "", "", HostedOrigin, "A Debug build may run only in Development or Testing")]
    [InlineData(true, "Demo", "", "", "", HostedOrigin, "A Debug build may run only in Development or Testing")]
    [InlineData(false, "Development", "true", "", "", HostedOrigin, "LocalDevelopment:Enabled must not be set")]
    [InlineData(false, "Testing", "", "true", "", HostedOrigin, "LocalSynthetic:Enabled must not be set")]
    [InlineData(false, "Staging", "true", "", "", HostedOrigin, "LocalDevelopment:Enabled must not be set")]
    [InlineData(false, "Production", "", "TRUE", "", HostedOrigin, "LocalSynthetic:Enabled must not be set")]
    [InlineData(false, "Production", "", "", "true", HostedOrigin, "OpenApi:ServeBehindTeamAccess is not allowed in Production")]
    [InlineData(false, "Production", "", "", "", "http://admin.example", "must use https:// outside local development")]
    [InlineData(false, "Staging", "", "", "", "http://localhost:5173", "must use https:// outside local development")]
    [InlineData(false, "Development", "", "", "", "http://localhost:5173", "must use https:// outside local development")]
    public void Unsafe_hosted_configurations_refuse_to_start(bool debugBuild, string environment, string localDev, string localOrders,
        string openApi, string origin, string expected)
    {
        var errors = HostedConfigurationGuard.Errors(debugBuild, true, Env(environment), Config(
            (LocalDevelopment.EnabledKey, localDev), (LocalDevelopment.SyntheticOrdersKey, localOrders),
            (HostedConfigurationGuard.OpenApiBehindTeamAccessKey, openApi), ("Auth:Browser:AllowedOrigins:0", origin)));
        Assert.Contains(errors, e => e.Contains(expected, StringComparison.Ordinal));
    }

    /// <summary>The in-memory test server (no network listener) is the only exception to the Debug-build rule.</summary>
    [Fact]
    public void Only_a_network_server_triggers_the_Debug_build_rule() =>
        Assert.Empty(HostedConfigurationGuard.Errors(true, false, Env("Staging"), Config(("Auth:Browser:AllowedOrigins:0", HostedOrigin))));
}

/// <summary>
/// Swagger UI, the OpenAPI document, HSTS and team access, each checked on its own on live hosts (D-A128).
/// </summary>
public sealed class HostedExposureTests
{
    /// <summary>A Testing host without the local opt-in: a hosted-style run, so it needs a non-local auth profile and team tokens.</summary>
    private static Dictionary<string, string?> WithoutLocalOptIn(string teamDigest) => new()
    {
        [LocalDevelopment.EnabledKey] = "",
        [LocalDevelopment.SyntheticOrdersKey] = "",
        ["Auth:PolicyProfile"] = "synthetic-test-profile",
        ["Auth:Approvals:SessionPolicyDecision"] = "synthetic-test-reference",
        ["Auth:Approvals:PasswordPolicyDecision"] = "D-P53",
        ["Auth:Approvals:UsernameReservationDecision"] = "synthetic-test-reference",
        // appsettings.Development.json lists five local http origins; a hosted-style run replaces every one.
        ["Auth:Browser:AllowedOrigins:0"] = "https://admin.example",
        ["Auth:Browser:AllowedOrigins:1"] = "https://admin.example",
        ["Auth:Browser:AllowedOrigins:2"] = "https://admin.example",
        ["Auth:Browser:AllowedOrigins:3"] = "https://admin.example",
        ["Auth:Browser:AllowedOrigins:4"] = "https://admin.example",
        ["TeamAccess:Members:0:Name"] = "tester",
        ["TeamAccess:Members:0:TokenSha256"] = teamDigest,
    };

    private static async Task<HttpStatusCode> GetAsync(ShahmApiFactory factory, string path, string? team = null, string baseAddress = "https://localhost")
    {
        using var client = factory.CreateClient(new() { AllowAutoRedirect = false, HandleCookies = false, BaseAddress = new Uri(baseAddress) });
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        if (team is not null) request.Headers.Add(ApiClient.TeamAccessHeader, team);
        using var response = await client.SendAsync(request);
        return response.StatusCode;
    }

    [Fact]
    public async Task A_local_development_run_serves_Swagger_and_OpenAPI_without_team_access()
    {
        await using var factory = new ShahmApiFactory { CreateDatabase = false, Overrides = { ["ConnectionStrings:Shahm"] = "Host=127.0.0.1;Port=1;Database=none" } };
        Assert.Equal(HttpStatusCode.OK, await GetAsync(factory, "/openapi/v1.json"));
        Assert.Equal(HttpStatusCode.OK, await GetAsync(factory, "/swagger/index.html"));
    }

    [Theory]
    [InlineData("Testing")]
    [InlineData("Development")]
    public async Task Without_the_local_opt_in_Development_and_Testing_require_team_access_and_hide_Swagger_and_OpenAPI(string environment)
    {
        var (token, digest) = ApiClient.NewTeamToken();
        await using var factory = new ShahmApiFactory
        {
            EnvironmentName = environment, CreateDatabase = false,
            Overrides = new(WithoutLocalOptIn(digest)) { ["ConnectionStrings:Shahm"] = "Host=127.0.0.1;Port=1;Database=none" },
        };
        Assert.Equal(HttpStatusCode.Forbidden, await GetAsync(factory, "/openapi/v1.json"));
        Assert.Equal(HttpStatusCode.Forbidden, await GetAsync(factory, "/api/v1/auth/me"));
        Assert.Equal(HttpStatusCode.NotFound, await GetAsync(factory, "/openapi/v1.json", token));
        Assert.Equal(HttpStatusCode.NotFound, await GetAsync(factory, "/swagger/index.html", token));
        Assert.Equal(HttpStatusCode.OK, await GetAsync(factory, "/health/live"));
    }

    [Theory]
    [InlineData("Testing")]
    [InlineData("Development")]
    public void Without_the_local_opt_in_and_without_team_tokens_Development_and_Testing_refuse_to_start(string environment)
    {
        var settings = WithoutLocalOptIn(ApiClient.NewTeamToken().Digest);
        settings.Remove("TeamAccess:Members:0:Name");
        settings.Remove("TeamAccess:Members:0:TokenSha256");
        settings["ConnectionStrings:Shahm"] = "Host=127.0.0.1;Port=1;Database=none";
        using var factory = new ShahmApiFactory { EnvironmentName = environment, CreateDatabase = false, Overrides = settings };
        Assert.Contains("TeamAccess:Members", Assert.ThrowsAny<Exception>(() => factory.CreateClient()).ToString());
    }

    [Fact]
    public void The_local_test_profile_needs_the_local_opt_in()
    {
        using var factory = new ShahmApiFactory
        {
            CreateDatabase = false,
            Overrides = { [LocalDevelopment.EnabledKey] = "", [LocalDevelopment.SyntheticOrdersKey] = "",
                ["Auth:Browser:AllowedOrigins:0"] = "https://admin.example", ["ConnectionStrings:Shahm"] = "Host=127.0.0.1;Port=1;Database=none",
                ["TeamAccess:Members:0:Name"] = "tester", ["TeamAccess:Members:0:TokenSha256"] = ApiClient.NewTeamToken().Digest },
        };
        Assert.Contains("local-test auth policy profile is allowed only in a local development run",
            Assert.ThrowsAny<Exception>(() => factory.CreateClient()).ToString());
    }

    [Fact]
    public void Hosted_OpenAPI_is_refused_in_Production_at_startup()
    {
        using var factory = new ShahmApiFactory
        {
            EnvironmentName = "Production", CreateDatabase = false,
            Overrides =
            {
                ["ConnectionStrings:Shahm"] = "Host=127.0.0.1;Port=1;Database=none",
                ["Auth:PolicyProfile"] = "synthetic-test-profile",
                ["Auth:Approvals:SessionPolicyDecision"] = "synthetic-test-reference",
                ["Auth:Approvals:PasswordPolicyDecision"] = "D-P53",
                [HostedConfigurationGuard.OpenApiBehindTeamAccessKey] = "true",
            },
        };
        Assert.Contains("OpenApi:ServeBehindTeamAccess is not allowed in Production", Assert.ThrowsAny<Exception>(() => factory.CreateClient()).ToString());
    }

    /// <summary>HSTS is sent on HTTPS answers in every environment, local development included; loopback hosts are excluded.</summary>
    [Fact]
    public async Task HSTS_is_sent_on_hosted_HTTPS_answers_and_never_to_loopback()
    {
        await using var factory = new ShahmApiFactory { CreateDatabase = false, Overrides = { ["ConnectionStrings:Shahm"] = "Host=127.0.0.1;Port=1;Database=none" } };
        async Task<string?> HstsAsync(string baseAddress)
        {
            using var client = factory.CreateClient(new() { AllowAutoRedirect = false, HandleCookies = false, BaseAddress = new Uri(baseAddress) });
            using var response = await client.GetAsync("/health/live");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return response.Headers.TryGetValues("Strict-Transport-Security", out var values) ? string.Join(",", values) : null;
        }
        Assert.StartsWith("max-age=", await HstsAsync("https://api.example.com"));
        Assert.Null(await HstsAsync("http://api.example.com"));
        Assert.Null(await HstsAsync("https://localhost"));
        Assert.Null(await HstsAsync("https://127.0.0.1"));
    }
}
