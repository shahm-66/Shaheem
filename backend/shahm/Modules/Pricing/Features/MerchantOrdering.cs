using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Catalogue.Domain;
using Shahm.Modules.Pricing.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Pricing.Features;

/// <summary>
/// A branch's current ordering state for one destination. <see cref="Destination"/> is null when the branch
/// cannot be ordered to there; <see cref="Blockers"/> are the reasons that stop the branch altogether.
/// </summary>
internal sealed record OrderingState(bool Available, IReadOnlyList<string> Blockers, DestinationDto? Destination, MerchantPickupLocation? Pickup);

/// <summary>
/// Which destinations a Merchant can be ordered to (D-A95): an active area chain, coverage and an active
/// positive price, plus the branch's own blockers. The one query behind the pricing table, the option lists,
/// the destinations read and order eligibility. Owned here, not by <see cref="PricingEndpoints"/>, because the
/// Orders module evaluates it for quotes and order creation; the endpoints only adapt it to HTTP.
/// Moved unchanged from <see cref="PricingEndpoints"/> (architecture audit, 2026-12-14).
/// </summary>
internal static class MerchantOrdering
{
    /// <summary>A pricing row inside the query; member-initialized so EF can filter, count and sort on it.</summary>
    internal sealed class PricingRow
    {
        public Guid AreaId { get; init; }
        public Guid GovernorateId { get; init; }
        public Guid? ParentAreaId { get; init; }
        public string Label { get; init; } = "";
        public bool AreaActive { get; init; }
        public bool Covered { get; init; }
        public long? DeliveryFeeFils { get; init; }
        public bool? PriceActive { get; init; }
        public bool Orderable { get; init; }
    }

    /// <summary>
    /// The one query behind the pricing table, the option lists and order eligibility: an area is orderable
    /// only with an active area chain, coverage and an active positive price (D-A95).
    /// </summary>
    internal static IQueryable<PricingRow> PricingRows(ShahmDbContext db, Guid merchantId) =>
        from d in Destinations(db)
        join p in db.Set<MerchantAreaPrice>().AsNoTracking().Where(p => p.MerchantId == merchantId) on d.AreaId equals p.AreaId into prices
        from p in prices.DefaultIfEmpty()
        let covered = db.Set<MerchantAreaCoverage>().Any(c => c.MerchantId == merchantId && c.AreaId == d.AreaId)
        select new PricingRow
        {
            AreaId = d.AreaId, GovernorateId = d.GovernorateId, ParentAreaId = d.ParentAreaId, Label = d.Label, AreaActive = d.ChainActive,
            Covered = covered, DeliveryFeeFils = p == null ? null : p.DeliveryFeeFils, PriceActive = p == null ? null : p.IsActive,
            Orderable = d.ChainActive && covered && p != null && p.IsActive && p.DeliveryFeeFils > 0,
        };

    /// <summary>
    /// A destination with its display label and whether the area, its parent and its governorate are
    /// all active. A property-initialized class (not a positional record) so EF can filter on it.
    /// </summary>
    internal sealed class DestinationRow
    {
        /// <summary>Destination id.</summary>
        public Guid AreaId { get; init; }
        /// <summary>Governorate of the destination.</summary>
        public Guid GovernorateId { get; init; }
        /// <summary>Parent area for a subdivision; null for a top-level area.</summary>
        public Guid? ParentAreaId { get; init; }
        /// <summary>Display label, for example «خلدا › الحي الشرقي».</summary>
        public string Label { get; init; } = "";
        /// <summary>True when the area, its parent (if any) and its governorate are all active.</summary>
        public bool ChainActive { get; init; }
    }

    internal static IQueryable<DestinationRow> Destinations(ShahmDbContext db) =>
        from a in db.Set<Area>().AsNoTracking()
        join g in db.Set<Governorate>() on a.GovernorateId equals g.Id
        join p in db.Set<Area>() on a.ParentAreaId equals p.Id into parents
        from p in parents.DefaultIfEmpty()
        select new DestinationRow
        {
            AreaId = a.Id,
            GovernorateId = a.GovernorateId,
            ParentAreaId = a.ParentAreaId,
            // «خلدا › الحي الشرقي»: the label Merchant, Captain and Admin all see (web areaLabel).
            Label = p == null ? a.NameAr : p.NameAr + " › " + a.NameAr,
            ChainActive = a.IsActive && g.IsActive && (p == null || p.IsActive),
        };

    /// <summary>Blocker of a branch that no destination can be ordered to.</summary>
    internal const string NoOrderableDestination = "no_orderable_destination";

    internal static DestinationDto ToDestination(PricingRow r) => new(r.AreaId, r.Label, r.DeliveryFeeFils!.Value);

    /// <summary>The blockers of the branch itself (commercial activity, then the pickup point), and its pickup point.</summary>
    internal static async Task<(List<string> Blockers, MerchantPickupLocation? Pickup)> BranchBlockersAsync(ShahmDbContext db, Merchant merchant, CancellationToken ct)
    {
        var blockers = new List<string>();
        if (!merchant.IsActive) blockers.Add("merchant_inactive");
        var pickup = await db.Set<MerchantPickupLocation>().AsNoTracking().SingleOrDefaultAsync(p => p.MerchantId == merchant.Id, ct);
        if (pickup is null) blockers.Add("pickup_missing");
        else if (!pickup.IsActive) blockers.Add("pickup_inactive");
        return (blockers, pickup);
    }

    /// <summary>
    /// Whether <paramref name="merchant"/> can be ordered to <paramref name="areaId"/> now, for quotes and order
    /// creation. It is the rule of the destinations read (the same <c>Orderable</c> predicate and blockers,
    /// computed and never stored), but reads only that area. Only when the area is not orderable does a
    /// separate existence check tell "this area" apart from "no area at all".
    /// </summary>
    internal static async Task<OrderingState> EvaluateAsync(ShahmDbContext db, Merchant merchant, Guid areaId, CancellationToken ct)
    {
        var (blockers, pickup) = await BranchBlockersAsync(db, merchant, ct);
        var orderable = PricingRows(db, merchant.Id).Where(r => r.Orderable);
        var row = await orderable.SingleOrDefaultAsync(r => r.AreaId == areaId, ct);
        if (row is null && !await orderable.AnyAsync(ct)) blockers.Add(NoOrderableDestination);
        return new OrderingState(blockers.Count == 0, blockers, row is null ? null : ToDestination(row), pickup);
    }
}
