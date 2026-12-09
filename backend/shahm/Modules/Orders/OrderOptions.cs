using Microsoft.Extensions.Options;

namespace Shahm.Modules.Orders;

/// <summary>
/// Order settings (configuration section <c>Orders</c>). The quote lifetime is provisional: the
/// owner's Slice B decision leaves the lifetime and the behaviour after expiry open. Until a contract
/// exists, an expired quote is refused with <c>quote_expired</c> and the Merchant requests a new one.
/// </summary>
public sealed class OrderOptions
{
    /// <summary>Configuration section name.</summary>
    public const string Section = "Orders";

    /// <summary>How long a delivery quote can be used, in minutes. Provisional default: 15.</summary>
    public int QuoteLifetimeMinutes { get; set; } = 15;
}

/// <summary>Refuses start-up with a quote lifetime outside 1 minute to 24 hours.</summary>
public sealed class OrderOptionsValidator : IValidateOptions<OrderOptions>
{
    /// <inheritdoc />
    public ValidateOptionsResult Validate(string? name, OrderOptions options) =>
        options.QuoteLifetimeMinutes is >= 1 and <= 1440
            ? ValidateOptionsResult.Success
            : ValidateOptionsResult.Fail("Orders:QuoteLifetimeMinutes must be between 1 and 1440.");
}
