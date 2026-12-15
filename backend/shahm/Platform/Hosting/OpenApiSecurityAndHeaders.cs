using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;
using Shahm.Modules.Accounts.Features.CaptainRegistration;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Problems;

namespace Shahm.Platform.Hosting;

/// <summary>
/// Publishes the session security scheme in the OpenAPI document. Bearer access tokens come from
/// <c>POST /api/v1/auth/login</c> or <c>/refresh</c>. The examples and the scheme carry no credential.
/// </summary>
internal sealed class OpenApiSecurityScheme : IOpenApiDocumentTransformer
{
    public const string BearerScheme = "bearer";

    public Task TransformAsync(OpenApiDocument document, OpenApiDocumentTransformerContext context, CancellationToken ct)
    {
        document.Components ??= new OpenApiComponents();
        document.Components.SecuritySchemes ??= new Dictionary<string, IOpenApiSecurityScheme>();
        document.Components.SecuritySchemes[BearerScheme] = new Microsoft.OpenApi.OpenApiSecurityScheme
        {
            Type = SecuritySchemeType.Http,
            Scheme = "bearer",
            BearerFormat = "JWT",
            Description = "Access token (15 minutes) from `POST /api/v1/auth/login` or `/refresh`. Every request is re-checked against the stored session. Browser portals keep it in memory only; the native Captain app keeps only the refresh token, in platform secure storage.",
        };
        return Task.CompletedTask;
    }
}

/// <summary>
/// Adds each operation's security requirement and the request headers its route metadata implies,
/// so the document and Swagger UI come from the same route metadata as the handlers:
/// <list type="bullet">
/// <item>routes without <see cref="IAllowAnonymous"/> need the Bearer token;</item>
/// <item>a route that can answer <c>invalid_idempotency_key</c> takes <c>Idempotency-Key</c>;</item>
/// <item>a route that can answer <c>invalid_registration_proof</c> takes the registration proof header;</item>
/// <item>a route marked <see cref="BrowserCsrfMetadata"/> takes the browser CSRF header.</item>
/// </list>
/// The Staging team-access header is deliberately not documented per operation: it is an environment
/// gate, not part of the API contract, and its token never belongs in a client or a shared spec.
/// </summary>
internal sealed class OpenApiOperationSecurityAndHeaders : IOpenApiOperationTransformer
{
    public Task TransformAsync(OpenApiOperation operation, OpenApiOperationTransformerContext context, CancellationToken ct)
    {
        var metadata = context.Description.ActionDescriptor.EndpointMetadata;
        var anonymous = metadata.OfType<IAllowAnonymous>().Any();
        if (!anonymous)
        {
            operation.Security =
            [
                new OpenApiSecurityRequirement { [new OpenApiSecuritySchemeReference(OpenApiSecurityScheme.BearerScheme, context.Document)] = [] },
            ];
        }

        var codes = metadata.OfType<ProblemCodesMetadata>().LastOrDefault()?.Kinds.Select(k => k.Code).ToHashSet() ?? [];
        if (codes.Contains(ApiProblems.InvalidIdempotencyKey.Code))
            AddHeader(operation, IdempotentCommandRunner.HeaderName, required: true, format: "uuid",
                "The client's operation id (a UUID). Repeat the same key and body to retry after a lost response; the server replays the first result with `Idempotent-Replayed: true`. A different body with the same key answers `idempotency_conflict`.");
        if (codes.Contains(ApiProblems.InvalidRegistrationProof.Code))
            AddHeader(operation, RegistrationProof.HeaderName, required: true, format: null,
                "Client-generated secret for this registration request: at least 32 random bytes, base64url, 43–128 characters. The server stores only its SHA-256 digest. Never log it.");
        if (metadata.OfType<BrowserCsrfMetadata>().Any())
            AddHeader(operation, "X-Shahm-Csrf", required: false, format: null,
                "`1` — required for `admin_web` and `merchant_web` sessions, together with an allow-listed `Origin`. The native Captain client sends neither.");
        return Task.CompletedTask;
    }

    private static void AddHeader(OpenApiOperation operation, string name, bool required, string? format, string description)
    {
        operation.Parameters ??= [];
        if (operation.Parameters.Any(p => p.In == ParameterLocation.Header && string.Equals(p.Name, name, StringComparison.OrdinalIgnoreCase))) return;
        operation.Parameters.Add(new OpenApiParameter
        {
            Name = name,
            In = ParameterLocation.Header,
            Required = required,
            Description = description,
            Schema = new OpenApiSchema { Type = JsonSchemaType.String, Format = format },
        });
    }
}

/// <summary>
/// Swagger UI over the generated <c>/openapi/v1.json</c>, served at <c>/swagger</c>. Mapped only in a local
/// development run (<see cref="LocalDevelopment"/>: Debug build, Development/Testing and the explicit opt-in, D-A128);
/// the environment name alone never maps it. Hosted servers never serve it; hosted browser access to Swagger UI needs
/// its own approval (docs/backend/STAGING_RENDER.md).
/// </summary>
internal static class SwaggerUiHosting
{
    public const string RoutePrefix = "swagger";

    public static void UseLocalSwaggerUi(this WebApplication app)
    {
        app.UseSwaggerUI(o =>
        {
            o.RoutePrefix = RoutePrefix;
            o.DocumentTitle = "SHAHM API — local";
            o.SwaggerEndpoint("/openapi/v1.json", "SHAHM API v1");
            // Never persist a pasted access token in the browser's storage.
            o.ConfigObject.PersistAuthorization = false;
            o.DisplayOperationId();
            o.DisplayRequestDuration();
            o.EnableTryItOutByDefault();
        });
    }
}
