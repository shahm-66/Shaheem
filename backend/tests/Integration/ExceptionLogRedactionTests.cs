using System.Collections.Concurrent;
using System.Net;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Npgsql;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Identity.Domain;

namespace Shahm.IntegrationTests;

/// <summary>Records every log entry with its structured properties and exception object.</summary>
internal sealed class StructuredLogCapture : ILoggerProvider
{
    public sealed record Entry(LogLevel Level, string Category, string Message, IReadOnlyList<KeyValuePair<string, string?>> Properties, string? Exception);

    public ConcurrentQueue<Entry> Entries { get; } = new();

    public ILogger CreateLogger(string categoryName) => new Logger(categoryName, Entries);
    public void Dispose() { }

    private sealed class Logger(string category, ConcurrentQueue<Entry> sink) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            var properties = state is IEnumerable<KeyValuePair<string, object?>> pairs
                ? pairs.Select(p => new KeyValuePair<string, string?>(p.Key, p.Value?.ToString())).ToList()
                : [];
            sink.Enqueue(new Entry(logLevel, category, formatter(state, exception), properties, exception?.ToString()));
        }
    }
}

/// <summary>
/// Stabilization correction 2026-12-15, F6: an unexpected failure on a route that carries an order, Captain or Merchant id
/// is logged with the route template and the trace id only. Database errors whose message holds those ids (raised by a
/// test trigger) never put them in a log entry's text, properties or exception; the public answer stays unchanged.
/// </summary>
public sealed class ExceptionLogRedactionTests : IAsyncLifetime
{
    private readonly StructuredLogCapture _capture = new();
    private readonly ShahmApiFactory _factory;

    public ExceptionLogRedactionTests() => _factory = new ShahmApiFactory { TestServices = s => s.AddSingleton<ILoggerProvider>(_capture) };

    public ValueTask InitializeAsync() => _factory.InitializeAsync();
    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    private async Task ExecAsync(string sql)
    {
        await using var c = new NpgsqlConnection(_factory.ConnectionString);
        await c.OpenAsync();
        await using var cmd = new NpgsqlCommand(sql, c);
        await cmd.ExecuteNonQueryAsync();
    }

