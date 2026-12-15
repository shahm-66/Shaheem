using Shahm.Modules.Orders.Domain;

namespace Shahm.UnitTests;

/// <summary>
/// D-A116 on the order side: Orders stores Finance's answer as it is, refuses an answer that cannot
/// belong to the order, and never computes a commission itself.
/// </summary>
public sealed class CommissionSnapshotTests
{
    private static readonly DateTimeOffset Version = new(2026, 12, 12, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Stores_the_finance_terms_unchanged()
    {
        var snapshot = CommissionSnapshot.Accept(orderFeeFils: 2500, termsFeeFils: 2500, rateBps: 2000, amountFils: 500, Version);

        Assert.Equal((2000, 500L, Version), (snapshot.RateBps, snapshot.AmountFils, snapshot.RateEffectiveFrom));
    }

    [Fact]
    public void Keeps_the_amount_finance_returned_instead_of_recomputing_it()
    {
        // 1500 × 12.50% = 187.5. Finance's rounding is Finance's; Orders keeps whatever it returned.
        Assert.Equal(187, CommissionSnapshot.Accept(1500, 1500, 1250, 187, Version).AmountFils);
        Assert.Equal(188, CommissionSnapshot.Accept(1500, 1500, 1250, 188, Version).AmountFils);
    }

    [Fact]
    public void A_zero_rate_is_a_real_snapshot_not_a_missing_one()
    {
        var order = new Order();
        CommissionSnapshot.Accept(2500, 2500, 0, 0, Version).ApplyTo(order);

        Assert.Equal((0, 0L, Version), (order.CommissionRateBpsSnapshot, order.CommissionAmountFilsSnapshot, order.CommissionRateEffectiveFromSnapshot));
    }

    [Fact]
    public void Keeps_the_rate_version_as_one_instant_in_utc()
    {
        var local = new DateTimeOffset(2026, 12, 12, 3, 0, 0, TimeSpan.FromHours(3));

        var stored = CommissionSnapshot.Accept(2500, 2500, 2000, 500, local).RateEffectiveFrom;

        Assert.Equal(local, stored);
        Assert.Equal(TimeSpan.Zero, stored.Offset);
    }

    [Theory]
    [InlineData(2500, 3500, 2000, 700, CommissionSnapshotException.FeeMismatch)]
    [InlineData(2500, 2500, -1, 0, CommissionSnapshotException.NegativeRate)]
    [InlineData(2500, 2500, 2000, -1, CommissionSnapshotException.NegativeAmount)]
    public void Refuses_terms_that_cannot_belong_to_the_order(long orderFee, long termsFee, int rateBps, long amount, string reason)
    {
        var refused = Assert.Throws<CommissionSnapshotException>(() => CommissionSnapshot.Accept(orderFee, termsFee, rateBps, amount, Version));

        Assert.Equal(reason, refused.Reason);
    }

    [Fact]
    public void Refuses_a_missing_rate_version_instead_of_inventing_one()
    {
        var refused = Assert.Throws<CommissionSnapshotException>(() => CommissionSnapshot.Accept(2500, 2500, 2000, 500, default));

        Assert.Equal(CommissionSnapshotException.MissingRateVersion, refused.Reason);
    }

    [Fact]
    public void Applies_no_upper_rate_limit_because_none_is_approved()
    {
        // 150% is not a supported Finance rate, but the limit is Finance's and the owner's, not Orders'.
        Assert.Equal(15_000, CommissionSnapshot.Accept(2500, 2500, 15_000, 3750, Version).RateBps);
    }

    [Fact]
    public void A_new_order_object_has_the_legacy_shape_until_a_snapshot_is_applied()
    {
        var order = new Order();

        Assert.Null(order.CommissionRateBpsSnapshot);
        Assert.Null(order.CommissionAmountFilsSnapshot);
        Assert.Null(order.CommissionRateEffectiveFromSnapshot);
    }

    [Fact]
    public void The_refusal_is_a_server_fault_with_a_stable_message()
    {
        var refused = new CommissionSnapshotException(CommissionSnapshotException.MissingTerms);

        Assert.IsAssignableFrom<InvalidOperationException>(refused);
        Assert.Equal("The commission snapshot was refused: missing_terms.", refused.Message);
    }
}
