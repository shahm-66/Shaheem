using Microsoft.EntityFrameworkCore.Diagnostics;
using System.Net;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Options;
using Shahm.Modules.Accounts.Features.CaptainRegistration;
using Shahm.Modules.Accounts.Features.Captains;
using Shahm.Modules.Accounts.Features.CreateCaptain;
using Shahm.Modules.Accounts.Features.Merchants;
using Shahm.Modules.Catalogue.Features;
using Shahm.Modules.Catalogue.Infrastructure;
using Shahm.Modules.Dispatch.Domain;
using Shahm.Modules.Dispatch.Features;
using Shahm.Modules.Dispatch.Infrastructure;
using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Finance.Features;
using Shahm.Modules.Finance.Infrastructure;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Features.AdminAccounts;
using Shahm.Modules.Identity.Features.Sessions;
using Shahm.Modules.Identity.Infrastructure;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Locations;
using Shahm.Modules.Locations.Features;
using Shahm.Modules.Locations.Infrastructure;
using Shahm.Modules.Orders;
using Shahm.Modules.Orders.Contracts;
using Shahm.Modules.Orders.Features;
using Shahm.Modules.Orders.Infrastructure;
using Shahm.Modules.Pricing.Features;
using Shahm.Modules.Tracking.Contracts;
using Shahm.Modules.Tracking.Features;
using Shahm.Modules.Tracking.Infrastructure;
using Shahm.Platform.Audit;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Observability;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Platform.Hosting;

/// <summary>Composition root: service registration and the HTTP pipeline. Migrations never run here.</summary>
public static class ShahmApplication
{
    public const string BrowserCorsPolicy = "browser-portals";

    /// <summary>Database, Identity and module services shared by the API and the operator commands.</summary>
    public static IServiceCollection AddShahmCore(this IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("Shahm");
        if (string.IsNullOrWhiteSpace(connectionString))
            throw new InvalidOperationException("ConnectionStrings:Shahm is not configured (use user secrets or the deployment secret store).");

        services.AddSingleton(TimeProvider.System);
        // Identity's email/phone columns are deliberately ignored (no email or phone sign-in in V1),
        // so EF's "mapped then ignored" model warning is expected and suppressed.
        // Counts committed order events and audited refusals for ShahmTelemetry (tags: fixed words only).
        services.AddSingleton<CommittedEventsInterceptor>();
        // D-P65 fail-closed gate for real orders: the route filter and this persistence backstop share one rule.
        // B1 (2026-12-15): every layer must prove a local synthetic setup; see RealOrderGate.
        services.AddHttpContextAccessor();
        services.AddSingleton<SyntheticDatabaseMarker>();
        services.AddSingleton<RealOrderGate>();
        services.AddSingleton<RealOrderWriteGuard>();
        services.AddDbContext<ShahmDbContext>((sp, o) => o
            .UseNpgsql(connectionString, n => n.MigrationsHistoryTable("__ef_migrations_history", "system").UseNetTopologySuite())
            .UseSnakeCaseNamingConvention()
            .AddInterceptors(sp.GetRequiredService<RealOrderWriteGuard>(), sp.GetRequiredService<CommittedEventsInterceptor>())
            // EF's own failure events log the exception message, which can carry key values; the API's exception handler logs
            // a safe line instead (route template, trace id, types, SQLSTATE, constraint, frames; F6, 2026-12-15).
            .ConfigureWarnings(w => w
                .Ignore(CoreEventId.MappedPropertyIgnoredWarning)
                .Ignore(CoreEventId.SaveChangesFailed, CoreEventId.QueryIterationFailed, RelationalEventId.CommandError)));

        // Our normalizer must be registered before AddIdentityCore (which only TryAdds the default).
        services.AddSingleton<ILookupNormalizer, ShahmLookupNormalizer>();
        services.AddIdentityCore<ShahmUser>(o =>
            {
                o.User.AllowedUserNameCharacters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.";
                o.User.RequireUniqueEmail = false;
                // Password rules live in PasswordPolicy (create/reset only); Identity only hashes.
                o.Password.RequiredLength = 1;
                o.Password.RequireDigit = false;
                o.Password.RequireLowercase = false;
                o.Password.RequireUppercase = false;
                o.Password.RequireNonAlphanumeric = false;
                o.Password.RequiredUniqueChars = 1;
                o.Lockout.AllowedForNewUsers = true;
                o.Stores.SchemaVersion = IdentitySchemaVersions.Version1;
            })
            .AddRoles<ShahmRole>()
            .AddEntityFrameworkStores<ShahmDbContext>();
        services.AddOptions<IdentityOptions>().Configure<IOptions<AuthOptions>>((identity, auth) =>
        {
            identity.Lockout.MaxFailedAccessAttempts = auth.Value.Lockout.MaxFailedAttempts;
            identity.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(auth.Value.Lockout.LockoutMinutes);
        });

        services.AddOptions<AuthOptions>().Bind(configuration.GetSection(AuthOptions.Section));
        services.AddScoped<IAccountProvisioning, AccountProvisioning>();
        services.AddScoped<ICaptainWalletProvisioner, CaptainWalletProvisioner>();
        services.AddScoped<ICaptainWorkEligibility, CaptainWorkEligibility>();
        services.AddScoped<ICaptainAvailabilityProvisioner, CaptainAvailabilityProvisioner>();
        services.AddScoped<ICaptainActiveDeliveryReader, AssignmentActiveDeliveryReader>();
        services.AddScoped<IMerchantOrderReader, MerchantOrderReader>();
        services.AddOptions<OrderOptions>().Bind(configuration.GetSection(OrderOptions.Section)).ValidateOnStart();
        services.AddSingleton<IValidateOptions<OrderOptions>, OrderOptionsValidator>();
        services.AddOptions<DispatchOptions>().Bind(configuration.GetSection(DispatchOptions.Section)).ValidateOnStart();
        services.AddSingleton<IValidateOptions<DispatchOptions>, DispatchOptionsValidator>();
        services.AddScoped<CaptainDispatchEligibility>();
        services.AddScoped<AuditWriter>();
        services.AddScoped<AreaNames>();
        services.AddScoped<SessionStore>();
        services.AddScoped<ProfileReader>();
        return services;
    }

