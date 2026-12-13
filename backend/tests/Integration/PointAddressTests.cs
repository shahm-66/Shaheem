using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Locations;
using Shahm.Modules.Locations.Contracts;

namespace Shahm.IntegrationTests;

/// <summary>
/// Stands in for Google behind the real provider adapter, so each test sees the exact outgoing request and
/// scripts the answer. Nothing here reaches the network.
/// </summary>
internal sealed class FakeGoogle : HttpMessageHandler
{
    public const string Key = "synthetic-key-for-tests-only";

    public ConcurrentQueue<HttpRequestMessage> Requests { get; } = new();
    public Func<CancellationToken, Task<HttpResponseMessage>> Answer { get; set; } = _ => Json("{}");

    public static Task<HttpResponseMessage> Json(string body, HttpStatusCode status = HttpStatusCode.OK) =>
        Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") });

    /// <summary>A refusal shaped like Google's, whose message must never leave the server.</summary>
    public static Task<HttpResponseMessage> Refusal(HttpStatusCode status, string word) =>
        Json($$$"""{"error":{"code":{{{(int)status}}},"message":"provider detail {{{Key}}}","status":"{{{word}}}"}}""", status);

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        Requests.Enqueue(request);
        return Answer(ct);
    }

    /// <summary>A host whose provider client uses this handler.</summary>
    public ShahmApiFactory Host(params (string Key, string? Value)[] settings)
    {
        var overrides = new Dictionary<string, string?> { ["Maps:GeocodingApiKey"] = Key };
        foreach (var (key, value) in settings) overrides[key] = value;
        return new()
        {
            Overrides = overrides,
            TestServices = s => s.AddHttpClient(nameof(IPointAddressProvider)).ConfigurePrimaryHttpMessageHandler(() => this),
        };
    }
}

/// <summary>
/// Address lookup for a chosen map point (D-A124): the minimal provider request, the mapping of each answer,
/// and the guards that must stop a call before it reaches the provider.
/// </summary>
public sealed class PointAddressTests : IAsyncLifetime
{
    private const string Path = "/api/v1/admin/point-address-lookups";
    private readonly FakeGoogle _google = new();
    private ShahmApiFactory _factory = null!;
    private SignedIn _admin = null!;

    public async ValueTask InitializeAsync()
    {
        _factory = _google.Host(("Maps:AddressLookupPermitsPerActor", "1000"));
        await _factory.InitializeAsync();
        _admin = await _factory.AdminAsync();
    }

    public async ValueTask DisposeAsync() => await _factory.DisposeAsync();

    private static object Body(double lat = 31.954712345, double lng = 35.934398765) => new { latitude = lat, longitude = lng };
    private Task<ApiResult> LookupAsync(object? body = null, string? token = null, ShahmApiFactory? on = null) =>
        (on ?? _factory).CallAsync(HttpMethod.Post, Path, token ?? _admin.AccessToken, body ?? Body(), key: "");

