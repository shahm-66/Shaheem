using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Accounts.Features.CaptainRegistration;
using Shahm.Modules.Accounts.Features.CreateCaptain;
using Shahm.Modules.Accounts.Features.Merchants;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Features.AdminAccounts;
using Shahm.Modules.Identity.Features.BootstrapAdmin;
using Shahm.Modules.Identity.Features.Sessions;
using Shahm.Modules.Identity.Infrastructure;
using Shahm.Modules.Identity.Security;
using Shahm.Platform.Audit;
using Shahm.Platform.Idempotency;

namespace Shahm.IntegrationTests;

/// <summary>The D-P53 rules themselves, one at a time, without a host. Every password here is synthetic.</summary>
public sealed class PasswordPolicyRuleTests
{
    private static readonly PasswordPolicy Policy =
        new(Options.Create(new AuthOptions { Password = new() { MinCodePoints = 8, MaxCodePoints = 128 } }));

    [Theory]
    [InlineData("Aa12345_")] // Exactly eight.
    [InlineData("Kite47w_")]
    [InlineData("_Kite47w")]
    [InlineData("Ki_te47w")]
    [InlineData("_Kite_47_w")]
    public void A_password_that_meets_every_rule_is_accepted(string password) => Assert.Empty(Policy.Validate(password, "someone"));

    [Theory]
    [InlineData("Kite47_", "password_too_short")] // Seven, every other rule met.
    [InlineData("kite47w_", "password_missing_uppercase")]
    [InlineData("KITE47W_", "password_missing_lowercase")]
    [InlineData("Kitezxw_", "password_missing_digit")]
    [InlineData("Kite47wx", "password_missing_underscore")]
    [InlineData("Kite47w_ـ", "password_invalid_character")] // The former symbol (U+0640).
    [InlineData("Kite47w_-", "password_invalid_character")]
    [InlineData("Kite47w_!", "password_invalid_character")]
    [InlineData("Kite47w_@", "password_invalid_character")]
    [InlineData("Kite47w_.", "password_invalid_character")]
    [InlineData("Kite 47w_", "password_invalid_character")]
    [InlineData(" Kite47w_", "password_invalid_character")] // Checked as entered: no trimming.
    [InlineData("Kite47w_ ", "password_invalid_character")]
    [InlineData("Kite47w_\n", "password_invalid_character")]
    [InlineData("Kite47w_م", "password_invalid_character")]
    [InlineData("Kite47w_٤", "password_invalid_character")] // Arabic-Indic digit.
    [InlineData("Kite47w_é", "password_invalid_character")]
    [InlineData("Kite47w_😀", "password_invalid_character")]
    public void Each_broken_rule_reports_only_its_own_code(string password, string code) =>
        Assert.Equal([code], Policy.Validate(password, "someone"));

    [Fact]
    public void Look_alike_and_non_ascii_characters_do_not_count_as_the_required_ones()
    {
        Assert.Equal(["password_missing_underscore", "password_invalid_character"], Policy.Validate("Kite47wـ", null));
        Assert.Equal(["password_missing_underscore", "password_invalid_character"], Policy.Validate("Kite47w-", null));
        Assert.Equal(["password_missing_underscore", "password_invalid_character"], Policy.Validate("Kite47w＿", null)); // Full-width underscore.
        Assert.Equal(["password_missing_uppercase", "password_invalid_character"], Policy.Validate("Éite47w_", null));
        Assert.Equal(["password_missing_digit", "password_invalid_character"], Policy.Validate("Kitewx_٤", null));
    }

    [Fact]
    public void Length_bounds_are_8_and_128()
    {
        Assert.Empty(Policy.Validate("Kite47w_" + new string('x', 120), null));
        Assert.Equal(["password_too_long"], Policy.Validate("Kite47w_" + new string('x', 121), null));
    }

    [Fact]
    public void Every_broken_rule_is_listed_length_first()
    {
        Assert.Equal(["password_too_short", "password_missing_uppercase", "password_missing_digit", "password_missing_underscore", "password_invalid_character"],
            Policy.Validate("a b", null));
        Assert.Equal(["password_required"], Policy.Validate("", null));
        Assert.Equal(["password_required"], Policy.Validate(null, null));
    }

