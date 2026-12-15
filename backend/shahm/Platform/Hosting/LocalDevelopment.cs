using Microsoft.AspNetCore.Hosting.Server;
using Shahm.Modules.Identity.Security;

namespace Shahm.Platform.Hosting;

/// <summary>
/// The one rule for "this process is a developer's local run" (owner decisions 2026-12-15, D-A128 and D-A129). It holds
/// only when all four layers hold, so neither the environment name, nor the build, nor the opt-in alone relaxes anything:
/// <list type="number">
/// <item><b>Build</b>: a Debug build (compile-time constant; deployable artifacts are Release builds).</item>
/// <item><b>Environment</b>: exactly <c>Development</c> or <c>Testing</c>.</item>
/// <item><b>Opt-in</b>: <c>LocalDevelopment:Enabled</c> is exactly <c>true</c> (missing, empty or any other value is off).</item>
/// <item><b>Loopback listeners</b>: the API is configured to listen on loopback addresses only, explicitly
/// (<c>urls</c>/<c>ASPNETCORE_URLS</c> or <c>Kestrel:Endpoints</c>). Missing listener configuration, <c>HTTP_PORTS</c>/
/// <c>HTTPS_PORTS</c> (all interfaces) or any non-loopback address fails it, and after start the real addresses are checked
/// again. The in-memory test server, which has no network listener, satisfies it.</item>
/// </list>
/// Only in this mode is Swagger UI and the OpenAPI document served without a separate flag, is the team access gate
/// optional, may the <c>local-test</c> auth profile run, and is an over-privileged database login only logged. A reverse
/// proxy in front of a local run must itself listen on loopback only; the API cannot see where a proxy listens.
/// Real orders need more (<see cref="RealOrderGate"/>).
/// </summary>
public static class LocalDevelopment
{
    /// <summary>The explicit local opt-in.</summary>
    public const string EnabledKey = "LocalDevelopment:Enabled";

    /// <summary>The local synthetic-orders opt-in read by <see cref="RealOrderGate"/>.</summary>
    public const string SyntheticOrdersKey = "LocalSynthetic:Enabled";

    /// <summary>The environment names a local run may use.</summary>
    public static readonly IReadOnlyList<string> Environments = [Microsoft.Extensions.Hosting.Environments.Development, "Testing"];

    /// <summary>True only for a Debug build of this assembly (fixed when it was compiled).</summary>
#if DEBUG
    public const bool DebugBuild = true;
#else
    public const bool DebugBuild = false;
#endif

    /// <summary>The build configuration this assembly was compiled with, for startup logs and policy checks.</summary>
    public const string BuildConfiguration = DebugBuild ? "Debug" : "Release";

    /// <summary>An opt-in value counts only when it is exactly <c>true</c> (case-insensitive, outer spaces ignored).</summary>
    public static bool IsTrue(string? value) => string.Equals(value?.Trim(), "true", StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// The failing layers (fixed words: <c>release_build</c>, <c>environment</c>, <c>opt_in</c>, then the listener words of
    /// <see cref="ListenerRefusals"/>); empty when local.
    /// </summary>
    public static IReadOnlyList<string> Refusals(bool debugBuild, string environment, string? optIn, IReadOnlyList<string> listenerRefusals)
    {
        var refusals = new List<string>();
        if (!debugBuild) refusals.Add("release_build");
        if (!Environments.Contains(environment, StringComparer.Ordinal)) refusals.Add("environment");
        if (!IsTrue(optIn)) refusals.Add("opt_in");
        refusals.AddRange(listenerRefusals);
        return refusals;
    }

    /// <summary>
    /// The listener layer, from configuration (before anything listens): <c>listener_all_interfaces</c> when
    /// <c>http_ports</c>/<c>https_ports</c> is set, <c>listener_unspecified</c> when no address is configured (Kestrel's
    /// default is not trusted), <c>listener_not_loopback</c> when any configured address is not loopback. Kestrel endpoints
    /// take precedence over <c>urls</c>, as in Kestrel. Empty for a server without a network listener.
    /// </summary>
    public static IReadOnlyList<string> ListenerRefusals(IConfiguration configuration, bool networkServer)
    {
        if (!networkServer) return [];
        var refusals = new List<string>();
        if (!string.IsNullOrWhiteSpace(configuration["http_ports"]) || !string.IsNullOrWhiteSpace(configuration["https_ports"]))
            refusals.Add("listener_all_interfaces");
        var endpoints = configuration.GetSection("Kestrel:Endpoints").GetChildren().Select(e => e["Url"]).ToList();
        IEnumerable<string?> configured = endpoints.Count > 0 ? endpoints : (configuration["urls"] ?? "").Split(';');
        var addresses = configured
            .Select(a => a?.Trim()).Where(a => !string.IsNullOrEmpty(a)).Select(a => a!).ToList();
        if (addresses.Count == 0 || endpoints.Any(string.IsNullOrWhiteSpace)) refusals.Add("listener_unspecified");
        else if (!addresses.All(RealOrderGate.IsLoopbackListenAddress)) refusals.Add("listener_not_loopback");
        return refusals;
    }

    /// <summary>The in-memory test server's type (the API does not reference the test host assembly).</summary>
    private const string InMemoryTestServer = "Microsoft.AspNetCore.TestHost.TestServer";

    /// <summary>
    /// False only for the in-memory test server (no network listener) and for hosts without a server (operator
    /// commands). It is decided by the program's code, never by configuration.
    /// </summary>
    public static bool IsNetworkServer(IServiceProvider services) =>
        services.GetService<IServer>() is { } server && server.GetType().FullName != InMemoryTestServer;

    /// <summary>Every failing layer for this process.</summary>
    public static IReadOnlyList<string> Refusals(IServiceProvider services)
    {
        var environment = services.GetRequiredService<IHostEnvironment>();
        var configuration = services.GetRequiredService<IConfiguration>();
        return Refusals(DebugBuild, environment.EnvironmentName, configuration[EnabledKey], ListenerRefusals(configuration, IsNetworkServer(services)));
    }

    /// <summary>True when this process is a local development run.</summary>
    public static bool IsActive(IServiceProvider services) => Refusals(services).Count == 0;

    /// <summary>
    /// After start: true when every address the server really listens on is loopback (re-checks the configured listeners
    /// against what the server bound). A network server that reports no address fails.
    /// </summary>
    public static bool ListensOnLoopbackOnly(IReadOnlyCollection<string> boundAddresses) =>
        boundAddresses.Count > 0 && boundAddresses.All(RealOrderGate.IsLoopbackListenAddress);
}

/// <summary>
/// Startup refusal of configurations that are unsafe on a hosted server (owner decision 2026-12-15, D-A128). The API does
/// not start when any rule fails; the message lists every failing rule (setting names only, never values).
/// </summary>
public static class HostedConfigurationGuard
{
    /// <summary>Serves the OpenAPI document on a hosted server, behind the team access gate only (never in Production).</summary>
    public const string OpenApiBehindTeamAccessKey = "OpenApi:ServeBehindTeamAccess";

