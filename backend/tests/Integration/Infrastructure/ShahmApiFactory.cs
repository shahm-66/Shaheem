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

    public async ValueTask InitializeAsync()
    {
        if (!CreateDatabase) return;
        await using (var admin = new NpgsqlConnection(ServerConnection))
        {
            await admin.OpenAsync();
            await using var cmd = new NpgsqlCommand($"CREATE DATABASE \"{DatabaseName}\"", admin);
            await cmd.ExecuteNonQueryAsync();
        }
        using var scope = Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<ShahmDbContext>().Database.MigrateAsync();
    }

    public new async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        if (!CreateDatabase) return;
        NpgsqlConnection.ClearAllPools();
        await using var admin = new NpgsqlConnection(ServerConnection);
        await admin.OpenAsync();
        await using var cmd = new NpgsqlCommand($"DROP DATABASE IF EXISTS \"{DatabaseName}\" WITH (FORCE)", admin);
        await cmd.ExecuteNonQueryAsync();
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
                ["ConnectionStrings:Shahm"] = ConnectionString,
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
                ["Auth:Browser:AllowedOrigins:0"] = AdminOrigin,
                // No test may reach Google, even when the machine running it has a key configured.
                ["Maps:GeocodingApiKey"] = "",
            };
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
            TestServices?.Invoke(services);
        });
    }
}

/// <summary>
/// Test-only: sets the connection's peer address from <c>X-Test-Peer-Address</c> before the app's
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
            if (context.Request.Headers.Remove(HeaderName, out var value))
                context.Connection.RemoteIpAddress = System.Net.IPAddress.Parse(value.ToString());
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