    [Theory]
    [InlineData("Password123_")]
    [InlineData("Pass_word123")]
    [InlineData("_Password1_")]
    [InlineData("Shahm_Admin12345")] // Its blocklist entry holds an underscore itself.
    [InlineData("ShahmAdmin_12345")]
    [InlineData("Abc123_Abc123")] // A repeated blocked word.
    public void A_common_password_stays_common_with_the_required_underscore(string password) =>
        Assert.Equal(["password_too_common"], Policy.Validate(password, null));

    [Theory]
    [InlineData("Nadia.k", "XNADIA.K47_z")]
    [InlineData("nadia47", "X_Nadia_47")]
    [InlineData("nadia_k", "Xnadia_K47")] // As written, with the username's own underscore.
    [InlineData("nadia_k", "NadiaK_47x")] // Without it.
    [InlineData("nadia_k", "Na_diaK47x")] // Moved.
    [InlineData("_nadia_", "Nadia_475x")]
    [InlineData("a_li", "Ali_47576")]
    [InlineData("____", "Kite47____")] // Nothing but underscores: only as written.
    [InlineData("a___", "Kite47a___")]
    public void The_username_is_found_whatever_its_case_and_around_underscores(string username, string password) =>
        Assert.Contains("password_contains_username", Policy.Validate(password, username));

    /// <summary>A username that is almost only underscores must not refuse unrelated passwords.</summary>
    [Theory]
    [InlineData("____", "Kite47w_")]
    [InlineData("k___", "Kite47w_")]
    [InlineData("nadia_k", "Nadi_47kx")]
    public void An_unrelated_password_is_not_taken_for_the_username(string username, string password) =>
        Assert.Empty(Policy.Validate(password, username));

    /// <summary>A C# record prints its properties by default; these must not.</summary>
    [Fact]
    public void Request_records_never_print_the_password()
    {
        const string p = ApiClient.StrongPassword;
        foreach (var request in new object[]
        {
            new LoginRequest("u", p, "admin_web"), new PasswordResetRequest(p), new CreateCaptainRequest("u", p, "n", "0791234567"),
            new CaptainRegistrationSubmission("n", "0791234567", "u", p), new CreateMerchantRequest("s", "c", "0791234567", "u", p, null),
        })
            ApiClient.AssertNoPassword(request.ToString());
    }
}

