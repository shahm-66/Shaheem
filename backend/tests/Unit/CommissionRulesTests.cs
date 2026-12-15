using Shahm.Modules.Finance.Domain;

namespace Shahm.UnitTests;

public sealed class CommissionRulesTests
{
    [Fact]
    public void Default_rate_is_twenty_percent() => Assert.Equal(2000, CommissionRules.DefaultRateBps);

    [Theory]
    [InlineData(2500, 2000, 500)]
    [InlineData(2500, 2500, 625)]
    [InlineData(1500, 1250, 188)] // 187.5: an exact half rounds up (tie-break awaiting approval).
    [InlineData(1001, 2000, 200)] // 200.2
    [InlineData(1004, 2000, 201)] // 200.8
    [InlineData(2500, 0, 0)]
    [InlineData(2500, 10_000, 2500)]
    [InlineData(0, 2000, 0)]
    public void Computes_the_fee_percentage_to_the_nearest_fils(long fee, int rateBps, long expected) =>
        Assert.Equal(expected, CommissionRules.AmountFils(fee, rateBps));

    [Theory]
    [InlineData(long.MaxValue, 10_000, long.MaxValue)]
    [InlineData(9_007_199_254_740_993, 10_000, 9_007_199_254_740_993)] // 2^53 + 1 has no double
    [InlineData(9_007_199_254_740_993, 2000, 1_801_439_850_948_199)] // …198.6
    public void Stays_exact_where_floating_point_would_not(long fee, int rateBps, long expected) =>
        Assert.Equal(expected, CommissionRules.AmountFils(fee, rateBps));

    [Theory]
    [InlineData(-1, false)]
    [InlineData(0, true)]
    [InlineData(1, true)]
    [InlineData(10_000, true)]
    [InlineData(10_001, false)]
    public void Supports_zero_to_one_hundred_percent(int rateBps, bool supported) =>
        Assert.Equal(supported, CommissionRules.IsSupportedRate(rateBps));

    [Fact]
    public void Refuses_a_negative_fee_or_an_unsupported_rate()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => CommissionRules.AmountFils(-1, 2000));
        Assert.Throws<ArgumentOutOfRangeException>(() => CommissionRules.AmountFils(1000, 10_001));
        Assert.Throws<ArgumentOutOfRangeException>(() => CommissionRules.AmountFils(1000, -1));
    }
}
