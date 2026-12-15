using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.IntegrationTests.Infrastructure;

/// <summary>A completed call: status, parsed JSON body (Undefined when empty), headers and raw text.</summary>
public sealed record ApiResult(HttpStatusCode Status, JsonElement Body, System.Net.Http.Headers.HttpResponseHeaders Headers, string Raw)
{
    /// <summary>The <c>code</c> of a problem body, or null.</summary>
    public string? Code => Body.ValueKind == JsonValueKind.Object && Body.TryGetProperty("code", out var c) ? c.GetString() : null;
}

/// <summary>Credentials returned by a successful sign-in.</summary>
public sealed record SignedIn(string AccessToken, string? RefreshToken, string? RefreshCookie, Guid UserId, JsonElement Body);

/// <summary>Request helpers and direct database seeding for the integration tests.</summary>
public static class ApiClient
{
    /// <summary>Synthetic password that meets the D-P53 policy.</summary>
    public const string StrongPassword = "SilverLantern7319_";

    /// <summary>
    /// Asserts that a raw response, audit row or log holds no trace of the password, even without its closing
    /// underscore. New passwords are plain ASCII, so no encoding can change how they are written.
    /// </summary>
    public static void AssertNoPassword(string? text, string password = StrongPassword)
    {
        var body = password.TrimEnd('_');
        Assert.True(body.Length >= 6 && password.All(char.IsAscii), "Use a synthetic password that meets D-P53.");
        Assert.DoesNotContain(body, text ?? "", StringComparison.OrdinalIgnoreCase);
    }

    public static HttpClient Client(this ShahmApiFactory factory)
    {
        var client = factory.CreateClient(new() { AllowAutoRedirect = false, HandleCookies = false, BaseAddress = new Uri("https://localhost") });
        if (factory.TeamToken is not null) client.DefaultRequestHeaders.Add(TeamAccessHeader, factory.TeamToken);
        return client;
    }

    /// <summary>Header name of the team access gate (Staging).</summary>
    public const string TeamAccessHeader = "X-Shahm-Team-Access";

