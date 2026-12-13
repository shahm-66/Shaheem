using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Orders.Contracts;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Hosting;
using Shahm.Platform.Paging;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Orders.Features;

/// <summary>
/// One order in an Admin branch order list: the stored snapshots (destination label, fee) and the
/// server status. No customer name, phone, notes or goods amount: this list only identifies orders.
/// <see cref="Origin"/> marks an Admin external order («طلب خارجي», R7).
/// </summary>
public sealed record AdminMerchantOrderDto(
    Guid OrderId, string OrderNumber, string Status, string OrderKind, string DestinationLabel, long DeliveryFeeFils, DateTimeOffset CreatedAt,
    string Origin);

/// <summary>
/// One page of a branch's orders, newest first. <see cref="Total"/> and <see cref="Open"/> are the
/// branch's totals (open = neither delivered nor cancelled), not only this page;
/// <see cref="ReturnedCount"/> counts this page's rows (D-A119).
/// </summary>
public sealed record AdminMerchantOrderPage(Guid MerchantId, IReadOnlyList<AdminMerchantOrderDto> Items, int Total, int Open, int Page, int PageSize, int ReturnedCount);

/// <summary>
/// <c>GET /api/v1/admin/merchants/{merchantId}/orders</c> (2026-12-08): the Admin's read of one branch's
/// persisted orders, for the Merchant drawer and the branch order list. Read only; dispatch and a
/// general Admin Orders console are separate work. The Merchant UUID selects the branch.
/// </summary>
public static class AdminMerchantOrderEndpoints
{
    /// <summary>Maps the route on the Admin group.</summary>
    public static void Map(RouteGroupBuilder admin) =>
        admin.MapGet("/merchants/{merchantId}/orders", ListAsync).WithTags("Admin merchants").WithName("ListMerchantOrders")
            .WithSummary("One branch's orders, newest first, at most ten per page, with the branch's total and open counts (page, pageSize)")
            .Produces<AdminMerchantOrderPage>()
            .WithProblems(ApiProblems.ValidationFailed, ApiProblems.AuthenticationRequired, ApiProblems.InvalidSession, ApiProblems.Forbidden,
                ApiProblems.NotFound, ApiProblems.ServiceUnavailable);

    private static async Task<IResult> ListAsync(string merchantId, HttpContext http, ShahmDbContext db, IMerchantOrderReader orders,
        CancellationToken ct, string? page = null, string? pageSize = null)
    {
        if (RequestHelpers.ParseId(merchantId, "merchantId", http, out var id) is { } invalid) return invalid;
        var errors = new Dictionary<string, string[]>();
        var pageNumber = TablePaging.ParsePage(page, errors);
        var size = TablePaging.ParsePositive(pageSize, TablePaging.PageSize, TablePaging.PageSize, "pageSize", errors);
        if (errors.Count > 0) return ApiProblems.Result(ApiProblems.ValidationFailed, http, errors);
        if (!await db.Set<Merchant>().AnyAsync(m => m.Id == id, ct)) return ApiProblems.Result(ApiProblems.NotFound, http);

        var counts = (await orders.CountsAsync([id], ct)).GetValueOrDefault(id) ?? MerchantOrderCounts.None;
        var items = await orders.PageAsync(id, pageNumber, size, ct);
        return TypedResults.Ok(new AdminMerchantOrderPage(id,
            [.. items.Select(o => new AdminMerchantOrderDto(o.OrderId, OrderReferences.Format(o.OrderNumber), o.Status, o.OrderKind, o.DestinationLabel, o.DeliveryFeeFils, o.CreatedAt, o.Origin))],
            counts.Total, counts.Open, pageNumber, size, items.Count));
    }
}
