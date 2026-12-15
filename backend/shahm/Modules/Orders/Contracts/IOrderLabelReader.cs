namespace Shahm.Modules.Orders.Contracts;

/// <summary>The names stored on an order at creation; they never change afterwards and carry no customer data.</summary>
public sealed record OrderLabels(string MerchantName, string DeliveryAreaName);

/// <summary>Order snapshot labels for other modules' read models, such as a Captain's commission history.</summary>
public interface IOrderLabelReader
{
    /// <summary>Returns the labels of the existing orders among <paramref name="orderIds"/>, by order id.</summary>
    Task<IReadOnlyDictionary<Guid, OrderLabels>> ReadAsync(IReadOnlyCollection<Guid> orderIds, CancellationToken ct);
}
