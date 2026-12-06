using Shahm.Platform.Problems;

namespace Shahm.Platform.Hosting;

/// <summary>Marks an endpoint with a maximum request body size.</summary>
public sealed record BodyLimitMetadata(long MaxBytes);

/// <summary>The stable problem codes one endpoint can return; published per operation in OpenAPI.</summary>
public sealed record ProblemCodesMetadata(IReadOnlyList<ProblemKind> Kinds);

/// <summary>
/// Marks a session route whose browser variant needs the CSRF header (refresh and logout). Used to
/// document the header in OpenAPI; the check itself stays in the handlers.
/// </summary>
public sealed record BrowserCsrfMetadata;

/// <summary>Endpoint conventions shared by all modules.</summary>
public static class EndpointConventions
{
    /// <summary>Auth and account command bodies are small; 16 KiB is ample and bounds abuse.</summary>
    public const long DefaultBodyLimit = 16 * 1024;

    public static TBuilder WithBodyLimit<TBuilder>(this TBuilder builder, long maxBytes = DefaultBodyLimit)
        where TBuilder : IEndpointConventionBuilder =>
        builder.WithMetadata(new BodyLimitMetadata(maxBytes));

    /// <summary>Documents that browser sessions must send the CSRF header on this route (<see cref="BrowserCsrfMetadata"/>).</summary>
    public static RouteHandlerBuilder WithBrowserCsrf(this RouteHandlerBuilder builder) =>
        builder.WithMetadata(new BrowserCsrfMetadata());

    /// <summary>
    /// Declares the route's error mapping: one RFC 9457 response per distinct status, plus the exact
    /// stable codes (as <see cref="ProblemCodesMetadata"/>, published as <c>x-shahm-error-codes</c>).
    /// </summary>
    public static RouteHandlerBuilder WithProblems(this RouteHandlerBuilder builder, params ProblemKind[] kinds)
    {
        foreach (var status in kinds.Select(k => k.Status).Distinct().Order()) builder.ProducesProblem(status);
        return builder.WithMetadata(new ProblemCodesMetadata(kinds));
    }
}

/// <summary>
/// Enforces <see cref="BodyLimitMetadata"/> before model binding. Declared lengths are rejected up
/// front; chunked bodies are capped through the server's max-body-size feature (Kestrel), which
/// raises a 413 that the exception handler maps to <c>payload_too_large</c>.
/// </summary>
public sealed class BodyLimitMiddleware(RequestDelegate next)
{
    public Task InvokeAsync(HttpContext http)
    {
        if (http.GetEndpoint()?.Metadata.GetMetadata<BodyLimitMetadata>() is { } limit)
        {
            if (http.Request.ContentLength > limit.MaxBytes)
                return ApiProblems.WriteAsync(http, ApiProblems.PayloadTooLarge);
            if (http.Features.Get<Microsoft.AspNetCore.Http.Features.IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } feature)
                feature.MaxRequestBodySize = limit.MaxBytes;
        }
        return next(http);
    }
}

/// <summary>Turns bare framework status codes (unknown route, wrong method, media type) into problems.</summary>
public static class StatusCodeProblems
{
    public static async Task WriteAsync(Microsoft.AspNetCore.Diagnostics.StatusCodeContext context)
    {
        var http = context.HttpContext;
        var kind = http.Response.StatusCode switch
        {
            StatusCodes.Status400BadRequest => ApiProblems.InvalidRequest,
            StatusCodes.Status404NotFound => ApiProblems.NotFound,
            StatusCodes.Status405MethodNotAllowed => ApiProblems.MethodNotAllowed,
            StatusCodes.Status413PayloadTooLarge => ApiProblems.PayloadTooLarge,
            StatusCodes.Status415UnsupportedMediaType => ApiProblems.UnsupportedMediaType,
            _ => null,
        };
        if (kind is not null) await ApiProblems.WriteAsync(http, kind);
    }
}
