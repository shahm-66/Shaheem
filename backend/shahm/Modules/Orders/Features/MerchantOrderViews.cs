using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Dispatch.Infrastructure;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Security;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Orders.Features;

/// <summary>
/// The Merchant's view of an order and how the signed-in Merchant's branch is found: the effective status, and
/// only the Captain's first name (D-A96). Shared by <see cref="MerchantOrderEndpoints"/> and the Dispatch
/// cancellation command, so it lives outside any one HTTP endpoint class. Moved unchanged from
/// <see cref="MerchantOrderEndpoints"/> (architecture audit, 2026-12-14).
/// </summary>
internal static class MerchantOrderViews
{
    /// <summary>The signed-in Merchant's branch id, or null when the caller has no Merchant row.</summary>
    internal static Task<Guid?> OwnMerchantIdAsync(ShahmDbContext db, HttpContext http, CancellationToken ct)
    {
        var userId = http.Current().UserId;
        return db.Set<Merchant>().Where(m => m.UserId == userId).Select(m => (Guid?)m.Id).SingleOrDefaultAsync(ct);
    }

    /// <summary>
    /// The Merchant's view of <paramref name="o"/>; <paramref name="captainFirstName"/> comes from
    /// <see cref="CaptainFirstNamesAsync"/>. <paramref name="hasLiveOffer"/> feeds the effective status: reads
    /// pass the result of <see cref="OrderDispatchLock.OrdersWithLiveOfferAsync"/>; writes that just changed
    /// the order under its lock pass true, because their stored status is already current.
    /// </summary>
    internal static MerchantOrderDto ToMerchantDto(Order o, string? captainFirstName, bool hasLiveOffer = true) => new(
        o.Id, OrderReferences.Format(o.OrderNumber), OrderDispatchLock.EffectiveStatus(o.Status, hasLiveOffer), o.OrderKind, o.DestinationAreaId, o.DestinationLabelSnapshot,
        o.CustomerName, o.CustomerPhone, o.DeliveryNotes, o.DeliveryFeeFils, o.GoodsAmountFils, o.CreatedAt,
        captainFirstName, o.PickupArrivedAt, o.CancelledAt, o.Origin);

    /// <summary>
    /// First names of the Captains holding a live assignment on <paramref name="orderIds"/> (D-A96). Only the
    /// first word of the profile name is returned; a Captain without a profile name has none (never the username).
    /// </summary>
    internal static async Task<Dictionary<Guid, string?>> CaptainFirstNamesAsync(ShahmDbContext db, Guid[] orderIds, CancellationToken ct)
    {
        if (orderIds.Length == 0) return [];
        var rows = await (from a in db.Set<OrderAssignment>().AsNoTracking()
                          join p in db.Set<UserProfile>().AsNoTracking() on a.CaptainUserId equals p.UserId into profiles
                          from p in profiles.DefaultIfEmpty()
                          where orderIds.Contains(a.OrderId) && a.EndedAt == null
                          select new { a.OrderId, FullName = p != null ? p.FullName : null }).ToListAsync(ct);
        return rows.ToDictionary(r => r.OrderId, r => FirstName(r.FullName));
    }

    private static string? FirstName(string? fullName) =>
        string.IsNullOrWhiteSpace(fullName) ? null : fullName.Trim().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)[0];
}
