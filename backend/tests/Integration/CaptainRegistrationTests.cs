using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Tracking.Domain;
using Shahm.Platform.Audit;

namespace Shahm.IntegrationTests;

/// <summary>
/// Captain self-registration and Admin review (D-A103) against real PostgreSQL: submission and
/// lost-response replay, the applicant proof boundary, pending/rejected sign-in, Admin-only review,
/// first-decision-wins races and exactly-once provisioning.
/// </summary>
public sealed class CaptainRegistrationTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private const string SubmitPath = "/api/v1/captain/registration-requests";
    private const string QueuePath = "/api/v1/admin/captain-registration-requests";

    /// <summary>A client-generated proof: 32 random bytes as unpadded base64url.</summary>
    internal static string NewProof() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    internal static object Body(string username, string password = ApiClient.StrongPassword, string fullName = "كابتن متقدم", string phone = "0791234567") =>
        new { fullName, phoneNumber = phone, username, password };

    private Task<ApiResult> SubmitAsync(object body, string? proof, string? operationId) => SubmitAsync(factory, body, proof, operationId);

    internal static async Task<ApiResult> SubmitAsync(ShahmApiFactory factory, object body, string? proof, string? operationId)
    {
        using var client = factory.Client();
        using var request = new HttpRequestMessage(HttpMethod.Post, SubmitPath) { Content = JsonContent.Create(body) };
        if (proof is not null) request.Headers.Add("X-Shahm-Registration-Proof", proof);
        if (operationId is not null) request.Headers.Add("Idempotency-Key", operationId);
        using var response = await client.SendAsync(request);
        var raw = await response.Content.ReadAsStringAsync();
        return new ApiResult(response.StatusCode, raw.Length == 0 ? default : JsonDocument.Parse(raw).RootElement.Clone(), response.Headers, raw);
    }

    private Task<ApiResult> StatusAsync(string requestId, string? proof) => StatusAsync(factory, requestId, proof);

    internal static async Task<ApiResult> StatusAsync(ShahmApiFactory factory, string requestId, string? proof)
    {
        using var client = factory.Client();
        using var request = new HttpRequestMessage(HttpMethod.Get, $"{SubmitPath}/{requestId}/status");
        if (proof is not null) request.Headers.Add("X-Shahm-Registration-Proof", proof);
        using var response = await client.SendAsync(request);
        var raw = await response.Content.ReadAsStringAsync();
        return new ApiResult(response.StatusCode, raw.Length == 0 ? default : JsonDocument.Parse(raw).RootElement.Clone(), response.Headers, raw);
    }

    /// <summary>Submits a valid registration and returns its request id, proof and username.</summary>
    private async Task<(Guid RequestId, string Proof, string Username)> PendingAsync()
    {
        var username = ApiClient.NewUsername("app");
        var proof = NewProof();
        var submitted = await SubmitAsync(Body(username), proof, Guid.NewGuid().ToString());
        Assert.Equal(HttpStatusCode.Created, submitted.Status);
        return (submitted.Body.GetProperty("requestId").GetGuid(), proof, username);
    }

    private async Task<HttpStatusCode> LoginStatusAsync(string username)
    {
        using var client = factory.Client();
        using var response = await client.SendAsync(ApiClient.LoginRequest(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile));
        if (response.StatusCode == HttpStatusCode.Unauthorized) await response.AssertProblemAsync(HttpStatusCode.Unauthorized, "invalid_credentials");
        return response.StatusCode;
    }

    [Fact]
    public async Task Submission_creates_one_pending_inactive_identity_without_operational_rows_or_session()
    {
        var username = ApiClient.NewUsername("app");
        var proof = NewProof();
        var submitted = await SubmitAsync(Body(username), proof, Guid.NewGuid().ToString());
        Assert.Equal(HttpStatusCode.Created, submitted.Status);
        Assert.Equal("pending", submitted.Body.GetProperty("status").GetString());
        var requestId = submitted.Body.GetProperty("requestId").GetGuid();
        Assert.Equal($"{SubmitPath}/{requestId}/status", submitted.Headers.Location!.OriginalString);
        Assert.Equal($"{SubmitPath}/{requestId}/status", submitted.Body.GetProperty("statusPath").GetString());
        // The receipt carries no secret, token or cookie.
        Assert.DoesNotContain(proof, submitted.Raw);
        Assert.DoesNotContain(ApiClient.StrongPassword, submitted.Raw);
        Assert.False(submitted.Body.TryGetProperty("accessToken", out _));
        Assert.False(submitted.Headers.Contains("Set-Cookie"));

        var row = await factory.WithDbAsync(db => db.Set<CaptainRegistrationRequest>().AsNoTracking().SingleAsync(r => r.Id == requestId));
        Assert.Equal(RegistrationDigest(proof), row.ProofDigest);
        var user = await factory.WithDbAsync(db => db.Users.AsNoTracking().SingleAsync(u => u.Id == row.UserId));
        Assert.False(user.IsActive);
        Assert.NotEqual(ApiClient.StrongPassword, user.PasswordHash);
        Assert.Equal(0, await factory.WithDbAsync(db => db.UserRoles.CountAsync(r => r.UserId == row.UserId)));
        Assert.False(await factory.WithDbAsync(db => db.Set<UserProfile>().AnyAsync(p => p.UserId == row.UserId)));
        Assert.False(await factory.WithDbAsync(db => db.Set<Captain>().AnyAsync(c => c.UserId == row.UserId)));
        Assert.False(await factory.WithDbAsync(db => db.Set<Wallet>().AnyAsync(w => w.CaptainUserId == row.UserId)));
        Assert.False(await factory.WithDbAsync(db => db.Set<CaptainAvailability>().AnyAsync(a => a.CaptainUserId == row.UserId)));
        Assert.True(await factory.WithDbAsync(db => db.Set<UsernameReservation>().AnyAsync(r => r.UserId == row.UserId)));
        Assert.True(await factory.WithDbAsync(db => db.Set<AuditEvent>().AnyAsync(e => e.EventType == AuditTypes.CaptainRegistrationSubmitted && e.SubjectUserId == row.UserId)));

        // Pending: no normal session, the same non-enumerating answer as a wrong password.
        Assert.Equal(HttpStatusCode.Unauthorized, await LoginStatusAsync(username));
        Assert.False(await factory.WithDbAsync(db => db.Set<UserSession>().AnyAsync(s => s.UserId == row.UserId)));

        // Out of operational Captain lists and Admin account actions.
        var admin = await factory.AdminAsync();
        var captains = await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/captains", admin.AccessToken);
        Assert.DoesNotContain(captains.Body.EnumerateArray(), c => c.GetProperty("userId").GetGuid() == row.UserId);
        Assert.Equal("account_not_found", (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{row.UserId}/status", admin.AccessToken, new { isActive = true })).Code);
        Assert.Equal("account_not_found", (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{row.UserId}/password-reset", admin.AccessToken, new { newPassword = "another strong passphrase 81" })).Code);

        var status = await StatusAsync(requestId.ToString(), proof);
        Assert.Equal(HttpStatusCode.OK, status.Status);
        Assert.Equal("pending", status.Body.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, status.Body.GetProperty("decidedAt").ValueKind);
        Assert.Equal("no-store", status.Headers.CacheControl?.ToString());
    }

    [Fact]
    public async Task A_lost_response_replays_the_same_receipt_and_never_creates_a_second_identity()
    {
        var username = ApiClient.NewUsername("rep");
        var proof = NewProof();
        var operation = Guid.NewGuid().ToString();
        var first = await SubmitAsync(Body(username), proof, operation);
        var again = await SubmitAsync(Body(username), proof, operation);
        Assert.Equal(HttpStatusCode.Created, again.Status);
        Assert.Equal("true", again.Headers.GetValues("Idempotent-Replayed").Single());
        Assert.Equal(first.Body.GetProperty("requestId").GetGuid(), again.Body.GetProperty("requestId").GetGuid());

        // Same key with another body or another proof is a reused key, never a replay.
        Assert.Equal("idempotency_conflict", (await SubmitAsync(Body(username, fullName: "اسم آخر"), proof, operation)).Code);
        Assert.Equal("idempotency_conflict", (await SubmitAsync(Body(username), NewProof(), operation)).Code);
        // A new operation for the same name is a different applicant: the name is reserved.
        var other = await SubmitAsync(Body(username), NewProof(), Guid.NewGuid().ToString());
        Assert.Equal(HttpStatusCode.Conflict, other.Status);
        Assert.Equal("username_unavailable", other.Code);
        Assert.Equal("username_unavailable", other.Body.GetProperty("errors").GetProperty("username")[0].GetString());

        Assert.Equal(1, await factory.WithDbAsync(db => db.Users.CountAsync(u => u.NormalizedUserName == username.ToLowerInvariant())));
        Assert.Equal(1, await factory.WithDbAsync(db => db.Set<CaptainRegistrationRequest>().CountAsync(r => r.SubmissionOperationId == Guid.Parse(operation))));
    }

    [Fact]
    public async Task Concurrent_duplicate_submissions_produce_exactly_one_request()
    {
        var username = ApiClient.NewUsername("par");
        var proof = NewProof();
        var operation = Guid.NewGuid().ToString();
        var results = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => SubmitAsync(Body(username), proof, operation)));
        Assert.All(results, r => Assert.Equal(HttpStatusCode.Created, r.Status));
        Assert.Single(results.Select(r => r.Body.GetProperty("requestId").GetGuid()).Distinct());

        // Different applicants racing for one name: one wins, the others see the reservation.
        var contested = ApiClient.NewUsername("con");
        var racers = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => SubmitAsync(Body(contested), NewProof(), Guid.NewGuid().ToString())));
        Assert.Single(racers, r => r.Status == HttpStatusCode.Created);
        Assert.All(racers.Where(r => r.Status != HttpStatusCode.Created), r => Assert.Equal("username_unavailable", r.Code));
        Assert.Equal(1, await factory.WithDbAsync(db => db.Users.CountAsync(u => u.NormalizedUserName == contested.ToLowerInvariant())));
    }

    [Fact]
    public async Task Validation_password_policy_unknown_fields_and_missing_headers_have_stable_codes()
    {
        var proof = NewProof();
        var invalid = await SubmitAsync(new { fullName = " ", phoneNumber = "12", username = "a b", password = "" }, proof, Guid.NewGuid().ToString());
        var problem = invalid.Body;
        Assert.Equal("validation_failed", invalid.Code);
        var errors = problem.GetProperty("errors");
        Assert.Equal("full_name_required", errors.GetProperty("fullName")[0].GetString());
        Assert.Equal("phone_invalid", errors.GetProperty("phoneNumber")[0].GetString());
        Assert.True(errors.TryGetProperty("username", out _));
        Assert.Equal("password_required", errors.GetProperty("password")[0].GetString());

        var weak = await SubmitAsync(Body(ApiClient.NewUsername("pw"), password: "short"), proof, Guid.NewGuid().ToString());
        Assert.Equal(HttpStatusCode.UnprocessableEntity, weak.Status);
        Assert.Equal("password_too_short", weak.Body.GetProperty("errors").GetProperty("password")[0].GetString());

        // Client-supplied role/status/reviewer are refused, not ignored.
        var smuggled = await SubmitAsync(new { fullName = "x", phoneNumber = "0791234567", username = ApiClient.NewUsername(), password = ApiClient.StrongPassword, role = "Admin", status = "approved" },
            proof, Guid.NewGuid().ToString());
        Assert.Equal("invalid_request", smuggled.Code);

        Assert.Equal("invalid_idempotency_key", (await SubmitAsync(Body(ApiClient.NewUsername()), proof, null)).Code);
        Assert.Equal("invalid_registration_proof", (await SubmitAsync(Body(ApiClient.NewUsername()), null, Guid.NewGuid().ToString())).Code);
        Assert.Equal("invalid_registration_proof", (await SubmitAsync(Body(ApiClient.NewUsername()), "too-short", Guid.NewGuid().ToString())).Code);
        // Nothing was created by any refused call.
        Assert.Equal(0, await factory.WithDbAsync(db => db.Set<CaptainRegistrationRequest>().CountAsync(r => r.FullName == "x")));
    }

    [Fact]
    public async Task Status_requires_the_proof_of_that_request_and_guessed_ids_reveal_nothing()
    {
        var (requestId, proof, _) = await PendingAsync();
        var (otherId, otherProof, _) = await PendingAsync();

        var wrong = await StatusAsync(requestId.ToString(), otherProof);
        await AssertProofProblem(wrong);
        await AssertProofProblem(await StatusAsync(requestId.ToString(), null));
        await AssertProofProblem(await StatusAsync(Guid.NewGuid().ToString(), proof));
        await AssertProofProblem(await StatusAsync("not-a-guid", proof));
        Assert.Equal(HttpStatusCode.OK, (await StatusAsync(otherId.ToString(), otherProof)).Status);
        // A request id is not an access token for anything else either.
        using var client = factory.Client();
        using var profile = new HttpRequestMessage(HttpMethod.Get, "/api/v1/captain/profile");
        profile.Headers.Add("X-Shahm-Registration-Proof", proof);
        using var denied = await client.SendAsync(profile);
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);

        // The proof never reaches logs.
        Assert.DoesNotContain(proof, string.Join("\n", factory.Logs));
    }

    private static async Task AssertProofProblem(ApiResult result)
    {
        Assert.Equal(HttpStatusCode.Unauthorized, result.Status);
        Assert.Equal("invalid_registration_proof", result.Code);
        Assert.False(result.Body.TryGetProperty("status", out var s) && s.ValueKind == JsonValueKind.String);
        await Task.CompletedTask;
    }

    [Fact]
    public async Task Only_Admin_can_list_or_decide_and_the_queue_shows_review_fields_only()
    {
        var (requestId, proof, username) = await PendingAsync();
        var admin = await factory.AdminAsync();
        var queue = await factory.CallAsync(HttpMethod.Get, QueuePath, admin.AccessToken);
        Assert.Equal(HttpStatusCode.OK, queue.Status);
        var row = Assert.Single(queue.Body.EnumerateArray(), r => r.GetProperty("requestId").GetGuid() == requestId);
        Assert.Equal("كابتن متقدم", row.GetProperty("fullName").GetString());
        Assert.Equal("0791234567", row.GetProperty("phoneNumber").GetString());
        Assert.Equal(username, row.GetProperty("username").GetString());
        Assert.Equal(
            ["decidedAt", "fullName", "phoneNumber", "requestId", "status", "submittedAt", "username"],
            row.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal).ToArray());
        Assert.DoesNotContain(proof, queue.Raw);
        Assert.Equal("status_invalid", (await factory.CallAsync(HttpMethod.Get, QueuePath + "?status=everything", admin.AccessToken)).Body.GetProperty("errors").GetProperty("status")[0].GetString());

        // Merchant and Captain sessions are refused on every review route; anonymous callers too.
        var merchantName = ApiClient.NewUsername("mer");
        await factory.SeedAccountAsync(ShahmRoles.Merchant, merchantName);
        var captainName = ApiClient.NewUsername("cap");
        await factory.SeedAccountAsync(ShahmRoles.Captain, captainName);
        using var client = factory.Client();
        var merchant = await client.LoginAsync(merchantName, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        var captain = await client.LoginAsync(captainName, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        foreach (var token in new[] { merchant.AccessToken, captain.AccessToken })
        {
            Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Get, QueuePath, token)).Status);
            Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Post, $"{QueuePath}/{requestId}/approve", token)).Status);
            Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Post, $"{QueuePath}/{requestId}/reject", token)).Status);
        }
        using var anonymous = await client.GetAsync(QueuePath);
        await anonymous.AssertProblemAsync(HttpStatusCode.Unauthorized, "authentication_required");
        Assert.Equal("pending", (await StatusAsync(requestId.ToString(), proof)).Body.GetProperty("status").GetString());
    }

    [Fact]
    public async Task Approval_provisions_the_Captain_once_and_regular_sign_in_then_works()
    {
        var (requestId, proof, username) = await PendingAsync();
        var admin = await factory.AdminAsync();
        factory.Clock.Advance(TimeSpan.FromMinutes(3));
        var key = Guid.NewGuid().ToString();
        var approved = await factory.CallAsync(HttpMethod.Post, $"{QueuePath}/{requestId}/approve", admin.AccessToken, key: key);
        Assert.Equal(HttpStatusCode.OK, approved.Status);
        Assert.Equal("approved", approved.Body.GetProperty("status").GetString());
        Assert.True(approved.Body.GetProperty("changed").GetBoolean());
        Assert.Equal(admin.UserId, approved.Body.GetProperty("reviewedByUserId").GetGuid());
        var captainId = approved.Body.GetProperty("captainUserId").GetGuid();

        // Same key replays; a new key with the same intent changes nothing; the opposite decision conflicts.
        var replay = await factory.CallAsync(HttpMethod.Post, $"{QueuePath}/{requestId}/approve", admin.AccessToken, key: key);
        Assert.Equal("true", replay.Headers.GetValues("Idempotent-Replayed").Single());
        var repeat = await factory.CallAsync(HttpMethod.Post, $"{QueuePath}/{requestId}/approve", admin.AccessToken);
        Assert.Equal(HttpStatusCode.OK, repeat.Status);
        Assert.False(repeat.Body.GetProperty("changed").GetBoolean());
        var opposite = await factory.CallAsync(HttpMethod.Post, $"{QueuePath}/{requestId}/reject", admin.AccessToken);
        Assert.Equal(HttpStatusCode.Conflict, opposite.Status);
        Assert.Equal("registration_already_decided", opposite.Code);
        Assert.Equal("approved", opposite.Body.GetProperty("errors").GetProperty("status")[0].GetString());

        await AssertProvisionedOnceAsync(captainId);
        var status = await StatusAsync(requestId.ToString(), proof);
        Assert.Equal("approved", status.Body.GetProperty("status").GetString());
        Assert.Equal(factory.Clock.GetUtcNow(), status.Body.GetProperty("decidedAt").GetDateTimeOffset());

        using var client = factory.Client();
        var signedIn = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        Assert.Equal("Captain", signedIn.Body.GetProperty("user").GetProperty("role").GetString());
        var profile = await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/profile", signedIn.AccessToken);
        Assert.Equal("كابتن متقدم", profile.Body.GetProperty("fullName").GetString());
        Assert.Equal("0791234567", profile.Body.GetProperty("phoneNumber").GetString());
        Assert.False(profile.Body.GetProperty("isAvailable").GetBoolean());
        Assert.Equal(0, profile.Body.GetProperty("walletBalanceFils").GetInt64());
        Assert.Equal(JsonValueKind.Null, profile.Body.GetProperty("rating").ValueKind);

        // Approval is distinct from later suspension: the normal Admin actions now apply to the Captain.
        var suspended = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{captainId}/status", admin.AccessToken, new { isActive = false });
        Assert.Equal(HttpStatusCode.OK, suspended.Status);
        Assert.Equal(HttpStatusCode.Unauthorized, (await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/profile", signedIn.AccessToken)).Status);
        Assert.Equal("approved", (await StatusAsync(requestId.ToString(), proof)).Body.GetProperty("status").GetString());

        var queue = await factory.CallAsync(HttpMethod.Get, QueuePath, admin.AccessToken);
        Assert.DoesNotContain(queue.Body.EnumerateArray(), r => r.GetProperty("requestId").GetGuid() == requestId);
        var decided = await factory.CallAsync(HttpMethod.Get, QueuePath + "?status=approved", admin.AccessToken);
        Assert.Contains(decided.Body.EnumerateArray(), r => r.GetProperty("requestId").GetGuid() == requestId);
        Assert.True(await factory.WithDbAsync(db => db.Set<AuditEvent>().AnyAsync(e => e.EventType == AuditTypes.CaptainRegistrationApproved && e.ActorUserId == admin.UserId && e.SubjectUserId == captainId)));
    }

    [Fact]
    public async Task Rejection_is_terminal_and_keeps_the_identity_out_of_sign_in_and_operations()
    {
        var (requestId, proof, username) = await PendingAsync();
        var admin = await factory.AdminAsync();
        var rejected = await factory.CallAsync(HttpMethod.Post, $"{QueuePath}/{requestId}/reject", admin.AccessToken);
        Assert.Equal(HttpStatusCode.OK, rejected.Status);
        Assert.Equal("rejected", rejected.Body.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, rejected.Body.GetProperty("captainUserId").ValueKind);
        Assert.Equal("registration_already_decided", (await factory.CallAsync(HttpMethod.Post, $"{QueuePath}/{requestId}/approve", admin.AccessToken)).Code);

        Assert.Equal("rejected", (await StatusAsync(requestId.ToString(), proof)).Body.GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.Unauthorized, await LoginStatusAsync(username));
        var userId = await factory.WithDbAsync(db => db.Set<CaptainRegistrationRequest>().Where(r => r.Id == requestId).Select(r => r.UserId).SingleAsync());
        Assert.False(await factory.WithDbAsync(db => db.Set<Captain>().AnyAsync(c => c.UserId == userId)));
        Assert.Equal(0, await factory.WithDbAsync(db => db.UserRoles.CountAsync(r => r.UserId == userId)));
        // The name stays reserved (D-P45 proposal): a new applicant cannot take it.
        Assert.Equal("username_unavailable", (await SubmitAsync(Body(username), NewProof(), Guid.NewGuid().ToString())).Code);
        Assert.True(await factory.WithDbAsync(db => db.Set<AuditEvent>().AnyAsync(e => e.EventType == AuditTypes.CaptainRegistrationRejected && e.SubjectUserId == userId)));
        Assert.Equal("not_found", (await factory.CallAsync(HttpMethod.Post, $"{QueuePath}/{Guid.NewGuid()}/approve", admin.AccessToken)).Code);
    }

    [Fact]
    public async Task Racing_reviewers_get_one_decision_and_one_provisioning()
    {
        var admin1 = await factory.AdminAsync();
        var admin2 = await factory.AdminAsync();

        // approve vs approve
        var (first, _, _) = await PendingAsync();
        var both = await Task.WhenAll(
            factory.CallAsync(HttpMethod.Post, $"{QueuePath}/{first}/approve", admin1.AccessToken),
            factory.CallAsync(HttpMethod.Post, $"{QueuePath}/{first}/approve", admin2.AccessToken));
        Assert.All(both, r => Assert.Equal(HttpStatusCode.OK, r.Status));
        Assert.Single(both, r => r.Body.GetProperty("changed").GetBoolean());
        await AssertProvisionedOnceAsync(both[0].Body.GetProperty("captainUserId").GetGuid());

        // approve vs reject
        var (second, proof, _) = await PendingAsync();
        var opposite = await Task.WhenAll(
            factory.CallAsync(HttpMethod.Post, $"{QueuePath}/{second}/approve", admin1.AccessToken),
            factory.CallAsync(HttpMethod.Post, $"{QueuePath}/{second}/reject", admin2.AccessToken));
        var winner = Assert.Single(opposite, r => r.Status == HttpStatusCode.OK);
        var loser = Assert.Single(opposite, r => r.Status == HttpStatusCode.Conflict);
        Assert.Equal("registration_already_decided", loser.Code);
        var standing = winner.Body.GetProperty("status").GetString();
        Assert.Equal(standing, loser.Body.GetProperty("errors").GetProperty("status")[0].GetString());
        Assert.Equal(standing, (await StatusAsync(second.ToString(), proof)).Body.GetProperty("status").GetString());
        var userId = await factory.WithDbAsync(db => db.Set<CaptainRegistrationRequest>().Where(r => r.Id == second).Select(r => r.UserId).SingleAsync());
        Assert.Equal(standing == "approved" ? 1 : 0, await factory.WithDbAsync(db => db.Set<Captain>().CountAsync(c => c.UserId == userId)));
    }

    internal async Task AssertProvisionedOnceAsync(Guid userId) => await AssertProvisionedOnceAsync(factory, userId);

    internal static async Task AssertProvisionedOnceAsync(ShahmApiFactory factory, Guid userId)
    {
        Assert.Equal(1, await factory.WithDbAsync(db => db.UserRoles.CountAsync(r => r.UserId == userId)));
        Assert.Equal(1, await factory.WithDbAsync(db => db.Set<UserProfile>().CountAsync(p => p.UserId == userId)));
        Assert.Equal(1, await factory.WithDbAsync(db => db.Set<Captain>().CountAsync(c => c.UserId == userId)));
        var wallets = await factory.WithDbAsync(db => db.Set<Wallet>().Where(w => w.CaptainUserId == userId).ToListAsync());
        Assert.Equal(0, Assert.Single(wallets).BalanceFils);
        var availability = await factory.WithDbAsync(db => db.Set<CaptainAvailability>().Where(a => a.CaptainUserId == userId).ToListAsync());
        Assert.False(Assert.Single(availability).IsAvailable);
        Assert.True(await factory.WithDbAsync(db => db.Users.Where(u => u.Id == userId).Select(u => u.IsActive).SingleAsync()));
    }

    internal static string RegistrationDigest(string proof) =>
        Convert.ToHexStringLower(SHA256.HashData(System.Text.Encoding.ASCII.GetBytes(proof)));
}

/// <summary>Wallet step that fails on demand, to prove a partially failed approval rolls back.</summary>
internal sealed class FlakyWalletProvisioner(Shahm.Platform.Persistence.ShahmDbContext db) : Shahm.Modules.Finance.Contracts.ICaptainWalletProvisioner
{
    public static volatile bool FailNext;

    public Task<Shahm.Modules.Finance.Contracts.CaptainWalletSummary> ProvisionAsync(Guid captainUserId, DateTimeOffset now, CancellationToken ct)
    {
        if (FailNext)
        {
            FailNext = false;
            throw new InvalidOperationException("Injected wallet failure.");
        }
        db.Set<Wallet>().Add(new Wallet { Id = Guid.NewGuid(), CaptainUserId = captainUserId, BalanceFils = 0, CreatedAt = now, UpdatedAt = now });
        return Task.FromResult(new Shahm.Modules.Finance.Contracts.CaptainWalletSummary(0, true));
    }
}

/// <summary>Rollback and recovery of a partially failed approval (D-A103).</summary>
public sealed class CaptainRegistrationRollbackTests : IAsyncLifetime
{
    private readonly ShahmApiFactory _factory = new()
    {
        TestServices = services =>
        {
            services.RemoveAll<Shahm.Modules.Finance.Contracts.ICaptainWalletProvisioner>();
            services.AddScoped<Shahm.Modules.Finance.Contracts.ICaptainWalletProvisioner, FlakyWalletProvisioner>();
        },
    };

    public ValueTask InitializeAsync() => _factory.InitializeAsync();
    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task A_failed_approval_leaves_a_consistent_pending_request_and_a_retry_provisions_once()
    {
        var username = ApiClient.NewUsername("rb");
        var proof = CaptainRegistrationTests.NewProof();
        var submitted = await CaptainRegistrationTests.SubmitAsync(_factory, CaptainRegistrationTests.Body(username), proof, Guid.NewGuid().ToString());
        var requestId = submitted.Body.GetProperty("requestId").GetGuid();
        var userId = await _factory.WithDbAsync(db => db.Set<CaptainRegistrationRequest>().Where(r => r.Id == requestId).Select(r => r.UserId).SingleAsync());
        var admin = await _factory.AdminAsync();

        FlakyWalletProvisioner.FailNext = true;
        var failed = await _factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captain-registration-requests/{requestId}/approve", admin.AccessToken);
        Assert.Equal(HttpStatusCode.InternalServerError, failed.Status);
        Assert.Equal("internal_error", failed.Code);

        Assert.Equal("pending", (await CaptainRegistrationTests.StatusAsync(_factory, requestId.ToString(), proof)).Body.GetProperty("status").GetString());
        var user = await _factory.WithDbAsync(db => db.Users.AsNoTracking().SingleAsync(u => u.Id == userId));
        Assert.False(user.IsActive);
        Assert.Equal(0, await _factory.WithDbAsync(db => db.UserRoles.CountAsync(r => r.UserId == userId)));
        Assert.False(await _factory.WithDbAsync(db => db.Set<Captain>().AnyAsync(c => c.UserId == userId)));
        Assert.False(await _factory.WithDbAsync(db => db.Set<UserProfile>().AnyAsync(p => p.UserId == userId)));
        Assert.False(await _factory.WithDbAsync(db => db.Set<AuditEvent>().AnyAsync(e => e.EventType == AuditTypes.CaptainRegistrationApproved && e.SubjectUserId == userId)));
        using (var client = _factory.Client())
        using (var login = await client.SendAsync(ApiClient.LoginRequest(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile)))
            await login.AssertProblemAsync(HttpStatusCode.Unauthorized, "invalid_credentials");

        var retried = await _factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captain-registration-requests/{requestId}/approve", admin.AccessToken);
        Assert.Equal(HttpStatusCode.OK, retried.Status);
        await CaptainRegistrationTests.AssertProvisionedOnceAsync(_factory, userId);
    }
}

/// <summary>Registration has its own per-address budget, separate from sign-in.</summary>
public sealed class CaptainRegistrationThrottleTests : IAsyncLifetime
{
    private readonly ShahmApiFactory _factory = new()
    {
        Overrides = new() { ["Auth:RateLimits:RegistrationPerIpPermits"] = "2", ["Auth:RateLimits:RegistrationStatusPerIpPermits"] = "2" },
    };

    public ValueTask InitializeAsync() => _factory.InitializeAsync();
    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task Submissions_and_status_reads_are_throttled_with_retry_after_while_login_is_not()
    {
        for (var i = 0; i < 2; i++)
            Assert.Equal(HttpStatusCode.Created, (await CaptainRegistrationTests.SubmitAsync(_factory, CaptainRegistrationTests.Body(ApiClient.NewUsername("th")),
                CaptainRegistrationTests.NewProof(), Guid.NewGuid().ToString())).Status);
        var limited = await CaptainRegistrationTests.SubmitAsync(_factory, CaptainRegistrationTests.Body(ApiClient.NewUsername("th")), CaptainRegistrationTests.NewProof(), Guid.NewGuid().ToString());
        Assert.Equal(HttpStatusCode.TooManyRequests, limited.Status);
        Assert.Equal("rate_limited", limited.Code);
        Assert.NotNull(limited.Headers.RetryAfter);

        for (var i = 0; i < 2; i++) await CaptainRegistrationTests.StatusAsync(_factory, Guid.NewGuid().ToString(), CaptainRegistrationTests.NewProof());
        Assert.Equal("rate_limited", (await CaptainRegistrationTests.StatusAsync(_factory, Guid.NewGuid().ToString(), CaptainRegistrationTests.NewProof())).Code);

        // Sign-in keeps its own budget.
        await _factory.AdminAsync();
    }
}

/// <summary>PostgreSQL unreachable: submission and status fail closed with 503 (the client's retry state).</summary>
public sealed class CaptainRegistrationUnavailableTests : IAsyncLifetime
{
    private readonly ShahmApiFactory _factory = new()
    {
        Overrides = new() { ["ConnectionStrings:Shahm"] = "Host=127.0.0.1;Port=1;Database=none;Username=none;Timeout=2" },
        CreateDatabase = false,
    };

    public ValueTask InitializeAsync() => ValueTask.CompletedTask;
    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task Submission_and_status_return_service_unavailable()
    {
        var submit = await CaptainRegistrationTests.SubmitAsync(_factory, CaptainRegistrationTests.Body(ApiClient.NewUsername("down")),
            CaptainRegistrationTests.NewProof(), Guid.NewGuid().ToString());
        Assert.Equal(HttpStatusCode.ServiceUnavailable, submit.Status);
        Assert.Equal("service_unavailable", submit.Code);
        var status = await CaptainRegistrationTests.StatusAsync(_factory, Guid.NewGuid().ToString(), CaptainRegistrationTests.NewProof());
        Assert.Equal("service_unavailable", status.Code);
    }
}
