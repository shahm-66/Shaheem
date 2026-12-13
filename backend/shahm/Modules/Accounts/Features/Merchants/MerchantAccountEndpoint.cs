using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Orders.Contracts;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Hosting;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Accounts.Features.Merchants;

/// <summary>The signed-in Merchant's own account. No Admin-only data and no credentials.</summary>
public sealed record MerchantAccountDto(Guid MerchantId, string Username, string StoreName, string? CategoryCode, string StorePhoneNumber, bool MerchantActive, PickupDto? Pickup, string UserNumber);

/// <summary><c>GET /api/v1/merchant/account</c>: ownership comes only from the session's user id.</summary>
public static class MerchantAccountEndpoint
{
    /// <summary>Maps the route on the Merchant group.</summary>
    public static void Map(RouteGroupBuilder merchant) =>
        merchant.MapGet("/account", GetAsync).WithTags("Merchant").WithName("GetOwnMerchantAccount").Produces<MerchantAccountDto>()
            .WithProblems(ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden, ApiProblems.NotFound, ApiProblems.ServiceUnavailable);

    private static async Task<IResult> GetAsync(HttpContext http, ShahmDbContext db, IMerchantOrderReader orders, CancellationToken ct)
    {
        var userId = http.Current().UserId;
        var admin = await MerchantViews.SingleOrDefaultAsync(db, orders, db.Set<Merchant>().AsNoTracking().Where(m => m.UserId == userId), ct);
        if (admin is null) return ApiProblems.Result(ApiProblems.NotFound, http);
        // The user's own display number (Slice B §3); shown only in the own-account view.
        var userNumber = await db.Users.Where(u => u.Id == userId).Select(u => u.UserNumber).SingleAsync(ct);
        return TypedResults.Ok(new MerchantAccountDto(admin.MerchantId, admin.Username, admin.StoreName, admin.CategoryCode, admin.StorePhoneNumber,
            admin.MerchantActive, admin.Pickup, OrderReferences.FormatUser(userNumber)));
    }
}
