using Shahm.Modules.Accounts.Contracts;
using Shahm.Modules.Pricing.Contracts;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Pricing.Features;

/// <inheritdoc />
internal sealed class MerchantOrdering(ShahmDbContext db, IMerchantBranches branches) : IMerchantOrdering
{
    /// <inheritdoc />
    public async Task<OrderingState?> EvaluateAsync(Guid merchantId, CancellationToken ct)
    {
        var branch = await branches.FindAsync(merchantId, ct);
        if (branch is null) return null;
        var blockers = new List<string>();
        if (!branch.IsActive) blockers.Add("merchant_inactive");
        if (branch.Pickup is null) blockers.Add("pickup_missing");
        else if (!branch.Pickup.IsActive) blockers.Add("pickup_inactive");

        var rows = await PricingEndpoints.RowsAsync(db, merchantId, ct);
        var destinations = rows.Where(r => r.Orderable).Select(r => new OrderableDestination(r.AreaId, r.Label, r.DeliveryFeeFils!.Value)).ToList();
        if (destinations.Count == 0) blockers.Add("no_orderable_destination");
        return new OrderingState(branch, blockers, destinations);
    }
}
