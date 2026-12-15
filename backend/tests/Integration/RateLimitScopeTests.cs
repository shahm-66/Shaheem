using System.Net;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Identity.Domain;

namespace Shahm.IntegrationTests;

/// <summary>
/// Stabilization 2026-12-15, Phase 7.5: the sign-in, refresh, registration and point-address limits are counted in each
/// API process. Two processes on one database each allow the full limit, so N instances allow N times the limit; the
/// account lockout, kept in the database, is shared. This pins the documented single-instance boundary.
/// </summary>
public sealed class RateLimitScopeTests : IAsyncLifetime
{
    private readonly ShahmApiFactory _first = new() { Overrides = new() { ["Auth:RateLimits:LoginPerUsernamePermits"] = "2", ["Auth:Lockout:MaxFailedAttempts"] = "100" } };
    private ShahmApiFactory? _second;

    public async ValueTask InitializeAsync()
    {
        await _first.InitializeAsync();
        // A second API process on the same database, with the same limits.
        _second = new ShahmApiFactory
        {
            CreateDatabase = false,
            Overrides = new()
            {
                // The first host's own application connection: the runtime login in runtime-role mode, never the operator.
                ["ConnectionStrings:Shahm"] = _first.ApplicationConnectionString,
                ["Auth:RateLimits:LoginPerUsernamePermits"] = "2",
                ["Auth:Lockout:MaxFailedAttempts"] = "100",
            },
        };
    }

    public async ValueTask DisposeAsync()
    {
        if (_second is not null) await _second.DisposeAsync();
        await _first.DisposeAsync();
    }

    private static async Task<HttpStatusCode> AttemptAsync(ShahmApiFactory factory, string username)
    {
        using var client = factory.Client();
        using var response = await client.SendAsync(ApiClient.LoginRequest(username, "Wrong_password1", ClientTypes.CaptainMobile));
        return response.StatusCode;
    }

    [Fact]
    public async Task Each_API_process_counts_its_own_sign_in_attempts()
    {
        var username = ApiClient.NewUsername("cap");
        await _first.SeedAccountAsync(ShahmRoles.Captain, username);

        Assert.Equal(HttpStatusCode.Unauthorized, await AttemptAsync(_first, username));
        Assert.Equal(HttpStatusCode.Unauthorized, await AttemptAsync(_first, username));
        Assert.Equal(HttpStatusCode.TooManyRequests, await AttemptAsync(_first, username));
        // The second process has its own counter: two more attempts reach the password check.
        Assert.Equal(HttpStatusCode.Unauthorized, await AttemptAsync(_second!, username));
        Assert.Equal(HttpStatusCode.Unauthorized, await AttemptAsync(_second!, username));
        Assert.Equal(HttpStatusCode.TooManyRequests, await AttemptAsync(_second!, username));
        // The failed-attempt count behind the lockout is one shared database value: all four checked attempts are in it.
        Assert.Equal(4, await _first.WithDbAsync(db => db.Users.Where(u => u.UserName == username).Select(u => u.AccessFailedCount).SingleAsync()));
    }
}
