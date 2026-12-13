using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Tracking.Contracts;
using Shahm.Platform.Audit;
using Shahm.Platform.Hosting;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Accounts.Features.CreateCaptain;

public sealed record CreateCaptainRequest(string? Username, string? Password, string? FullName, string? PhoneNumber)
{
    /// <summary>Records print every property by default; a password must never reach a log that way.</summary>
    public override string ToString() => nameof(CreateCaptainRequest);
}

/// <summary>Admin view of a Captain. Never includes password data or Admin notes.</summary>
public sealed record AdminCaptainDto(
    Guid UserId, string Username, string FullName, string PhoneNumber, bool IsActive, bool IsAvailable,
    long WalletBalanceFils, string WalletBalanceFilsExact, bool WalletAllowsNewWork, decimal? Rating, DateTimeOffset? RatedAt, DateTimeOffset CreatedAt, string CaptainNumber);

/// <summary>
/// <c>POST /api/v1/admin/captains</c>: one transaction creates the identity, Captain role, profile,
/// username reservation, Captain row, wallet (balance 0) and availability (unavailable), plus
/// audit. Any failure rolls back everything; <c>201</c> is returned only after commit.
/// </summary>
public static class CreateCaptainEndpoint
{
    private const string Command = "admin.captain.create";
    private const int MaxFullNameLength = 100;

    public static void Map(RouteGroupBuilder admin) =>
        admin.MapPost("/captains", HandleAsync)
            .WithTags("Admin captains").WithName("CreateCaptain").WithBodyLimit()
            .Produces<AdminCaptainDto>(StatusCodes.Status201Created)
            .WithProblems(
                ApiProblems.InvalidRequest, ApiProblems.ValidationFailed, ApiProblems.InvalidIdempotencyKey, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.UsernameUnavailable, ApiProblems.IdempotencyConflict, ApiProblems.ConcurrentUpdate, ApiProblems.PayloadTooLarge, ApiProblems.UnsupportedMediaType, ApiProblems.PasswordPolicyViolation, ApiProblems.ServiceUnavailable);

    private static async Task<IResult> HandleAsync(CreateCaptainRequest? body, HttpContext http, IdempotentCommandRunner runner,
        ShahmDbContext db, IAccountProvisioning identities, ICaptainWalletProvisioner wallets,
        ICaptainAvailabilityProvisioner availability, AuditWriter audit)
    {
        if (body is null) return ApiProblems.Result(ApiProblems.InvalidRequest, http);

        var username = UsernameRules.Canonicalize(body.Username);
        var fullName = body.FullName?.Trim() ?? "";
        var phone = PhoneNumbers.Normalize(body.PhoneNumber);
        var errors = new Dictionary<string, string[]>();
        if (UsernameRules.Validate(username) is { } usernameError) errors["username"] = [usernameError];
        if (string.IsNullOrEmpty(body.Password)) errors["password"] = ["password_required"];
        if (fullName.Length == 0) errors["fullName"] = ["full_name_required"];
        else if (fullName.Length > MaxFullNameLength) errors["fullName"] = ["full_name_too_long"];
        if (phone is null) errors["phoneNumber"] = ["phone_invalid"];
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);

        var actor = http.Current();
        var fingerprint = new { username = UsernameRules.Normalize(username), body.Password, fullName, phone };
        return await runner.RunAsync(http, actor.UserId, Command, fingerprint, async ct =>
        {
            var (identity, failure) = await identities.CreateAsync(username, body.Password!, ShahmRoles.Captain, fullName, actor.UserId, ct);
            if (failure is not null) return failure;

            var now = identity!.CreatedAt;
            var captain = new Captain { UserId = identity.UserId, PhoneNumber = phone!, CreatedAt = now, UpdatedAt = now };
            db.Add(captain);
            await wallets.ProvisionAsync(identity.UserId, now, ct);
            await availability.ProvisionAsync(identity.UserId, actor.UserId, now, ct);
            audit.Add(AuditTypes.AccountCreated, AuditTypes.Success, actor: actor.UserId, subject: identity.UserId, session: actor.SessionId,
                resourceType: "captain", resourceId: identity.UserId.ToString("D"));
            await db.SaveChangesAsync(ct);

            var dto = new AdminCaptainDto(identity.UserId, identity.Username, fullName, phone!, true, false, 0, "0", CaptainWalletRules.AllowsNewWork(0), null, null, now, CaptainNumbers.Format(captain.CaptainNumber));
            return new CommandSuccess(StatusCodes.Status201Created, dto, $"/api/v1/admin/captains/{identity.UserId:D}");
        });
    }
}
