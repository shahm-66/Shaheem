using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Orders.Domain;
using Shahm.Modules.Pricing.Contracts;
using Shahm.Platform.Audit;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Orders.Features;

/// <summary>
/// What an order is created from, after the caller has validated and cleaned the request and resolved
/// the owning branch. The fee is never part of it: it always comes from the quote.
/// </summary>
internal sealed record NewOrder(
    Guid MerchantId, Guid CreatedByUserId, Guid? SessionId, Guid QuoteId, Guid DestinationAreaId,
    string? CustomerName, string? CustomerPhone, string? DeliveryNotes, long? GoodsAmountFils);

/// <summary>Either the created order or the failure that leaves nothing behind.</summary>
internal sealed record OrderCreationResult(Order? Order, ApiFailure? Failure)
{
    public static implicit operator OrderCreationResult(ApiFailure failure) => new(null, failure);
}

/// <summary>
/// The one place an order is created (remediation plan P-2). Every route that creates an order calls
/// it inside the caller's transaction, so the order, its snapshots and its audit entry commit or roll
/// back together. It knows nothing of HTTP or idempotency: the route reads the request, runs this once
/// per Idempotency-Key and shapes the response.
/// </summary>
internal sealed class OrderCreation(ShahmDbContext db, IMerchantOrdering ordering, ICommissionTermsProvider commission, AuditWriter audit, TimeProvider clock)
{
    /// <summary>
    /// Honors the quote's fee, re-checks current eligibility, takes the commission snapshot (D-A116), then
    /// stores and audits the order. A Finance failure or a refused snapshot throws: nothing is saved.
    /// </summary>
    public async Task<OrderCreationResult> CreateAsync(NewOrder input, CancellationToken ct)
    {
        var (merchantId, qid, aid) = (input.MerchantId, input.QuoteId, input.DestinationAreaId);

        // Lock the quote so two submissions with different keys cannot both use it.
        var quote = await db.Set<DeliveryQuote>()
            .FromSql($"SELECT * FROM orders.delivery_quotes WHERE id = {qid} AND merchant_id = {merchantId} FOR UPDATE")
            .AsNoTracking().SingleOrDefaultAsync(ct);
        // Another branch's quote answers like an unknown one, so it reveals nothing.
        if (quote is null) return ApiFailure.Field(ApiProblems.ValidationFailed, "quoteId", "quote_invalid");
        if (quote.DestinationAreaId != aid) return ApiFailure.Field(ApiProblems.ValidationFailed, "destinationAreaId", "quote_destination_mismatch");
        if (await db.Set<Order>().AnyAsync(o => o.QuoteId == qid, ct)) return new ApiFailure(ApiProblems.QuoteAlreadyUsed);
        var now = clock.GetUtcNow();
        if (now >= quote.ExpiresAt) return new ApiFailure(ApiProblems.QuoteExpired);

        // Current eligibility is still required; only the fee is honored from the quote.
        if (await ordering.EvaluateAsync(merchantId, ct) is not { } state) return new ApiFailure(ApiProblems.NotFound);
        if (OrderingChecks.Unavailable(state, aid, out var destination) is { } failure) return failure;

        // The snapshot uses the locked quote's fee, which is the fee the order stores. Finance holds the
        // rate row FOR SHARE until this transaction ends, so a concurrent rate change applies to later orders.
        var terms = await commission.GetForSnapshotAsync(quote.DeliveryFeeFils, ct)
            ?? throw new CommissionSnapshotException(CommissionSnapshotException.MissingTerms);
        var snapshot = CommissionSnapshot.Accept(quote.DeliveryFeeFils, terms.DeliveryFeeFils, terms.CommissionRateBps,
            terms.CommissionAmountFils, terms.RateEffectiveFrom);

        var order = new Order
        {
            Id = Guid.NewGuid(), MerchantId = merchantId, CreatedByUserId = input.CreatedByUserId, PickupLocationId = state.Branch.Pickup!.Id,
            DestinationAreaId = aid, QuoteId = qid, OrderKind = OrderKinds.Instant, Status = OrderStatuses.PendingDispatch,
            MerchantNameSnapshot = state.Branch.StoreName, PickupPointSnapshot = state.Branch.Pickup.Point, DestinationLabelSnapshot = destination!.Label,
            CustomerName = input.CustomerName, CustomerPhone = input.CustomerPhone, DeliveryNotes = input.DeliveryNotes,
            DeliveryFeeFils = quote.DeliveryFeeFils, GoodsAmountFils = input.GoodsAmountFils, CreatedAt = now, UpdatedAt = now,
        };
        snapshot.ApplyTo(order);
        db.Add(order);
        await db.SaveChangesAsync(ct);
        audit.Add(AuditTypes.OrderCreated, AuditTypes.Success, actor: input.CreatedByUserId, session: input.SessionId,
            resourceType: "order", resourceId: order.Id.ToString("D"),
            changes: new
            {
                orderNumber = OrderReferences.Format(order.OrderNumber), quoteId = qid, deliveryFeeFils = order.DeliveryFeeFils,
                currentPriceFils = destination.DeliveryFeeFils, goodsAmountEntered = input.GoodsAmountFils is not null,
                commissionRateBps = snapshot.RateBps, commissionAmountFils = snapshot.AmountFils, commissionRateEffectiveFrom = snapshot.RateEffectiveFrom,
            });
        await db.SaveChangesAsync(ct);
        return new OrderCreationResult(order, null);
    }
}

/// <summary>Eligibility checks shared by quoting and order creation.</summary>
internal static class OrderingChecks
{
    /// <summary>A blocker failure, or null with the orderable destination for <paramref name="areaId"/>.</summary>
    public static ApiFailure? Unavailable(OrderingState state, Guid areaId, out OrderableDestination? destination)
    {
        destination = null;
        if (!state.Available) return new ApiFailure(ApiProblems.OrderingUnavailable, new Dictionary<string, string[]> { ["ordering"] = [.. state.Blockers] });
        destination = state.Destinations.FirstOrDefault(d => d.AreaId == areaId);
        return destination is null ? ApiFailure.Field(ApiProblems.OrderingUnavailable, "destinationAreaId", "destination_not_orderable") : null;
    }
}
