using System.Net;

namespace Shahm.IntegrationTests.Infrastructure;

/// <summary>Synthetic Catalogue and Merchant data created through the real Admin API.</summary>
public static class CatalogueFixtures
{
    /// <summary>Amman-area coordinates used for synthetic pickups (not a real shop).</summary>
    public const double Latitude = 31.9539, Longitude = 35.9106;

    /// <summary>Creates a governorate and returns its id.</summary>
    public static async Task<Guid> CreateGovernorateAsync(this ShahmApiFactory factory, string token, string? name = null, bool active = true)
    {
        var result = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/governorates", token, new { nameAr = name ?? "محافظة " + Guid.NewGuid().ToString("N")[..6], isActive = active });
        Assert.Equal(HttpStatusCode.Created, result.Status);
        return result.Body.GetProperty("governorateId").GetGuid();
    }

    /// <summary>Creates an area (or a subdivision when <paramref name="parentId"/> is set) and returns its id.</summary>
    public static async Task<Guid> CreateAreaAsync(this ShahmApiFactory factory, string token, Guid governorateId, string name, Guid? parentId = null, string[]? aliases = null, bool active = true)
    {
        var result = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/areas", token,
            new { governorateId, parentAreaId = parentId, nameAr = name, aliases = aliases ?? [], isActive = active });
        Assert.True(result.Status == HttpStatusCode.Created, result.Raw);
        return result.Body.GetProperty("areaId").GetGuid();
    }

    /// <summary>Request body for Merchant creation with valid synthetic values.</summary>
    public static object MerchantBody(string username, Guid areaId, string category = "restaurant", double latitude = Latitude, double longitude = Longitude) => new
    {
        storeName = "متجر تجريبي " + username,
        categoryCode = category,
        phoneNumber = "0791234567",
        username,
        password = ApiClient.StrongPassword,
        pickup = new { areaId, latitude, longitude, source = "openstreetmap" },
    };

    /// <summary>Creates a Merchant through the Admin API and returns its ids and username.</summary>
    public static async Task<(Guid MerchantId, Guid UserId, string Username)> CreateMerchantAsync(this ShahmApiFactory factory, string token, Guid areaId)
    {
        var username = ApiClient.NewUsername("mer");
        var result = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/merchants", token, MerchantBody(username, areaId));
        Assert.True(result.Status == HttpStatusCode.Created, result.Raw);
        return (result.Body.GetProperty("merchantId").GetGuid(), result.Body.GetProperty("userId").GetGuid(), username);
    }
}
