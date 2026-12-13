using System.Globalization;
using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Accounts.Domain;

namespace Shahm.IntegrationTests;

/// <summary>
/// The permanent Captain registration number (D-A120): issued only when an approved roster row is created, unique under
/// concurrent approvals, unchanged by replays, edits and suspension, returned as <c>KP-0001</c> to Admins only, and
/// found by its exact code in the directory.
/// </summary>
public sealed class CaptainNumberTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private const string Directory = "/api/v1/admin/captains/directory";
    private const string Queue = "/api/v1/admin/captain-registration-requests";

    private async Task<(Guid RequestId, Guid UserId, string Username)> PendingAsync(string tag)
    {
        var username = ApiClient.NewUsername(tag);
        var submitted = await CaptainRegistrationTests.SubmitAsync(factory, CaptainRegistrationTests.Body(username), CaptainRegistrationTests.NewProof(), Guid.NewGuid().ToString());
        Assert.True(submitted.Status == HttpStatusCode.Created, submitted.Raw);
        var requestId = submitted.Body.GetProperty("requestId").GetGuid();
        var userId = await factory.WithDbAsync(db => db.Set<CaptainRegistrationRequest>().Where(r => r.Id == requestId).Select(r => r.UserId).SingleAsync());
        return (requestId, userId, username);
    }

    private Task<ApiResult> DecideAsync(SignedIn admin, Guid requestId, string decision, string? key = null) =>
        factory.CallAsync(HttpMethod.Post, $"{Queue}/{requestId}/{decision}", admin.AccessToken, key: key ?? Guid.NewGuid().ToString());

    private Task<long?> NumberAsync(Guid userId) =>
        factory.WithDbAsync(db => db.Set<Captain>().Where(c => c.UserId == userId).Select(c => (long?)c.CaptainNumber).SingleOrDefaultAsync());

    private async Task<JsonElement> GetAsync(string path, SignedIn admin)
    {
        var result = await factory.CallAsync(HttpMethod.Get, path, admin.AccessToken);
        Assert.True(result.Status == HttpStatusCode.OK, result.Raw);
        return result.Body;
    }

    private async Task<Guid[]> FindAsync(SignedIn admin, string q, string extra = "")
    {
        var page = await GetAsync($"{Directory}?q={Uri.EscapeDataString(q)}{extra}", admin);
        var items = page.GetProperty("items").EnumerateArray().Select(c => c.GetProperty("userId").GetGuid()).ToArray();
        Assert.Equal(items.Length, page.GetProperty("returnedCount").GetInt32());
        return items;
    }

    /// <summary>Moves a Captain to a chosen number, as if the sequence had reached it.</summary>
    private Task SetNumberAsync(Guid userId, long number) =>
        factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE accounts.captains SET captain_number = {number} WHERE user_id = {userId}"));

    [Fact]
    public async Task The_number_is_issued_on_approval_only_and_never_changes()
    {
        var admin = await factory.AdminAsync();
        var (requestId, userId, username) = await PendingAsync("num");
        var (rejectedRequest, rejectedUser, _) = await PendingAsync("num");
        Assert.Null(await NumberAsync(userId));
        Assert.Equal(HttpStatusCode.OK, (await DecideAsync(admin, rejectedRequest, "reject")).Status);
        Assert.Null(await NumberAsync(rejectedUser));
        // Neither the queue nor its answers carry a Captain number or a placeholder for one.
        Assert.DoesNotContain("captainNumber", (await factory.CallAsync(HttpMethod.Get, Queue + "/directory", admin.AccessToken)).Raw);

        var key = Guid.NewGuid().ToString();
        Assert.Equal(HttpStatusCode.OK, (await DecideAsync(admin, requestId, "approve", key)).Status);
        var number = await NumberAsync(userId);
        Assert.True(number > 0);
        var code = CaptainNumbers.Format(number!.Value);

        // Same key, then a new key on the decided request: both answer, neither issues another number.
        Assert.Equal("true", (await DecideAsync(admin, requestId, "approve", key)).Headers.GetValues("Idempotent-Replayed").Single());
        Assert.False((await DecideAsync(admin, requestId, "approve")).Body.GetProperty("changed").GetBoolean());

        // Profile, rating, suspension and reactivation keep it, and every Admin answer shows the stored value.
        var edited = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/captains/{userId}", admin.AccessToken, new { username, fullName = "اسم آخر", phoneNumber = "0781112233" });
        Assert.Equal(code, edited.Body.GetProperty("captainNumber").GetString());
        var rated = await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/captains/{userId}/rating", admin.AccessToken, new { rating = 4.5m, adminNotes = (string?)null });
        Assert.Equal(code, rated.Body.GetProperty("captainNumber").GetString());
        foreach (var isActive in new[] { false, true })
            Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{userId}/status", admin.AccessToken, new { isActive })).Status);
        Assert.Equal(number, await NumberAsync(userId));
        Assert.Equal(code, (await GetAsync($"/api/v1/admin/captains/{userId}", admin)).GetProperty("captainNumber").GetString());
        var row = (await GetAsync($"{Directory}?q={username}", admin)).GetProperty("items").EnumerateArray().Single();
        Assert.Equal(code, row.GetProperty("captainNumber").GetString());

        // The Captain's own view keeps the D-A106 account number and does not show this one.
        using var client = factory.Client();
        var captain = await client.LoginAsync(username, ApiClient.StrongPassword, Shahm.Modules.Identity.Domain.ClientTypes.CaptainMobile);
        var own = await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/profile", captain.AccessToken);
        Assert.StartsWith("U-", own.Body.GetProperty("userNumber").GetString());
        Assert.False(own.Body.TryGetProperty("captainNumber", out _));
    }

    [Fact]
    public async Task Concurrent_approvals_and_direct_creation_issue_distinct_numbers()
    {
        var admin = await factory.AdminAsync();
        var pending = new List<(Guid RequestId, Guid UserId)>();
        for (var i = 0; i < 6; i++)
        {
            var (requestId, userId, _) = await PendingAsync("par");
            pending.Add((requestId, userId));
        }
        // Each request is approved twice at once, with different keys.
        var answers = await Task.WhenAll(pending.Concat(pending).Select(p => DecideAsync(admin, p.RequestId, "approve")));
        Assert.All(answers, a => Assert.True(a.Status == HttpStatusCode.OK, a.Raw));

        var body = new { username = ApiClient.NewUsername("dir"), password = ApiClient.StrongPassword, fullName = "كابتن مباشر", phoneNumber = "0791234567" };
        var key = Guid.NewGuid().ToString();
        var direct = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken, body, key);
        Assert.Equal(HttpStatusCode.Created, direct.Status);
        var replay = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken, body, key);
        // Compared by value: a stored answer comes back in another key order.
        Assert.True(JsonElement.DeepEquals(direct.Body, replay.Body), replay.Raw);

        var numbers = new List<long>();
        foreach (var id in pending.Select(p => p.UserId).Append(direct.Body.GetProperty("userId").GetGuid()))
            numbers.Add((await NumberAsync(id))!.Value);
        Assert.Equal(7, numbers.Distinct().Count());
        Assert.Equal(numbers[^1], numbers.Max());
        Assert.Equal(CaptainNumbers.Format(numbers[^1]), direct.Body.GetProperty("captainNumber").GetString());
    }

    [Fact]
    public async Task The_directory_finds_one_captain_by_exact_code_and_keeps_its_order_and_filters()
    {
        var admin = await factory.AdminAsync();
        var ids = new List<Guid>();
        // Names run opposite to the numbers, so a list sorted by number would fail.
        foreach (var (name, phone) in new[] { ("ياسر", "0791234567"), ("بدر", "0770000120"), ("أحمد", "0770000001") })
        {
            var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
                new { username = ApiClient.NewUsername("code"), password = ApiClient.StrongPassword, fullName = "رمز " + name, phoneNumber = phone });
            ids.Add(created.Body.GetProperty("userId").GetGuid());
        }
        await SetNumberAsync(ids[0], 900012);
        await SetNumberAsync(ids[1], 900120);
        await SetNumberAsync(ids[2], 9012);

        foreach (var typed in new[] { "KP-900012", "kp-900012", " KP-900012 ", "KP-000900012", "KP-٩٠٠٠١٢" })
            Assert.Equal([ids[0]], await FindAsync(admin, typed));
        Assert.Equal([ids[2]], await FindAsync(admin, "KP-9012"));
        // Exact only: no prefix or partial match, and no other reading of the text.
        foreach (var typed in new[] { "KP-90001", "KP-0", "KP-", "KP-9012x", "KP--9012", "900012", "KP-99999999999999999999" })
            Assert.DoesNotContain(await FindAsync(admin, typed), ids.Contains);
        // Filters still apply, and bare digits still search phones.
        Assert.Empty(await FindAsync(admin, "KP-9012", "&status=inactive"));
        Assert.Equal([ids[1]], await FindAsync(admin, "0770000120"));
        // The approved name order is unchanged (D-A119).
        Assert.Equal([ids[2], ids[1], ids[0]], await FindAsync(admin, "رمز "));
        Assert.Equal("KP-900120", (await GetAsync($"/api/v1/admin/captains/{ids[1]}", admin)).GetProperty("captainNumber").GetString());
    }

    [Theory]
    [InlineData(1, "KP-0001")]
    [InlineData(120, "KP-0120")]
    [InlineData(9999, "KP-9999")]
    [InlineData(10000, "KP-10000")]
    [InlineData(long.MaxValue, "KP-9223372036854775807")]
    public void Codes_pad_to_four_digits_and_grow(long number, string code)
    {
        var culture = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = new CultureInfo("ar-JO");
            Assert.Equal(code, CaptainNumbers.Format(number));
        }
        finally
        {
            CultureInfo.CurrentCulture = culture;
        }
    }
}