    [Fact]
    public async Task Failures_on_order_Captain_and_Merchant_routes_log_no_resource_id()
    {
        var admin = await _factory.AdminAsync();
        var gov = await _factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await _factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var destination = await _factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        var (merchantId, _, merchantUser) = await _factory.CreateMerchantAsync(admin.AccessToken, pickup);
        await _factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", admin.AccessToken, new { action = "enable", areaIds = new[] { destination } });
        Assert.Equal(HttpStatusCode.OK, (await _factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{destination}", admin.AccessToken, new { deliveryFeeFils = 2500, isActive = true })).Status);
        using var client = _factory.Client();
        var merchant = await client.LoginAsync(merchantUser, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        var quote = await _factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", merchant.AccessToken, new { destinationAreaId = destination }, key: "");
        var order = await _factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", merchant.AccessToken, new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = destination });
        var orderId = order.Body.GetProperty("orderId").GetGuid();
        var orderNumber = order.Body.GetProperty("orderNumber").GetString()!;
        var captainUser = ApiClient.NewUsername("cap");
        var captain = await _factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken, new { username = captainUser, password = ApiClient.StrongPassword, fullName = "كابتن سجل", phoneNumber = "0791234567" });
        var captainId = captain.Body.GetProperty("userId").GetGuid();
        var captainSession = await client.LoginAsync(captainUser, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        Assert.Equal(HttpStatusCode.OK, (await _factory.CallAsync(HttpMethod.Put, "/api/v1/captain/availability", captainSession.AccessToken, new { isAvailable = true })).Status);
        Assert.Equal(HttpStatusCode.OK, (await _factory.CallAsync(HttpMethod.Put, "/api/v1/captain/location", captainSession.AccessToken,
            new { latitude = CatalogueFixtures.Latitude + 0.01, longitude = CatalogueFixtures.Longitude, accuracyMeters = 20, capturedAt = _factory.Clock.GetUtcNow() }, key: "")).Status);
        var otherArea = await _factory.CreateAreaAsync(admin.AccessToken, gov, "أخرى " + Guid.NewGuid().ToString("N")[..6]);

        // Synthetic database failures whose messages carry the ids (as real constraint or trigger errors can).
        await ExecAsync("""
            CREATE FUNCTION public.f6_fail() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
              IF TG_TABLE_NAME = 'order_offers' THEN
                RAISE EXCEPTION 'synthetic failure for order % (%)', NEW.order_id, (SELECT order_number FROM orders.orders WHERE id = NEW.order_id);
              ELSIF TG_TABLE_NAME = 'wallet_recharges' THEN
                RAISE EXCEPTION 'synthetic failure for captain %', (SELECT captain_user_id FROM finance.wallets WHERE id = NEW.wallet_id);
              ELSE
                RAISE EXCEPTION 'synthetic failure for merchant % area %', NEW.merchant_id, NEW.area_id;
              END IF;
            END $$;
            CREATE TRIGGER f6_fail BEFORE INSERT ON dispatch.order_offers FOR EACH ROW EXECUTE FUNCTION public.f6_fail();
            CREATE TRIGGER f6_fail BEFORE INSERT ON finance.wallet_recharges FOR EACH ROW EXECUTE FUNCTION public.f6_fail();
            CREATE TRIGGER f6_fail BEFORE INSERT ON pricing.merchant_area_prices FOR EACH ROW EXECUTE FUNCTION public.f6_fail();
            """);
        _capture.Entries.Clear();

        var failures = new[]
        {
            await _factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/orders/{orderNumber}/private-offer?orderId={orderId}", admin.AccessToken, new { captainUserId = captainId }),
            await _factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captains/{captainId}/recharges", admin.AccessToken, new { amountFils = 1000 }),
            await _factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{otherArea}", admin.AccessToken, new { deliveryFeeFils = 3000, isActive = true }),
        };

        var secrets = new[] { orderId.ToString(), orderNumber, captainId.ToString(), merchantId.ToString(), otherArea.ToString(), admin.AccessToken, ApiClient.StrongPassword };
        foreach (var failure in failures)
        {
            Assert.True(failure.Status == HttpStatusCode.InternalServerError, failure.Raw);
            Assert.Equal("internal_error", failure.Code);
            foreach (var secret in secrets) Assert.DoesNotContain(secret, failure.Raw, StringComparison.Ordinal);
        }

        // Every warning or error: no id, token or path in its text, properties or exception.
        var logged = _capture.Entries.Where(e => e.Level >= LogLevel.Warning).ToList();
        Assert.NotEmpty(logged);
        foreach (var entry in logged)
        {
            var everything = string.Join('\n', [entry.Message, entry.Exception ?? "", .. entry.Properties.Select(p => $"{p.Key}={p.Value}")]);
            foreach (var secret in secrets) Assert.DoesNotContain(secret, everything, StringComparison.Ordinal);
            Assert.DoesNotContain("synthetic failure for", everything, StringComparison.Ordinal);
            Assert.DoesNotContain("orderId=", everything, StringComparison.Ordinal);
        }

        // Each failure: one error line with the route template and the request's trace id, which also is in the body.
        var handler = logged.Where(e => e.Category == "Shahm.Platform.Problems.ShahmExceptionHandler").ToList();
        Assert.Equal(3, handler.Count);
        Assert.Equal(
            ["/api/v1/admin/captains/{captainId}/recharges", "/api/v1/admin/merchants/{merchantId}/pricing/{areaId}", "/api/v1/admin/orders/{orderRef}/private-offer"],
            handler.Select(e => e.Properties.Single(p => p.Key == "Route").Value!).Order());
        foreach (var (entry, failure) in handler.Zip(failures))
        {
            var trace = entry.Properties.Single(p => p.Key == "TraceId").Value!;
            Assert.Matches("^[0-9a-f]{32}$", trace);
            Assert.Contains(trace, failure.Body.GetProperty("traceId").GetString()!, StringComparison.Ordinal);
            Assert.Contains("PostgresException [sqlstate P0001]", entry.Properties.Single(p => p.Key == "ExceptionDetail").Value!, StringComparison.Ordinal);
        }
    }

    [Fact]
    public void Request_and_SQL_command_logs_stay_off_by_default()
    {
        // ASP.NET Core's request lines carry the raw path at Information; the shipped configuration logs that category only
        // from Warning. EF command text is parameterised and logged only from Warning too.
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "shahm", "appsettings.json"))) dir = dir.Parent;
        using var json = JsonDocument.Parse(File.ReadAllText(Path.Combine(dir!.FullName, "shahm", "appsettings.json")));
        var levels = json.RootElement.GetProperty("Logging").GetProperty("LogLevel");
        Assert.Equal("Warning", levels.GetProperty("Microsoft.AspNetCore").GetString());
        Assert.Equal("Warning", levels.GetProperty("Microsoft.EntityFrameworkCore.Database.Command").GetString());
    }
}
