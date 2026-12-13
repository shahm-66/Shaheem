using System.Globalization;
using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;

namespace Shahm.IntegrationTests;

public sealed class CaptainDirectoryTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    [Fact]
    public async Task Pages_are_bounded_filtered_and_ordered_by_name_not_registration()
    {
        var admin = await factory.AdminAsync();
        var tag = ApiClient.NewUsername("roster");
        var ids = new List<Guid>();
        var registration = factory.Clock.GetUtcNow().AddDays(-1);
        for (var index = 0; index < 12; index++)
        {
            factory.Clock.Advance(TimeSpan.FromSeconds(1));
            var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken, new
            {
                username = tag + "_" + index.ToString(CultureInfo.InvariantCulture),
                password = ApiClient.StrongPassword,
                fullName = $"كابتن {tag} {index:00}",
                phoneNumber = FormattableString.Invariant($"07900000{index:00}"),
            });
            Assert.Equal(HttpStatusCode.Created, created.Status);
            var id = created.Body.GetProperty("userId").GetGuid();
            ids.Add(id);
            // Registration dates run in the opposite order from the names.
            var createdAt = registration.AddSeconds(-index);
            await factory.WithDbAsync(db => db.Users.Where(u => u.Id == id)
                .ExecuteUpdateAsync(set => set.SetProperty(u => u.CreatedAt, createdAt)));
        }

        async Task<JsonElement> PageAsync(int page, string extra = "")
        {
            var path = $"/api/v1/admin/captains/directory?q={Uri.EscapeDataString(tag)}&page={page}{extra}";
            var result = await factory.CallAsync(HttpMethod.Get, path, admin.AccessToken);
            Assert.True(result.Status == HttpStatusCode.OK, result.Raw);
            return result.Body;
        }

        var first = await PageAsync(1);
        var second = await PageAsync(2);
        var empty = await PageAsync(3);
        Assert.Equal(ids[..10], Ids(first));
        Assert.Equal(ids[10..], Ids(second));
        Assert.Empty(Ids(empty));
        Assert.Equal(10, first.GetProperty("returnedCount").GetInt32());
        Assert.Equal(2, second.GetProperty("returnedCount").GetInt32());
        Assert.Equal(0, empty.GetProperty("returnedCount").GetInt32());
        foreach (var page in new[] { first, second, empty })
        {
            Assert.Equal(12, page.GetProperty("total").GetInt32());
            Assert.Equal(10, page.GetProperty("pageSize").GetInt32());
        }

        var switched = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{ids[0]}/status",
            admin.AccessToken, new { isActive = false });
        Assert.Equal(HttpStatusCode.OK, switched.Status);
        var inactive = await PageAsync(1, "&status=inactive&availability=unavailable");
        Assert.Equal(new[] { ids[0] }, Ids(inactive));
        Assert.Equal(1, inactive.GetProperty("returnedCount").GetInt32());
        Assert.Equal(1, inactive.GetProperty("total").GetInt32());

        const string arabicPhone = "٠٧٩٠٠٠٠٠١١";
        var phone = await factory.CallAsync(HttpMethod.Get,
            $"/api/v1/admin/captains/directory?q={Uri.EscapeDataString(arabicPhone)}", admin.AccessToken);
        Assert.Equal(HttpStatusCode.OK, phone.Status);
        Assert.Equal(new[] { ids[11] }, Ids(phone.Body));

        var legacy = await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/captains", admin.AccessToken);
        Assert.Equal(HttpStatusCode.OK, legacy.Status);
        Assert.Equal(10, legacy.Body.GetArrayLength());
    }

    private static Guid[] Ids(JsonElement page) =>
        [.. page.GetProperty("items").EnumerateArray().Select(item => item.GetProperty("userId").GetGuid())];
}
