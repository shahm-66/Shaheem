using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Finance.Features;
using Shahm.Modules.Orders.Contracts;
using static Shahm.Modules.Finance.Features.CaptainWalletEndpoint;

namespace Shahm.UnitTests;

public sealed class CaptainWalletTests
{
    private static readonly Dictionary<Guid, OrderLabels> NoLabels = [];

    [Fact]
    public void Missing_wallet_has_no_response() => Assert.Null(Project([], NoLabels));

    [Theory]
    [InlineData(0L, "0")]
    [InlineData(-1000L, "-1000")]
    [InlineData(long.MinValue, "-9223372036854775808")]
    [InlineData(long.MaxValue, "9223372036854775807")]
    public void Wallet_without_entries_keeps_the_signed_balance(long balance, string exact)
    {
        var wallet = Assert.IsType<CaptainWalletDto>(Project([new WalletRow(balance, null, null, null, null)], NoLabels));

        Assert.Equal(balance, wallet.BalanceFils);
        Assert.Equal(exact, wallet.BalanceFilsExact);
        Assert.Empty(wallet.Debits);
    }

    [Fact]
    public void Projects_order_labels_and_commissions_exactly_in_query_order()
    {
        var newest = new DateTimeOffset(2026, 12, 12, 9, 0, 0, TimeSpan.Zero);
        var oldest = newest.AddDays(-7);
        var firstId = Guid.NewGuid();
        var secondId = Guid.NewGuid();
        var orderId = Guid.NewGuid();
        var wallet = Assert.IsType<CaptainWalletDto>(Project([
            new WalletRow(-500, firstId, newest, long.MinValue, orderId),
            new WalletRow(-500, secondId, oldest, 0, Guid.Empty),
        ], new Dictionary<Guid, OrderLabels> { [orderId] = new("المتجر", "خلدا") }));

        Assert.Collection(wallet.Debits,
            debit => Assert.Equal(new CaptainCommissionDebitDto(firstId, newest, 9223372036854775808m,
                "9223372036854775808", orderId, "المتجر", "خلدا"), debit),
            debit => Assert.Equal(new CaptainCommissionDebitDto(secondId, oldest, 0m, "0", Guid.Empty, null, null), debit));
    }

    [Theory]
    [InlineData(-2000L, false, 1001L)]
    [InlineData(-1001L, false, 2L)]
    [InlineData(-1000L, false, 1L)]
    [InlineData(-999L, true, 0L)]
    [InlineData(0L, true, 0L)]
    public void New_work_needs_a_balance_strictly_above_minus_1000_fils(long balance, bool allowed, long needed)
    {
        Assert.Equal(allowed, CaptainWalletRules.AllowsNewWork(balance));
        Assert.Equal(needed, CaptainWalletRules.AmountNeededForWork(balance));
    }

    [Fact]
    public void A_balance_change_is_exact_or_refused()
    {
        Assert.Equal(-250, CaptainWalletRules.TryApply(250, -500));
        Assert.Equal(CaptainWalletRules.MaxExactFils, CaptainWalletRules.TryApply(CaptainWalletRules.MaxExactFils - 1, 1));
        Assert.Null(CaptainWalletRules.TryApply(CaptainWalletRules.MaxExactFils, 1));
        Assert.Null(CaptainWalletRules.TryApply(long.MinValue, -1));
    }
}