    public static WebApplicationBuilder AddShahmApi(this WebApplicationBuilder builder)
    {
        var services = builder.Services;
        services.AddShahmCore(builder.Configuration);
        services.AddSingleton<IValidateOptions<AuthOptions>, AuthOptionsValidator>();
        services.AddOptions<AuthOptions>().ValidateOnStart();
        services.AddOptions<TeamAccessOptions>().Bind(builder.Configuration.GetSection(TeamAccessOptions.Section)).ValidateOnStart();
        services.AddSingleton<IValidateOptions<TeamAccessOptions>, TeamAccessOptionsValidator>();
        services.AddSingleton<TeamAccessGate>();
        var auth = builder.Configuration.GetSection(AuthOptions.Section).Get<AuthOptions>() ?? new AuthOptions();

        services.AddSingleton<PasswordPolicy>();
        services.AddSingleton<AccessTokenIssuer>();
        services.AddSingleton<BrowserRequestGuard>();
        services.AddSingleton<LoginThrottle>();
        services.AddSingleton<DummyPasswordHash>();
        services.AddSingleton<CommandFingerprint>();
        services.AddScoped<IdempotentCommandRunner>();
        services.AddScoped<LoginHandler>();
        services.AddScoped<RefreshHandler>();
        services.AddSingleton<RegistrationHashGate>();

        // Address of a tapped map point (D-A124): server-side key, per-Admin limit, nothing stored.
        services.AddOptions<MapsOptions>().Bind(builder.Configuration.GetSection(MapsOptions.Section)).ValidateOnStart();
        services.AddSingleton<IValidateOptions<MapsOptions>, MapsOptionsValidator>();
        services.AddSingleton<PointAddressThrottle>();
        GoogleGeocodingAddressProvider.Register(services);

        services.AddProblemDetails();
        services.AddExceptionHandler<ShahmExceptionHandler>();
        services.Configure<RouteHandlerOptions>(o => o.ThrowOnBadRequest = true);

        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer();
        services.AddSingleton<IConfigureOptions<JwtBearerOptions>, SessionAuthentication.ConfigureJwt>();
        services.AddAuthorizationBuilder()
            .AddPolicy(ShahmRoles.Admin, p => p.RequireAuthenticatedUser().RequireRole(ShahmRoles.Admin))
            .AddPolicy(ShahmRoles.Merchant, p => p.RequireAuthenticatedUser().RequireRole(ShahmRoles.Merchant))
            .AddPolicy(ShahmRoles.Captain, p => p.RequireAuthenticatedUser().RequireRole(ShahmRoles.Captain));

        services.AddCors(o => o.AddPolicy(BrowserCorsPolicy, p => p
            .WithOrigins(auth.Browser.AllowedOrigins)
            .AllowCredentials()
            .WithMethods("GET", "POST", "PUT", "PATCH", "DELETE")
            .WithHeaders("Content-Type", "Authorization", IdempotentCommandRunner.HeaderName, auth.Browser.CsrfHeaderName)
            .WithExposedHeaders("Retry-After", IdempotentCommandRunner.ReplayHeaderName, "Location")));

        services.AddRateLimiter(o =>
        {
            var limits = auth.RateLimits;
            o.AddPolicy(SessionEndpoints.LoginRateLimit, http => PerAddress(http, limits.LoginPerIpPermits, limits.WindowSeconds));
            o.AddPolicy(SessionEndpoints.RefreshRateLimit, http => PerAddress(http, limits.RefreshPerIpPermits, limits.WindowSeconds));
            // Registration limits are separate from sign-in, so neither flow can exhaust the other's budget.
            o.AddPolicy(CaptainRegistrationEndpoints.SubmitRateLimit, http => PerAddress(http, limits.RegistrationPerIpPermits, limits.WindowSeconds));
            o.AddPolicy(CaptainRegistrationEndpoints.StatusRateLimit, http => PerAddress(http, limits.RegistrationStatusPerIpPermits, limits.WindowSeconds));
            o.OnRejected = async (ctx, _) =>
            {
                if (ctx.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retry))
                    ctx.HttpContext.Response.Headers.RetryAfter = ((int)Math.Ceiling(retry.TotalSeconds)).ToString();
                await ApiProblems.WriteAsync(ctx.HttpContext, ApiProblems.RateLimited);
            };
        });

