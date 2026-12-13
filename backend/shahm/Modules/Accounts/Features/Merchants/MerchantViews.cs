using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Catalogue.Domain;
using Shahm.Modules.Orders.Contracts;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Accounts.Features.Merchants;

/// <summary>
/// Projection shared by the Admin and Merchant reads. The pickup point is read whole and split into
/// latitude/longitude in memory, because PostGIS has no <c>ST_X</c>/<c>ST_Y</c> for geography. Labels
/// come from the catalogue in the same query; order totals come from the Orders module in one grouped
/// query for all rows (<see cref="IMerchantOrderReader"/>), never one query per branch.
/// </summary>
internal static class MerchantViews
{
    /// <summary>Raw row before the point is split into coordinates.</summary>
    internal sealed record Row(
        Guid MerchantId, Guid UserId, string Username, string StoreName, string? CategoryCode, bool CategorySelectable, string? CategoryLabel,
        string StorePhoneNumber, bool MerchantActive, bool LoginActive, Guid? PickupAreaId, Guid? GovernorateId,
        NetTopologySuite.Geometries.Point? Point, bool? PickupActive, DateTimeOffset? PickupUpdatedAt,
        string? AreaName, string? ParentAreaName, string? GovernorateName, DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt);

    private static IQueryable<Row> Rows(ShahmDbContext db, IQueryable<Merchant> source) =>
        from m in source
        join u in db.Users on m.UserId equals u.Id
        join p in db.Set<MerchantPickupLocation>() on m.Id equals p.MerchantId into pickups
        from p in pickups.DefaultIfEmpty()
        join a in db.Set<Area>() on p.AreaId equals a.Id into areas
        from a in areas.DefaultIfEmpty()
        join parent in db.Set<Area>() on a.ParentAreaId equals parent.Id into parents
        from parent in parents.DefaultIfEmpty()
        join g in db.Set<Governorate>() on a.GovernorateId equals g.Id into governorates
        from g in governorates.DefaultIfEmpty()
        select new Row(
            m.Id, m.UserId, u.UserName!, m.StoreName, m.CategoryCode,
            db.Set<MerchantCategory>().Any(c => c.Code == m.CategoryCode && c.IsSelectable),
            db.Set<MerchantCategory>().Where(c => c.Code == m.CategoryCode).Select(c => c.NameAr).FirstOrDefault(),
            m.StorePhoneNumber, m.IsActive, u.IsActive,
            p == null ? null : p.AreaId, a == null ? null : a.GovernorateId,
            p == null ? null : p.PickupPoint, p == null ? null : p.IsActive, p == null ? null : p.UpdatedAt,
            a == null ? null : a.NameAr, parent == null ? null : parent.NameAr, g == null ? null : g.NameAr,
            m.CreatedAt, m.UpdatedAt);

    private static AdminMerchantDto ToDto(Row r, IReadOnlyDictionary<Guid, MerchantOrderCounts> counts)
    {
        var orders = counts.GetValueOrDefault(r.MerchantId) ?? MerchantOrderCounts.None;
        var areaLabel = r.AreaName is null ? null : r.ParentAreaName is null ? r.AreaName : r.ParentAreaName + " › " + r.AreaName;
        return new(
            r.MerchantId, r.UserId, r.Username, r.StoreName, r.CategoryCode, r.CategorySelectable, r.StorePhoneNumber, r.MerchantActive, r.LoginActive,
            r.Point is null ? null : new PickupDto(r.PickupAreaId!.Value, r.GovernorateId!.Value, r.Point.Y, r.Point.X, r.PickupActive!.Value, r.PickupUpdatedAt!.Value),
            r.CreatedAt, r.UpdatedAt, r.CategoryLabel, r.Point is null ? null : areaLabel, r.Point is null ? null : r.GovernorateName, orders.Total, orders.Open);
    }

    /// <summary>All Merchants of <paramref name="source"/>, in no particular order; the directory owns the order (D-A119).</summary>
    public static async Task<List<AdminMerchantDto>> ListAsync(ShahmDbContext db, IMerchantOrderReader orders, IQueryable<Merchant> source, CancellationToken ct)
    {
        var rows = await Rows(db, source).ToListAsync(ct);
        var counts = await orders.CountsAsync([.. rows.Select(r => r.MerchantId)], ct);
        return [.. rows.Select(r => ToDto(r, counts))];
    }

    /// <summary>The single Merchant of <paramref name="source"/>, or null.</summary>
    public static async Task<AdminMerchantDto?> SingleOrDefaultAsync(ShahmDbContext db, IMerchantOrderReader orders, IQueryable<Merchant> source, CancellationToken ct)
    {
        if (await Rows(db, source).SingleOrDefaultAsync(ct) is not { } row) return null;
        return ToDto(row, await orders.CountsAsync([row.MerchantId], ct));
    }
}
