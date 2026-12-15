using System.Collections.Concurrent;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Shahm.Platform.Persistence;

namespace Shahm.IntegrationTests.Infrastructure;

/// <summary>
/// Hosts the real API against a fresh, disposable PostgreSQL database created on the server named
/// by <c>SHAHM_TEST_POSTGRES</c> (an admin connection string to a throwaway instance). The database
/// is migrated with the real EF migrations and dropped on dispose. Secrets are generated per run.
/// </summary>
public class ShahmApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    public const string AdminOrigin = "http://localhost:5173";

    /// <summary>The browser origin of a hosted-environment test host (HTTPS only outside local development, D-A128).</summary>
    public const string HostedOrigin = "https://admin.hosted.example";

    /// <summary>The browser origin this host accepts by default.</summary>
    public string Origin => EnvironmentName is "Development" or "Testing" ? AdminOrigin : HostedOrigin;

    /// <summary>Configuration values that replace the test defaults.</summary>
    public Dictionary<string, string?> Overrides { get; init; } = [];

    /// <summary>Service replacements (test doubles for module ports).</summary>
    public Action<IServiceCollection>? TestServices { get; init; }

    /// <summary>Host environment name; <c>Testing</c> by default (Staging-host tests override it).</summary>
    public string EnvironmentName { get; init; } = "Testing";

    /// <summary>Team token added to every request from <c>Client()</c> when the gate is enabled.</summary>
    public string? TeamToken { get; init; }

    /// <summary>False to point the host at a database that is never created (outage tests).</summary>
    public bool CreateDatabase { get; init; } = true;

    /// <summary>
    /// The operator marks each created test database as synthetic
    /// (<c>COMMENT ON DATABASE … 'shahm-synthetic-v2:&lt;name&gt;:&lt;cluster system identifier&gt;'</c>), one of the layers of the
    /// real-order gate (B1, D-A128). False leaves it unmarked, to prove an unmarked database is refused.
    /// </summary>
    public bool MarkDatabaseSynthetic { get; init; } = true;

    public string DatabaseName { get; } = "shahm_it_" + Guid.NewGuid().ToString("N")[..12];
    public FakeTimeProvider Clock { get; } = new(new DateTimeOffset(2026, 12, 4, 9, 0, 0, TimeSpan.Zero));
    public ConcurrentQueue<string> Logs { get; } = new();
    public string SigningKey { get; } = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));

    public static string ServerConnection =>
        Environment.GetEnvironmentVariable("SHAHM_TEST_POSTGRES")
        ?? throw new InvalidOperationException("Set SHAHM_TEST_POSTGRES to an admin connection string for a disposable PostgreSQL instance.");

    public string ConnectionString => Overrides.TryGetValue("ConnectionStrings:Shahm", out var c) && c is not null
        ? c
        : new NpgsqlConnectionStringBuilder(ServerConnection) { Database = DatabaseName, Pooling = true }.ConnectionString;

    /// <summary>
    /// Opt-in with <c>SHAHM_TEST_RUNTIME_ROLE=1</c>: every API request connects as a fresh login that holds only what
    /// <c>deploy/staging/runtime-grants.sql</c> grants, so the suite proves the shipped grants cover every route. The
    /// operator (owner) identity is used only outside requests: the migration, fixture setup, assertions and DDL
    /// (stabilization correction 2026-12-15, F4). Each request's <c>current_user</c> is observed, and the factory fails at
    /// disposal if any request ran as anyone but the runtime login. Off by default.
    /// </summary>
    public static bool RuntimeRoleMode => Environment.GetEnvironmentVariable("SHAHM_TEST_RUNTIME_ROLE") == "1";

    /// <summary>Forces runtime-role mode for one factory (see <see cref="RuntimeGrantsTests"/>), whatever the environment says.</summary>
    public bool RestrictedRuntimeRole { get; init; }

    private bool UsesRuntimeRole => (RuntimeRoleMode || RestrictedRuntimeRole) && CreateDatabase && !Overrides.ContainsKey("ConnectionStrings:Shahm");

    /// <summary>
    /// Test code outside a request uses the operator connection. Not for <see cref="RestrictedRuntimeRole"/> factories:
    /// their tests check on purpose what the runtime login itself can and cannot do through the API's context.
    /// </summary>
    private bool SplitsFixtureIdentity => UsesRuntimeRole && !RestrictedRuntimeRole;

    /// <summary>
    /// The identity every API request must use in runtime-role mode: this factory's runtime login, or for a second host on
    /// another factory's database (<c>ConnectionStrings:Shahm</c> override), the user named in that connection. Null when
    /// not observing.
    /// </summary>
    private string? ExpectedRequestIdentity => UsesRuntimeRole ? RuntimeRole
        : (RuntimeRoleMode || RestrictedRuntimeRole) && Overrides.TryGetValue("ConnectionStrings:Shahm", out var c) && c is not null
            ? new NpgsqlConnectionStringBuilder(c).Username
            : null;

    /// <summary>The <c>current_user</c> seen after each API request (role names only), when observing.</summary>
    public ConcurrentQueue<string> ObservedRequestIdentities { get; } = new();

    /// <summary>The restricted login used in runtime-role mode (one per test database, dropped with it).</summary>
    public string RuntimeRole => DatabaseName + "_rt";

    /// <summary>The connection the API itself uses: the restricted login in runtime-role mode, otherwise the owner.</summary>
    public string ApplicationConnectionString => AppConnectionString;

    private string AppConnectionString => UsesRuntimeRole
        ? new NpgsqlConnectionStringBuilder(ConnectionString) { Username = RuntimeRole, Password = null }.ConnectionString
        : ConnectionString;

    public async ValueTask InitializeAsync()
    {
        if (!CreateDatabase) return;
        await using (var admin = new NpgsqlConnection(ServerConnection))
        {
            await admin.OpenAsync();
            await using var cmd = new NpgsqlCommand($"CREATE DATABASE \"{DatabaseName}\"", admin);
            await cmd.ExecuteNonQueryAsync();
            if (MarkDatabaseSynthetic)
            {
                await using var id = new NpgsqlCommand("SELECT system_identifier::text FROM pg_control_system()", admin);
                var cluster = (string)(await id.ExecuteScalarAsync())!;
                var marker = Shahm.Platform.Hosting.RealOrderGate.MarkerText(DatabaseName, cluster);
                await using var mark = new NpgsqlCommand($"COMMENT ON DATABASE \"{DatabaseName}\" IS '{marker}'", admin);
                await mark.ExecuteNonQueryAsync();
            }
        }
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        if (UsesRuntimeRole) db.Database.SetConnectionString(ConnectionString);
        await db.Database.MigrateAsync();
        if (UsesRuntimeRole) await GrantRuntimeRoleAsync();
    }

    /// <summary>Creates the restricted login and runs the shipped grants file for it, as the operator would.</summary>
    private async Task GrantRuntimeRoleAsync()
    {
        var backend = new DirectoryInfo(AppContext.BaseDirectory);
        while (backend is not null && !File.Exists(Path.Combine(backend.FullName, "deploy", "staging", "runtime-grants.sql")))
            backend = backend.Parent;
        if (backend is null) throw new FileNotFoundException("deploy/staging/runtime-grants.sql was not found above " + AppContext.BaseDirectory);
        // The psql file without its client commands (lines starting with a backslash), with its variable filled in.
        var grants = string.Join('\n', File.ReadAllLines(Path.Combine(backend.FullName, "deploy", "staging", "runtime-grants.sql")).Where(l => !l.StartsWith('\\')))
            .Replace(":\"runtime_role\"", $"\"{RuntimeRole}\"").Replace(":'runtime_role'", $"'{RuntimeRole}'");
        await using (var server = new NpgsqlConnection(ServerConnection))
        {
            await server.OpenAsync();
            await using var create = new NpgsqlCommand($"CREATE ROLE \"{RuntimeRole}\" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT", server);
            await create.ExecuteNonQueryAsync();
        }
        await using var owner = new NpgsqlConnection(ConnectionString);
        await owner.OpenAsync();
        await using var grant = new NpgsqlCommand(grants, owner);
        await grant.ExecuteNonQueryAsync();
    }

    public new async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        // Runtime-role mode: no API request may have used another identity (the operator least of all).
        var expected = ExpectedRequestIdentity;
        if (expected is not null)
        {
            var seen = ObservedRequestIdentities.ToArray();
            // The operator never serves a request in this mode, even on a host whose own connection names it.
            var operatorLogin = new NpgsqlConnectionStringBuilder(ServerConnection).Username;
            var wrong = seen.Where(r => r != IdentityUnavailable && (r != expected || r == operatorLogin)).Distinct().ToArray();
            var mismatched = seen.Count(r => r != IdentityUnavailable && (r != expected || r == operatorLogin));
            var matched = seen.Count(r => r != IdentityUnavailable) - mismatched;
            if (Environment.GetEnvironmentVariable("SHAHM_TEST_IDENTITY_SUMMARY") is { Length: > 0 } summary)
                await File.AppendAllTextAsync(summary, $"{DatabaseName}\t{matched}\t{mismatched}\t{seen.Count(r => r == IdentityUnavailable)}\n");
            if (wrong.Length > 0)
                throw new InvalidOperationException($"API requests ran as {string.Join(", ", wrong)}; expected the runtime login {expected}, never the operator {operatorLogin}.");
        }
        if (!CreateDatabase) return;
        // Opt-in for operator exercises (the backup/restore runbook): keep the database and its login for inspection.
        if (Environment.GetEnvironmentVariable("SHAHM_TEST_KEEP_DATABASE") == "1") return;
        NpgsqlConnection.ClearAllPools();
        await using var admin = new NpgsqlConnection(ServerConnection);
        await admin.OpenAsync();
        await using var cmd = new NpgsqlCommand($"DROP DATABASE IF EXISTS \"{DatabaseName}\" WITH (FORCE)", admin);
        await cmd.ExecuteNonQueryAsync();
        if (UsesRuntimeRole)
        {
            await using var drop = new NpgsqlCommand($"DROP ROLE IF EXISTS \"{RuntimeRole}\"", admin);
            await drop.ExecuteNonQueryAsync();
        }
        GC.SuppressFinalize(this);
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment(EnvironmentName);
        // Match Development's container checks so captive dependencies fail the suite, not the first local run.
        builder.UseDefaultServiceProvider(o => { o.ValidateScopes = true; o.ValidateOnBuild = true; });
        // UseSetting values are visible while Program registers services (minimal hosting).
        {
            var settings = new Dictionary<string, string?>
            {
                ["ConnectionStrings:Shahm"] = AppConnectionString,
                ["Auth:PolicyProfile"] = "local-test",
                ["Auth:Jwt:Issuer"] = "shahm-api",
                ["Auth:Jwt:Audience"] = "shahm-clients",
                ["Auth:Jwt:SigningKey"] = SigningKey,
                ["Auth:IdempotencyFingerprintKey"] = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)),
                ["Auth:Session:Mode"] = "fixed",
                ["Auth:Session:LifetimeDays"] = "30",
                ["Auth:Password:MinCodePoints"] = "8",
                ["Auth:Password:MaxCodePoints"] = "128",
                ["Auth:Lockout:MaxFailedAttempts"] = "5",
                ["Auth:Lockout:LockoutMinutes"] = "15",
                ["Auth:RateLimits:LoginPerIpPermits"] = "10000",
                ["Auth:RateLimits:LoginPerUsernamePermits"] = "10000",
                ["Auth:RateLimits:RefreshPerIpPermits"] = "10000",
                ["Auth:RateLimits:RegistrationPerIpPermits"] = "10000",
                ["Auth:RateLimits:RegistrationStatusPerIpPermits"] = "10000",
                ["Auth:RateLimits:WindowSeconds"] = "60",
                ["Auth:Browser:AllowedOrigins:0"] = Origin,
                // No test may reach Google, even when the machine running it has a key configured.
                ["Maps:GeocodingApiKey"] = "",
            };
            // A test host is a local development run (Debug build, explicit opt-in; D-A128) with the local synthetic-orders
            // opt-in, in the two local environments only: anywhere else the startup guard refuses these settings, as it must.
            // Tests override either value to prove a refusal.
            if (EnvironmentName is "Development" or "Testing")
            {
                settings["LocalDevelopment:Enabled"] = "true";
                settings["LocalSynthetic:Enabled"] = "true";
            }
            foreach (var (key, value) in Overrides) settings[key] = value;
            foreach (var (key, value) in settings) builder.UseSetting(key, value);
        }
        builder.ConfigureLogging(logging =>
        {
            logging.SetMinimumLevel(LogLevel.Debug);
            logging.AddProvider(new CapturingLoggerProvider(Logs));
        });
        builder.ConfigureServices(services =>
        {
            services.AddSingleton<IStartupFilter, TestPeerAddressStartupFilter>();
            services.RemoveAll<TimeProvider>();
            services.AddSingleton<TimeProvider>(Clock);
            if (SplitsFixtureIdentity)
            {
                // Outside a request (fixtures, assertions, DDL): the operator; inside one: the API's runtime login.
                services.AddHttpContextAccessor();
                services.AddSingleton(new OperatorConnections(new NpgsqlDataSourceBuilder(ConnectionString).UseNetTopologySuite().Build()));
                services.AddScoped(sp =>
                {
                    var context = new ShahmDbContext(sp.GetRequiredService<DbContextOptions<ShahmDbContext>>());
                    if (sp.GetRequiredService<Microsoft.AspNetCore.Http.IHttpContextAccessor>().HttpContext is null)
                        context.Database.SetDbConnection(sp.GetRequiredService<OperatorConnections>().Source.CreateConnection(), contextOwnsConnection: true);
                    return context;
                });
            }
            if (ExpectedRequestIdentity is not null)
                services.AddSingleton<IStartupFilter>(new RequestIdentityObserver(ObservedRequestIdentities));
            TestServices?.Invoke(services);
        });
    }

    /// <summary>Recorded when a request's identity could not be read (the database was deliberately unreachable).</summary>
    public const string IdentityUnavailable = "(unavailable)";

    /// <summary>
    /// Runtime-role mode, after a migration test has dropped and recreated tables: the operator applies the shipped grants
    /// file's <c>GRANT</c> statements again, limited to the objects that exist at that migration. Nothing beyond the file is
    /// granted. A no-op outside runtime-role mode.
    /// </summary>
    public async Task ReapplyRuntimeGrantsAsync()
    {
        if (!UsesRuntimeRole) return;
        await using var connection = new NpgsqlConnection(ConnectionString);
        await connection.OpenAsync();
        var objects = new HashSet<string>(StringComparer.Ordinal);
        var schemas = new HashSet<string>(StringComparer.Ordinal);
        await using (var list = new NpgsqlCommand("SELECT n.nspname, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace", connection))
        await using (var reader = await list.ExecuteReaderAsync())
            while (await reader.ReadAsync())
            {
                schemas.Add(reader.GetString(0));
                objects.Add(reader.GetString(0) + "." + reader.GetString(1));
            }
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "deploy", "staging", "runtime-grants.sql"))) dir = dir.Parent;
        foreach (var line in File.ReadLines(Path.Combine(dir!.FullName, "deploy", "staging", "runtime-grants.sql")))
        {
            var m = System.Text.RegularExpressions.Regex.Match(line, @"^GRANT (.+?) ON (SCHEMA |SEQUENCE )?(.+?)\s+TO :""runtime_role"";");
            if (!m.Success) continue;
            var kind = m.Groups[2].Value;
            var existing = m.Groups[3].Value.Split(',').Select(o => o.Trim())
                .Where(o => kind == "SCHEMA " ? schemas.Contains(o) : objects.Contains(o)).ToArray();
            if (existing.Length == 0) continue;
            await using var grant = new NpgsqlCommand($"GRANT {m.Groups[1].Value} ON {kind}{string.Join(", ", existing)} TO \"{RuntimeRole}\"", connection);
            await grant.ExecuteNonQueryAsync();
        }
    }
}

