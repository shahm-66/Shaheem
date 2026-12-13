using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Dispatch.Domain;
using Shahm.Modules.Dispatch.Features;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Audit;

namespace Shahm.IntegrationTests;

/// <summary>
/// Slice C1 (D-A117): the Admin queue, two-minute private offers, eligibility at offer and acceptance,
/// first-wins acceptance under the order lock, idempotent retries, effective expiry on reads and the
/// active order. Every assignment is obtained through the API; the clock is the factory's fake clock.
/// </summary>
public sealed class DispatchTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private sealed record Captain(Guid Id, string Username, SignedIn Session);

    /// <summary>Distinct device times for reports made at one fake-clock instant (the server ignores repeats).</summary>
    private int _sample;

    private sealed record World(SignedIn Admin, Guid Destination, Guid MerchantId, SignedIn Merchant);

    private async Task<World> WorldAsync()
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var destination = await factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        var (merchantId, _, username) = await factory.CreateMerchantAsync(admin.AccessToken, pickup);
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", admin.AccessToken,
            new { action = "enable", areaIds = new[] { destination } })).Status);
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{destination}", admin.AccessToken,
            new { deliveryFeeFils = 2500, isActive = true })).Status);
        using var client = factory.Client();
        var merchant = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        return new World(admin, destination, merchantId, merchant);
    }

    /// <summary>A Merchant test order (the C1 starting point); returns its id and number.</summary>
    private async Task<(Guid Id, string Number)> OrderAsync(World w, long? goods = 12_350)
    {
        var quote = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", w.Merchant.AccessToken, new { destinationAreaId = w.Destination }, key: "");
        Assert.True(quote.Status == HttpStatusCode.Created, quote.Raw);
        var order = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", w.Merchant.AccessToken, new
        {
            quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = w.Destination,
            customerName = "عميل تجريبي", customerPhone = "0791112223", deliveryNotes = "الطابق الثاني", goodsAmountFils = goods,
        });
        Assert.True(order.Status == HttpStatusCode.Created, order.Raw);
        return (order.Body.GetProperty("orderId").GetGuid(), order.Body.GetProperty("orderNumber").GetString()!);
    }

    /// <summary>A new Captain; by default Available with a fresh, precise fix near the pickup.</summary>
    private async Task<Captain> CaptainAsync(SignedIn admin, bool ready = true)
    {
        var username = ApiClient.NewUsername("cap");
        var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username, password = ApiClient.StrongPassword, fullName = "كابتن " + username[^4..], phoneNumber = "0791234567" });
        Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
        var captain = new Captain(created.Body.GetProperty("userId").GetGuid(), username, await SignInAsync(username));
        if (ready)
        {
            await SetAvailableAsync(captain, true);
            await ReportAsync(captain);
        }
        return captain;
    }

    private async Task<SignedIn> SignInAsync(string username)
    {
        using var client = factory.Client();
        return await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
    }

    private async Task SetAvailableAsync(Captain c, bool available)
    {
        var r = await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/availability", c.Session.AccessToken, new { isAvailable = available });
        Assert.True(r.Status == HttpStatusCode.OK, r.Raw);
    }

    private Task<ApiResult> ReportAsync(Captain c, double accuracy = 20, DateTimeOffset? capturedAt = null, string? token = null) =>
        factory.CallAsync(HttpMethod.Put, "/api/v1/captain/location", token ?? c.Session.AccessToken, new
        {
            latitude = CatalogueFixtures.Latitude + 0.01, longitude = CatalogueFixtures.Longitude, accuracyMeters = accuracy,
            capturedAt = capturedAt ?? factory.Clock.GetUtcNow().AddMilliseconds(Interlocked.Increment(ref _sample)),
        }, key: "");

    private Task<ApiResult> OfferAsync(World w, string orderRef, Guid captainId, string? key = null) =>
        factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/orders/{orderRef}/private-offer", w.Admin.AccessToken, new { captainUserId = captainId }, key);

    private Task<ApiResult> AcceptAsync(Captain c, Guid offerId, string? key = null) =>
        factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/offers/{offerId}/accept", c.Session.AccessToken, key: key);

    private async Task<Guid> OpenOfferIdAsync(World w, string orderRef, Guid captainId)
    {
        var offered = await OfferAsync(w, orderRef, captainId);
        Assert.True(offered.Status == HttpStatusCode.Created, offered.Raw);
        return offered.Body.GetProperty("openOffer").GetProperty("offerId").GetGuid();
    }

    private static string[] Reasons(ApiResult r) =>
        [.. r.Body.GetProperty("errors").GetProperty("reasons").EnumerateArray().Select(e => e.GetString()!)];

    private Task<int> CountAsync(FormattableString sql) =>
        factory.WithDbAsync(db => db.Database.SqlQuery<int>(sql).SingleAsync());

    [Fact]
    public async Task Merchant_order_to_private_offer_to_acceptance_to_active_order_through_the_API()
    {
        var w = await WorldAsync();
        var (orderId, number) = await OrderAsync(w);
        var a = await CaptainAsync(w.Admin);
        var b = await CaptainAsync(w.Admin);

        // The queue lists the pending order; candidates show both Captains eligible, with distance and fix age.
        var queue = await factory.AllRowsAsync("/api/v1/admin/orders/directory?status=pending_dispatch", w.Admin.AccessToken);
        var row = queue.Single(o => o.GetProperty("orderId").GetGuid() == orderId);
        Assert.Equal("pending_dispatch", row.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, row.GetProperty("openOffer").ValueKind);
        var candidates = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/orders/{number}/offer-candidates?q={a.Username}", w.Admin.AccessToken);
        Assert.True(candidates.Body.GetProperty("offerable").GetBoolean());
        var ca = candidates.Body.GetProperty("candidates").EnumerateArray().Single(c => c.GetProperty("captainUserId").GetGuid() == a.Id);
        Assert.True(ca.GetProperty("eligible").GetBoolean());
        Assert.Empty(ca.GetProperty("reasons").EnumerateArray());
        Assert.Equal(0, ca.GetProperty("locationAgeSeconds").GetInt32());
        Assert.InRange(ca.GetProperty("distanceMeters").GetInt32(), 1000, 1200); // 0.01° of latitude ≈ 1.1 km

        // Private offer to A: two minutes of server time; A sees it with area and fee only, B sees nothing.
        var offered = await OfferAsync(w, number, a.Id);
        Assert.Equal(HttpStatusCode.Created, offered.Status);
        Assert.Equal("offered_privately", offered.Body.GetProperty("status").GetString());
        var open = offered.Body.GetProperty("openOffer");
        var offerId = open.GetProperty("offerId").GetGuid();
        Assert.Equal(factory.Clock.GetUtcNow().AddMinutes(2), open.GetProperty("expiresAt").GetDateTimeOffset());
        Assert.Equal(120, open.GetProperty("remainingSeconds").GetInt32());
        var aOffers = await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/offers", a.Session.AccessToken);
        var seen = Assert.Single(aOffers.Body.EnumerateArray());
        Assert.Equal(offerId, seen.GetProperty("offerId").GetGuid());
        Assert.Equal(2500, seen.GetProperty("deliveryFeeFils").GetInt64());
        Assert.False(seen.TryGetProperty("goodsAmountFils", out _));
        Assert.False(seen.TryGetProperty("customerPhone", out _));
        Assert.Empty((await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/offers", b.Session.AccessToken)).Body.EnumerateArray());

        // B cannot accept A's offer or read the order (no goods amount leak).
        Assert.Equal("not_found", (await AcceptAsync(b, offerId)).Code);
        Assert.Equal(HttpStatusCode.NotFound, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/captain/orders/{number}", b.Session.AccessToken)).Status);

        // A accepts with key K; the retry with K replays the same body and creates nothing more.
        // One second later, so the offer and its acceptance have different times in the history below.
        factory.Clock.Advance(TimeSpan.FromSeconds(1));
        var key = Guid.NewGuid().ToString();
        var accepted = await AcceptAsync(a, offerId, key);
        Assert.True(accepted.Status == HttpStatusCode.OK, accepted.Raw);
        Assert.Equal("accepted", accepted.Body.GetProperty("status").GetString());
        Assert.Equal(12_350, accepted.Body.GetProperty("goodsAmountFils").GetInt64());
        Assert.Equal(2500, accepted.Body.GetProperty("deliveryFeeFils").GetInt64());
        var replay = await AcceptAsync(a, offerId, key);
        Assert.Equal(HttpStatusCode.OK, replay.Status);
        Assert.Equal("true", replay.Headers.GetValues("Idempotent-Replayed").Single());
        Assert.True(System.Text.Json.Nodes.JsonNode.DeepEquals(System.Text.Json.Nodes.JsonNode.Parse(accepted.Raw), System.Text.Json.Nodes.JsonNode.Parse(replay.Raw)));
        Assert.Equal(1, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_assignments WHERE order_id = {orderId}"));

        // The active order survives a fresh sign-in (app restart on another session).
        var fresh = await SignInAsync(a.Username);
        var active = await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/orders/active", fresh.AccessToken);
        Assert.Equal(HttpStatusCode.OK, active.Status);
        Assert.Equal(number, active.Body.GetProperty("orderNumber").GetString());
        Assert.Equal(12_350, active.Body.GetProperty("goodsAmountFils").GetInt64());
        Assert.Equal(HttpStatusCode.NoContent, (await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/orders/active", b.Session.AccessToken)).Status);

        // The order leaves the queue; the Merchant sees "accepted"; history and audit are recorded.
        var after = await factory.AllRowsAsync("/api/v1/admin/orders/directory", w.Admin.AccessToken);
        Assert.DoesNotContain(after, o => o.GetProperty("orderId").GetGuid() == orderId);
        Assert.Equal("accepted", (await factory.CallAsync(HttpMethod.Get, $"/api/v1/merchant/orders/{number}", w.Merchant.AccessToken)).Body.GetProperty("status").GetString());
        var events = await factory.WithDbAsync(db => db.Set<OrderEvent>().Where(e => e.OrderId == orderId).OrderBy(e => e.OccurredAt).Select(e => e.EventType).ToListAsync());
        Assert.Equal([OrderEventTypes.OfferedPrivately, OrderEventTypes.OfferAccepted], events);
        Assert.Equal(1, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM system.audit_events WHERE event_type = {AuditTypes.OrderOfferAccepted} AND resource_id = {orderId.ToString("D")}"));
        var assignment = await factory.WithDbAsync(db => db.Set<OrderAssignment>().SingleAsync(x => x.OrderId == orderId));
        Assert.Equal((offerId, AssignmentStartReasons.PrivateOffer, a.Id), (assignment.OfferId!.Value, assignment.StartReason!, assignment.ActorUserId!.Value));
    }

    [Fact]
    public async Task Concurrent_acceptances_create_exactly_one_assignment()
    {
        var w = await WorldAsync();
        var (orderId, number) = await OrderAsync(w);
        var a = await CaptainAsync(w.Admin);
        var b = await CaptainAsync(w.Admin);
        var offerId = await OpenOfferIdAsync(w, number, a.Id);

        var attempts = Enumerable.Range(0, 4).Select(_ => AcceptAsync(a, offerId)).Append(AcceptAsync(b, offerId)).ToArray();
        var results = await Task.WhenAll(attempts);
        Assert.Equal(1, results.Count(r => r.Status == HttpStatusCode.OK));
        Assert.All(results.Where(r => r.Status != HttpStatusCode.OK), r => Assert.Contains(r.Code, new[] { "offer_unavailable", "not_found", "concurrent_update" }));
        Assert.Equal("not_found", results[^1].Code);
        Assert.Equal(1, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_assignments WHERE order_id = {orderId}"));
        Assert.Equal(1, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_assignments WHERE captain_user_id = {a.Id} AND ended_at IS NULL"));
    }

    [Fact]
    public async Task Two_offers_to_one_Captain_accepted_in_parallel_leave_one_live_assignment()
    {
        var w = await WorldAsync();
        var (_, first) = await OrderAsync(w);
        var (_, second) = await OrderAsync(w);
        var a = await CaptainAsync(w.Admin);
        var o1 = await OpenOfferIdAsync(w, first, a.Id);
        var o2 = await OpenOfferIdAsync(w, second, a.Id);
        var results = await Task.WhenAll(AcceptAsync(a, o1), AcceptAsync(a, o2));
        Assert.Equal(1, results.Count(r => r.Status == HttpStatusCode.OK));
        var refused = results.Single(r => r.Status != HttpStatusCode.OK);
        Assert.True(refused.Code is "captain_not_eligible" or "offer_unavailable" or "concurrent_update", refused.Raw);
        if (refused.Code == "captain_not_eligible") Assert.Equal(["active_assignment"], Reasons(refused));
        Assert.Equal(1, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_assignments WHERE captain_user_id = {a.Id} AND ended_at IS NULL"));
    }

    [Fact]
    public async Task An_offer_expires_after_two_minutes_on_reads_and_a_replacement_offer_records_the_expiry()
    {
        var w = await WorldAsync();
        var (orderId, number) = await OrderAsync(w);
        var a = await CaptainAsync(w.Admin);
        var offerId = await OpenOfferIdAsync(w, number, a.Id);
        var expiresAt = factory.Clock.GetUtcNow().AddMinutes(2);

        factory.Clock.Advance(TimeSpan.FromSeconds(120));
        // Reads compute expiry without writing.
        Assert.Empty((await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/offers", a.Session.AccessToken)).Body.EnumerateArray());
        var queued = (await factory.AllRowsAsync("/api/v1/admin/orders/directory", w.Admin.AccessToken))
            .Single(o => o.GetProperty("orderId").GetGuid() == orderId);
        Assert.Equal("pending_dispatch", queued.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, queued.GetProperty("openOffer").ValueKind);
        // A refused acceptance at the expiry instant leaves every row unchanged.
        Assert.Equal("offer_unavailable", (await AcceptAsync(a, offerId)).Code);
        var stored = await factory.WithDbAsync(db => db.Set<OrderOffer>().AsNoTracking().SingleAsync(o => o.Id == offerId));
        Assert.Equal(OfferStatuses.Open, stored.Status);
        Assert.Equal(OrderStatuses.OfferedPrivately, await factory.WithDbAsync(db => db.Set<Order>().Where(o => o.Id == orderId).Select(o => o.Status).SingleAsync()));
        Assert.Equal(0, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_assignments WHERE order_id = {orderId}"));

        // A replacement offer (to a Captain with a fresh fix) persists the expiry and its history at the expiry time.
        var b = await CaptainAsync(w.Admin);
        var replacement = await OfferAsync(w, number, b.Id);
        Assert.Equal(HttpStatusCode.Created, replacement.Status);
        stored = await factory.WithDbAsync(db => db.Set<OrderOffer>().AsNoTracking().SingleAsync(o => o.Id == offerId));
        Assert.Equal((OfferStatuses.Expired, expiresAt), (stored.Status, stored.RespondedAt!.Value));
        var events = (await factory.WithDbAsync(db => db.Set<OrderEvent>().Where(e => e.OrderId == orderId).Select(e => new { e.EventType, e.OccurredAt }).ToListAsync()))
            .OrderBy(e => e.OccurredAt).ThenBy(e => e.EventType == OrderEventTypes.OfferedPrivately ? 1 : 0).ToList();
        Assert.Equal([OrderEventTypes.OfferedPrivately, OrderEventTypes.OfferExpired, OrderEventTypes.OfferedPrivately], events.Select(e => e.EventType));
        Assert.Equal(expiresAt, events[1].OccurredAt);
        Assert.Equal("accepted", (await AcceptAsync(b, replacement.Body.GetProperty("openOffer").GetProperty("offerId").GetGuid())).Body.GetProperty("status").GetString());
    }

    [Fact]
    public async Task One_second_before_expiry_the_offer_is_still_acceptable_and_an_open_offer_blocks_another()
    {
        var w = await WorldAsync();
        var (_, number) = await OrderAsync(w);
        var a = await CaptainAsync(w.Admin);
        var b = await CaptainAsync(w.Admin);
        var offerId = await OpenOfferIdAsync(w, number, a.Id);
        var blocked = await OfferAsync(w, number, b.Id);
        Assert.Equal("order_not_dispatchable", blocked.Code);
        Assert.Equal("offered_privately", blocked.Body.GetProperty("errors").GetProperty("status")[0].GetString());
        factory.Clock.Advance(TimeSpan.FromSeconds(60));
        await ReportAsync(a); // keep A's fix fresh
        factory.Clock.Advance(TimeSpan.FromSeconds(59));
        Assert.Equal(HttpStatusCode.OK, (await AcceptAsync(a, offerId)).Status);
        Assert.Equal("order_not_dispatchable", (await OfferAsync(w, number, b.Id)).Code);
    }

    [Fact]
    public async Task Eligibility_is_checked_at_offer_with_inclusive_location_and_wallet_boundaries()
    {
        var w = await WorldAsync();
        var (_, number) = await OrderAsync(w);

        async Task<string[]> RefusedAsync(Captain c)
        {
            var r = await OfferAsync(w, number, c.Id);
            Assert.True(r.Code == "captain_not_eligible", r.Raw);
            return Reasons(r);
        }

        // Not Available.
        var idle = await CaptainAsync(w.Admin, ready: false);
        await ReportAsync(idle);
        Assert.Equal(["not_available"], await RefusedAsync(idle));

        // Location: none, exactly 90 s old (eligible), 91 s old (stale), exactly 100 m (eligible), above 100 m.
        var noFix = await CaptainAsync(w.Admin, ready: false);
        await SetAvailableAsync(noFix, true);
        Assert.Equal(["location_missing"], await RefusedAsync(noFix));
        var aging = await CaptainAsync(w.Admin);
        factory.Clock.Advance(TimeSpan.FromSeconds(91));
        Assert.Equal(["location_stale"], await RefusedAsync(aging));
        await ReportAsync(aging);
        factory.Clock.Advance(TimeSpan.FromSeconds(90));
        var candidates = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/orders/{number}/offer-candidates?q={aging.Username}", w.Admin.AccessToken);
        Assert.True(candidates.Body.GetProperty("candidates").EnumerateArray().Single(c => c.GetProperty("captainUserId").GetGuid() == aging.Id).GetProperty("eligible").GetBoolean());
        var vague = await CaptainAsync(w.Admin);
        await ReportAsync(vague, accuracy: 100.5);
        Assert.Equal(["location_inaccurate"], await RefusedAsync(vague));
        await ReportAsync(vague, accuracy: 100);

        // A fix from a replaced session does not count after a new sign-in.
        var relogged = await CaptainAsync(w.Admin);
        relogged = relogged with { Session = await SignInAsync(relogged.Username) };
        Assert.Equal(["location_missing"], await RefusedAsync(relogged));
        await ReportAsync(relogged);

        // Wallet: −1,000 fils blocks; −999 is eligible.
        var poor = await CaptainAsync(w.Admin);
        Assert.Equal(HttpStatusCode.Created, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captains/{poor.Id}/debits", w.Admin.AccessToken, new { amountFils = 1000, reason = "اختبار" })).Status);
        Assert.Equal(["wallet_blocked"], await RefusedAsync(poor));
        Assert.Equal(HttpStatusCode.Created, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captains/{poor.Id}/recharges", w.Admin.AccessToken, new { amountFils = 1 })).Status);

        // Suspended: the account is inactive (and its session, with the fix, is revoked).
        var suspended = await CaptainAsync(w.Admin);
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{suspended.Id}/status", w.Admin.AccessToken, new { isActive = false })).Status);
        Assert.Equal(["account_inactive", "location_missing"], await RefusedAsync(suspended));

        // Busy: a Captain holding a live assignment is refused for another order.
        var busy = await CaptainAsync(w.Admin);
        var (_, other) = await OrderAsync(w);
        Assert.Equal(HttpStatusCode.OK, (await AcceptAsync(busy, await OpenOfferIdAsync(w, other, busy.Id))).Status);
        Assert.Equal(["active_assignment"], await RefusedAsync(busy));

        // The ones fixed at the boundary are now eligible.
        Assert.Equal(HttpStatusCode.Created, (await OfferAsync(w, number, poor.Id)).Status);
    }

    [Fact]
    public async Task Eligibility_is_rechecked_at_acceptance()
    {
        var w = await WorldAsync();

        async Task<string[]> AcceptRefusedAsync(Captain c, Guid offer)
        {
            var r = await AcceptAsync(c, offer);
            Assert.True(r.Code == "captain_not_eligible", r.Raw);
            return Reasons(r);
        }

        var (_, o1) = await OrderAsync(w);
        var unavailable = await CaptainAsync(w.Admin);
        var offer1 = await OpenOfferIdAsync(w, o1, unavailable.Id);
        await SetAvailableAsync(unavailable, false);
        Assert.Equal(["not_available"], await AcceptRefusedAsync(unavailable, offer1));

        var (_, o2) = await OrderAsync(w);
        var debited = await CaptainAsync(w.Admin);
        var offer2 = await OpenOfferIdAsync(w, o2, debited.Id);
        Assert.Equal(HttpStatusCode.Created, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captains/{debited.Id}/debits", w.Admin.AccessToken, new { amountFils = 5000, reason = "اختبار" })).Status);
        Assert.Equal(["wallet_blocked"], await AcceptRefusedAsync(debited, offer2));

        var (_, o3) = await OrderAsync(w);
        var stale = await CaptainAsync(w.Admin);
        var offer3 = await OpenOfferIdAsync(w, o3, stale.Id);
        factory.Clock.Advance(TimeSpan.FromSeconds(91));
        Assert.Equal(["location_stale"], await AcceptRefusedAsync(stale, offer3));
        // Still within the two minutes: a fresh fix makes the same offer acceptable.
        await ReportAsync(stale);
        Assert.Equal(HttpStatusCode.OK, (await AcceptAsync(stale, offer3)).Status);
    }

    [Fact]
    public async Task Suspension_and_acceptance_race_never_both_succeed()
    {
        for (var round = 0; round < 3; round++)
        {
            var w = await WorldAsync();
            var (orderId, number) = await OrderAsync(w);
            var a = await CaptainAsync(w.Admin);
            var offerId = await OpenOfferIdAsync(w, number, a.Id);
            var accept = AcceptAsync(a, offerId);
            var suspend = factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{a.Id}/status", w.Admin.AccessToken, new { isActive = false });
            var (accepted, suspended) = (await accept, await suspend);
            var assignments = await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_assignments WHERE order_id = {orderId}");
            if (accepted.Status == HttpStatusCode.OK)
            {
                Assert.Equal("account_has_active_delivery", suspended.Code);
                Assert.Equal(1, assignments);
            }
            else
            {
                Assert.Equal(HttpStatusCode.OK, suspended.Status);
                Assert.True(accepted.Code is "invalid_session" or "captain_not_eligible", accepted.Raw);
                Assert.Equal(0, assignments);
            }
        }
    }

    [Fact]
    public async Task Location_reports_ignore_older_and_repeated_samples_and_validate_fields()
    {
        var w = await WorldAsync();
        var c = await CaptainAsync(w.Admin, ready: false);
        var t0 = factory.Clock.GetUtcNow();
        var first = await ReportAsync(c, capturedAt: t0);
        Assert.True(first.Body.GetProperty("accepted").GetBoolean());
        factory.Clock.Advance(TimeSpan.FromSeconds(30));
        // An older sample and a repeat of the same sample are ignored: freshness is not reset.
        var older = await ReportAsync(c, capturedAt: t0.AddSeconds(-5));
        Assert.False(older.Body.GetProperty("accepted").GetBoolean());
        Assert.Equal(t0, older.Body.GetProperty("receivedAt").GetDateTimeOffset());
        Assert.False((await ReportAsync(c, capturedAt: t0)).Body.GetProperty("accepted").GetBoolean());
        var newer = await ReportAsync(c, capturedAt: t0.AddSeconds(30));
        Assert.True(newer.Body.GetProperty("accepted").GetBoolean());
        Assert.Equal(factory.Clock.GetUtcNow(), newer.Body.GetProperty("receivedAt").GetDateTimeOffset());

        async Task<string?> FieldCode(object body, string field)
        {
            var r = await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/location", c.Session.AccessToken, body, key: "");
            Assert.Equal("validation_failed", r.Code);
            return r.Body.GetProperty("errors").GetProperty(field)[0].GetString();
        }
        var now = factory.Clock.GetUtcNow();
        Assert.Equal("latitude_invalid", await FieldCode(new { latitude = 91, longitude = 35.9, accuracyMeters = 10, capturedAt = now }, "latitude"));
        Assert.Equal("longitude_invalid", await FieldCode(new { latitude = 31.9, longitude = 181, accuracyMeters = 10, capturedAt = now }, "longitude"));
        Assert.Equal("accuracy_invalid", await FieldCode(new { latitude = 31.9, longitude = 35.9, accuracyMeters = 0, capturedAt = now }, "accuracyMeters"));
        Assert.Equal("captured_at_required", await FieldCode(new { latitude = 31.9, longitude = 35.9, accuracyMeters = 10 }, "capturedAt"));
        Assert.Equal("captured_at_in_future", await FieldCode(new { latitude = 31.9, longitude = 35.9, accuracyMeters = 10, capturedAt = now.AddMinutes(3) }, "capturedAt"));
        Assert.Equal("location_not_set", await FieldCode(new { latitude = 0, longitude = 0, accuracyMeters = 10, capturedAt = now }, "latitude"));

        // Only Captains report; one row per Captain.
        Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/location", w.Admin.AccessToken,
            new { latitude = 31.9, longitude = 35.9, accuracyMeters = 10, capturedAt = now }, key: "")).Status);
        Assert.Equal(1, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM tracking.captain_latest_locations WHERE captain_user_id = {c.Id}"));
    }

    [Fact]
    public async Task Availability_is_an_idempotent_own_command_and_going_unavailable_keeps_the_live_trip()
    {
        var w = await WorldAsync();
        var c = await CaptainAsync(w.Admin, ready: false);
        var initial = await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/availability", c.Session.AccessToken);
        Assert.False(initial.Body.GetProperty("isAvailable").GetBoolean());

        var key = Guid.NewGuid().ToString();
        var on = await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/availability", c.Session.AccessToken, new { isAvailable = true }, key);
        Assert.True(on.Body.GetProperty("isAvailable").GetBoolean() && on.Body.GetProperty("changed").GetBoolean());
        var replay = await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/availability", c.Session.AccessToken, new { isAvailable = true }, key);
        Assert.Equal("true", replay.Headers.GetValues("Idempotent-Replayed").Single());
        Assert.Equal(on.Body.GetProperty("changedAt").GetDateTimeOffset(), replay.Body.GetProperty("changedAt").GetDateTimeOffset());
        Assert.Equal("idempotency_conflict", (await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/availability", c.Session.AccessToken, new { isAvailable = false }, key)).Code);
        Assert.Equal("is_available_required", (await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/availability", c.Session.AccessToken, new { })).Body.GetProperty("errors").GetProperty("isAvailable")[0].GetString());
        Assert.False((await factory.CallAsync(HttpMethod.Put, "/api/v1/captain/availability", c.Session.AccessToken, new { isAvailable = true })).Body.GetProperty("changed").GetBoolean());

        await ReportAsync(c);
        var (orderId, number) = await OrderAsync(w);
        Assert.Equal(HttpStatusCode.OK, (await AcceptAsync(c, await OpenOfferIdAsync(w, number, c.Id))).Status);
        await SetAvailableAsync(c, false);
        Assert.Equal(1, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_assignments WHERE order_id = {orderId} AND ended_at IS NULL"));
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/orders/active", c.Session.AccessToken)).Status);
        // Two real changes (on, then off); the repeated "on" changed nothing and was not audited.
        Assert.Equal(2, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM system.audit_events WHERE event_type = {AuditTypes.CaptainAvailabilityChanged} AND subject_user_id = {c.Id}"));
    }

    [Fact]
    public async Task Roles_and_validation_on_dispatch_routes()
    {
        var w = await WorldAsync();
        var (_, number) = await OrderAsync(w);
        var c = await CaptainAsync(w.Admin);
        Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/orders", c.Session.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/offers", w.Merchant.AccessToken)).Status);
        Assert.Equal("status_invalid", (await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/orders?status=delivered", w.Admin.AccessToken)).Body.GetProperty("errors").GetProperty("status")[0].GetString());
        Assert.Equal("captain_required", (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/orders/{number}/private-offer", w.Admin.AccessToken, new { })).Body.GetProperty("errors").GetProperty("captainUserId")[0].GetString());
        Assert.Equal("captain_not_found", (await OfferAsync(w, number, w.Admin.UserId)).Body.GetProperty("errors").GetProperty("captainUserId")[0].GetString());
        Assert.Equal("not_found", (await OfferAsync(w, "SH-999999999", c.Id)).Code);
        Assert.Equal("invalid_idempotency_key", (await OfferAsync(w, number, c.Id, key: "")).Code);
        Assert.Equal("not_found", (await AcceptAsync(c, Guid.NewGuid())).Code);
        // Same key, same Admin, different Captain: conflict; same key and body: replay.
        var key = Guid.NewGuid().ToString();
        var first = await OfferAsync(w, number, c.Id, key);
        Assert.Equal(HttpStatusCode.Created, first.Status);
        var again = await OfferAsync(w, number, c.Id, key);
        Assert.Equal("true", again.Headers.GetValues("Idempotent-Replayed").Single());
        Assert.True(System.Text.Json.Nodes.JsonNode.DeepEquals(System.Text.Json.Nodes.JsonNode.Parse(first.Raw), System.Text.Json.Nodes.JsonNode.Parse(again.Raw)));
        Assert.Equal("idempotency_conflict", (await OfferAsync(w, number, Guid.NewGuid(), key)).Code);
    }

    [Fact]
    public async Task The_database_keeps_one_open_offer_per_order_and_one_live_assignment_per_Captain()
    {
        var names = await factory.WithDbAsync(db => db.Database.SqlQuery<string>($"""
            SELECT indexname AS "Value" FROM pg_indexes WHERE schemaname IN ('dispatch', 'orders')
            UNION SELECT conname FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname IN ('dispatch', 'orders', 'tracking')
            """).ToListAsync());
        foreach (var name in new[] { "uq_order_offers_open_order", "uq_order_assignments_active_order", "uq_order_assignments_active_captain",
                     "uq_order_assignments_offer", "ck_order_offers_status", "ck_order_offers_expiry", "ck_order_offers_responded", "ck_order_events_type",
                     "fk_order_assignments_offer", "fk_captain_latest_locations_session", "ck_captain_latest_locations_accuracy" })
            Assert.Contains(name, names);

        var w = await WorldAsync();
        var (_, first) = await OrderAsync(w);
        var (secondId, _) = await OrderAsync(w);
        var c = await CaptainAsync(w.Admin);
        Assert.Equal(HttpStatusCode.OK, (await AcceptAsync(c, await OpenOfferIdAsync(w, first, c.Id))).Status);
        var now = factory.Clock.GetUtcNow();
        var duplicate = await Assert.ThrowsAsync<Npgsql.PostgresException>(() => factory.WithDbAsync(db => db.Database.ExecuteSqlAsync(
            $"INSERT INTO orders.order_assignments (id, order_id, captain_user_id, assigned_at) VALUES ({Guid.NewGuid()}, {secondId}, {c.Id}, {now})")));
        Assert.Equal("uq_order_assignments_active_captain", duplicate.ConstraintName);
    }

    // ---- Slice C2 (D-A90, D-A91, D-A117): first arrival and Merchant cancellation on the order lock ----

    private Task<ApiResult> ArriveAsync(Captain c, string orderRef, string? key = null) =>
        factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/orders/{orderRef}/arrival", c.Session.AccessToken, key: key);

    private Task<ApiResult> CancelAsync(SignedIn merchant, string orderRef, string? key = null) =>
        factory.CallAsync(HttpMethod.Post, $"/api/v1/merchant/orders/{orderRef}/cancel", merchant.AccessToken, key: key);

    /// <summary>An order accepted by a new ready Captain; returns the order and the Captain.</summary>
    private async Task<(Guid Id, string Number, Captain Captain)> AcceptedOrderAsync(World w)
    {
        var (orderId, number) = await OrderAsync(w);
        var c = await CaptainAsync(w.Admin);
        var accepted = await AcceptAsync(c, await OpenOfferIdAsync(w, number, c.Id));
        Assert.True(accepted.Status == HttpStatusCode.OK, accepted.Raw);
        return (orderId, number, c);
    }

    [Fact]
    public async Task First_arrival_is_recorded_once_and_a_repeat_returns_the_first_time()
    {
        var w = await WorldAsync();
        var (orderId, number, c) = await AcceptedOrderAsync(w);
        var arrivedAt = factory.Clock.GetUtcNow();

        var first = await ArriveAsync(c, number, "c2000000-0000-4000-8000-000000000001");
        Assert.True(first.Status == HttpStatusCode.OK, first.Raw);
        Assert.Equal(arrivedAt, first.Body.GetProperty("pickupArrivedAt").GetDateTimeOffset());
        Assert.Equal("accepted", first.Body.GetProperty("status").GetString());

        // A later repeat with a new key, and a replay of the first key, both keep the first time.
        factory.Clock.Advance(TimeSpan.FromSeconds(30));
        var repeat = await ArriveAsync(c, orderId.ToString());
        Assert.Equal(arrivedAt, repeat.Body.GetProperty("pickupArrivedAt").GetDateTimeOffset());
        var replay = await ArriveAsync(c, number, "c2000000-0000-4000-8000-000000000001");
        Assert.Equal(HttpStatusCode.OK, replay.Status);
        Assert.Equal(arrivedAt, replay.Body.GetProperty("pickupArrivedAt").GetDateTimeOffset());
        Assert.Equal(1, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_events WHERE order_id = {orderId} AND event_type = 'pickup_arrived'"));
        Assert.Equal(1, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM system.audit_events WHERE event_type = {AuditTypes.OrderPickupArrived} AND resource_id = {orderId.ToString("D")}"));
        var active = await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/orders/active", c.Session.AccessToken);
        Assert.Equal(arrivedAt, active.Body.GetProperty("pickupArrivedAt").GetDateTimeOffset());

        // The Merchant sees the arrival and the Captain's first name only, and can no longer cancel.
        var seen = await factory.CallAsync(HttpMethod.Get, $"/api/v1/merchant/orders/{number}", w.Merchant.AccessToken);
        Assert.Equal(arrivedAt, seen.Body.GetProperty("pickupArrivedAt").GetDateTimeOffset());
        Assert.Equal("كابتن", seen.Body.GetProperty("captainFirstName").GetString());
        Assert.Equal(JsonValueKind.Null, seen.Body.GetProperty("cancelledAt").ValueKind);
        Assert.DoesNotContain(seen.Body.EnumerateObject(), p => p.Name.Contains("phone", StringComparison.OrdinalIgnoreCase) && p.Name != "customerPhone");
        Assert.Equal("captain_arrived", (await CancelAsync(w.Merchant, number)).Code);

        // Only the assigned Captain can record it; an order never assigned to the caller is not found.
        var other = await CaptainAsync(w.Admin);
        Assert.Equal("not_found", (await ArriveAsync(other, number)).Code);
        var (_, pending) = await OrderAsync(w);
        Assert.Equal("not_found", (await ArriveAsync(c, pending)).Code);
    }

    [Fact]
    public async Task Merchant_cancel_before_arrival_ends_the_assignment_and_frees_the_Captain()
    {
        var w = await WorldAsync();
        var (orderId, number, c) = await AcceptedOrderAsync(w);
        Assert.Equal("كابتن", (await factory.CallAsync(HttpMethod.Get, $"/api/v1/merchant/orders/{number}", w.Merchant.AccessToken))
            .Body.GetProperty("captainFirstName").GetString());
        var at = factory.Clock.GetUtcNow();

        var cancelled = await CancelAsync(w.Merchant, number);
        Assert.True(cancelled.Status == HttpStatusCode.OK, cancelled.Raw);
        Assert.Equal("cancelled", cancelled.Body.GetProperty("status").GetString());
        Assert.Equal(at, cancelled.Body.GetProperty("cancelledAt").GetDateTimeOffset());
        Assert.Equal(JsonValueKind.Null, cancelled.Body.GetProperty("captainFirstName").ValueKind);

        var assignment = await factory.WithDbAsync(db => db.Set<OrderAssignment>().AsNoTracking().SingleAsync(a => a.OrderId == orderId));
        Assert.Equal(at, assignment.EndedAt);
        var cancelEvent = await factory.WithDbAsync(db => db.Set<OrderEvent>().AsNoTracking().SingleAsync(e => e.OrderId == orderId && e.EventType == OrderEventTypes.OrderCancelled));
        Assert.Equal((assignment.Id, (Guid?)null, at), (cancelEvent.AssignmentId!.Value, cancelEvent.OfferId, cancelEvent.OccurredAt));
        Assert.Equal(1, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM system.audit_events WHERE event_type = {AuditTypes.OrderCancelled} AND resource_id = {orderId.ToString("D")}"));

        // The Captain has no active order, cannot arrive, and is free for new work.
        Assert.Equal(HttpStatusCode.NoContent, (await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/orders/active", c.Session.AccessToken)).Status);
        Assert.Equal("order_cancelled", (await ArriveAsync(c, number)).Code);
        Assert.Equal("order_cancelled", (await CancelAsync(w.Merchant, number)).Code);
        Assert.DoesNotContain(await factory.AllRowsAsync("/api/v1/admin/orders/directory", w.Admin.AccessToken),
            o => o.GetProperty("orderId").GetGuid() == orderId);
        var (_, next) = await OrderAsync(w);
        Assert.Equal(HttpStatusCode.OK, (await AcceptAsync(c, await OpenOfferIdAsync(w, next, c.Id))).Status);
    }

    [Fact]
    public async Task Merchant_cancel_withdraws_an_open_offer_records_a_due_expiry_and_checks_ownership()
    {
        var w = await WorldAsync();
        var c = await CaptainAsync(w.Admin);

        // An open offer is withdrawn with the cancellation.
        var (openId, open) = await OrderAsync(w);
        var offerId = await OpenOfferIdAsync(w, open, c.Id);
        Assert.Equal(HttpStatusCode.OK, (await CancelAsync(w.Merchant, open)).Status);
        var offer = await factory.WithDbAsync(db => db.Set<OrderOffer>().AsNoTracking().SingleAsync(o => o.Id == offerId));
        Assert.Equal((OfferStatuses.Withdrawn, (DateTimeOffset?)factory.Clock.GetUtcNow(), (DateTimeOffset?)null), (offer.Status, offer.WithdrawnAt, offer.RespondedAt));
        Assert.Empty((await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/offers", c.Session.AccessToken)).Body.EnumerateArray());
        Assert.Equal("offer_unavailable", (await AcceptAsync(c, offerId)).Code);
        Assert.Equal(offerId, await factory.WithDbAsync(db => db.Set<OrderEvent>().Where(e => e.OrderId == openId && e.EventType == OrderEventTypes.OrderCancelled).Select(e => e.OfferId!.Value).SingleAsync()));

        // A due offer is recorded as expired at its expiry time, never withdrawn.
        var (dueId, due) = await OrderAsync(w);
        var dueOffer = await OpenOfferIdAsync(w, due, c.Id);
        var expiresAt = factory.Clock.GetUtcNow().AddMinutes(2);
        factory.Clock.Advance(TimeSpan.FromMinutes(3));
        Assert.Equal(HttpStatusCode.OK, (await CancelAsync(w.Merchant, due)).Status);
        offer = await factory.WithDbAsync(db => db.Set<OrderOffer>().AsNoTracking().SingleAsync(o => o.Id == dueOffer));
        Assert.Equal((OfferStatuses.Expired, (DateTimeOffset?)expiresAt), (offer.Status, offer.RespondedAt));
        var types = (await factory.WithDbAsync(db => db.Set<OrderEvent>().Where(e => e.OrderId == dueId).Select(e => new { e.EventType, e.OccurredAt }).ToListAsync()))
            .OrderBy(e => e.OccurredAt).Select(e => e.EventType);
        Assert.Equal([OrderEventTypes.OfferedPrivately, OrderEventTypes.OfferExpired, OrderEventTypes.OrderCancelled], types);

        // An order never offered cancels too; another branch, a Captain or a missing key cannot.
        var (_, plain) = await OrderAsync(w);
        var other = await WorldAsync();
        Assert.Equal("not_found", (await CancelAsync(other.Merchant, plain)).Code);
        Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/merchant/orders/{plain}/cancel", c.Session.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/orders/{plain}/arrival", w.Merchant.AccessToken)).Status);
        Assert.Equal("invalid_idempotency_key", (await CancelAsync(w.Merchant, plain, key: "")).Code);
        Assert.Equal(HttpStatusCode.OK, (await CancelAsync(w.Merchant, plain)).Status);
    }

    [Fact]
    public async Task Arrival_and_Merchant_cancel_race_exactly_one_commits()
    {
        var w = await WorldAsync();
        var outcomes = new List<string>();
        for (var round = 0; round < 6; round++)
        {
            var (orderId, number, c) = await AcceptedOrderAsync(w);
            var results = await Task.WhenAll(ArriveAsync(c, number), CancelAsync(w.Merchant, number));
            var (arrival, cancel) = (results[0], results[1]);
            Assert.Equal(1, results.Count(r => r.Status == HttpStatusCode.OK));
            var order = await factory.WithDbAsync(db => db.Set<Order>().AsNoTracking().SingleAsync(o => o.Id == orderId));
            var live = await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_assignments WHERE order_id = {orderId} AND ended_at IS NULL");
            if (arrival.Status == HttpStatusCode.OK)
            {
                Assert.Equal("captain_arrived", cancel.Code);
                Assert.Equal((OrderStatuses.Accepted, true, (DateTimeOffset?)null, 1), (order.Status, order.PickupArrivedAt.HasValue, order.CancelledAt, live));
                outcomes.Add("arrival");
            }
            else
            {
                Assert.Equal("order_cancelled", arrival.Code);
                Assert.Equal((OrderStatuses.Cancelled, (DateTimeOffset?)null, true, 0), (order.Status, order.PickupArrivedAt, order.CancelledAt.HasValue, live));
                outcomes.Add("cancel");
            }
        }
        Assert.Equal(6, outcomes.Count);
    }

    // ---- Review fixes (2026-12-12): times read after locks, replay visibility, queue filter, Merchant status ----

    /// <summary>Holds the Captain's wallet row lock, the last lock acceptance takes before reading the clock.</summary>
    private Task<HeldRowLock> HoldWalletAsync(Captain c) =>
        HeldRowLock.AcquireAsync(factory.ConnectionString, "SELECT 1 FROM finance.wallets WHERE captain_user_id = @id FOR UPDATE", ("id", c.Id));

    [Fact]
    public async Task Acceptance_that_waited_on_a_lock_past_the_offer_expiry_is_refused_and_writes_nothing()
    {
        var w = await WorldAsync();
        var (orderId, number) = await OrderAsync(w);
        var a = await CaptainAsync(w.Admin);
        var offerId = await OpenOfferIdAsync(w, number, a.Id);
        factory.Clock.Advance(TimeSpan.FromSeconds(60));
        await ReportAsync(a);
        factory.Clock.Advance(TimeSpan.FromSeconds(59)); // one second before expiry

        Task<ApiResult> accept;
        await using (var held = await HoldWalletAsync(a))
        {
            accept = AcceptAsync(a, offerId);
            await held.WaitUntilBlockedAsync(accept);
            factory.Clock.Advance(TimeSpan.FromSeconds(1)); // the expiry instant, while the request waits
        }
        var refused = await accept;
        Assert.Equal("offer_unavailable", refused.Code);
        Assert.Equal(0, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_assignments WHERE order_id = {orderId}"));
        Assert.Equal(1, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_events WHERE order_id = {orderId}"));
        var stored = await factory.WithDbAsync(db => db.Set<OrderOffer>().AsNoTracking().SingleAsync(o => o.Id == offerId));
        Assert.Equal((OfferStatuses.Open, (DateTimeOffset?)null), (stored.Status, stored.RespondedAt));
        Assert.Equal(OrderStatuses.OfferedPrivately, await factory.WithDbAsync(db => db.Set<Order>().Where(o => o.Id == orderId).Select(o => o.Status).SingleAsync()));
    }

    [Fact]
    public async Task Acceptance_that_waited_on_a_lock_rechecks_location_freshness_at_the_time_it_proceeds()
    {
        var w = await WorldAsync();
        var (orderId, number) = await OrderAsync(w);
        var a = await CaptainAsync(w.Admin);
        var offerId = await OpenOfferIdAsync(w, number, a.Id);
        factory.Clock.Advance(TimeSpan.FromSeconds(80)); // fix 80 s old: fresh when the request starts

        Task<ApiResult> accept;
        await using (var held = await HoldWalletAsync(a))
        {
            accept = AcceptAsync(a, offerId);
            await held.WaitUntilBlockedAsync(accept);
            factory.Clock.Advance(TimeSpan.FromSeconds(20)); // 100 s: stale, while the offer is still open
        }
        var refused = await accept;
        Assert.Equal("captain_not_eligible", refused.Code);
        Assert.Equal(["location_stale"], Reasons(refused));
        Assert.Equal(0, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_assignments WHERE order_id = {orderId}"));
    }

    [Fact]
    public async Task Acceptance_after_a_lock_wait_is_stamped_with_the_time_it_proceeds()
    {
        var w = await WorldAsync();
        var (orderId, number) = await OrderAsync(w);
        var a = await CaptainAsync(w.Admin);
        var offerId = await OpenOfferIdAsync(w, number, a.Id);

        Task<ApiResult> accept;
        await using (var held = await HoldWalletAsync(a))
        {
            accept = AcceptAsync(a, offerId);
            await held.WaitUntilBlockedAsync(accept);
            factory.Clock.Advance(TimeSpan.FromSeconds(10));
        }
        var accepted = await accept;
        Assert.True(accepted.Status == HttpStatusCode.OK, accepted.Raw);
        var proceededAt = factory.Clock.GetUtcNow();
        var assignment = await factory.WithDbAsync(db => db.Set<OrderAssignment>().AsNoTracking().SingleAsync(x => x.OrderId == orderId));
        var offer = await factory.WithDbAsync(db => db.Set<OrderOffer>().AsNoTracking().SingleAsync(o => o.Id == offerId));
        var accepted_event = await factory.WithDbAsync(db => db.Set<OrderEvent>().AsNoTracking().SingleAsync(e => e.OrderId == orderId && e.EventType == OrderEventTypes.OfferAccepted));
        Assert.Equal((proceededAt, (DateTimeOffset?)proceededAt, proceededAt), (assignment.AssignedAt, offer.RespondedAt, accepted_event.OccurredAt));
    }

    [Fact]
    public async Task Merchant_create_that_waited_on_the_quote_lock_past_expiry_is_refused_and_leaves_the_quote_unused()
    {
        var w = await WorldAsync();
        var quote = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", w.Merchant.AccessToken, new { destinationAreaId = w.Destination }, key: "");
        Assert.True(quote.Status == HttpStatusCode.Created, quote.Raw);
        var quoteId = quote.Body.GetProperty("quoteId").GetGuid();
        // Shorten this test quote to one second so the boundary is reached without outliving the session.
        await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE orders.delivery_quotes SET expires_at = created_at + interval '1 second' WHERE id = {quoteId}"));

        Task<ApiResult> create;
        await using (var held = await HeldRowLock.AcquireAsync(factory.ConnectionString, "SELECT 1 FROM orders.delivery_quotes WHERE id = @id FOR UPDATE", ("id", quoteId)))
        {
            create = factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", w.Merchant.AccessToken, new { quoteId, destinationAreaId = w.Destination });
            await held.WaitUntilBlockedAsync(create);
            factory.Clock.Advance(TimeSpan.FromSeconds(1)); // the expiry instant
        }
        Assert.Equal("quote_expired", (await create).Code);
        Assert.Equal(0, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.orders WHERE quote_id = {quoteId}"));
    }

    [Fact]
    public async Task Captain_command_replays_never_return_assignment_only_data_once_the_assignment_has_ended()
    {
        var w = await WorldAsync();
        var (orderId, number) = await OrderAsync(w);
        var c = await CaptainAsync(w.Admin);
        var offerId = await OpenOfferIdAsync(w, number, c.Id);
        const string acceptKey = "c5000000-0000-4000-8000-000000000001";
        var accepted = await AcceptAsync(c, offerId, acceptKey);
        Assert.True(accepted.Status == HttpStatusCode.OK, accepted.Raw);
        Assert.Equal("0791112223", accepted.Body.GetProperty("customerPhone").GetString());

        // While the assignment is live, a same-key retry is still a success with the full view.
        var replay = await AcceptAsync(c, offerId, acceptKey);
        Assert.Equal((HttpStatusCode.OK, "true"), (replay.Status, replay.Headers.GetValues("Idempotent-Replayed").Single()));
        Assert.Equal(("0791112223", "الطابق الثاني", 12_350L),
            (replay.Body.GetProperty("customerPhone").GetString(), replay.Body.GetProperty("deliveryNotes").GetString(), replay.Body.GetProperty("goodsAmountFils").GetInt64()));
        // The replay record itself never keeps the customer's data.
        Assert.Equal(0, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM system.idempotency_records WHERE actor_user_id = {c.Id} AND (response_payload::text LIKE '%0791112223%' OR response_payload::text LIKE '%الطابق%')"));

        // After the Merchant cancels, the replay is still the same success, without assignment-only data,
        // and writes nothing.
        Assert.Equal(HttpStatusCode.OK, (await CancelAsync(w.Merchant, number)).Status);
        var events = await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_events WHERE order_id = {orderId}");
        var late = await AcceptAsync(c, offerId, acceptKey);
        Assert.Equal((HttpStatusCode.OK, orderId), (late.Status, late.Body.GetProperty("orderId").GetGuid()));
        foreach (var field in new[] { "customerName", "customerPhone", "deliveryNotes", "goodsAmountFils", "externalDestination" })
            Assert.Equal(JsonValueKind.Null, late.Body.GetProperty(field).ValueKind);
        Assert.Equal(events, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_events WHERE order_id = {orderId}"));
        Assert.Equal(1, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_assignments WHERE order_id = {orderId}"));
        // The authorized read is closed too.
        Assert.Equal("not_found", (await factory.CallAsync(HttpMethod.Get, $"/api/v1/captain/orders/{number}", c.Session.AccessToken)).Code);
    }

    [Theory]
    [InlineData("POINT EMPTY")]
    [InlineData("POINT(0 0)")]
    public async Task An_unusable_stored_pickup_point_never_hides_the_active_order(string storedPoint)
    {
        // Legacy data only: today's pickup validation refuses these points, but the snapshot column has no check.
        var w = await WorldAsync();
        var (orderId, number) = await OrderAsync(w);
        var c = await CaptainAsync(w.Admin);
        var offerId = await OpenOfferIdAsync(w, number, c.Id);
        var acceptKey = Guid.NewGuid().ToString();
        var accepted = await AcceptAsync(c, offerId, acceptKey);
        Assert.Equal(CatalogueFixtures.Latitude, accepted.Body.GetProperty("pickup").GetProperty("latitude").GetDouble(), 6);
        Assert.Equal(CatalogueFixtures.Longitude, accepted.Body.GetProperty("pickup").GetProperty("longitude").GetDouble(), 6);
        Assert.Equal(1, await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync(
            $"UPDATE orders.orders SET pickup_point_snapshot = ST_GeogFromText('SRID=4326;' || {storedPoint}) WHERE id = {orderId}")));

        // Every assigned view keeps the order and reports "no pickup point" instead of failing or guessing one.
        var views = new[]
        {
            await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/orders/active", c.Session.AccessToken),
            await factory.CallAsync(HttpMethod.Get, $"/api/v1/captain/orders/{number}", c.Session.AccessToken),
            await AcceptAsync(c, offerId, acceptKey),
            await ArriveAsync(c, number),
        };
        foreach (var view in views)
        {
            Assert.True(view.Status == HttpStatusCode.OK, view.Raw);
            Assert.Equal(number, view.Body.GetProperty("orderNumber").GetString());
            Assert.Equal(JsonValueKind.Null, view.Body.GetProperty("pickup").ValueKind);
        }
        Assert.NotEqual(JsonValueKind.Null, views[^1].Body.GetProperty("pickupArrivedAt").ValueKind);
    }

    [Fact]
    public async Task Responses_with_locations_are_not_cacheable_and_offers_carry_no_point()
    {
        var w = await WorldAsync();
        var (_, number) = await OrderAsync(w);
        var c = await CaptainAsync(w.Admin);
        var offerId = await OpenOfferIdAsync(w, number, c.Id);
        var offers = await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/offers", c.Session.AccessToken);
        Assert.DoesNotContain("latitude", offers.Raw, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("pickup\"", offers.Raw, StringComparison.OrdinalIgnoreCase);

        foreach (var answer in new[]
        {
            offers,
            await AcceptAsync(c, offerId),
            await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/orders/active", c.Session.AccessToken),
            await factory.CallAsync(HttpMethod.Get, $"/api/v1/captain/orders/{number}", c.Session.AccessToken),
            await ArriveAsync(c, number),
            await ReportAsync(c),
            await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{w.MerchantId}", w.Admin.AccessToken),
            await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/merchants/directory", w.Admin.AccessToken),
            await factory.CallAsync(HttpMethod.Get, $"/api/v1/merchant/orders/{number}", w.Merchant.AccessToken),
            // Refusals too, so a shared cache never keeps an answer for the wrong account.
            await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/orders/SH-999999999", c.Session.AccessToken),
        })
            Assert.True(answer.Headers.CacheControl?.NoStore == true, $"{(int)answer.Status} {answer.Raw}");

        // Measured: the navigation point comes with the active order's single row, from one orders query.
        using var probe = new SqlProbe(factory);
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/orders/active", c.Session.AccessToken)).Status);
        var statements = probe.Take();
        Assert.Equal(2, statements.Count); // the live session check, then the order
        Assert.InRange(Assert.Single(statements, s => s.Text.Contains("orders.orders", StringComparison.Ordinal)).Reads, 1, 2);
    }

    [Fact]
    public async Task The_captain_location_routes_refuse_missing_sessions_and_other_roles()
    {
        var w = await WorldAsync();
        var fix = new { latitude = 31.95, longitude = 35.91, accuracyMeters = 10, capturedAt = factory.Clock.GetUtcNow() };
        foreach (var (method, path, body) in new (HttpMethod, string, object?)[]
        {
            (HttpMethod.Get, "/api/v1/captain/orders/active", null),
            (HttpMethod.Put, "/api/v1/captain/location", fix),
        })
        {
            foreach (var other in new[] { w.Admin.AccessToken, w.Merchant.AccessToken })
                Assert.Equal("forbidden", (await factory.CallAsync(method, path, other, body, key: "")).Code);
            using var client = factory.Client();
            using var anonymous = await client.SendAsync(new HttpRequestMessage(method, path) { Content = body is null ? null : JsonContent.Create(body) });
            Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        }
    }

    [Fact]
    public async Task Arrival_replays_follow_the_live_assignment()
    {
        var w = await WorldAsync();
        var (orderId, number, c) = await AcceptedOrderAsync(w);
        const string key = "c5000000-0000-4000-8000-000000000002";
        var first = await ArriveAsync(c, number, key);
        Assert.True(first.Status == HttpStatusCode.OK, first.Raw);
        var replay = await ArriveAsync(c, number, key);
        Assert.Equal(("0791112223", first.Body.GetProperty("pickupArrivedAt").GetDateTimeOffset()),
            (replay.Body.GetProperty("customerPhone").GetString(), replay.Body.GetProperty("pickupArrivedAt").GetDateTimeOffset()));

        // No route ends an assignment after arrival yet; end it directly, as a later handover or Admin
        // cancellation would, and check that the replay no longer carries the customer's data.
        await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE orders.order_assignments SET ended_at = {factory.Clock.GetUtcNow()} WHERE order_id = {orderId}"));
        var late = await ArriveAsync(c, number, key);
        Assert.Equal(HttpStatusCode.OK, late.Status);
        Assert.Equal(JsonValueKind.Null, late.Body.GetProperty("customerPhone").ValueKind);
        Assert.Equal(JsonValueKind.Null, late.Body.GetProperty("goodsAmountFils").ValueKind);
        Assert.Equal(1, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_events WHERE order_id = {orderId} AND event_type = 'pickup_arrived'"));
    }

    [Theory]
    [InlineData(LegacyCaptainPayload.C1)]
    [InlineData(LegacyCaptainPayload.C2)]
    [InlineData(LegacyCaptainPayload.R7)]
    public async Task A_legacy_acceptance_record_replays_the_live_view_then_a_safe_answer_after_Merchant_cancellation(LegacyCaptainPayload format)
    {
        var w = await WorldAsync();
        var (orderId, number) = await OrderAsync(w);
        var c = await CaptainAsync(w.Admin);
        var offerId = await OpenOfferIdAsync(w, number, c.Id);
        var key = Guid.NewGuid().ToString("D");
        var accepted = await AcceptAsync(c, offerId, key);
        Assert.True(accepted.Status == HttpStatusCode.OK, accepted.Raw);
        await factory.MakeLegacyAsync(format, c.Id, CaptainOfferEndpoints.AcceptCommand, key, accepted.Body);

        // Live assignment: the order's current view, not the old payload (whose exact destination is not released).
        var before = await factory.OrderWritesAsync(orderId);
        var live = await AcceptAsync(c, offerId, key);
        CaptainReplayFixtures.AssertReplay(live);
        Assert.True(JsonElement.DeepEquals(accepted.Body, live.Body), live.Raw);
        Assert.Equal(before, await factory.OrderWritesAsync(orderId));

        Assert.Equal(HttpStatusCode.OK, (await CancelAsync(w.Merchant, number)).Status);
        before = await factory.OrderWritesAsync(orderId);
        var ended = await AcceptAsync(c, offerId, key);
        CaptainReplayFixtures.AssertReplay(ended);
        CaptainReplayFixtures.AssertRedacted(accepted.Body, ended.Body);
        Assert.Equal(before, await factory.OrderWritesAsync(orderId));
        Assert.Equal(1, before.Assignments);

        // The same key for another offer is still a conflict.
        var (_, other) = await OrderAsync(w);
        await ReportAsync(c);
        Assert.Equal("idempotency_conflict", (await AcceptAsync(c, await OpenOfferIdAsync(w, other, c.Id), key)).Code);
    }

    [Theory]
    [InlineData(LegacyCaptainPayload.C2)]
    [InlineData(LegacyCaptainPayload.R7)]
    public async Task A_legacy_arrival_record_replays_the_live_view_then_a_safe_answer_after_the_assignment_ends(LegacyCaptainPayload format)
    {
        var w = await WorldAsync();
        var (orderId, number, c) = await AcceptedOrderAsync(w);
        var arrivedAt = factory.Clock.GetUtcNow();
        var key = Guid.NewGuid().ToString("D");
        var arrived = await ArriveAsync(c, number, key);
        Assert.True(arrived.Status == HttpStatusCode.OK, arrived.Raw);
        await factory.MakeLegacyAsync(format, c.Id, OrderLifecycleEndpoints.ArrivalCommand, key, arrived.Body);

        factory.Clock.Advance(TimeSpan.FromSeconds(30)); // a re-recorded arrival would show a later time
        var before = await factory.OrderWritesAsync(orderId);
        var live = await ArriveAsync(c, number, key);
        CaptainReplayFixtures.AssertReplay(live);
        Assert.True(JsonElement.DeepEquals(arrived.Body, live.Body), live.Raw);

        // No implemented route ends an assignment after arrival, so the fixture ends it.
        await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE orders.order_assignments SET ended_at = {factory.Clock.GetUtcNow()} WHERE order_id = {orderId}"));
        var ended = await ArriveAsync(c, number, key);
        CaptainReplayFixtures.AssertReplay(ended);
        CaptainReplayFixtures.AssertRedacted(arrived.Body, ended.Body);
        Assert.Equal(arrivedAt, ended.Body.GetProperty("pickupArrivedAt").GetDateTimeOffset());
        Assert.Equal(before, await factory.OrderWritesAsync(orderId));
        Assert.Equal(arrivedAt, await factory.WithDbAsync(db => db.Set<Order>().Where(o => o.Id == orderId).Select(o => o.PickupArrivedAt).SingleAsync()));
    }

    [Fact]
    public async Task The_queue_filters_by_effective_status_before_the_200_row_limit()
    {
        var w = await WorldAsync();
        var (expiredId, expired) = await OrderAsync(w);
        var a = await CaptainAsync(w.Admin);
        await OpenOfferIdAsync(w, expired, a.Id);
        factory.Clock.Advance(TimeSpan.FromSeconds(120)); // that offer is now expired but still stored open
        var (offeredId, offered) = await OrderAsync(w);
        var b = await CaptainAsync(w.Admin);
        await OpenOfferIdAsync(w, offered, b.Id);

        // 201 older pending orders (with their own quotes) fill more than one page of the unfiltered queue.
        var template = await factory.WithDbAsync(db => db.Set<Order>().AsNoTracking().SingleAsync(o => o.Id == offeredId));
        var batch = Guid.NewGuid();
        try
        {
            await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"""
                WITH q AS (
                    INSERT INTO orders.delivery_quotes (id, merchant_id, destination_area_id, delivery_fee_fils, created_by_user_id, created_at, expires_at)
                    SELECT gen_random_uuid(), merchant_id, destination_area_id, delivery_fee_fils, created_by_user_id,
                           timestamptz '2026-01-01 00:00:00+00' + g * interval '1 minute', timestamptz '2026-01-01 00:15:00+00' + g * interval '1 minute'
                    FROM orders.delivery_quotes, generate_series(1, 201) AS g WHERE id = {template.QuoteId}
                    RETURNING id, created_at)
                INSERT INTO orders.orders (id, merchant_id, created_by_user_id, pickup_location_id, destination_area_id, quote_id, order_kind, status,
                    merchant_name_snapshot, pickup_point_snapshot, destination_label_snapshot, delivery_fee_fils, created_at, updated_at, origin, delivery_notes)
                SELECT gen_random_uuid(), o.merchant_id, o.created_by_user_id, o.pickup_location_id, o.destination_area_id, q.id, 'instant', 'pending_dispatch',
                       o.merchant_name_snapshot, o.pickup_point_snapshot, o.destination_label_snapshot, o.delivery_fee_fils, q.created_at, q.created_at, 'merchant_portal',
                       {batch.ToString("N")}
                FROM q CROSS JOIN orders.orders o WHERE o.id = {offeredId}
                """));

            var unfiltered = (await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/orders", w.Admin.AccessToken)).Body.EnumerateArray().ToList();
            Assert.Equal(10, unfiltered.Count);
            Assert.DoesNotContain(unfiltered, o => o.GetProperty("orderId").GetGuid() == offeredId);

            var offeredOnly = await factory.AllRowsAsync("/api/v1/admin/orders/directory?status=offered_privately", w.Admin.AccessToken);
            Assert.Contains(offeredOnly, o => o.GetProperty("orderId").GetGuid() == offeredId);
            Assert.All(offeredOnly, o => Assert.Equal("offered_privately", o.GetProperty("status").GetString()));
            Assert.DoesNotContain(offeredOnly, o => o.GetProperty("orderId").GetGuid() == expiredId);

            // Pending includes the order whose offer expired (D-A117), oldest first, and keeps the limit.
            var pending = (await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/orders?status=pending_dispatch", w.Admin.AccessToken)).Body.EnumerateArray().ToList();
            Assert.Equal(10, pending.Count);
            Assert.All(pending, o => Assert.Equal("pending_dispatch", o.GetProperty("status").GetString()));
            var created = pending.Select(o => o.GetProperty("createdAt").GetDateTimeOffset()).ToList();
            Assert.Equal(created.OrderBy(t => t), created);
            Assert.Equal(OrderStatuses.OfferedPrivately, await factory.WithDbAsync(db => db.Set<Order>().Where(o => o.Id == expiredId).Select(o => o.Status).SingleAsync()));
        }
        finally
        {
            // Two statements: the quote FK is RESTRICT, so the orders must be gone before their quotes.
            var marker = batch.ToString("N");
            var quotes = await factory.WithDbAsync(db => db.Database
                .SqlQuery<Guid>($"SELECT quote_id AS \"Value\" FROM orders.orders WHERE delivery_notes = {marker}").ToListAsync());
            await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"DELETE FROM orders.orders WHERE delivery_notes = {marker}"));
            await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"DELETE FROM orders.delivery_quotes WHERE id = ANY({quotes.ToArray()})"));
        }
        // Without the filler rows, the expired order reads as pending and is listed as such.
        var pendingAgain = await factory.AllRowsAsync("/api/v1/admin/orders/directory?status=pending_dispatch", w.Admin.AccessToken);
        Assert.Contains(pendingAgain, o => o.GetProperty("orderId").GetGuid() == expiredId);
    }

    [Fact]
    public async Task Merchant_list_and_detail_report_the_effective_status_at_the_expiry_boundary_without_writing()
    {
        var w = await WorldAsync();
        var (orderId, number) = await OrderAsync(w);
        var a = await CaptainAsync(w.Admin);
        await OpenOfferIdAsync(w, number, a.Id);

        async Task<(string List, string Detail)> MerchantStatusAsync()
        {
            var list = (await factory.CallAsync(HttpMethod.Get, "/api/v1/merchant/orders", w.Merchant.AccessToken)).Body.EnumerateArray()
                .Single(o => o.GetProperty("orderId").GetGuid() == orderId).GetProperty("status").GetString()!;
            var detail = (await factory.CallAsync(HttpMethod.Get, $"/api/v1/merchant/orders/{number}", w.Merchant.AccessToken)).Body.GetProperty("status").GetString()!;
            return (list, detail);
        }

        factory.Clock.Advance(TimeSpan.FromSeconds(119));
        Assert.Equal(("offered_privately", "offered_privately"), await MerchantStatusAsync());
        factory.Clock.Advance(TimeSpan.FromSeconds(1)); // now == expires_at
        Assert.Equal(("pending_dispatch", "pending_dispatch"), await MerchantStatusAsync());
        // The Admin Merchant orders page uses the same rule.
        var adminPage = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{w.MerchantId}/orders", w.Admin.AccessToken);
        Assert.True(adminPage.Status == HttpStatusCode.OK, adminPage.Raw);
        Assert.Contains("\"status\":\"pending_dispatch\"", adminPage.Raw);
        Assert.DoesNotContain("offered_privately", adminPage.Raw);

        // Reading wrote nothing: the offer is still stored open, the order still stored offered, no expiry event.
        Assert.Equal(OrderStatuses.OfferedPrivately, await factory.WithDbAsync(db => db.Set<Order>().Where(o => o.Id == orderId).Select(o => o.Status).SingleAsync()));
        Assert.Equal(OfferStatuses.Open, await factory.WithDbAsync(db => db.Set<OrderOffer>().Where(o => o.OrderId == orderId).Select(o => o.Status).SingleAsync()));
        Assert.Equal(0, await CountAsync($"SELECT count(*)::int AS \"Value\" FROM orders.order_events WHERE order_id = {orderId} AND event_type = 'offer_expired'"));
    }
}