        // Only explicitly configured immediate proxies may set the client address or scheme
        // (Network:TrustedProxies). With none configured, forwarded headers are not processed.
        var trustedProxies = TrustedProxies.Read(builder.Configuration);
        services.Configure<ForwardedHeadersOptions>(o => TrustedProxies.Configure(o, trustedProxies));

        // Readiness = connectivity on every probe + schema/permission check until it first passes (then cached).
        // Liveness runs no check at all. See docs/backend/OPERATIONS.md.
        services.AddSingleton<SchemaReadinessState>();
        services.AddHealthChecks()
            .AddCheck<PostgresHealthCheck>("postgresql", HealthStatus.Unhealthy, ["ready"])
            .AddCheck<SchemaReadinessHealthCheck>("schema", HealthStatus.Unhealthy, ["ready"]);
        services.AddOpenApi(o => o
            .AddDocumentTransformer<OpenApiErrorMatrix>()
            .AddDocumentTransformer<OpenApiSecurityScheme>()
            .AddOperationTransformer<OpenApiOperationErrorCodes>()
            .AddOperationTransformer<OpenApiOperationSecurityAndHeaders>()
            .AddSchemaTransformer<ExactFilsAmountSchema>());
        return builder;
    }

    public static WebApplication UseShahmApi(this WebApplication app)
    {
        // Unsafe hosted configurations (a Debug build outside Development/Testing, local opt-ins on a Release build,
        // hosted OpenAPI in Production, non-HTTPS browser origins) stop the process here (D-A128).
        HostedConfigurationGuard.ThrowIfUnsafe(app.Environment, app.Configuration, app.Services);
        var localRefusals = LocalDevelopment.Refusals(app.Services);
        var localDevelopment = localRefusals.Count == 0;
        app.Logger.LogInformation("Build {Build}; environment {Environment}; local development mode {LocalDevelopment}.",
            LocalDevelopment.BuildConfiguration, app.Environment.EnvironmentName, localDevelopment ? "on" : $"off ({string.Join(", ", localRefusals)})");
        var teamAccess = app.Services.GetRequiredService<IOptions<TeamAccessOptions>>().Value.IsActive(app.Services);
        // D-A129: the configured listeners were checked before start; after start the addresses the server really bound
        // are checked again. A local run that ended up reachable beyond loopback stops instead of serving.
        if (localDevelopment && LocalDevelopment.IsNetworkServer(app.Services))
            app.Lifetime.ApplicationStarted.Register(() =>
            {
                var bound = app.Services.GetRequiredService<Microsoft.AspNetCore.Hosting.Server.IServer>().Features
                    .Get<Microsoft.AspNetCore.Hosting.Server.Features.IServerAddressesFeature>()?.Addresses.ToArray() ?? [];
                if (LocalDevelopment.ListensOnLoopbackOnly(bound)) return;
                app.Logger.LogCritical("Local development mode stopped: the server listens beyond loopback.");
                app.Lifetime.StopApplication();
            });
        // Created now (not on the first order) so its startup line states the refusing layers before any request.
        app.Services.GetRequiredService<RealOrderGate>();
        // First in the pipeline, so trusted client address and scheme reach HSTS/HTTPS handling,
        // CORS, rate limiting and authentication alike. Not added at all without trusted proxies.
        if (TrustedProxies.Read(app.Configuration).Count > 0) app.UseForwardedHeaders();
        app.UseExceptionHandler();
        app.UseStatusCodePages(StatusCodeProblems.WriteAsync);
        // Team access (required everywhere but a local development run and Production) runs before routing, CORS,
        // rate limiting and authentication, so nothing but the health endpoints is reachable without a team token.
        if (teamAccess) app.UseMiddleware<TeamAccessMiddleware>();
        // HSTS in every environment (D-A128). The header goes only on HTTPS answers, and the middleware's default
        // exclusions (localhost, 127.0.0.1, [::1]) keep it off loopback, so local HTTP development is unaffected.
        app.UseHsts();
        app.UseRouting();
        app.UseMiddleware<BodyLimitMiddleware>();
        app.UseCors(BrowserCorsPolicy);
        app.UseRateLimiter();
        app.UseAuthentication();
        app.UseAuthorization();

        app.MapHealthChecks("/health/live", new() { Predicate = _ => false }).AllowAnonymous();
        app.MapHealthChecks("/health/ready", new() { Predicate = c => c.Tags.Contains("ready") }).AllowAnonymous();
        // OpenAPI (D-A128): a local development run, or a hosted server that explicitly sets
        // OpenApi:ServeBehindTeamAccess while the team access gate protects it (never Production; refused at startup).
        // The environment name alone never exposes it.
        if (localDevelopment || (teamAccess && LocalDevelopment.IsTrue(app.Configuration[HostedConfigurationGuard.OpenApiBehindTeamAccessKey])))
            app.MapOpenApi("/openapi/{documentName}.json").AllowAnonymous();
        // Swagger UI (static page over that document): a local development run only. Hosted servers never serve it;
        // hosted browser access needs its own approval.
        if (localDevelopment) app.UseLocalSwaggerUi();

        // Deny by default: every API route needs an authenticated session unless it opts out
        // (login and refresh). Unknown routes still answer 404.
        var api = app.MapGroup("/api/v1").RequireAuthorization();
        // Answers are per account and can carry precise locations or customer data, so no browser or
        // proxy may keep a copy (D-A123). Set before the handler runs, so refusals carry it too.
        api.AddEndpointFilter((context, next) =>
        {
            context.HttpContext.Response.Headers.CacheControl = "no-store";
            return next(context);
        });
        SessionEndpoints.Map(api);

        var admin = api.MapGroup("/admin").RequireAuthorization(ShahmRoles.Admin);
        AdminAccountEndpoints.Map(admin);
        // Account creation is gated. Captains normally start with self-registration and an Admin
        // decision (D-A103), mapped where username reservations are authorized outside Staging. Direct
        // Admin creation of an active Captain remains only as the confined operator/test path
        // (local-test, and Staging with its separate provisioning authorization). Merchant creation
        // keeps the provisioning switch, except in Staging, whose authorization is scoped to Captains.
        var authOptions = app.Services.GetRequiredService<IOptions<AuthOptions>>().Value;
        if (authOptions.DirectCaptainProvisioningEnabled)
            CreateCaptainEndpoint.Map(admin);
        if (authOptions.CaptainRegistrationEnabled)
        {
            CaptainRegistrationEndpoints.Map(api);
            AdminCaptainRegistrationEndpoints.Map(admin);
        }
        AdminCaptainEndpoints.Map(admin);
        WalletEndpoints.Map(admin);
        CatalogueEndpoints.Map(admin);
        AreaBundleEndpoints.Map(admin);
        AdminMerchantEndpoints.Map(admin, authOptions.MerchantProvisioningEnabled);
        PricingEndpoints.MapAdmin(admin);
        AdminMerchantOrderEndpoints.Map(admin);
        AdminDispatchEndpoints.Map(admin);
        AdminCaptainEligibilityEndpoint.Map(admin);
        AdminExternalOrderEndpoints.Map(admin);
        AdminPointAddressEndpoint.Map(admin);

        var merchant = api.MapGroup("/merchant").RequireAuthorization(ShahmRoles.Merchant);
        MerchantAccountEndpoint.Map(merchant);
        PricingEndpoints.MapMerchant(merchant);
        MerchantOrderEndpoints.Map(merchant);
        OrderLifecycleEndpoints.MapMerchant(merchant);

        var captain = api.MapGroup("/captain").RequireAuthorization(ShahmRoles.Captain);
        CaptainProfileEndpoint.Map(captain);
        CaptainOrderEndpoints.Map(captain);
        CaptainOfferEndpoints.Map(captain);
        OrderLifecycleEndpoints.MapCaptain(captain);
        CaptainTrackingEndpoints.Map(captain);
        return app;
    }

    private static RateLimitPartition<string> PerAddress(HttpContext http, int permits, int windowSeconds) =>
        RateLimitPartition.GetFixedWindowLimiter(http.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = permits,
            Window = TimeSpan.FromSeconds(windowSeconds),
            QueueLimit = 0,
        });
}