/// <summary>The operator's data source for test code outside requests (PostGIS types mapped like the API's own).</summary>
internal sealed class OperatorConnections(NpgsqlDataSource source) : IDisposable
{
    public NpgsqlDataSource Source => source;
    public void Dispose() => source.Dispose();
}

/// <summary>
/// Test-only: after each <c>/api</c> request, reads <c>current_user</c> on the request's own database connection and records
/// the role name (never a connection string, password or path). Used to prove every request ran as the runtime login.
/// </summary>
internal sealed class RequestIdentityObserver(ConcurrentQueue<string> sink) : IStartupFilter
{
    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
        app.Use(async (http, nextMiddleware) =>
        {
            await nextMiddleware(http);
            if (!http.Request.Path.StartsWithSegments("/api")) return;
            try
            {
                var connection = http.RequestServices.GetRequiredService<ShahmDbContext>().Database.GetDbConnection();
                if (connection.State != System.Data.ConnectionState.Open) await connection.OpenAsync();
                await using var command = connection.CreateCommand();
                command.CommandText = "SELECT current_user::text";
                sink.Enqueue((string?)await command.ExecuteScalarAsync() ?? ShahmApiFactory.IdentityUnavailable);
            }
            catch (Exception e) when (e is NpgsqlException or InvalidOperationException or System.Net.Sockets.SocketException or TimeoutException)
            {
                sink.Enqueue(ShahmApiFactory.IdentityUnavailable);
            }
        });
        next(app);
    };
}

