using System.Net;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Identity.Domain;

namespace Shahm.IntegrationTests;

/// <summary>
/// Calls every mapped role route as every other role. The routes come from the running host, so a new
/// endpoint outside its role group fails here without anyone adding it to a list.
/// </summary>
public sealed class AuthorizationMatrixTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    [Fact]
    public async Task Every_role_route_refuses_anonymous_callers_and_the_other_roles()
    {
        var tokens = new Dictionary<string, string>
        {
            ["admin"] = (await factory.AdminAsync()).AccessToken,
            ["merchant"] = await TokenAsync(ShahmRoles.Merchant, ClientTypes.MerchantWeb),
            ["captain"] = await TokenAsync(ShahmRoles.Captain, ClientTypes.CaptainMobile),
        };
        var routes = RoleRoutes();
        Assert.All(tokens.Keys, role => Assert.Contains(routes, r => r.Role == role));

        var leaks = new List<string>();
        using var client = factory.Client();
        foreach (var (role, method, path) in routes)
        {
            using var anonymous = await client.SendAsync(new HttpRequestMessage(method, path));
            if (anonymous.StatusCode != HttpStatusCode.Unauthorized) leaks.Add($"{method} {path} anonymous: {(int)anonymous.StatusCode}");
            foreach (var (caller, token) in tokens.Where(t => t.Key != role))
            {
                var result = await factory.CallAsync(method, path, token);
                if (result.Status != HttpStatusCode.Forbidden) leaks.Add($"{method} {path} as {caller}: {(int)result.Status}");
            }
        }
        Assert.Empty(leaks);
    }

    [Fact]
    public void Only_the_known_routes_are_anonymous()
    {
        var open = factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()
            .Where(e => Path(e).StartsWith("/api/", StringComparison.Ordinal) && e.Metadata.GetMetadata<IAllowAnonymous>() is not null)
            .Select(Path).Distinct().Order();
        Assert.Equal(
            ["/api/v1/auth/login", "/api/v1/auth/refresh", "/api/v1/captain/registration-requests", "/api/v1/captain/registration-requests/{requestId}/status"], open);
    }

    private async Task<string> TokenAsync(string role, string clientType)
    {
        var username = ApiClient.NewUsername("mx");
        await factory.SeedAccountAsync(role, username);
        using var client = factory.Client();
        return (await client.LoginAsync(username, ApiClient.StrongPassword, clientType)).AccessToken;
    }

    private List<(string Role, HttpMethod Method, string Path)> RoleRoutes() =>
        [.. from e in factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()
            let path = Path(e)
            let role = Regex.Match(path, "^/api/v1/(admin|merchant|captain)/")
            where role.Success && e.Metadata.GetMetadata<IAllowAnonymous>() is null
            from method in e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods ?? []
            select (role.Groups[1].Value, new HttpMethod(method), Regex.Replace(path, @"\{[^}]+\}", Guid.NewGuid().ToString("D")))];

    private static string Path(RouteEndpoint endpoint) => "/" + endpoint.RoutePattern.RawText!.Trim('/');
}
