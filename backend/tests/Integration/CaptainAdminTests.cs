using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Platform.Audit;

namespace Shahm.IntegrationTests;

/// <summary>R2 Captain administration and own profile (D-A86, D-A87, D-A101).</summary>
public sealed class CaptainAdminTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private async Task<(SignedIn Admin, Guid CaptainId, string Username)> CaptainAsync()
    {
        var admin = await factory.AdminAsync();
        var username = ApiClient.NewUsername("cap");
        var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username, password = ApiClient.StrongPassword, fullName = "كابتن تجريبي", phoneNumber = "0791234567" });
        Assert.Equal(HttpStatusCode.Created, created.Status);
        return (admin, created.Body.GetProperty("userId").GetGuid(), username);
    }

    private static object Profile(string username, string fullName = "كابتن تجريبي", string phone = "0791234567") => new { username, fullName, phoneNumber = phone };

    [Fact]
    public async Task Create_location_resolves_to_the_detail_without_credentials()
    {
        var admin = await factory.AdminAsync();
        var username = ApiClient.NewUsername("cap");
        var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username, password = ApiClient.StrongPassword, fullName = "كابتن", phoneNumber = "0791234567" });
        var detail = await factory.CallAsync(HttpMethod.Get, created.Headers.Location!.OriginalString, admin.AccessToken);
        Assert.Equal(HttpStatusCode.OK, detail.Status);
        Assert.Equal(username, detail.Body.GetProperty("username").GetString());
        ApiClient.AssertNoPassword(detail.Raw);
        Assert.DoesNotContain(detail.Body.EnumerateObject(), p => p.Name.Contains("password", StringComparison.OrdinalIgnoreCase) || p.Name.Contains("hash", StringComparison.OrdinalIgnoreCase));

        var list = await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/captains", admin.AccessToken);
        Assert.All(list.Body.EnumerateArray(), c => Assert.False(c.TryGetProperty("adminNotes", out _)));
        Assert.Equal("not_found", (await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/captains/{Guid.NewGuid()}", admin.AccessToken)).Code);
    }

    [Fact]
    public async Task Rename_keeps_the_old_reservation_reserves_the_new_one_and_never_touches_the_password()
    {
        var (admin, id, oldName) = await CaptainAsync();
        var hashBefore = await factory.PasswordHashAsync(id);
        var newName = ApiClient.NewUsername("ren");
        var renamed = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/captains/{id}", admin.AccessToken, Profile(newName, "اسم معدل", "0780000000"));
        Assert.Equal(HttpStatusCode.OK, renamed.Status);
        Assert.Equal(newName, renamed.Body.GetProperty("username").GetString());
        Assert.Equal("0780000000", renamed.Body.GetProperty("phoneNumber").GetString());
        Assert.Equal(hashBefore, await factory.PasswordHashAsync(id));

        var reservations = await factory.WithDbAsync(db => db.Set<UsernameReservation>().Where(r => r.UserId == id).Select(r => r.NormalizedUsername).OrderBy(n => n).ToListAsync());
        Assert.Equal(new[] { oldName.ToLowerInvariant(), newName.ToLowerInvariant() }.Order(), reservations);

        // The old name is never available to anyone else; renaming back to one's own old name is allowed.
        var (_, otherId, _) = await CaptainAsync();
        var takeOld = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/captains/{otherId}", admin.AccessToken, Profile(oldName));
        Assert.Equal("username_unavailable", takeOld.Code);
        var createOld = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username = oldName, password = ApiClient.StrongPassword, fullName = "x", phoneNumber = "0791111111" });
        Assert.Equal("username_unavailable", createOld.Code);

        using var client = factory.Client();
        await client.LoginAsync(newName, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        using var oldLogin = await client.SendAsync(ApiClient.LoginRequest(oldName, ApiClient.StrongPassword, ClientTypes.CaptainMobile));
        Assert.Equal(HttpStatusCode.Unauthorized, oldLogin.StatusCode);

        var back = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/captains/{id}", admin.AccessToken, Profile(oldName, "اسم معدل", "0780000000"));
        Assert.Equal(HttpStatusCode.OK, back.Status);
        Assert.Equal(2, await factory.WithDbAsync(db => db.Set<UsernameReservation>().CountAsync(r => r.UserId == id)));
        Assert.True(await factory.WithDbAsync(db => db.Set<AuditEvent>().AnyAsync(e => e.EventType == "account.username_changed" && e.SubjectUserId == id)));
    }

    [Fact]
    public async Task Rating_zero_is_a_value_and_notes_only_edits_keep_rating_metadata_and_stay_out_of_audit()
    {
        var (admin, id, username) = await CaptainAsync();
        var rate = await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/captains/{id}/rating", admin.AccessToken, new { rating = 0m, adminNotes = (string?)null });
        Assert.Equal(HttpStatusCode.OK, rate.Status);
        Assert.Equal(0m, rate.Body.GetProperty("rating").GetDecimal());
        var ratedAt = rate.Body.GetProperty("ratedAt").GetDateTimeOffset();
        Assert.Equal(admin.UserId, rate.Body.GetProperty("ratedByUserId").GetGuid());

        factory.Clock.Advance(TimeSpan.FromMinutes(5));
        var notesOnly = await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/captains/{id}/rating", admin.AccessToken, new { rating = 0m, adminNotes = "ملاحظة خاصة بالإدارة" });
        Assert.Equal(ratedAt, notesOnly.Body.GetProperty("ratedAt").GetDateTimeOffset());
        Assert.Equal("ملاحظة خاصة بالإدارة", notesOnly.Body.GetProperty("adminNotes").GetString());

        var events = await factory.WithDbAsync(db => db.Set<AuditEvent>().Where(e => e.SubjectUserId == id && e.EventType.StartsWith("captain.")).ToListAsync());
        Assert.Single(events, e => e.EventType == "captain.rating_changed");
        var notes = Assert.Single(events, e => e.EventType == "captain.notes_changed");
        Assert.All(events, e => Assert.DoesNotContain("ملاحظة", e.Changes ?? ""));

        foreach (var (rating, code) in new[] { (5.01m, "rating_out_of_range"), (-1m, "rating_out_of_range"), (4.555m, "rating_precision") })
            Assert.Equal(code, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/captains/{id}/rating", admin.AccessToken, new { rating, adminNotes = "x" }))
                .Body.GetProperty("errors").GetProperty("rating")[0].GetString());

        // The Captain sees the rating on «حسابي», never the notes.
        using var client = factory.Client();
        var captain = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        var profile = await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/profile", captain.AccessToken);
        Assert.Equal(HttpStatusCode.OK, profile.Status);
        Assert.Equal(0m, profile.Body.GetProperty("rating").GetDecimal());
        Assert.False(profile.Body.TryGetProperty("adminNotes", out _));
        Assert.DoesNotContain("ملاحظة", profile.Raw);
        Assert.False(profile.Body.GetProperty("isAvailable").GetBoolean());

        // Clearing returns to "not rated" with all metadata cleared (R1 check constraint).
        var cleared = await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/captains/{id}/rating", admin.AccessToken, new { rating = (decimal?)null, adminNotes = "ملاحظة خاصة بالإدارة" });
        Assert.Equal(JsonValueKind.Null, cleared.Body.GetProperty("rating").ValueKind);
        Assert.Equal(JsonValueKind.Null, cleared.Body.GetProperty("ratedAt").ValueKind);

        // Role isolation: Admin on the Captain route and Captain on Admin routes are both refused.
        Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/profile", admin.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/captains/{id}", captain.AccessToken)).Status);
    }

    [Fact]
    public async Task Concurrent_renames_to_one_free_name_give_it_to_exactly_one_captain()
    {
        var (admin, first, _) = await CaptainAsync();
        var (_, second, _) = await CaptainAsync();
        var target = ApiClient.NewUsername("race");
        var results = await Task.WhenAll(new[] { first, second }.Select(id =>
            factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/captains/{id}", admin.AccessToken, Profile(target))));
        Assert.Single(results, r => r.Status == HttpStatusCode.OK);
        Assert.Single(results, r => r.Code is "username_unavailable" or "concurrent_update");
        Assert.Equal(1, await factory.WithDbAsync(db => db.Set<UsernameReservation>().CountAsync(r => r.NormalizedUsername == target.ToLowerInvariant())));
        Assert.Equal(2, await factory.WithDbAsync(db => db.Set<Captain>().CountAsync(c => c.UserId == first || c.UserId == second)));
    }
}