    [Fact]
    public async Task One_lookup_sends_one_minimal_request_and_returns_only_the_first_address()
    {
        _google.Answer = _ => FakeGoogle.Json("""{"results":[{"formattedAddress":"  "},{"formattedAddress":"XW3M+VPW، عمّان، الأردن"},{"formattedAddress":"XW3M+VP عمّان، الأردن"},{"formattedAddress":" شارع القلعة، عمّان "},{"formattedAddress":"عمّان"}]}""");
        var result = await LookupAsync();

        Assert.Equal(HttpStatusCode.OK, result.Status);
        Assert.Equal("""{"formattedAddress":"شارع القلعة، عمّان"}""", System.Text.RegularExpressions.Regex.Unescape(result.Raw));
        Assert.True(result.Headers.CacheControl!.NoStore);

        var sent = Assert.Single(_google.Requests);
        Assert.Equal(HttpMethod.Get, sent.Method);
        // The exact point, the fixed provider address, Arabic, and the formatted address alone.
        Assert.Equal("https://geocode.googleapis.com/v4/geocode/location/31.954712345,35.934398765?languageCode=ar&regionCode=JO", sent.RequestUri!.AbsoluteUri);
        Assert.Equal("results.formattedAddress", sent.Headers.GetValues("X-Goog-FieldMask").Single());
        Assert.Equal(FakeGoogle.Key, sent.Headers.GetValues("X-Goog-Api-Key").Single());
        Assert.Null(sent.Headers.Authorization);

        // Neither the key nor the point is in any log line.
        Assert.DoesNotContain(_factory.Logs, l => l.Contains(FakeGoogle.Key) || l.Contains("31.9547") || l.Contains("35.9343"));
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"results":[]}""")]
    [InlineData("""{"results":[{"formattedAddress":""},{}]}""")]
    public async Task An_answer_without_an_address_is_a_success_with_null(string body)
    {
        _google.Answer = _ => FakeGoogle.Json(body);
        var result = await LookupAsync();
        Assert.Equal(HttpStatusCode.OK, result.Status);
        Assert.Equal("""{"formattedAddress":null}""", result.Raw);
    }

    [Fact]
    public async Task A_plus_code_is_used_when_nothing_better_exists()
    {
        _google.Answer = _ => FakeGoogle.Json("""{"results":[{"formattedAddress":"WWQM+5J عمّان"}]}""");
        Assert.Equal("WWQM+5J عمّان", (await LookupAsync()).Body.GetProperty("formattedAddress").GetString());
    }

    [Theory]
    [InlineData("""{}""", "coordinates_required")]
    [InlineData("""{"latitude":31.9}""", "coordinates_required")]
    [InlineData("""{"latitude":90.01,"longitude":35}""", "coordinates_out_of_range")]
    [InlineData("""{"latitude":31,"longitude":-180.01}""", "coordinates_out_of_range")]
    [InlineData("""{"latitude":0,"longitude":0}""", "coordinates_null_island")]
    [InlineData("""{"latitude":"NaN","longitude":35}""", null)]
    [InlineData("""{"latitude":1e999,"longitude":35}""", null)]
    [InlineData("null", null)]
    [InlineData("not json", null)]
    public async Task An_invalid_point_never_reaches_the_provider(string raw, string? code)
    {
        using var client = _factory.Client();
        using var request = ApiClient.Authorized(HttpMethod.Post, Path, _admin.AccessToken);
        request.Content = new StringContent(raw, Encoding.UTF8, "application/json");
        using var response = await client.SendAsync(request);
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.BadRequest, body);
        if (code is not null) Assert.Equal(code, (await response.ProblemAsync()).GetProperty("errors").GetProperty("coordinates")[0].GetString());
        Assert.Empty(_google.Requests);
    }

    [Fact]
    public async Task Missing_expired_ended_and_wrong_role_sessions_never_reach_the_provider()
    {
        using var client = _factory.Client();
        using (var anonymous = await client.PostAsync(Path, new StringContent("""{"latitude":31.9,"longitude":35.9}""", Encoding.UTF8, "application/json")))
            await anonymous.AssertProblemAsync(HttpStatusCode.Unauthorized, "authentication_required");

        foreach (var (role, type) in new[] { (ShahmRoles.Merchant, ClientTypes.MerchantWeb), (ShahmRoles.Captain, ClientTypes.CaptainMobile) })
        {
            var username = ApiClient.NewUsername("geo");
            await _factory.SeedAccountAsync(role, username);
            var session = await client.LoginAsync(username, ApiClient.StrongPassword, type);
            var refused = await LookupAsync(token: session.AccessToken);
            Assert.Equal((HttpStatusCode.Forbidden, "forbidden"), (refused.Status, refused.Code));
        }

        var ended = await _factory.AdminAsync();
        using (await client.SendAsync(ApiClient.BrowserLogout(ended.AccessToken, ended.RefreshCookie))) { }
        Assert.Equal(HttpStatusCode.Unauthorized, (await LookupAsync(token: ended.AccessToken)).Status);

        var expired = await _factory.AdminAsync();
        _factory.Clock.Advance(TimeSpan.FromMinutes(20));
        Assert.Equal(HttpStatusCode.Unauthorized, (await LookupAsync(token: expired.AccessToken)).Status);
        Assert.Empty(_google.Requests);
    }

    [Fact]
    public async Task Each_Admin_has_a_separate_limit_that_stops_calls_before_the_provider()
    {
        await using var limited = _google.Host(("Maps:AddressLookupPermitsPerActor", "2"), ("Maps:AddressLookupWindowSeconds", "3600"));
        await limited.InitializeAsync();
        var (first, second) = (await limited.AdminAsync(), await limited.AdminAsync());

        // An invalid point does not use up the limit.
        Assert.Equal(HttpStatusCode.BadRequest, (await LookupAsync(Body(0, 0), first.AccessToken, limited)).Status);
        for (var i = 0; i < 2; i++) Assert.Equal(HttpStatusCode.OK, (await LookupAsync(token: first.AccessToken, on: limited)).Status);
        var refused = await LookupAsync(token: first.AccessToken, on: limited);
        Assert.Equal((HttpStatusCode.TooManyRequests, "rate_limited"), (refused.Status, refused.Code));
        Assert.InRange(refused.Headers.RetryAfter!.Delta!.Value.TotalSeconds, 1, 3600);
        Assert.True(refused.Headers.CacheControl!.NoStore);
        Assert.Equal(2, _google.Requests.Count);

        Assert.Equal(HttpStatusCode.OK, (await LookupAsync(token: second.AccessToken, on: limited)).Status);
        Assert.Equal(3, _google.Requests.Count);
    }

    [Theory]
    [InlineData(HttpStatusCode.Forbidden, "PERMISSION_DENIED", HttpStatusCode.ServiceUnavailable, "address_lookup_unavailable")]
    [InlineData(HttpStatusCode.Unauthorized, "UNAUTHENTICATED", HttpStatusCode.ServiceUnavailable, "address_lookup_unavailable")]
    [InlineData(HttpStatusCode.BadRequest, "INVALID_ARGUMENT", HttpStatusCode.ServiceUnavailable, "address_lookup_unavailable")]
    [InlineData(HttpStatusCode.Redirect, "MOVED", HttpStatusCode.ServiceUnavailable, "address_lookup_unavailable")]
    [InlineData(HttpStatusCode.TooManyRequests, "RESOURCE_EXHAUSTED", HttpStatusCode.ServiceUnavailable, "address_lookup_quota_exhausted")]
    [InlineData(HttpStatusCode.InternalServerError, "INTERNAL", HttpStatusCode.BadGateway, "address_lookup_failed")]
    [InlineData(HttpStatusCode.ServiceUnavailable, "UNAVAILABLE", HttpStatusCode.BadGateway, "address_lookup_failed")]
    public async Task A_provider_refusal_has_its_own_code_and_leaks_nothing(HttpStatusCode provider, string word, HttpStatusCode status, string code)
    {
        _google.Answer = _ => FakeGoogle.Refusal(provider, word);
        var result = await LookupAsync();
        Assert.Equal((status, code), (result.Status, result.Code));
        Assert.Single(_google.Requests); // Never retried by the server.
        Assert.DoesNotContain("provider detail", result.Raw);
        Assert.DoesNotContain(word, result.Raw);
        Assert.Contains(_factory.Logs, l => l.Contains($"HTTP {(int)provider} {word}"));
        Assert.DoesNotContain(_factory.Logs, l => l.Contains("provider detail") || l.Contains(FakeGoogle.Key));
    }

    [Fact]
    public async Task An_exhausted_quota_passes_on_the_providers_waiting_time()
    {
        _google.Answer = async _ =>
        {
            var response = await FakeGoogle.Refusal(HttpStatusCode.TooManyRequests, "RESOURCE_EXHAUSTED");
            response.Headers.RetryAfter = new RetryConditionHeaderValue(TimeSpan.FromSeconds(90));
            return response;
        };
        Assert.Equal(TimeSpan.FromSeconds(90), (await LookupAsync()).Headers.RetryAfter!.Delta);
    }

    [Fact]
    public async Task Network_failures_and_unreadable_answers_are_temporary_failures()
    {
        foreach (var answer in new Func<CancellationToken, Task<HttpResponseMessage>>[]
                 {
                     _ => throw new HttpRequestException("no route"), _ => FakeGoogle.Json("<html>"), _ => FakeGoogle.Json("[]"),
                     _ => FakeGoogle.Json("""{"results":{}}"""), _ => FakeGoogle.Json(new string(' ', 300 * 1024)),
                 })
        {
            _google.Answer = answer;
            var result = await LookupAsync();
            Assert.Equal((HttpStatusCode.BadGateway, "address_lookup_failed"), (result.Status, result.Code));
        }
    }

    [Fact]
    public async Task A_slow_provider_is_cut_off()
    {
        await using var quick = _google.Host(("Maps:AddressLookupTimeoutSeconds", "1"));
        await quick.InitializeAsync();
        var admin = await quick.AdminAsync();
        _google.Answer = async ct => { await Task.Delay(Timeout.Infinite, ct); throw new InvalidOperationException(); };
        var result = await LookupAsync(token: admin.AccessToken, on: quick);
        Assert.Equal((HttpStatusCode.BadGateway, "address_lookup_failed"), (result.Status, result.Code));
    }

    [Fact]
    public async Task A_caller_that_leaves_cancels_the_provider_call()
    {
        var started = new TaskCompletionSource();
        var cancelled = new TaskCompletionSource();
        _google.Answer = async ct =>
        {
            started.SetResult();
            try { await Task.Delay(Timeout.Infinite, ct); }
            catch (OperationCanceledException) { cancelled.SetResult(); throw; }
            throw new InvalidOperationException();
        };
        using var client = _factory.Client();
        using var leave = new CancellationTokenSource();
        var call = client.SendAsync(ApiClient.Authorized(HttpMethod.Post, Path, _admin.AccessToken, Body()), leave.Token);
        await started.Task.WaitAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
        await leave.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => call);
        // Sooner than the provider's own five-second limit, so the caller's signal did it.
        await cancelled.Task.WaitAsync(TimeSpan.FromSeconds(3), TestContext.Current.CancellationToken);
    }

    [Fact]
    public async Task Without_a_key_nothing_is_sent_and_the_route_says_so()
    {
        await using var bare = _google.Host(("Maps:GeocodingApiKey", ""));
        await bare.InitializeAsync();
        var admin = await bare.AdminAsync();
        var result = await LookupAsync(token: admin.AccessToken, on: bare);
        Assert.Equal((HttpStatusCode.ServiceUnavailable, "address_lookup_unavailable"), (result.Status, result.Code));
        Assert.Empty(_google.Requests);
    }

    [Fact]
    public void Unusable_settings_are_refused_without_printing_the_key()
    {
        var result = new MapsOptionsValidator().Validate(null, new MapsOptions { GeocodingApiKey = "secret value", AddressLookupTimeoutSeconds = 0, AddressLookupPermitsPerActor = 0 });
        Assert.Equal(3, result.Failures!.Count());
        Assert.DoesNotContain("secret", result.FailureMessage);
        Assert.Equal(ValidateOptionsResult.Success, new MapsOptionsValidator().Validate(null, new MapsOptions()));
        Assert.Equal("a-key", new MapsOptions { GeocodingApiKey = " a-key\n" }.GeocodingApiKey); // pasted with a space or line end
    }
}