/// <summary>
/// Test-only: sets the connection's peer address from <c>X-Test-Peer-Address</c> (loopback when absent) before the app's
/// pipeline (and so before forwarded-header processing) runs. TestServer has no real socket, so this
/// stands in for "the TCP peer was X". The header is removed so the app never sees it.
/// </summary>
internal sealed class TestPeerAddressStartupFilter : IStartupFilter
{
    public const string HeaderName = "X-Test-Peer-Address";

    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
        app.Use(async (context, nextMiddleware) =>
        {
            // TestServer has no socket: a request is from this machine (loopback) unless the test names another peer.
            context.Connection.RemoteIpAddress = context.Request.Headers.Remove(HeaderName, out var value)
                ? System.Net.IPAddress.Parse(value.ToString())
                : System.Net.IPAddress.Loopback;
            await nextMiddleware(context);
        });
        next(app);
    };
}

/// <summary>Captures every formatted log line and exception text so tests can prove secrets never appear.</summary>
internal sealed class CapturingLoggerProvider(ConcurrentQueue<string> sink) : ILoggerProvider
{
    public ILogger CreateLogger(string categoryName) => new CapturingLogger(categoryName, sink);
    public void Dispose() { }

    private sealed class CapturingLogger(string category, ConcurrentQueue<string> sink) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            var line = $"{logLevel} {category}: {formatter(state, exception)} {exception}";
            sink.Enqueue(line);
            if (logLevel >= LogLevel.Error && Environment.GetEnvironmentVariable("SHAHM_TEST_DUMP_ERRORS") == "1") Console.Error.WriteLine(line);
        }
    }
}
