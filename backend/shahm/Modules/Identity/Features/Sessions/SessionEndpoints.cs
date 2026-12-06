using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Infrastructure;
using Shahm.Modules.Identity.Security;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Identity.Features.Sessions;

/// <summary>Maps the session lifecycle routes from the R4.1 API catalog. None takes an Idempotency-Key.</summary>
public static class SessionEndpoints
{
    public const string LoginRateLimit = "auth-login";
    public const string RefreshRateLimit = "auth-refresh";

    public static void Map(RouteGroupBuilder api)
    {
        var auth = api.MapGroup("/auth").WithTags("Auth");

        auth.MapPost("/login", (LoginRequest? body, HttpContext http, LoginHandler handler) => handler.HandleAsync(body, http))
            .AllowAnonymous().RequireRateLimiting(LoginRateLimit).WithBodyLimit()
            .WithName("Login").Produces<TokenResponse>()
            .WithSummary("Sign in")
            .WithDescription("Body `{username, password, clientType}`. `clientType` is `admin_web`, `merchant_web` or `captain_mobile` and must match the account's role (otherwise `invalid_credentials`). Browser clients must send an allow-listed `Origin` and receive the refresh credential only as the HttpOnly `__Host-shahm_refresh` cookie. The native Captain client must not send `Origin` and receives `refreshToken` in the body, to keep in platform secure storage.")
            .WithProblems(
                ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidCredentials, ApiProblems.CsrfFailed, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.RateLimited, ApiProblems.ServiceUnavailable);

        auth.MapPost("/refresh", (HttpContext http, RefreshHandler handler) => handler.HandleAsync(http))
            .AllowAnonymous().RequireRateLimiting(RefreshRateLimit).WithBodyLimit()
            .WithName("Refresh").Accepts<RefreshRequest>("application/json").Produces<TokenResponse>().WithBrowserCsrf()
            .WithSummary("Rotate the refresh credential")
            .WithDescription("Browser clients send no body: the refresh cookie, the allow-listed `Origin` and `X-Shahm-Csrf: 1`. The native Captain client sends `{refreshToken}` and no `Origin`. Each refresh credential is single-use; presenting a used one revokes the session (`invalid_refresh_token`). The session lifetime is fixed and never extended.")
            .WithProblems(
                ApiProblems.InvalidRequest, ApiProblems.InvalidRefreshToken, ApiProblems.CsrfFailed, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.RateLimited, ApiProblems.ServiceUnavailable);

        auth.MapPost("/logout", LogoutAsync)
            .RequireAuthorization().WithName("Logout").Produces<ChangeReceipt>().WithBrowserCsrf()
            .WithSummary("Sign out and revoke the current session")
            .WithDescription("Bearer token. Browser sessions also need the allow-listed `Origin` and `X-Shahm-Csrf: 1` (the cookie is cleared); native sessions must not send `Origin`. Clients clear local credentials even when this fails. Never touches orders.")
            .WithProblems(
                ApiProblems.InvalidRequest, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.CsrfFailed, ApiProblems.ServiceUnavailable);

        auth.MapGet("/me", MeAsync)
            .RequireAuthorization().WithName("GetMe").Produces<MeDto>()
            .WithSummary("The signed-in account")
            .WithProblems(
                ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.ServiceUnavailable);
    }

    /// <summary>
    /// Revokes the caller's current session and its refresh family; clears the browser cookie.
    /// Never touches orders. Clients clear local credentials even if this returns 401.
    /// The transport contract is checked against the session's stored client type before anything
    /// changes: a browser session needs an allow-listed Origin and the CSRF header (else
    /// <c>403 csrf_failed</c>); the native Captain client must not send an Origin (else
    /// <c>400 invalid_request</c>). A rejected request leaves the session and refresh credential usable.
    /// </summary>
    private static async Task<IResult> LogoutAsync(HttpContext http, ShahmDbContext db, SessionStore sessions,
        AuditWriter audit, BrowserRequestGuard browser, TimeProvider clock)
    {
        var current = http.Current();
        if (ClientTypes.IsBrowser(current.ClientType))
        {
            if (!browser.PassesCsrf(http)) return ApiProblems.Result(ApiProblems.CsrfFailed, http);
        }
        else if (browser.HasOrigin(http))
        {
            return ApiProblems.Result(ApiProblems.InvalidRequest, http);
        }

        var ct = http.RequestAborted;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await sessions.LockUserAsync(current.UserId, ct);
        await sessions.RevokeSessionAsync(current.SessionId, RevocationReasons.Logout, ct);
        audit.Add(AuditTypes.Logout, AuditTypes.Success, actor: current.UserId, subject: current.UserId, session: current.SessionId);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        if (ClientTypes.IsBrowser(current.ClientType)) browser.ClearRefreshCookie(http);
        http.Response.Headers.CacheControl = "no-store";
        return TypedResults.Ok(new ChangeReceipt(current.UserId, clock.GetUtcNow()));
    }

    private static async Task<IResult> MeAsync(HttpContext http, ProfileReader profiles)
    {
        var current = http.Current();
        var account = await profiles.AccountAsync(current.UserId, http.RequestAborted);
        if (account is null) return ApiProblems.Result(ApiProblems.InvalidSession, http);
        http.Response.Headers.CacheControl = "no-store";
        return TypedResults.Ok(new MeDto(current.UserId, account.Value.Username, current.Role, account.Value.FullName, current.ClientType, current.ExpiresAt));
    }
}