    /// <summary>
    /// Every failing rule, as text for the startup error. <paramref name="networkServer"/> is false only for the in-memory
    /// test server, which receives no network traffic; it is chosen in code (a different program), never by configuration.
    /// </summary>
    public static IReadOnlyList<string> Errors(bool debugBuild, bool networkServer, IHostEnvironment environment, IConfiguration configuration)
    {
        var errors = new List<string>();
        var listener = LocalDevelopment.ListenerRefusals(configuration, networkServer);
        var local = LocalDevelopment.Refusals(debugBuild, environment.EnvironmentName, configuration[LocalDevelopment.EnabledKey], listener).Count == 0;
        var name = environment.EnvironmentName;
        var localEnvironment = LocalDevelopment.Environments.Contains(name, StringComparer.Ordinal);
        var production = environment.IsProduction();

        // A Debug artifact serves network traffic only as a local environment; Staging, Production and any other name refuse it.
        if (debugBuild && networkServer && !localEnvironment)
            errors.Add($"A Debug build may run only in Development or Testing, not in '{name}'. Deploy a Release build.");

        // A local opt-in on a Release build or a hosted environment is a configuration mistake: refuse it loudly.
        if (!debugBuild || !localEnvironment)
        {
            if (LocalDevelopment.IsTrue(configuration[LocalDevelopment.EnabledKey]))
                errors.Add($"{LocalDevelopment.EnabledKey} must not be set on a Release build or outside Development/Testing.");
            if (LocalDevelopment.IsTrue(configuration[LocalDevelopment.SyntheticOrdersKey]))
                errors.Add($"{LocalDevelopment.SyntheticOrdersKey} must not be set on a Release build or outside Development/Testing.");
        }

        // A local opt-in on a run that would listen beyond loopback (all interfaces, a LAN address, or nothing explicit):
        // refuse rather than expose local relaxations or synthetic orders to the network (D-A129).
        if (debugBuild && localEnvironment && listener.Count > 0
            && (LocalDevelopment.IsTrue(configuration[LocalDevelopment.EnabledKey]) || LocalDevelopment.IsTrue(configuration[LocalDevelopment.SyntheticOrdersKey])))
            errors.Add($"Local opt-ins require the API to listen on loopback only, configured explicitly (for example ASPNETCORE_URLS=http://127.0.0.1:5147); found: {string.Join(", ", listener)}.");

        if (production && LocalDevelopment.IsTrue(configuration[OpenApiBehindTeamAccessKey]))
            errors.Add($"{OpenApiBehindTeamAccessKey} is not allowed in Production.");

        // Hosted browsers use HTTPS origins only (cookies are __Host- and Secure).
        if (!local)
            foreach (var origin in configuration.GetSection($"{AuthOptions.Section}:Browser:AllowedOrigins").GetChildren().Select(c => c.Value))
                if (origin is not null && !origin.StartsWith("https://", StringComparison.Ordinal))
                    errors.Add($"Auth:Browser:AllowedOrigins must use https:// outside local development ('{origin}').");
        return errors;
    }

    /// <summary>Throws when any rule fails, so the process exits before it serves a request.</summary>
    public static void ThrowIfUnsafe(IHostEnvironment environment, IConfiguration configuration, IServiceProvider services)
    {
        var errors = Errors(LocalDevelopment.DebugBuild, LocalDevelopment.IsNetworkServer(services), environment, configuration);
        if (errors.Count > 0)
            throw new InvalidOperationException("Refusing to start with an unsafe hosted configuration:" + Environment.NewLine + "  - "
                + string.Join(Environment.NewLine + "  - ", errors));
    }
}
