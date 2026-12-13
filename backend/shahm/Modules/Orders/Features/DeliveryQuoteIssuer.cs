using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Orders.Domain;
using Shahm.Modules.Pricing.Features;
using Shahm.Platform.Idempotency;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Modules.Orders.Features;

/// <summary>
/// The quote and eligibility rules shared by the Merchant portal and the Admin external request (R7,
/// D-A104/D-A116). Both channels issue quotes the same way, consume them under the same lock and the
/// same issuer predicate, and re-check eligibility at create time. A quote is usable only by the
/// account that requested it: the Merchant account on the portal, the Admin account on the external
/// route. That also binds it to the channel, because those are different accounts with different roles.
/// </summary>
internal static class DeliveryQuoteIssuer
{
    /// <summary>Blocker added when the branch's own sign-in is switched off (Admin channel only).</summary>
    public const string MerchantLoginInactive = "merchant_login_inactive";

    /// <summary>
    /// The branch's ordering state for <paramref name="areaId"/>. On the Admin channel (<paramref name="requireActiveLogin"/>) a branch
    /// whose sign-in is off is also blocked: SHAHM does not order on behalf of a branch it locked out.
    /// </summary>
    public static async Task<OrderingState> EvaluateAsync(ShahmDbContext db, Merchant merchant, Guid areaId, bool requireActiveLogin, CancellationToken ct)
    {
        var state = await PricingEndpoints.EvaluateOrderingAsync(db, merchant, areaId, ct);
        if (!requireActiveLogin) return state;
        var loginActive = await db.Users.Where(u => u.Id == merchant.UserId).Select(u => u.IsActive).SingleOrDefaultAsync(ct);
        return loginActive ? state : state with { Available = false, Blockers = [.. state.Blockers, MerchantLoginInactive] };
    }

    /// <summary>The branch's blockers as a failure, then an area that is not orderable, or null with the destination.</summary>
    public static ApiFailure? Unavailable(OrderingState state, out DestinationDto? destination)
    {
        destination = null;
        if (!state.Available) return new ApiFailure(ApiProblems.OrderingUnavailable, new Dictionary<string, string[]> { ["ordering"] = [.. state.Blockers] });
        destination = state.Destination;
        return destination is null ? ApiFailure.Field(ApiProblems.OrderingUnavailable, "destinationAreaId", "destination_not_orderable") : null;
    }

    /// <summary>
    /// Issues a quote for <paramref name="merchant"/> and <paramref name="areaId"/> at the current price,
    /// recorded as requested by <paramref name="issuerUserId"/>. Returns the failure, or the stored quote's DTO.
    /// </summary>
    public static async Task<(ApiFailure? Failure, DeliveryQuoteDto? Quote)> IssueAsync(ShahmDbContext db, Merchant merchant, Guid areaId,
        Guid issuerUserId, bool requireActiveLogin, int lifetimeMinutes, DateTimeOffset now, CancellationToken ct)
    {
        var state = await EvaluateAsync(db, merchant, areaId, requireActiveLogin, ct);
        if (Unavailable(state, out var destination) is { } failure) return (failure, null);
        var quote = new DeliveryQuote
        {
            Id = Guid.NewGuid(), MerchantId = merchant.Id, DestinationAreaId = areaId, DeliveryFeeFils = destination!.DeliveryFeeFils,
            CreatedByUserId = issuerUserId, CreatedAt = now, ExpiresAt = now.AddMinutes(lifetimeMinutes),
        };
        db.Add(quote);
        await db.SaveChangesAsync(ct);
        return (null, new DeliveryQuoteDto(quote.Id, areaId, destination.Label, quote.DeliveryFeeFils, quote.ExpiresAt));
    }

    /// <summary>
    /// Locks and checks a quote for an order: it must exist for this branch and issuer (else
    /// <c>quote_invalid</c>, revealing nothing about other branches' or accounts' quotes), match the area,
    /// be unused and unexpired. Must run inside the command transaction; the row lock makes two
    /// submissions with different keys serialize, and the unique quote index backs single use.
    /// The server time is read only after the quote lock is held, so a submission that waited on the
    /// lock past the quote's expiry is refused. Callers use the returned <c>Now</c> as the order's time.
    /// </summary>
    public static async Task<(ApiFailure? Failure, DeliveryQuote? Quote, DateTimeOffset Now)> ConsumeAsync(ShahmDbContext db, Guid quoteId,
        Guid merchantId, Guid issuerUserId, Guid areaId, TimeProvider clock, CancellationToken ct)
    {
        var quote = await db.Set<DeliveryQuote>()
            .FromSql($"SELECT * FROM orders.delivery_quotes WHERE id = {quoteId} AND merchant_id = {merchantId} AND created_by_user_id = {issuerUserId} FOR UPDATE")
            .AsNoTracking().SingleOrDefaultAsync(ct);
        // Sampled after the lock: any wait for a concurrent submission is already over.
        var now = clock.GetUtcNow();
        if (quote is null) return (ApiFailure.Field(ApiProblems.ValidationFailed, "quoteId", "quote_invalid"), null, now);
        if (quote.DestinationAreaId != areaId) return (ApiFailure.Field(ApiProblems.ValidationFailed, "destinationAreaId", "quote_destination_mismatch"), null, now);
        if (await db.Set<Order>().AnyAsync(o => o.QuoteId == quoteId, ct)) return (new ApiFailure(ApiProblems.QuoteAlreadyUsed), null, now);
        if (now >= quote.ExpiresAt) return (new ApiFailure(ApiProblems.QuoteExpired), null, now);
        return (null, quote, now);
    }
}
