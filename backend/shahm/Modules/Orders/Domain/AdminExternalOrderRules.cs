namespace Shahm.Modules.Orders.Domain;

/// <summary>
/// Field rules for an Admin-created external delivery (owner, 2026-12-07), shared by a future
/// validator and the web form. The Admin alone reviews the destination area; coverage, price and
/// area activity are still decided by the server from Pricing and Catalogue, never by the browser.
/// </summary>
public static class AdminExternalOrderRules
{
    /// <summary>Maximum length of the free-text destination.</summary>
    public const int DestinationAddressMaxLength = 500;
    /// <summary>Maximum length of the delivery notes.</summary>
    public const int DeliveryNotesMaxLength = 1000;

    /// <summary>
    /// Returns field error codes for the Admin-external parts of <paramref name="order"/> (empty when
    /// valid). Customer name and phone stay optional; a supplied phone must already be normalized.
    /// </summary>
    public static Dictionary<string, string> Validate(Order order)
    {
        var errors = new Dictionary<string, string>();
        if (order.Origin != OrderOrigin.AdminExternal) errors["origin"] = "origin_not_admin_external";

        var address = order.DestinationAddressText?.Trim();
        if (string.IsNullOrEmpty(address)) errors["destinationAddressText"] = "destination_address_required";
        else if (address.Length > DestinationAddressMaxLength) errors["destinationAddressText"] = "destination_address_too_long";

        if (order.ZoneReviewedByUserId is null || order.ZoneReviewedByUserId == Guid.Empty || order.ZoneReviewedAt is null)
            errors["zoneReview"] = "zone_review_required";

        if (order.CustomerPhone is { Length: > 0 } phone && (phone.Length != 10 || !phone.All(char.IsAsciiDigit)))
            errors["customerPhone"] = "customer_phone_invalid";

        if (order.DeliveryNotes is { Length: > DeliveryNotesMaxLength }) errors["deliveryNotes"] = "delivery_notes_too_long";
        return errors;
    }
}