/// <summary>The same policy and codes on every route that sets a password, and none of it at sign-in.</summary>
public sealed class PasswordPolicyRouteTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private const string Shortest = "Kite47w_";

    /// <summary>Seven characters and a hyphen instead of the underscore: four rules broken at once.</summary>
    private const string Broken = "Kitexy-";
    private static readonly string[] BrokenCodes = ["password_too_short", "password_missing_digit", "password_missing_underscore", "password_invalid_character"];

    private static string?[] Codes(ApiResult result, string field) =>
        [.. result.Body.GetProperty("errors").GetProperty(field).EnumerateArray().Select(e => e.GetString())];

    private static void AssertRefused(ApiResult result, string field)
    {
        Assert.Equal(HttpStatusCode.UnprocessableEntity, result.Status);
        Assert.Equal("password_policy_violation", result.Code);
        Assert.Equal(BrokenCodes, Codes(result, field));
        Assert.DoesNotContain(Broken, result.Raw);
    }

    private async Task SignsInAsync(string username, string password, string clientType)
    {
        using var client = factory.Client();
        await client.LoginAsync(username, password, clientType);
    }

    [Fact]
    public async Task Admin_created_captain_and_merchant_and_both_resets_share_the_policy()
    {
        var admin = await factory.AdminAsync();
        var area = await factory.CreateAreaAsync(admin.AccessToken, await factory.CreateGovernorateAsync(admin.AccessToken), "منطقة " + Guid.NewGuid().ToString("N")[..6]);

        object Captain(string username, string password) => new { username, password, fullName = "كابتن", phoneNumber = "0791234567" };
        object Merchant(string username, string password) => new
        {
            storeName = "متجر " + username, categoryCode = "restaurant", phoneNumber = "0791234567", username, password,
            pickup = new { areaId = area, latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude, source = "openstreetmap" },
        };

        foreach (var (path, body, clientType) in new (string, Func<string, string, object>, string)[]
        {
            ("/api/v1/admin/captains", Captain, ClientTypes.CaptainMobile),
            ("/api/v1/admin/merchants", Merchant, ClientTypes.MerchantWeb),
        })
        {
            var username = ApiClient.NewUsername("pol");
            AssertRefused(await factory.CallAsync(HttpMethod.Post, path, admin.AccessToken, body(username, Broken)), "password");
            var created = await factory.CallAsync(HttpMethod.Post, path, admin.AccessToken, body(username, Shortest));
            Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
            await SignsInAsync(username, Shortest, clientType);

            var reset = $"/api/v1/admin/accounts/{created.Body.GetProperty("userId").GetGuid()}/password-reset";
            AssertRefused(await factory.CallAsync(HttpMethod.Post, reset, admin.AccessToken, new { newPassword = Broken }), "newPassword");
            await SignsInAsync(username, Shortest, clientType); // A refused reset changes nothing.
            Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Post, reset, admin.AccessToken, new { newPassword = "Moss62t_" })).Status);
            await SignsInAsync(username, "Moss62t_", clientType);
        }
    }

    [Fact]
    public async Task Captain_registration_uses_the_same_minimum_and_codes()
    {
        var username = ApiClient.NewUsername("reg");
        AssertRefused(await CaptainRegistrationTests.SubmitAsync(factory, CaptainRegistrationTests.Body(username, Broken),
            CaptainRegistrationTests.NewProof(), Guid.NewGuid().ToString()), "password");

        var submitted = await CaptainRegistrationTests.SubmitAsync(factory, CaptainRegistrationTests.Body(username, Shortest),
            CaptainRegistrationTests.NewProof(), Guid.NewGuid().ToString());
        Assert.Equal(HttpStatusCode.Created, submitted.Status);
        var admin = await factory.AdminAsync();
        var requestId = submitted.Body.GetProperty("requestId").GetGuid();
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captain-registration-requests/{requestId}/approve", admin.AccessToken)).Status);
        await SignsInAsync(username, Shortest, ClientTypes.CaptainMobile);
    }

    [Fact]
    public async Task First_admin_bootstrap_uses_the_same_policy()
    {
        await using var fresh = new ShahmApiFactory();
        await fresh.InitializeAsync();
        using var scope = fresh.Services.CreateScope();
        var service = ActivatorUtilities.CreateInstance<BootstrapAdminService>(scope.ServiceProvider);

        var refused = await service.RunAsync("shahm_admin", _ => Task.FromResult<string?>(Broken), CancellationToken.None);
        Assert.Equal(BootstrapStatus.PasswordRejected, refused.Status);
        Assert.Equal(BrokenCodes, refused.Errors);
        Assert.Equal(BootstrapStatus.Created, (await service.RunAsync("shahm_admin", _ => Task.FromResult<string?>(Shortest), CancellationToken.None)).Status);
        using var client = fresh.Client();
        await client.LoginAsync("shahm_admin", Shortest, ClientTypes.AdminWeb);
    }

    /// <summary>
    /// A stored hash, not one this run computes: made once with ASP.NET Core's <c>PasswordHasher</c> from a
    /// synthetic password that only the 2026-12-12 tatweel rule accepted.
    /// </summary>
    private const string TatweelEra = "Kite47w\u0640";
    private const string TatweelEraHash = "AQAAAAIAAYagAAAAEPDpGta0YGxBguFHslbCByxUYp+AYNqNpw5ZTvQ9jjkArAb/8FDpZ0LowSq056z5bg==";

    [Theory]
    [InlineData(ShahmRoles.Admin, ClientTypes.AdminWeb)]
    [InlineData(ShahmRoles.Merchant, ClientTypes.MerchantWeb)]
    [InlineData(ShahmRoles.Captain, ClientTypes.CaptainMobile)]
    public async Task A_password_stored_under_the_tatweel_rule_still_signs_in_and_its_hash_is_unchanged(string role, string clientType)
    {
        var username = ApiClient.NewUsername("tat");
        var id = await factory.SeedAccountAsync(role, username);
        await factory.WithDbAsync(db => db.Users.Where(u => u.Id == id).ExecuteUpdateAsync(s => s.SetProperty(u => u.PasswordHash, TatweelEraHash)));

        await SignsInAsync(username, TatweelEra, clientType);
        Assert.Equal(TatweelEraHash, await factory.PasswordHashAsync(id));

        // The two symbols look alike but are not interchangeable, and the old one cannot be set again.
        using var client = factory.Client();
        using var lookAlike = await client.SendAsync(ApiClient.LoginRequest(username, "Kite47w_", clientType,
            clientType == ClientTypes.CaptainMobile ? null : ShahmApiFactory.AdminOrigin));
        Assert.Equal(HttpStatusCode.Unauthorized, lookAlike.StatusCode);
        var admin = await factory.AdminAsync();
        if (role == ShahmRoles.Admin) return; // Admin accounts have no reset route.
        var again = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{id}/password-reset", admin.AccessToken, new { newPassword = TatweelEra });
        Assert.Equal(["password_missing_underscore", "password_invalid_character"], Codes(again, "newPassword"));
    }

    [Theory]
    [InlineData(ShahmRoles.Admin, ClientTypes.AdminWeb)]
    [InlineData(ShahmRoles.Merchant, ClientTypes.MerchantWeb)]
    [InlineData(ShahmRoles.Captain, ClientTypes.CaptainMobile)]
    public async Task An_existing_account_signs_in_with_a_password_the_new_policy_refuses(string role, string clientType)
    {
        const string earlier = "river clouds over harbor";
        var username = ApiClient.NewUsername("old");
        var id = await factory.SeedAccountAsync(role, username);
        // Written straight to the stored hash, as the earlier policy left it.
        using (var scope = factory.Services.CreateScope())
        {
            Assert.NotEmpty(scope.ServiceProvider.GetRequiredService<PasswordPolicy>().Validate(earlier, username));
            var users = scope.Users();
            var user = (await users.FindByIdAsync(id.ToString()))!;
            user.PasswordHash = users.PasswordHasher.HashPassword(user, earlier);
            Assert.True((await users.UpdateAsync(user)).Succeeded);
        }
        await SignsInAsync(username, earlier, clientType);
    }

    [Fact]
    public async Task No_password_or_hash_reaches_responses_audit_rows_replay_records_or_logs()
    {
        const string first = "QuietMeadow58_", second = "BrightOrchard31_";
        var admin = await factory.AdminAsync();
        var username = ApiClient.NewUsername("leak");
        var key = Guid.NewGuid().ToString();
        var body = new { username, password = first, fullName = "كابتن", phoneNumber = "0791234567" };
        var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken, body, key);
        var replayed = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken, body, key);
        var id = created.Body.GetProperty("userId").GetGuid();
        var firstHash = (await factory.PasswordHashAsync(id))!;
        var reset = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{id}/password-reset", admin.AccessToken, new { newPassword = second });
        var refused = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{id}/password-reset", admin.AccessToken, new { newPassword = second + "!" });
        Assert.Equal([HttpStatusCode.Created, HttpStatusCode.Created, HttpStatusCode.OK, HttpStatusCode.UnprocessableEntity], new[] { created.Status, replayed.Status, reset.Status, refused.Status });
        var secondHash = (await factory.PasswordHashAsync(id))!;

        using var client = factory.Client();
        var session = await client.LoginAsync(username, second, ClientTypes.CaptainMobile);
        var me = await factory.CallAsync(HttpMethod.Get, "/api/v1/auth/me", session.AccessToken);
        var detail = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/captains/{id}", admin.AccessToken);

        var audit = await factory.WithDbAsync(db => db.Set<AuditEvent>().AsNoTracking().Where(e => e.SubjectUserId == id).ToListAsync());
        var replays = await factory.WithDbAsync(db => db.Set<IdempotencyRecord>().AsNoTracking().Where(r => r.ActorUserId == admin.UserId).ToListAsync());
        Assert.NotEmpty(audit);
        Assert.NotEmpty(replays);
        Assert.NotEmpty(factory.Logs);
        var places = new[]
        {
            created.Raw, replayed.Raw, reset.Raw, refused.Raw, me.Raw, detail.Raw, session.Body.GetRawText(),
            JsonSerializer.Serialize(audit), JsonSerializer.Serialize(replays), string.Join("\n", factory.Logs),
        };
        foreach (var text in places)
        {
            ApiClient.AssertNoPassword(text, first);
            ApiClient.AssertNoPassword(text, second);
            Assert.DoesNotContain(firstHash, text);
            Assert.DoesNotContain(secondHash, text);
        }
    }
}
