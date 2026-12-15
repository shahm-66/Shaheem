using Shahm.Modules.Accounts.Contracts;

namespace Shahm.Modules.Pricing.Contracts;

/// <summary>A destination the branch can order to now, with its current fee.</summary>
public sealed record OrderableDestination(Guid AreaId, string Label, long DeliveryFeeFils);

/// <summary>
/// A branch's current ordering state. <see cref="Destinations"/> lists every orderable destination even
/// when a blocker makes ordering unavailable; callers decide whether to expose it.
/// </summary>
public sealed record OrderingState(MerchantBranch Branch, IReadOnlyList<string> Blockers, IReadOnlyList<OrderableDestination> Destinations)
{
    /// <summary>True when nothing blocks ordering. The branch then has an active pickup point.</summary>
    public bool Available => Blockers.Count == 0;
}

/// <summary>
/// The single eligibility rule for a Merchant branch, shared by the destinations read and order
/// creation (quotes and submissions): commercial activity, an active pickup point, and destinations
/// with an active area chain, coverage and an active positive price. Blockers are computed, never stored.
/// </summary>
public interface IMerchantOrdering
{
    /// <summary>Evaluates the branch as stored now; null when it does not exist.</summary>
    Task<OrderingState?> EvaluateAsync(Guid merchantId, CancellationToken ct);
}
