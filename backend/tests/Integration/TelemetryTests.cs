using System.Collections.Concurrent;
using System.Diagnostics.Metrics;
using System.Net;
using System.Text.RegularExpressions;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Identity.Domain;
using Shahm.Platform.Observability;

namespace Shahm.IntegrationTests;

/// <summary>Runs alone: the meter listener is process-wide, so counts are exact only without other tests running.</summary>
[CollectionDefinition(nameof(TelemetryCollection), DisableParallelization = true)]
public sealed class TelemetryCollection;

/// <summary>
/// Stabilization 2026-12-15, Phase 5: SHAHM's own metrics count the offer lifecycle at commit, location reports by
/// result, audited refusals and address lookups; every tag is a fixed word (no id, coordinate, token or URL); ASP.NET Core
/// and Npgsql publish request and database metrics; and with no listener attached the API works unchanged (every other
/// test in the suite runs that way).
/// </summary>
[Collection(nameof(TelemetryCollection))]
public sealed class TelemetryTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private sealed record Measurement(string Meter, string Instrument, double Value, IReadOnlyDictionary<string, string?> Tags);

    /// <summary>Collects every measurement of the SHAHM, ASP.NET Core and Npgsql meters while it is alive.</summary>
    private sealed class Recorder : IDisposable
    {
        private readonly MeterListener _listener = new();
        public ConcurrentQueue<Measurement> All { get; } = new();

        public Recorder()
        {
            _listener.InstrumentPublished = (instrument, l) =>
            {
                if (instrument.Meter.Name is ShahmTelemetry.MeterName or "Microsoft.AspNetCore.Hosting" || instrument.Meter.Name.StartsWith("Npgsql", StringComparison.Ordinal))
                    l.EnableMeasurementEvents(instrument);
            };
            _listener.SetMeasurementEventCallback<long>((i, v, tags, _) => Add(i, v, tags));
            _listener.SetMeasurementEventCallback<int>((i, v, tags, _) => Add(i, v, tags));
            _listener.SetMeasurementEventCallback<double>((i, v, tags, _) => Add(i, v, tags));
            _listener.Start();
        }

        private void Add(Instrument i, double value, ReadOnlySpan<KeyValuePair<string, object?>> tags)
        {
            var map = new Dictionary<string, string?>();
            foreach (var t in tags) map[t.Key] = t.Value?.ToString();
            All.Enqueue(new Measurement(i.Meter.Name, i.Name, value, map));
        }

        public void Observe() => _listener.RecordObservableInstruments();

        public long Count(string instrument, string tag, string value) =>
            (long)All.Where(m => m.Instrument == instrument && m.Tags.GetValueOrDefault(tag) == value).Sum(m => m.Value);

        public void Dispose() => _listener.Dispose();
    }

    private static readonly Dictionary<string, string[]> AllowedTags = new()
    {
        ["shahm.order.events"] = ["shahm.event"],
        ["shahm.audit.refusals"] = ["shahm.audit_event", "shahm.outcome"],
        ["shahm.location.reports"] = ["shahm.result"],
        ["shahm.location.report.duration"] = ["shahm.result"],
        ["shahm.address.lookups"] = ["shahm.outcome"],
    };

    /// <summary>A lower-case word with underscores and dots: no digits-and-dashes id, coordinate, path or token fits.</summary>
    private static readonly Regex FixedWord = new("^[a-z][a-z_.]{1,63}$");

    [Fact]
    public async Task The_offer_lifecycle_location_reports_refusals_and_lookups_are_counted_with_fixed_words_only()
    {
        using var recorder = new Recorder();
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var destination = await factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        var (merchantId, _, merchantUsername) = await factory.CreateMerchantAsync(admin.AccessToken, pickup);
        await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", admin.AccessToken, new { action = "enable", areaIds = new[] { destination } });
        await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{destination}", admin.AccessToken, new { deliveryFeeFils = 2500, isActive = true });
        using var client = factory.Client();
        var merchant = await client.LoginAsync(merchantUsername, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        var quote = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", merchant.AccessToken, new { destinationAreaId = destination }, key: "");
        var order = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", merchant.AccessToken,
            new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = destination });
        var number = order.Body.GetProperty("orderNumber").GetString()!;

        var username = ApiClient.NewUsername("cap");
        var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username, password = ApiClient.StrongPassword, fullName = "كابتن قياس", phoneNumber = "0791234567" });
        var captainId = created.Body.GetProperty("userId").GetGuid();
        var captain = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/availability", captain.AccessToken, new { isAvailable = true });
        var at = factory.Clock.GetUtcNow();
        object Report(DateTimeOffset capturedAt) => new { latitude = CatalogueFixtures.Latitude + 0.01, longitude = CatalogueFixtures.Longitude, accuracyMeters = 20, capturedAt };
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/location", captain.AccessToken, Report(at), key: "")).Status);
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/location", captain.AccessToken, Report(at), key: "")).Status);
        Assert.Equal(HttpStatusCode.BadRequest, (await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/location", captain.AccessToken,
            new { latitude = 0, longitude = 0, accuracyMeters = 20, capturedAt = at }, key: "")).Status);

        var offered = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/orders/{number}/private-offer", admin.AccessToken, new { captainUserId = captainId });
        var offerId = offered.Body.GetProperty("openOffer").GetProperty("offerId").GetGuid();
        var key = Guid.NewGuid().ToString();
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/offers/{offerId}/accept", captain.AccessToken, key: key)).Status);
        // A replay and a refused second acceptance commit nothing, so they count nothing.
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/offers/{offerId}/accept", captain.AccessToken, key: key)).Status);
        Assert.Equal(HttpStatusCode.Conflict, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/offers/{offerId}/accept", captain.AccessToken)).Status);

        using (var bad = await client.SendAsync(ApiClient.LoginRequest(username, "Wrong_password1", ClientTypes.CaptainMobile)))
            Assert.Equal(HttpStatusCode.Unauthorized, bad.StatusCode);
        // No Google key in tests: the lookup is refused locally, never sent anywhere.
        var lookup = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/point-address-lookups", admin.AccessToken,
            new { latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude }, key: "");
        Assert.Equal("address_lookup_unavailable", lookup.Code);
        recorder.Observe();

        Assert.Equal(1, recorder.Count("shahm.order.events", "shahm.event", "offered_privately"));
        Assert.Equal(1, recorder.Count("shahm.order.events", "shahm.event", "offer_accepted"));
        Assert.Equal(1, recorder.Count("shahm.location.reports", "shahm.result", "stored"));
        Assert.Equal(1, recorder.Count("shahm.location.reports", "shahm.result", "ignored"));
        Assert.Equal(1, recorder.Count("shahm.location.reports", "shahm.result", "invalid"));
        Assert.Contains(recorder.All, m => m.Instrument == "shahm.location.report.duration" && m.Value >= 0);
        Assert.True(recorder.Count("shahm.audit.refusals", "shahm.outcome", "denied") >= 1);
        Assert.Equal(1, recorder.Count("shahm.address.lookups", "shahm.outcome", "unavailable"));

        // Every SHAHM measurement carries only its own tag names, each a fixed word.
        foreach (var m in recorder.All.Where(m => m.Meter == ShahmTelemetry.MeterName))
        {
            Assert.Equal(AllowedTags[m.Instrument].Order(), m.Tags.Keys.Order());
            Assert.All(m.Tags.Values, v => Assert.Matches(FixedWord, v ?? ""));
        }

        // ASP.NET Core labels requests by route template, never by the raw path with its ids.
        var routes = recorder.All.Where(m => m.Instrument == "http.server.request.duration").Select(m => m.Tags.GetValueOrDefault("http.route")).ToHashSet();
        Assert.Contains("/api/v1/captain/offers/{offerId}/accept", routes);
        Assert.DoesNotContain(routes, r => r is not null && r.Contains(offerId.ToString(), StringComparison.Ordinal));
        // Npgsql publishes database metrics (command time, pool use) on its own meter.
        Assert.Contains(recorder.All, m => m.Meter.StartsWith("Npgsql", StringComparison.Ordinal));

        // Nothing secret reached the logs during the whole flow.
        foreach (var secret in new[] { ApiClient.StrongPassword, "Wrong_password1", admin.AccessToken, captain.AccessToken, captain.RefreshToken! })
            Assert.DoesNotContain(factory.Logs, l => l.Contains(secret, StringComparison.Ordinal));
    }
}
