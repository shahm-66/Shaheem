using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Dispatch.Features;
using Shahm.Modules.Identity.Domain;
using Shahm.Platform.Audit;

namespace Shahm.IntegrationTests;

/// <summary>
/// R7 «طلب كابتن خارجي» (D-A114 refined by D-A116): the Admin quote and external order routes, quote
/// ownership on both channels, the text limits counted in code points, the shared Admin queue, the
/// owning branch's view and C2 cancellation, and the exact destination released only to the assigned
/// Captain after pickup. The clock is the factory's fake clock.
/// </summary>
public sealed class AdminExternalOrderTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private sealed record World(SignedIn Admin, Guid Destination, Guid OtherDestination, Guid MerchantId, Guid MerchantUserId, SignedIn Merchant);

    private const double Latitude = 31.9712;
    private const double Longitude = 35.8411;

    private async Task<World> WorldAsync()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var destination = await factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        var other = await factory.CreateAreaAsync(admin.AccessToken, gov, "أخرى " + Guid.NewGuid().ToString("N")[..6]);
        var (merchantId, merchantUserId, username) = await factory.CreateMerchantAsync(admin.AccessToken, pickup);
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", admin.AccessToken,
            new { action = "enable", areaIds = new[] { destination, other } })).Status);
        foreach (var area in new[] { destination, other })
            Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{area}", admin.AccessToken,
                new { deliveryFeeFils = 3000, isActive = true })).Status);
        using var client = factory.Client();
        var merchant = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        return new World(admin, destination, other, merchantId, merchantUserId, merchant);
    }

    private Task<ApiResult> AdminQuoteAsync(World w, Guid? area = null, Guid? merchantId = null, string? token = null) =>
        factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/merchants/{merchantId ?? w.MerchantId}/delivery-quotes", token ?? w.Admin.AccessToken,
            new { destinationAreaId = area ?? w.Destination }, key: "");

    private async Task<Guid> AdminQuoteIdAsync(World w, Guid? area = null)
    {
        var quote = await AdminQuoteAsync(w, area);
        Assert.True(quote.Status == HttpStatusCode.Created, quote.Raw);
        return quote.Body.GetProperty("quoteId").GetGuid();
    }

    /// <summary>A valid external order body; <paramref name="change"/> adjusts it for a negative case.</summary>
    private static Dictionary<string, object?> Body(World w, Guid quoteId, Action<Dictionary<string, object?>, Dictionary<string, object?>>? change = null)
    {
        var destination = new Dictionary<string, object?>
        {
            ["latitude"] = Latitude, ["longitude"] = Longitude, ["addressText"] = "  شارع المدينة المنورة 🏠 ", ["placeId"] = "ChIJ-test-place",
        };
        var body = new Dictionary<string, object?>
        {
            ["merchantId"] = w.MerchantId, ["quoteId"] = quoteId, ["destinationAreaId"] = w.Destination, ["destination"] = destination,
            ["buildingDetails"] = "عمارة 12، الطابق الثالث", ["customerPhone"] = "0791112223", ["deliveryNotes"] = "اتصل عند الوصول",
            ["zoneReviewConfirmed"] = true,
        };
        change?.Invoke(body, destination);
        return body;
    }

    /// <summary>The Admin token of the current test's world; set before calling <see cref="CreateAsync"/>.</summary>
    private string? _adminToken;

    private Task<ApiResult> CreateAsync(object body, string? key = null, string? token = null) =>
        factory.CallAsync(HttpMethod.Post, "/api/v1/admin/orders/external", token ?? _adminToken!, body, key);

    private async Task<(Guid Id, string Number)> ExternalOrderAsync(World w)
    {
        _adminToken = w.Admin.AccessToken;
        var created = await CreateAsync(Body(w, await AdminQuoteIdAsync(w)));
        Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
        return (created.Body.GetProperty("orderId").GetGuid(), created.Body.GetProperty("orderNumber").GetString()!);
    }

    private static string? FieldError(ApiResult r, string field) =>
        r.Body.TryGetProperty("errors", out var errors) && errors.TryGetProperty(field, out var codes) ? codes[0].GetString() : null;

    private Task<T> DbAsync<T>(FormattableString sql) => factory.WithDbAsync(db => db.Database.SqlQuery<T>(sql).SingleAsync());

    [Fact]
    public async Task Admin_quotes_and_creates_an_external_order_that_enters_the_shared_queue()
    {
        var w = await WorldAsync();
        _adminToken = w.Admin.AccessToken;
        var quote = await AdminQuoteAsync(w);
        Assert.True(quote.Status == HttpStatusCode.Created, quote.Raw);
        Assert.Equal(3000, quote.Body.GetProperty("deliveryFeeFils").GetInt64());
        Assert.Equal(factory.Clock.GetUtcNow().AddMinutes(15), quote.Body.GetProperty("expiresAt").GetDateTimeOffset());
        var quoteId = quote.Body.GetProperty("quoteId").GetGuid();
        Assert.Equal(w.Admin.UserId, await DbAsync<Guid>($"SELECT created_by_user_id AS \"Value\" FROM orders.delivery_quotes WHERE id = {quoteId}"));

        // A price change after the quote does not change the honored fee.
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{w.MerchantId}/pricing/{w.Destination}",
            w.Admin.AccessToken, new { deliveryFeeFils = 4500, isActive = true })).Status);

        const string key = "a7000000-0000-4000-8000-000000000001";
        var body = Body(w, quoteId);
        var created = await CreateAsync(body, key);
        Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
        var orderId = created.Body.GetProperty("orderId").GetGuid();
        Assert.StartsWith("SH-", created.Body.GetProperty("orderNumber").GetString());
        Assert.Equal("pending_dispatch", created.Body.GetProperty("status").GetString());
        Assert.Equal("admin_external", created.Body.GetProperty("origin").GetString());
        Assert.Equal("queued", created.Body.GetProperty("dispatch").GetProperty("state").GetString());
        Assert.Equal(3000, created.Body.GetProperty("deliveryFeeFils").GetInt64());
        Assert.Equal(w.MerchantId, created.Body.GetProperty("merchantId").GetGuid());
        // The receipt echoes no customer data.
        Assert.DoesNotContain(created.Body.EnumerateObject(), p => p.Name is "customerPhone" or "deliveryNotes" or "destination" or "addressText");

        // The same key and body replay the original answer; the quote is then used.
        var replay = await CreateAsync(body, key);
        Assert.Equal(HttpStatusCode.Created, replay.Status);
        Assert.Equal(orderId, replay.Body.GetProperty("orderId").GetGuid());
        Assert.Equal("true", replay.Headers.GetValues("Idempotent-Replayed").Single());
        Assert.Equal("quote_already_used", (await CreateAsync(body)).Code);

        // Stored: the Admin as creator, trimmed text, the exact point, the review time, no goods amount, the branch pickup.
        var stored = await factory.WithDbAsync(db => db.Database.SqlQuery<StoredOrder>($"""
            SELECT created_by_user_id AS created_by, origin, destination_address_text AS address,
                   destination_building_details AS building, destination_place_id AS place_id,
                   ST_Y(destination_point::geometry) AS lat, ST_X(destination_point::geometry) AS lng,
                   zone_review_confirmed_at AS reviewed_at, goods_amount_fils AS goods, customer_name,
                   order_kind AS kind, delivery_fee_fils AS fee
            FROM orders.orders WHERE id = {orderId}
            """).SingleAsync());
        Assert.Equal(w.Admin.UserId, stored.CreatedBy);
        Assert.Equal("admin_external", stored.Origin);
        Assert.Equal("شارع المدينة المنورة 🏠", stored.Address);
        Assert.Equal("عمارة 12، الطابق الثالث", stored.Building);
        Assert.Equal("ChIJ-test-place", stored.PlaceId);
        Assert.Equal(Latitude, stored.Lat, 6);
        Assert.Equal(Longitude, stored.Lng, 6);
        Assert.Equal(factory.Clock.GetUtcNow(), stored.ReviewedAt);
        Assert.Null(stored.Goods);
        Assert.Null(stored.CustomerName);
        Assert.Equal("instant", stored.Kind);
        Assert.Equal(3000, stored.Fee);

        // One audit row with the origin and no customer data.
        var changes = await DbAsync<string>($"SELECT changes::text AS \"Value\" FROM system.audit_events WHERE event_type = {AuditTypes.OrderCreated} AND resource_id = {orderId.ToString("D")}");
        Assert.Contains("admin_external", changes);
        Assert.DoesNotContain("0791112223", changes);
        Assert.DoesNotContain("شارع", changes);
        Assert.DoesNotContain("اتصل", changes);

        // The shared Admin queue and the branch's Admin list label the origin.
        var queue = await factory.AllRowsAsync("/api/v1/admin/orders/directory?status=pending_dispatch", w.Admin.AccessToken);
        Assert.Equal("admin_external", queue.Single(o => o.GetProperty("orderId").GetGuid() == orderId).GetProperty("origin").GetString());
        var branch = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{w.MerchantId}/orders", w.Admin.AccessToken);
        Assert.Equal("admin_external", branch.Body.GetProperty("items").EnumerateArray().Single(o => o.GetProperty("orderId").GetGuid() == orderId).GetProperty("origin").GetString());

        // The owning branch sees it as created by SHAHM's team, without the exact destination, and can cancel it before arrival (C2).
        var seen = await factory.CallAsync(HttpMethod.Get, $"/api/v1/merchant/orders/{orderId}", w.Merchant.AccessToken);
        Assert.Equal("admin_external", seen.Body.GetProperty("origin").GetString());
        Assert.DoesNotContain(seen.Body.EnumerateObject(), p => p.Name.Contains("address", StringComparison.OrdinalIgnoreCase)
            || p.Name.Contains("building", StringComparison.OrdinalIgnoreCase) || p.Name.Contains("place", StringComparison.OrdinalIgnoreCase)
            || p.Name.Contains("latitude", StringComparison.OrdinalIgnoreCase) || p.Name == "externalDestination");
        var cancelled = await factory.CallAsync(HttpMethod.Post, $"/api/v1/merchant/orders/{orderId}/cancel", w.Merchant.AccessToken);
        Assert.True(cancelled.Status == HttpStatusCode.OK, cancelled.Raw);
        Assert.Equal("cancelled", cancelled.Body.GetProperty("status").GetString());

        // A Merchant order keeps origin merchant_portal.
        var mq = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", w.Merchant.AccessToken, new { destinationAreaId = w.Destination }, key: "");
        var mo = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", w.Merchant.AccessToken,
            new { quoteId = mq.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = w.Destination });
        Assert.True(mo.Status == HttpStatusCode.Created, mo.Raw);
        Assert.Equal("merchant_portal", mo.Body.GetProperty("origin").GetString());
    }

    private sealed record StoredOrder(Guid CreatedBy, string Origin, string? Address, string? Building, string? PlaceId, double Lat, double Lng,
        DateTimeOffset? ReviewedAt, long? Goods, string? CustomerName, string Kind, long Fee);

    [Fact]
    public async Task Quotes_are_bound_to_the_issuing_account_branch_area_lifetime_and_single_use()
    {
        var w = await WorldAsync();
        _adminToken = w.Admin.AccessToken;

        // A Merchant's quote cannot be used on the Admin route, nor an Admin's quote on the Merchant route.
        var merchantQuote = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", w.Merchant.AccessToken, new { destinationAreaId = w.Destination }, key: "");
        Assert.Equal("quote_invalid", FieldError(await CreateAsync(Body(w, merchantQuote.Body.GetProperty("quoteId").GetGuid())), "quoteId"));
        var adminQuote = await AdminQuoteIdAsync(w);
        var onMerchant = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", w.Merchant.AccessToken, new { quoteId = adminQuote, destinationAreaId = w.Destination });
        Assert.Equal("quote_invalid", FieldError(onMerchant, "quoteId"));

        // Another branch's quote is unknown here; a quote for another area is a mismatch.
        var other = await WorldAsync();
        var otherQuote = await AdminQuoteIdAsync(other);
        Assert.Equal("quote_invalid", FieldError(await CreateAsync(Body(w, otherQuote)), "quoteId"));
        var wrongArea = await AdminQuoteIdAsync(w, w.OtherDestination);
        Assert.Equal("quote_destination_mismatch", FieldError(await CreateAsync(Body(w, wrongArea)), "destinationAreaId"));

        // A quote expires after 15 minutes; the next one works.
        factory.Clock.Advance(TimeSpan.FromMinutes(15));
        Assert.Equal("quote_expired", (await CreateAsync(Body(w, adminQuote))).Code);
        Assert.Equal(HttpStatusCode.Created, (await CreateAsync(Body(w, await AdminQuoteIdAsync(w)))).Status);

        // An unknown branch is not found; Merchants and Captains cannot use the Admin routes.
        Assert.Equal("not_found", (await AdminQuoteAsync(w, merchantId: Guid.NewGuid())).Code);
        Assert.Equal("not_found", (await CreateAsync(Body(w, Guid.NewGuid(), (b, _) => b["merchantId"] = Guid.NewGuid()))).Code);
        Assert.Equal(HttpStatusCode.Forbidden, (await AdminQuoteAsync(w, token: w.Merchant.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.Forbidden, (await CreateAsync(Body(w, Guid.NewGuid()), token: w.Merchant.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/orders/external", "", Body(w, Guid.NewGuid()))).Status);
    }

    [Fact]
    public async Task A_branch_whose_sign_in_or_area_is_off_cannot_be_quoted_or_ordered_for()
    {
        var w = await WorldAsync();
        _adminToken = w.Admin.AccessToken;
        var quote = await AdminQuoteIdAsync(w);

        await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE auth.users SET is_active = false WHERE id = {w.MerchantUserId}"));
        var refused = await AdminQuoteAsync(w);
        Assert.Equal("ordering_unavailable", refused.Code);
        Assert.Contains("merchant_login_inactive", refused.Body.GetProperty("errors").GetProperty("ordering").EnumerateArray().Select(e => e.GetString()));
        var create = await CreateAsync(Body(w, quote));
        Assert.Equal("ordering_unavailable", create.Code);
        Assert.Contains("merchant_login_inactive", create.Body.GetProperty("errors").GetProperty("ordering").EnumerateArray().Select(e => e.GetString()));
        await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE auth.users SET is_active = true WHERE id = {w.MerchantUserId}"));

        // A destination whose price is stopped after the quote is refused at create time.
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{w.MerchantId}/pricing/{w.Destination}",
            w.Admin.AccessToken, new { deliveryFeeFils = 3000, isActive = false })).Status);
        Assert.Equal("destination_not_orderable", FieldError(await CreateAsync(Body(w, quote)), "destinationAreaId"));
        Assert.Equal("destination_not_orderable", FieldError(await AdminQuoteAsync(w), "destinationAreaId"));
        Assert.Equal(0, await DbAsync<int>($"SELECT count(*)::int AS \"Value\" FROM orders.orders WHERE merchant_id = {w.MerchantId}"));
    }

    [Fact]
    public async Task Field_limits_are_counted_in_characters_and_every_rule_has_its_code()
    {
        var w = await WorldAsync();
        _adminToken = w.Admin.AccessToken;
        var quote = await AdminQuoteIdAsync(w);
        async Task<string?> Code(Action<Dictionary<string, object?>, Dictionary<string, object?>> change, string field) =>
            FieldError(await CreateAsync(Body(w, quote, change)), field);

        var empty = await CreateAsync(new { });
        Assert.Equal("validation_failed", empty.Code);
        foreach (var (field, code) in new[] { ("merchantId", "merchant_required"), ("quoteId", "quote_required"), ("destinationAreaId", "destination_required"),
            ("destination", "destination_point_invalid"), ("addressText", "destination_address_required"), ("zoneReviewConfirmed", "zone_review_required") })
            Assert.Equal(code, FieldError(empty, field));

        Assert.Equal("destination_point_invalid", await Code((_, d) => { d["latitude"] = 0.0; d["longitude"] = 0.0; }, "destination"));
        Assert.Equal("destination_point_invalid", await Code((_, d) => d["latitude"] = 91.0, "destination"));
        Assert.Equal("destination_point_invalid", await Code((_, d) => d["longitude"] = -181.0, "destination"));
        Assert.Equal("destination_address_required", await Code((b, d) => { d["addressText"] = "   "; b["buildingDetails"] = " "; }, "addressText"));
        // 300 emoji (600 UTF-16 units) + 201 letters is 501 characters: too long. 250 emoji + 250 letters is exactly 500.
        Assert.Equal("destination_address_too_long",
            await Code((b, d) => { d["addressText"] = string.Concat(Enumerable.Repeat("🏠", 300)); b["buildingDetails"] = new string('ب', 201); }, "addressText"));
        Assert.Equal("place_id_too_long", await Code((_, d) => d["placeId"] = new string('p', 301), "placeId"));
        Assert.Equal("customer_phone_invalid", await Code((b, _) => b["customerPhone"] = "0691112223", "customerPhone"));
        Assert.Equal("delivery_notes_too_long", await Code((b, _) => b["deliveryNotes"] = new string('م', 501), "deliveryNotes"));
        Assert.Equal("zone_review_required", await Code((b, _) => b["zoneReviewConfirmed"] = false, "zoneReviewConfirmed"));
        Assert.Equal(0, await DbAsync<int>($"SELECT count(*)::int AS \"Value\" FROM orders.orders WHERE merchant_id = {w.MerchantId}"));

        // At the limits it is accepted: 500 emoji notes, 300-character place id, building details alone, and no phone.
        var ok = await CreateAsync(Body(w, quote, (b, d) =>
        {
            d["addressText"] = string.Concat(Enumerable.Repeat("🏠", 250));
            b["buildingDetails"] = new string('ب', 250);
            d["placeId"] = new string('p', 300);
            b["deliveryNotes"] = string.Concat(Enumerable.Repeat("📦", 500));
            b["customerPhone"] = null;
        }));
        Assert.True(ok.Status == HttpStatusCode.Created, ok.Raw);
        var onlyBuilding = await CreateAsync(Body(w, await AdminQuoteIdAsync(w), (b, d) => { d["addressText"] = null; d["placeId"] = " "; }));
        Assert.True(onlyBuilding.Status == HttpStatusCode.Created, onlyBuilding.Raw);
        var orderId = onlyBuilding.Body.GetProperty("orderId").GetGuid();
        Assert.Equal(1, await DbAsync<int>($"SELECT count(*)::int AS \"Value\" FROM orders.orders WHERE id = {orderId} AND destination_address_text IS NULL AND destination_place_id IS NULL"));
    }

    [Fact]
    public async Task Only_the_assigned_Captain_receives_the_exact_destination_and_only_after_pickup()
    {
        var w = await WorldAsync();
        var (orderId, number) = await ExternalOrderAsync(w);
        var captain = await ReadyCaptainAsync(w.Admin);

        // The offer carries the area and fee only.
        var offered = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/orders/{number}/private-offer", w.Admin.AccessToken, new { captainUserId = captain.Id });
        Assert.True(offered.Status == HttpStatusCode.Created, offered.Raw);
        var offers = await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/offers", captain.Session.AccessToken);
        var offer = offers.Body.EnumerateArray().Single(o => o.GetProperty("orderId").GetGuid() == orderId);
        Assert.DoesNotContain("شارع", offer.GetRawText());
        Assert.DoesNotContain("0791112223", offer.GetRawText());

        // Accepted, before pickup: no exact destination on any Captain read.
        var accepted = await factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/offers/{offer.GetProperty("offerId").GetGuid()}/accept", captain.Session.AccessToken);
        Assert.True(accepted.Status == HttpStatusCode.OK, accepted.Raw);
        Assert.Equal("admin_external", accepted.Body.GetProperty("origin").GetString());
        Assert.Equal(JsonValueKind.Null, accepted.Body.GetProperty("externalDestination").ValueKind);
        Assert.Equal(JsonValueKind.Null, (await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/orders/active", captain.Session.AccessToken))
            .Body.GetProperty("externalDestination").ValueKind);
        var arrived = await factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/orders/{number}/arrival", captain.Session.AccessToken);
        Assert.Equal(JsonValueKind.Null, arrived.Body.GetProperty("externalDestination").ValueKind);

        // After pickup (no pickup route exists yet, so the stage is set in the database), the assigned Captain gets it.
        foreach (var status in new[] { "picked_up", "on_the_way" })
        {
            await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE orders.orders SET status = {status} WHERE id = {orderId}"));
            var read = await factory.CallAsync(HttpMethod.Get, $"/api/v1/captain/orders/{number}", captain.Session.AccessToken);
            var exact = read.Body.GetProperty("externalDestination");
            Assert.Equal(Latitude, exact.GetProperty("latitude").GetDouble(), 6);
            Assert.Equal(Longitude, exact.GetProperty("longitude").GetDouble(), 6);
            Assert.Equal("شارع المدينة المنورة 🏠", exact.GetProperty("addressText").GetString());
            Assert.Equal("عمارة 12، الطابق الثالث", exact.GetProperty("buildingDetails").GetString());
            Assert.Equal(exact.GetRawText(), (await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/orders/active", captain.Session.AccessToken))
                .Body.GetProperty("externalDestination").GetRawText());
        }

        // Another Captain never reads it, and once the assignment ends the former Captain cannot either.
        var stranger = await ReadyCaptainAsync(w.Admin);
        Assert.Equal("not_found", (await factory.CallAsync(HttpMethod.Get, $"/api/v1/captain/orders/{number}", stranger.Session.AccessToken)).Code);
        await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE orders.order_assignments SET ended_at = assigned_at WHERE order_id = {orderId}"));
        Assert.Equal("not_found", (await factory.CallAsync(HttpMethod.Get, $"/api/v1/captain/orders/{number}", captain.Session.AccessToken)).Code);
    }

    /// <summary>
    /// Both Captain commands on one external order, replayed at each stage. <paramref name="legacy"/> null keeps
    /// the records as the current commands wrote them; otherwise both are rewritten in that old format.
    /// </summary>
    [Theory]
    [InlineData(null)]
    [InlineData(LegacyCaptainPayload.R7)]
    public async Task Captain_replays_release_the_exact_destination_only_between_pickup_and_the_end_of_the_assignment(LegacyCaptainPayload? legacy)
    {
        var w = await WorldAsync();
        var (orderId, number) = await ExternalOrderAsync(w);
        var captain = await ReadyCaptainAsync(w.Admin);
        var offered = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/orders/{number}/private-offer", w.Admin.AccessToken, new { captainUserId = captain.Id });
        Assert.True(offered.Status == HttpStatusCode.Created, offered.Raw);
        var offerId = offered.Body.GetProperty("openOffer").GetProperty("offerId").GetGuid();
        var (acceptKey, arriveKey) = (Guid.NewGuid().ToString("D"), Guid.NewGuid().ToString("D"));
        Task<ApiResult> Accept() => factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/offers/{offerId}/accept", captain.Session.AccessToken, key: acceptKey);
        Task<ApiResult> Arrive() => factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/orders/{number}/arrival", captain.Session.AccessToken, key: arriveKey);

        var accepted = await Accept();
        Assert.True(accepted.Status == HttpStatusCode.OK, accepted.Raw);
        var arrived = await Arrive();
        Assert.True(arrived.Status == HttpStatusCode.OK, arrived.Raw);
        (string Type, string Key, ApiResult First, Func<Task<ApiResult>> Replay)[] commands =
        [
            (CaptainOfferEndpoints.AcceptCommand, acceptKey, accepted, Accept),
            (OrderLifecycleEndpoints.ArrivalCommand, arriveKey, arrived, Arrive),
        ];
        foreach (var c in commands)
        {
            if (legacy is { } format) await factory.MakeLegacyAsync(format, captain.Id, c.Type, c.Key, c.First.Body);
            else CaptainReplayFixtures.AssertRedacted(c.First.Body, await factory.StoredBodyAsync(captain.Id, c.Type, c.Key)); // what the commands store
        }
        var writes = await factory.OrderWritesAsync(orderId);

        foreach (var c in commands)
        {
            var replay = await c.Replay();
            CaptainReplayFixtures.AssertReplay(replay);
            Assert.Equal("0791112223", replay.Body.GetProperty("customerPhone").GetString());
            Assert.Equal(JsonValueKind.Null, replay.Body.GetProperty("externalDestination").ValueKind);
        }

        // No pickup route exists yet, so the stage is set in the database.
        foreach (var status in new[] { "picked_up", "on_the_way" })
        {
            await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE orders.orders SET status = {status} WHERE id = {orderId}"));
            foreach (var c in commands)
            {
                var replay = await c.Replay();
                CaptainReplayFixtures.AssertReplay(replay);
                Assert.Equal(status, replay.Body.GetProperty("status").GetString());
                var exact = replay.Body.GetProperty("externalDestination");
                Assert.Equal(Latitude, exact.GetProperty("latitude").GetDouble(), 6);
                Assert.Equal(Longitude, exact.GetProperty("longitude").GetDouble(), 6);
                Assert.Equal("عمارة 12، الطابق الثالث", exact.GetProperty("buildingDetails").GetString());
            }
        }

        // Still on the way, but no longer this Captain's order.
        await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE orders.order_assignments SET ended_at = assigned_at WHERE order_id = {orderId}"));
        foreach (var c in commands)
        {
            var replay = await c.Replay();
            CaptainReplayFixtures.AssertReplay(replay);
            CaptainReplayFixtures.AssertRedacted(c.First.Body, replay.Body);
        }
        Assert.Equal(writes, await factory.OrderWritesAsync(orderId));
    }

    private sealed record Captain(Guid Id, SignedIn Session);

    /// <summary>A new Captain, Available with a fresh, precise fix near the pickup.</summary>
    private async Task<Captain> ReadyCaptainAsync(SignedIn admin)
    {
        var username = ApiClient.NewUsername("cap");
        var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username, password = ApiClient.StrongPassword, fullName = "كابتن " + username[^4..], phoneNumber = "0791234567" });
        Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
        using var client = factory.Client();
        var session = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/availability", session.AccessToken, new { isAvailable = true })).Status);
        var report = await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/location", session.AccessToken, new
        {
            latitude = CatalogueFixtures.Latitude + 0.01, longitude = CatalogueFixtures.Longitude, accuracyMeters = 20,
            capturedAt = factory.Clock.GetUtcNow(),
        }, key: "");
        Assert.True((int)report.Status < 300, report.Raw);
        return new Captain(created.Body.GetProperty("userId").GetGuid(), session);
    }

    [Fact]
    public async Task External_create_that_waited_on_the_quote_lock_past_expiry_is_refused_and_leaves_the_quote_unused()
    {
        var w = await WorldAsync();
        _adminToken = w.Admin.AccessToken;
        var quoteId = await AdminQuoteIdAsync(w);
        // Shorten this test quote to one second so the boundary is reached without outliving the session.
        await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE orders.delivery_quotes SET expires_at = created_at + interval '1 second' WHERE id = {quoteId}"));

        Task<ApiResult> create;
        await using (var held = await HeldRowLock.AcquireAsync(factory.ConnectionString, "SELECT 1 FROM orders.delivery_quotes WHERE id = @id FOR UPDATE", ("id", quoteId)))
        {
            create = CreateAsync(Body(w, quoteId));
            await held.WaitUntilBlockedAsync(create);
            factory.Clock.Advance(TimeSpan.FromSeconds(1)); // the expiry instant
        }
        Assert.Equal("quote_expired", (await create).Code);
        Assert.Equal(0, await DbAsync<int>($"SELECT count(*)::int AS \"Value\" FROM orders.orders WHERE quote_id = {quoteId}"));

        // One second earlier the same wait would still have succeeded, stamped with the time it proceeded.
        var fresh = await AdminQuoteIdAsync(w);
        await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE orders.delivery_quotes SET expires_at = created_at + interval '2 seconds' WHERE id = {fresh}"));
        await using (var held = await HeldRowLock.AcquireAsync(factory.ConnectionString, "SELECT 1 FROM orders.delivery_quotes WHERE id = @id FOR UPDATE", ("id", fresh)))
        {
            create = CreateAsync(Body(w, fresh));
            await held.WaitUntilBlockedAsync(create);
            factory.Clock.Advance(TimeSpan.FromSeconds(1));
        }
        var created = await create;
        Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
        Assert.Equal(factory.Clock.GetUtcNow(), created.Body.GetProperty("createdAt").GetDateTimeOffset());
    }
}
