using System.Net;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Identity.Domain;
using Shahm.Platform.Audit;

namespace Shahm.IntegrationTests;

/// <summary>
/// Who may call each route, checked on the real pipeline. The expected table below is the executable form
/// of the matrix in <c>docs/backend/AUTHORIZATION_MATRIX.md</c>: a route that is added, removed or given
/// another role fails here until the table and the document are updated on purpose. Every refusal must
/// also leave the whole database unchanged.
/// </summary>
public sealed class AuthorizationMatrixTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private const string Anonymous = "anonymous";
    private const string AnySession = "any session";

    /// <summary>Every <c>/api/v1</c> route of a local/test host and who may call it.</summary>
    private static readonly Dictionary<string, string> Expected = new()
    {
        ["POST /auth/login"] = Anonymous,
        ["POST /auth/refresh"] = Anonymous,
        ["POST /captain/registration-requests"] = Anonymous,
        ["GET /captain/registration-requests/{requestId}/status"] = Anonymous,
        ["POST /auth/logout"] = AnySession,
        ["GET /auth/me"] = AnySession,

        ["GET /admin/captains"] = ShahmRoles.Admin,
        ["GET /admin/captains/directory"] = ShahmRoles.Admin,
        ["POST /admin/captains"] = ShahmRoles.Admin,
        ["GET /admin/captains/{captainId}"] = ShahmRoles.Admin,
        ["PATCH /admin/captains/{captainId}"] = ShahmRoles.Admin,
        ["PUT /admin/captains/{captainId}/rating"] = ShahmRoles.Admin,
        ["GET /admin/captains/{captainId}/offer-eligibility"] = ShahmRoles.Admin,
        ["POST /admin/captains/{captainId}/recharges"] = ShahmRoles.Admin,
        ["POST /admin/captains/{captainId}/debits"] = ShahmRoles.Admin,
        ["POST /admin/accounts/{userId}/password-reset"] = ShahmRoles.Admin,
        ["POST /admin/accounts/{userId}/status"] = ShahmRoles.Admin,
        ["GET /admin/captain-registration-requests"] = ShahmRoles.Admin,
        ["GET /admin/captain-registration-requests/directory"] = ShahmRoles.Admin,
        ["GET /admin/captain-registration-requests/summary"] = ShahmRoles.Admin,
        ["POST /admin/captain-registration-requests/{requestId}/approve"] = ShahmRoles.Admin,
        ["POST /admin/captain-registration-requests/{requestId}/reject"] = ShahmRoles.Admin,
        ["GET /admin/governorates"] = ShahmRoles.Admin,
        ["GET /admin/governorates/{governorateId}"] = ShahmRoles.Admin,
        ["POST /admin/governorates"] = ShahmRoles.Admin,
        ["PATCH /admin/governorates/{governorateId}"] = ShahmRoles.Admin,
        ["GET /admin/areas"] = ShahmRoles.Admin,
        ["GET /admin/areas/directory"] = ShahmRoles.Admin,
        ["GET /admin/areas/{areaId}"] = ShahmRoles.Admin,
        ["POST /admin/areas"] = ShahmRoles.Admin,
        ["PATCH /admin/areas/{areaId}"] = ShahmRoles.Admin,
        ["POST /admin/areas/bundles"] = ShahmRoles.Admin,
        ["POST /admin/areas/bundles/preview"] = ShahmRoles.Admin,
        ["GET /admin/merchant-categories"] = ShahmRoles.Admin,
        ["GET /admin/merchants"] = ShahmRoles.Admin,
        ["GET /admin/merchants/directory"] = ShahmRoles.Admin,
        ["GET /admin/merchants/{merchantId}"] = ShahmRoles.Admin,
        ["POST /admin/merchants"] = ShahmRoles.Admin,
        ["PATCH /admin/merchants/{merchantId}"] = ShahmRoles.Admin,
        ["PATCH /admin/merchants/{merchantId}/pickup"] = ShahmRoles.Admin,
        ["PUT /admin/merchants/{merchantId}/username"] = ShahmRoles.Admin,
        ["GET /admin/merchants/{merchantId}/orders"] = ShahmRoles.Admin,
        ["GET /admin/merchants/{merchantId}/pricing"] = ShahmRoles.Admin,
        ["GET /admin/merchants/{merchantId}/pricing/directory"] = ShahmRoles.Admin,
        ["GET /admin/merchants/{merchantId}/summary"] = ShahmRoles.Admin,
        ["GET /admin/merchants/{merchantId}/orderable-areas"] = ShahmRoles.Admin,
        ["PUT /admin/merchants/{merchantId}/pricing/{areaId}"] = ShahmRoles.Admin,
        ["PUT /admin/merchants/{merchantId}/coverage"] = ShahmRoles.Admin,
        ["POST /admin/merchants/{merchantId}/pricing/copy/preview"] = ShahmRoles.Admin,
        ["POST /admin/merchants/{merchantId}/pricing/copy"] = ShahmRoles.Admin,
        ["GET /admin/merchants/{merchantId}/pricing/copy-history"] = ShahmRoles.Admin,
        ["GET /admin/merchants/{merchantId}/pricing/copy-history/directory"] = ShahmRoles.Admin,
        ["POST /admin/merchants/{merchantId}/delivery-quotes"] = ShahmRoles.Admin,
        ["POST /admin/orders/external"] = ShahmRoles.Admin,
        ["POST /admin/point-address-lookups"] = ShahmRoles.Admin,
        ["GET /admin/orders"] = ShahmRoles.Admin,
        ["GET /admin/orders/directory"] = ShahmRoles.Admin,
        ["GET /admin/orders/{orderRef}/offer-candidates"] = ShahmRoles.Admin,
        ["POST /admin/orders/{orderRef}/private-offer"] = ShahmRoles.Admin,

        ["GET /merchant/account"] = ShahmRoles.Merchant,
        ["GET /merchant/destinations"] = ShahmRoles.Merchant,
        ["POST /merchant/delivery-quotes"] = ShahmRoles.Merchant,
        ["POST /merchant/orders"] = ShahmRoles.Merchant,
        ["GET /merchant/orders"] = ShahmRoles.Merchant,
        ["GET /merchant/orders/directory"] = ShahmRoles.Merchant,
        ["GET /merchant/orders/{orderRef}"] = ShahmRoles.Merchant,
        ["POST /merchant/orders/{orderRef}/cancel"] = ShahmRoles.Merchant,

        ["GET /captain/profile"] = ShahmRoles.Captain,
        ["GET /captain/availability"] = ShahmRoles.Captain,
        ["PUT /captain/availability"] = ShahmRoles.Captain,
        ["PUT /captain/location"] = ShahmRoles.Captain,
        ["GET /captain/offers"] = ShahmRoles.Captain,
        ["POST /captain/offers/{offerId}/accept"] = ShahmRoles.Captain,
        ["GET /captain/orders/active"] = ShahmRoles.Captain,
        ["GET /captain/orders/{orderRef}"] = ShahmRoles.Captain,
        ["POST /captain/orders/{orderRef}/arrival"] = ShahmRoles.Captain,
    };

    private sealed record Route(string Method, string Pattern, string Access);

    /// <summary>Reads the mapped routes and the access rule their metadata really carries.</summary>
    private List<Route> MappedRoutes() =>
        [.. factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()
            .Where(e => e.RoutePattern.RawText!.StartsWith("/api/v1/", StringComparison.Ordinal))
            .SelectMany(e => e.Metadata.GetRequiredMetadata<HttpMethodMetadata>().HttpMethods.Select(m => new Route(m, e.RoutePattern.RawText!.TrimEnd('/'), AccessOf(e))))];

    private static string AccessOf(RouteEndpoint endpoint)
    {
        if (endpoint.Metadata.GetMetadata<IAllowAnonymous>() is not null) return Anonymous;
        var policies = endpoint.Metadata.OfType<IAuthorizeData>().Select(a => a.Policy).Where(p => p is not null).Distinct().ToList();
        return endpoint.Metadata.OfType<IAuthorizeData>().Any() ? policies.SingleOrDefault() ?? AnySession : "UNPROTECTED";
    }

    [Fact]
    public void Every_route_has_the_documented_role()
    {
        var mapped = MappedRoutes().ToDictionary(r => $"{r.Method} {r.Pattern["/api/v1".Length..]}", r => r.Access);
        Assert.Equal(Expected.OrderBy(e => e.Key, StringComparer.Ordinal), mapped.OrderBy(e => e.Key, StringComparer.Ordinal));
    }

    /// <summary>
    /// A digest of every row in every application table, so a refusal that wrote anything at all (data,
    /// session, idempotency record or audit event) is caught without naming the table.
    /// </summary>
    private Task<string> DatabaseDigestAsync() => factory.WithDbAsync(async db =>
    {
        var tables = await db.Database.SqlQuery<string>($"""
            SELECT format('%I.%I', schemaname, tablename) AS "Value" FROM pg_tables
            WHERE schemaname NOT IN ('pg_catalog', 'information_schema', 'topology', 'tiger', 'public') ORDER BY 1
            """).ToListAsync();
        Assert.True(tables.Count >= 30, $"Only {tables.Count} application tables were found.");
        var digest = new StringBuilder();
        foreach (var table in tables)
        {
            // The name comes from pg_tables and is already quoted by format('%I').
            var sql = $"SELECT coalesce(md5(string_agg(md5(t::text), '' ORDER BY md5(t::text))), 'empty') AS \"Value\" FROM {table} t";
            digest.Append(table).Append('=').AppendLine(await db.Database.SqlQueryRaw<string>(sql).SingleAsync());
        }
        return digest.ToString();
    });

    /// <summary>A correctly signed token for a live session whose own lifetime is over.</summary>
    private string ExpiredToken(SignedIn session, string role)
    {
        var now = factory.Clock.GetUtcNow().UtcDateTime;
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = "shahm-api", Audience = "shahm-clients", IssuedAt = now.AddHours(-1), NotBefore = now.AddHours(-1), Expires = now.AddMinutes(-5),
            Subject = new ClaimsIdentity([new Claim("sub", session.UserId.ToString()), new Claim("sid", new JsonWebToken(session.AccessToken).GetClaim("sid").Value), new Claim("role", role)]),
            SigningCredentials = new SigningCredentials(new SymmetricSecurityKey(Convert.FromBase64String(factory.SigningKey)), SecurityAlgorithms.HmacSha256),
        });
    }

    private async Task<SignedIn> SignInAsync(string role, string username)
    {
        using var client = factory.Client();
        return await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.ForRole(role));
    }

    private async Task<SignedIn> NewAccountAsync(string role)
    {
        var username = ApiClient.NewUsername("mtx");
        await factory.SeedAccountAsync(role, username);
        return await SignInAsync(role, username);
    }

    /// <summary>Sends a body that would change something on any of the routes if it were ever executed.</summary>
    private async Task<ApiResult> AttemptAsync(Route route, string? token, Guid target)
    {
        var path = string.Join('/', route.Pattern.Split('/').Select(s => s.StartsWith('{') ? target.ToString() : s));
        using var request = ApiClient.Authorized(new HttpMethod(route.Method), path, token ?? "", route.Method == "GET" ? null : new
        {
            isActive = false, isAvailable = true, newPassword = "IntruderPath2026_", amountFils = 5000, reason = "x", rating = 5, adminNotes = "x",
            fullName = "دخيل", username = "intruder.name", phoneNumber = "0790000000", action = "disable_all",
        }, route.Method == "GET" ? null : Guid.NewGuid().ToString());
        if (token is null) request.Headers.Authorization = null;
        using var client = factory.Client();
        using var response = await client.SendAsync(request);
        var raw = await response.Content.ReadAsStringAsync();
        return new ApiResult(response.StatusCode, raw.Length == 0 ? default : JsonDocument.Parse(raw).RootElement.Clone(), response.Headers, raw);
    }

    [Fact]
    public async Task Every_protected_route_refuses_bad_sessions_and_other_roles_and_changes_nothing()
    {
        var admin = await factory.AdminAsync();
        var live = new Dictionary<string, SignedIn>
        {
            [ShahmRoles.Admin] = await NewAccountAsync(ShahmRoles.Admin),
            [ShahmRoles.Merchant] = await NewAccountAsync(ShahmRoles.Merchant),
            [ShahmRoles.Captain] = await NewAccountAsync(ShahmRoles.Captain),
        };
        // Sessions ended the three ways a real one ends: signed out, suspended, password reset.
        var ended = new Dictionary<string, SignedIn>
        {
            [ShahmRoles.Admin] = await NewAccountAsync(ShahmRoles.Admin),
            [ShahmRoles.Merchant] = await NewAccountAsync(ShahmRoles.Merchant),
            [ShahmRoles.Captain] = await NewAccountAsync(ShahmRoles.Captain),
        };
        using (var client = factory.Client())
        using (var logout = await client.SendAsync(ApiClient.BrowserLogout(ended[ShahmRoles.Admin].AccessToken, ended[ShahmRoles.Admin].RefreshCookie)))
            Assert.Equal(HttpStatusCode.OK, logout.StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{ended[ShahmRoles.Merchant].UserId}/status", admin.AccessToken, new { isActive = false })).Status);
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{ended[ShahmRoles.Captain].UserId}/password-reset", admin.AccessToken, new { newPassword = "ResetHarbor2026_" })).Status);

        var target = live[ShahmRoles.Captain].UserId;
        var before = await DatabaseDigestAsync();
        var checks = 0;
        foreach (var route in MappedRoutes().Where(r => r.Access != Anonymous))
        {
            async Task Refused(string what, string? token, HttpStatusCode status, string code)
            {
                var result = await AttemptAsync(route, token, target);
                Assert.True(result.Status == status && result.Code == code, $"{route.Method} {route.Pattern} with {what}: {(int)result.Status} {result.Raw}");
                checks++;
            }

            await Refused("no token", null, HttpStatusCode.Unauthorized, "authentication_required");
            await Refused("an invalid token", "not.a.jwt", HttpStatusCode.Unauthorized, "invalid_session");
            foreach (var role in route.Access == AnySession ? ShahmRoles.All : [route.Access])
            {
                await Refused($"an expired {role} token", ExpiredToken(live[role], role), HttpStatusCode.Unauthorized, "invalid_session");
                await Refused($"an ended {role} session", ended[role].AccessToken, HttpStatusCode.Unauthorized, "invalid_session");
            }
            if (route.Access == AnySession) continue;
            foreach (var other in ShahmRoles.All.Where(r => r != route.Access))
                await Refused($"a live {other} session", live[other].AccessToken, HttpStatusCode.Forbidden, "forbidden");
        }
        Assert.True(checks > 300, $"Only {checks} refusals were checked.");
        Assert.Equal(before, await DatabaseDigestAsync());

        // The same live sessions still work for their own role, so the refusals above were about access.
        foreach (var (role, path) in new[] { (ShahmRoles.Admin, "/api/v1/admin/captains"), (ShahmRoles.Merchant, "/api/v1/auth/me"), (ShahmRoles.Captain, "/api/v1/captain/offers") })
            Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Get, path, live[role].AccessToken)).Status);
    }

    [Fact]
    public async Task Another_branch_and_another_Captain_cannot_reach_a_resource_and_change_nothing()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var area = await factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        async Task<SignedIn> Branch()
        {
            var (id, _, username) = await factory.CreateMerchantAsync(admin.AccessToken, pickup);
            Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{id}/coverage", admin.AccessToken, new { action = "enable", areaIds = new[] { area } })).Status);
            Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{id}/pricing/{area}", admin.AccessToken, new { deliveryFeeFils = 2000, isActive = true })).Status);
            return await SignInAsync(ShahmRoles.Merchant, username);
        }
        async Task<SignedIn> ReadyCaptain()
        {
            var username = ApiClient.NewUsername("cap");
            Assert.Equal(HttpStatusCode.Created, (await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
                new { username, password = ApiClient.StrongPassword, fullName = "كابتن", phoneNumber = "0791234567" })).Status);
            var session = await SignInAsync(ShahmRoles.Captain, username);
            Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/availability", session.AccessToken, new { isAvailable = true })).Status);
            Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/location", session.AccessToken,
                new { latitude = CatalogueFixtures.Latitude, longitude = CatalogueFixtures.Longitude, accuracyMeters = 10, capturedAt = factory.Clock.GetUtcNow() }, key: "")).Status);
            return session;
        }
        var (owner, otherBranch, assigned, otherCaptain) = (await Branch(), await Branch(), await ReadyCaptain(), await ReadyCaptain());

        var quote = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", owner.AccessToken, new { destinationAreaId = area }, key: "");
        var draft = new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = area };
        // Another branch cannot spend this branch's quote.
        var before = await DatabaseDigestAsync();
        Assert.Equal("validation_failed", (await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", otherBranch.AccessToken, draft)).Code);
        Assert.Equal(before, await DatabaseDigestAsync());

        var order = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", owner.AccessToken, draft);
        Assert.True(order.Status == HttpStatusCode.Created, order.Raw);
        var number = order.Body.GetProperty("orderNumber").GetString();
        var offered = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/orders/{number}/private-offer", admin.AccessToken, new { captainUserId = assigned.UserId });
        Assert.True(offered.Status == HttpStatusCode.Created, offered.Raw);
        var offer = offered.Body.GetProperty("openOffer").GetProperty("offerId").GetGuid();

        async Task Hidden(HttpMethod method, string path, SignedIn caller)
        {
            var digest = await DatabaseDigestAsync();
            var result = await factory.CallAsync(method, path, caller.AccessToken);
            Assert.True(result.Status == HttpStatusCode.NotFound && result.Code == "not_found", $"{method} {path}: {result.Raw}");
            Assert.Equal(digest, await DatabaseDigestAsync());
        }
        await Hidden(HttpMethod.Post, $"/api/v1/captain/offers/{offer}/accept", otherCaptain);
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/offers/{offer}/accept", assigned.AccessToken)).Status);
        await Hidden(HttpMethod.Get, $"/api/v1/captain/orders/{number}", otherCaptain);
        await Hidden(HttpMethod.Post, $"/api/v1/captain/orders/{number}/arrival", otherCaptain);
        await Hidden(HttpMethod.Get, $"/api/v1/merchant/orders/{number}", otherBranch);
        await Hidden(HttpMethod.Post, $"/api/v1/merchant/orders/{number}/cancel", otherBranch);

        // With a real live assignment, the Admin cannot suspend the Captain, and the session keeps working.
        var held = await DatabaseDigestAsync();
        Assert.Equal("account_has_active_delivery", (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{assigned.UserId}/status", admin.AccessToken, new { isActive = false })).Code);
        Assert.Equal(held, await DatabaseDigestAsync());
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/orders/active", assigned.AccessToken)).Status);

        // Offer eligibility follows the same server rule the offers use, and exposes no coordinates.
        async Task<(bool Eligible, string[] Reasons, string Raw)> Eligibility(Guid id)
        {
            var r = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/captains/{id}/offer-eligibility", admin.AccessToken);
            Assert.True(r.Status == HttpStatusCode.OK, r.Raw);
            Assert.Equal("private_offer", r.Body.GetProperty("scope").GetString());
            return (r.Body.GetProperty("eligible").GetBoolean(), [.. r.Body.GetProperty("reasons").EnumerateArray().Select(e => e.GetString()!)], r.Raw);
        }
        var free = await Eligibility(otherCaptain.UserId);
        Assert.True(free.Eligible);
        Assert.Empty(free.Reasons);
        Assert.DoesNotContain("latitude", free.Raw, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(["active_assignment"], (await Eligibility(assigned.UserId)).Reasons);
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{otherCaptain.UserId}/status", admin.AccessToken, new { isActive = false })).Status);
        var suspended = await Eligibility(otherCaptain.UserId);
        Assert.False(suspended.Eligible);
        Assert.Contains("account_inactive", suspended.Reasons);
        // Suspension leaves the reported availability alone: the two are separate facts.
        Assert.DoesNotContain("not_available", suspended.Reasons);
        Assert.Equal("not_found", (await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/captains/{owner.UserId}/offer-eligibility", admin.AccessToken)).Code);
        Assert.Equal("validation_failed", (await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/captains/nope/offer-eligibility", admin.AccessToken)).Code);
    }

    [Fact]
    public async Task Admin_writes_on_a_Captain_hit_the_chosen_account_once_and_are_attributed()
    {
        var admin = await factory.AdminAsync();
        var (chosen, bystander) = (ApiClient.NewUsername("one"), ApiClient.NewUsername("two"));
        var ids = new Dictionary<string, Guid>();
        foreach (var username in new[] { chosen, bystander })
            ids[username] = (await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
                new { username, password = ApiClient.StrongPassword, fullName = "كابتن", phoneNumber = "0791234567" })).Body.GetProperty("userId").GetGuid();
        var other = await SignInAsync(ShahmRoles.Captain, bystander);
        var id = ids[chosen];

        foreach (var (method, path, body, changed, eventType) in new (HttpMethod, string, object, object, string)[]
        {
            (HttpMethod.Patch, $"/api/v1/admin/captains/{id}", new { username = chosen, fullName = "اسم جديد", phoneNumber = "0781112223" }, new { username = chosen, fullName = "اسم آخر", phoneNumber = "0781112223" }, "account.profile_updated"),
            (HttpMethod.Put, $"/api/v1/admin/captains/{id}/rating", new { rating = 4.35m, adminNotes = "سري" }, new { rating = 1m, adminNotes = "سري" }, "captain.rating_changed"),
            (HttpMethod.Post, $"/api/v1/admin/accounts/{id}/password-reset", new { newPassword = "FirstHarbor2026_" }, new { newPassword = "OtherHarbor2026_" }, "account.password_reset"),
            (HttpMethod.Post, $"/api/v1/admin/accounts/{id}/status", new { isActive = false }, new { isActive = true }, "account.status_changed"),
        })
        {
            var session = eventType == "account.status_changed" ? null : await SignInAsync(ShahmRoles.Captain, chosen);
            var key = Guid.NewGuid().ToString();
            var before = await DatabaseDigestAsync();
            var first = await factory.CallAsync(method, path, admin.AccessToken, body, key);
            Assert.True(first.Status == HttpStatusCode.OK, first.Raw);
            var after = await DatabaseDigestAsync();
            Assert.NotEqual(before, after); // The digest does notice a real write.

            // A retry replays; the same key with another body is refused. Neither writes anything.
            var retry = await factory.CallAsync(method, path, admin.AccessToken, body, key);
            Assert.Equal("true", retry.Headers.GetValues("Idempotent-Replayed").Single());
            Assert.Equal("idempotency_conflict", (await factory.CallAsync(method, path, admin.AccessToken, changed, key)).Code);
            Assert.Equal("invalid_idempotency_key", (await factory.CallAsync(method, path, admin.AccessToken, body, key: "")).Code);
            Assert.Equal(after, await DatabaseDigestAsync());

            var audit = await factory.WithDbAsync(db => db.Set<AuditEvent>().Where(e => e.SubjectUserId == id && e.EventType == eventType).ToListAsync());
            var entry = Assert.Single(audit);
            Assert.Equal(admin.UserId, entry.ActorUserId);
            Assert.DoesNotContain("Harbor2026", entry.Changes + entry.Reason);
            if (session is not null)
            {
                // Only the credential reset ends the Captain's session; profile and rating edits do not.
                var expected = eventType == "account.password_reset" ? HttpStatusCode.Unauthorized : HttpStatusCode.OK;
                Assert.Equal(expected, (await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/profile", session.AccessToken)).Status);
            }
        }

        // The other Captain was never touched.
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/profile", other.AccessToken)).Status);
        Assert.Equal(1, await factory.WithDbAsync(db => db.Set<AuditEvent>().CountAsync(e => e.SubjectUserId == ids[bystander] && e.ActorUserId == admin.UserId)));
    }
}