    /// <summary>A random team token and its configured SHA-256 hex digest.</summary>
    public static (string Token, string Digest) NewTeamToken()
    {
        var token = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        return (token, Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(token))));
    }

    public static string NewUsername(string prefix = "u") => prefix + Guid.NewGuid().ToString("N")[..10];

    /// <summary>Creates an identity directly through the real provisioning contract (fixture path).</summary>
    public static async Task<Guid> SeedAccountAsync(this ShahmApiFactory factory, string role, string username, string password = StrongPassword, bool active = true)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var provisioning = scope.ServiceProvider.GetRequiredService<IAccountProvisioning>();
        await using var tx = await db.Database.BeginTransactionAsync();
        var (identity, failure) = await provisioning.CreateAsync(username, password, role, "Test " + role, null, CancellationToken.None);
        if (failure is not null) throw new InvalidOperationException("Seed failed: " + failure.Kind.Code);
        await db.SaveChangesAsync();
        if (!active) await db.Users.Where(u => u.Id == identity!.UserId).ExecuteUpdateAsync(u => u.SetProperty(x => x.IsActive, false));
        await tx.CommitAsync();
        return identity!.UserId;
    }

    public static HttpRequestMessage LoginRequest(string username, string password, string clientType, string? origin = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/login")
        {
            Content = JsonContent.Create(new { username, password, clientType }),
        };
        if (origin is not null) request.Headers.Add("Origin", origin);
        return request;
    }

    /// <summary>Signs in; browser client types send <paramref name="browserOrigin"/> (default: the local test origin).</summary>
    public static async Task<SignedIn> LoginAsync(this HttpClient client, string username, string password, string clientType, string? browserOrigin = null)
    {
        var origin = clientType == ClientTypes.CaptainMobile ? null : browserOrigin ?? ShahmApiFactory.AdminOrigin;
        using var response = await client.SendAsync(LoginRequest(username, password, clientType, origin));
        var text = await response.Content.ReadAsStringAsync();
        if (response.StatusCode != HttpStatusCode.OK) throw new InvalidOperationException($"Login failed: {(int)response.StatusCode} {text}");
        var body = JsonDocument.Parse(text).RootElement;
        return new SignedIn(
            body.GetProperty("accessToken").GetString()!,
            body.TryGetProperty("refreshToken", out var r) ? r.GetString() : null,
            RefreshCookieValue(response),
            body.GetProperty("user").GetProperty("userId").GetGuid(),
            body);
    }

    public static string? RefreshCookieValue(HttpResponseMessage response)
    {
        if (!response.Headers.TryGetValues("Set-Cookie", out var cookies)) return null;
        var cookie = cookies.FirstOrDefault(c => c.StartsWith("__Host-shahm_refresh=", StringComparison.Ordinal));
        return cookie?.Split(';')[0]["__Host-shahm_refresh=".Length..];
    }

    public static HttpRequestMessage Authorized(HttpMethod method, string path, string accessToken, object? body = null, string? idempotencyKey = null)
    {
        var request = new HttpRequestMessage(method, path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        if (body is not null) request.Content = JsonContent.Create(body);
        if (idempotencyKey is not null) request.Headers.Add("Idempotency-Key", idempotencyKey);
        return request;
    }

    public static HttpRequestMessage NativeRefresh(string refreshToken) =>
        new(HttpMethod.Post, "/api/v1/auth/refresh") { Content = JsonContent.Create(new { refreshToken }) };

    public static HttpRequestMessage BrowserRefresh(string cookie, bool csrf = true, string? origin = ShahmApiFactory.AdminOrigin)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/refresh");
        request.Headers.Add("Cookie", "__Host-shahm_refresh=" + cookie);
        if (origin is not null) request.Headers.Add("Origin", origin);
        if (csrf) request.Headers.Add("X-Shahm-Csrf", "1");
        return request;
    }

    /// <summary>Browser logout: bearer token, refresh cookie, and (by default) an allowed Origin plus the CSRF header.</summary>
    public static HttpRequestMessage BrowserLogout(string accessToken, string? cookie, bool csrf = true, string? origin = ShahmApiFactory.AdminOrigin)
    {
        var request = Authorized(HttpMethod.Post, "/api/v1/auth/logout", accessToken);
        if (cookie is not null) request.Headers.Add("Cookie", "__Host-shahm_refresh=" + cookie);
        if (origin is not null) request.Headers.Add("Origin", origin);
        if (csrf) request.Headers.Add("X-Shahm-Csrf", "1");
        return request;
    }

    /// <summary>Native (Captain app) logout: bearer token only, never an Origin header.</summary>
    public static HttpRequestMessage NativeLogout(string accessToken) => Authorized(HttpMethod.Post, "/api/v1/auth/logout", accessToken);

    public static async Task<JsonElement> ProblemAsync(this HttpResponseMessage response)
    {
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        return JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement;
    }

    /// <summary>Asserts the full RFC 9457 shape and returns the body.</summary>
    public static async Task<JsonElement> AssertProblemAsync(this HttpResponseMessage response, HttpStatusCode status, string code)
    {
        Assert.Equal(status, response.StatusCode);
        var problem = await response.ProblemAsync();
        Assert.Equal(code, problem.GetProperty("code").GetString());
        Assert.Equal((int)status, problem.GetProperty("status").GetInt32());
        Assert.Equal("urn:shahm:problem:" + code.Replace('_', '-'), problem.GetProperty("type").GetString());
        Assert.False(string.IsNullOrEmpty(problem.GetProperty("title").GetString()));
        Assert.False(string.IsNullOrEmpty(problem.GetProperty("traceId").GetString()));
        return problem;
    }

    public static async Task<T> WithDbAsync<T>(this ShahmApiFactory factory, Func<ShahmDbContext, Task<T>> query)
    {
        using var scope = factory.Services.CreateScope();
        return await query(scope.ServiceProvider.GetRequiredService<ShahmDbContext>());
    }

    public static async Task<string?> PasswordHashAsync(this ShahmApiFactory factory, Guid userId) =>
        await factory.WithDbAsync(db => db.Users.Where(u => u.Id == userId).Select(u => u.PasswordHash).SingleAsync());

    public static UserManager<ShahmUser> Users(this IServiceScope scope) => scope.ServiceProvider.GetRequiredService<UserManager<ShahmUser>>();

    /// <summary>Seeds an Admin and signs it in through the Admin portal.</summary>
    public static async Task<SignedIn> AdminAsync(this ShahmApiFactory factory)
    {
        var username = NewUsername("adm");
        await factory.SeedAccountAsync(ShahmRoles.Admin, username);
        using var client = factory.Client();
        return await client.LoginAsync(username, StrongPassword, ClientTypes.AdminWeb);
    }

    /// <summary>
    /// Sends an authorized JSON request. Commands (POST/PUT/PATCH) get a fresh Idempotency-Key unless
    /// <paramref name="key"/> is given; pass an empty string to send none.
    /// </summary>
    public static async Task<ApiResult> CallAsync(this ShahmApiFactory factory, HttpMethod method, string path, string accessToken, object? body = null, string? key = null)
    {
        var isCommand = method != HttpMethod.Get;
        var idempotencyKey = key is null ? (isCommand ? Guid.NewGuid().ToString() : null) : key.Length == 0 ? null : key;
        using var client = factory.Client();
        using var response = await client.SendAsync(Authorized(method, path, accessToken, body, idempotencyKey));
        var raw = await response.Content.ReadAsStringAsync();
        var json = raw.Length == 0 ? default : JsonDocument.Parse(raw).RootElement.Clone();
        return new ApiResult(response.StatusCode, json, response.Headers, raw);
    }

    /// <summary>
    /// Every row of a D-A119 table read, page by page, so "the list contains" and "does not contain" checks see the
    /// whole list instead of its first ten rows. <paramref name="path"/> has no <c>page</c> of its own.
    /// </summary>
    public static async Task<List<JsonElement>> AllRowsAsync(this ShahmApiFactory factory, string path, string accessToken, string list = "items")
    {
        var rows = new List<JsonElement>();
        for (var page = 1; ; page++)
        {
            var result = await factory.CallAsync(HttpMethod.Get, $"{path}{(path.Contains('?') ? '&' : '?')}page={page}", accessToken);
            Assert.True(result.Status == HttpStatusCode.OK, result.Raw);
            rows.AddRange(result.Body.GetProperty(list).EnumerateArray());
            if (page * result.Body.GetProperty("pageSize").GetInt32() >= result.Body.GetProperty("total").GetInt32()) return rows;
        }
    }
}
