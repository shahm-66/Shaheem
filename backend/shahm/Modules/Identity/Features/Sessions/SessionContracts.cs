using System.Text.Json.Serialization;

namespace Shahm.Modules.Identity.Features.Sessions;

/// <summary>Sign-in body. <c>clientType</c> selects the portal; it is validated against the account's role.</summary>
public sealed record LoginRequest(string? Username, string? Password, string? ClientType)
{
    /// <summary>Records print every property by default; a password must never reach a log that way.</summary>
    public override string ToString() => nameof(LoginRequest);
}

/// <summary>Native (Captain app) refresh body. Browsers send no body and use the refresh cookie instead.</summary>
public sealed record RefreshRequest(string? RefreshToken);

/// <summary>
/// Issued credentials. <c>refreshToken</c> is present only for the native Captain client; browser
/// clients receive it as an HTTP-only cookie and never see its value.
/// </summary>
public sealed record TokenResponse(
    string TokenType,
    string AccessToken,
    DateTimeOffset AccessTokenExpiresAt,
    DateTimeOffset SessionExpiresAt,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? RefreshToken,
    MeDto User);

/// <summary>The signed-in account, without tokens or password data.</summary>
public sealed record MeDto(Guid UserId, string Username, string Role, string? FullName, string ClientType, DateTimeOffset SessionExpiresAt);

/// <summary>Receipt for a state change.</summary>
public sealed record ChangeReceipt(Guid UserId, DateTimeOffset ChangedAt);
