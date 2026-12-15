using Shahm.Modules.Accounts.Domain;
using Shahm.Modules.Orders.Domain;

namespace Shahm.UnitTests;

public sealed class OrderPhoneTests
{
    [Theory]
    [InlineData("079-123-4567")]
    [InlineData("٠٧٩-١٢٣-٤٥٦٧")]
    [InlineData("۰۷۹-۱۲۳-۴۵۶۷")]
    public void Customer_phone_normalizes_supported_digits(string raw) =>
        Assert.Equal(("0791234567", (string?)null), OrderRules.NormalizeCustomerPhone(raw));

    [Theory]
    [InlineData("0612345678")]
    [InlineData("079123456")]
    public void Customer_phone_requires_ten_digits_with_the_07_prefix(string raw) =>
        Assert.Equal(((string?)null, "customer_phone_invalid"), OrderRules.NormalizeCustomerPhone(raw));

    [Fact]
    public void Blank_customer_phone_is_optional_and_Accounts_accepts_other_prefixes()
    {
        Assert.Equal(((string?)null, (string?)null), OrderRules.NormalizeCustomerPhone(" "));
        Assert.Equal("0612345678", PhoneNumbers.Normalize("٠٦١٢٣٤٥٦٧٨"));
    }
}
