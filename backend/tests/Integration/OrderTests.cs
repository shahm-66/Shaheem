using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Audit;

namespace Shahm.IntegrationTests;

/// <summary>
/// Slice B (owner decisions 2026-12-06): honored delivery quotes, the goods amount as entered and its
/// Captain visibility, display numbers for orders and users, and own-branch reads by any identifier.
/// </summary>
public sealed class OrderTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private sealed record Branch(Guid MerchantId, Guid UserId, string Username, SignedIn Session);

    private sealed record World(SignedIn Admin, Guid Pickup, Guid Destination, Guid Other, Branch One, Branch Two);

    /// <summary>A catalogue with two destinations and two branches; branch one covers and prices the first destination.</summary>
    private async Task<World> WorldAsync(long fee = 2500)
    {
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var destination = await factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        var other = await factory.CreateAreaAsync(admin.AccessToken, gov, "أخرى " + Guid.NewGuid().ToString("N")[..6]);
        async Task<Branch> BranchAsync()
        {
            var (merchantId, userId, username) = await factory.CreateMerchantAsync(admin.AccessToken, pickup);
            using var client = factory.Client();
            return new Branch(merchantId, userId, username, await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.MerchantWeb));
        }
        var one = await BranchAsync();
        var two = await BranchAsync();
        await CoverAndPriceAsync(admin, one.MerchantId, destination, fee);
        return new World(admin, pickup, destination, other, one, two);
    }

    private async Task CoverAndPriceAsync(SignedIn admin, Guid merchantId, Guid areaId, long fee)
    {
        var coverage = await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", admin.AccessToken, new { action = "enable", areaIds = new[] { areaId } });
        Assert.True(coverage.Status == HttpStatusCode.OK, coverage.Raw);
        await SetPriceAsync(admin, merchantId, areaId, fee);
    }

    private async Task SetPriceAsync(SignedIn admin, Guid merchantId, Guid areaId, long fee, bool active = true)
    {
        var price = await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{areaId}", admin.AccessToken, new { deliveryFeeFils = fee, isActive = active });
        Assert.True(price.Status == HttpStatusCode.OK, price.Raw);
    }

    private Task<ApiResult> QuoteAsync(Branch branch, Guid areaId) =>
        factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", branch.Session.AccessToken, new { destinationAreaId = areaId }, key: "");

    private async Task<Guid> QuoteIdAsync(Branch branch, Guid areaId)
    {
        var quote = await QuoteAsync(branch, areaId);
        Assert.True(quote.Status == HttpStatusCode.Created, quote.Raw);
        return quote.Body.GetProperty("quoteId").GetGuid();
    }

    private Task<ApiResult> CreateAsync(Branch branch, object body, string? key = null) =>
        factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", branch.Session.AccessToken, body, key);

    private static object OrderBody(Guid quoteId, Guid areaId, long? goods = null, string? phone = "0791112223", bool omitGoods = false) => omitGoods
        ? new { quoteId, destinationAreaId = areaId, customerName = "عميل تجريبي", customerPhone = phone, deliveryNotes = "الطابق الثاني" }
        : new { quoteId, destinationAreaId = areaId, customerName = "عميل تجريبي", customerPhone = phone, deliveryNotes = "الطابق الثاني", goodsAmountFils = goods };

    private async Task<(Guid CaptainId, SignedIn Session)> CaptainAsync(SignedIn admin)
    {
        var username = ApiClient.NewUsername("cap");
        var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username, password = ApiClient.StrongPassword, fullName = "كابتن تجريبي", phoneNumber = "0791234567" });
        Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
        using var client = factory.Client();
        return (created.Body.GetProperty("userId").GetGuid(), await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile));
    }

    /// <summary>Stands in for dispatch, which has no route yet: one active assignment row.</summary>
    private Task<Guid> AssignAsync(Guid orderId, Guid captainId) => factory.WithDbAsync(async db =>
    {
        var assignment = new OrderAssignment { Id = Guid.NewGuid(), OrderId = orderId, CaptainUserId = captainId, AssignedAt = factory.Clock.GetUtcNow() };
        db.Add(assignment);
        await db.SaveChangesAsync();
        return assignment.Id;
    });

    [Fact]
    public async Task Captain_wallet_exposes_only_own_commissions_in_the_seven_day_window()
    {
        const string path = "/api/v1/captain/wallet";
        var world = await WorldAsync();
        var (captainId, captain) = await CaptainAsync(world.Admin);
        var (otherCaptainId, otherCaptain) = await CaptainAsync(world.Admin);
        var now = factory.Clock.GetUtcNow();

        var empty = await factory.CallAsync(HttpMethod.Get, path, otherCaptain.AccessToken);
        Assert.True(empty.Status == HttpStatusCode.OK, empty.Raw);
        Assert.Equal(0, empty.Body.GetProperty("balanceFils").GetInt64());
        Assert.Empty(empty.Body.GetProperty("debits").EnumerateArray());

        async Task<Guid> CreateOrderAsync()
        {
            var quoteId = await QuoteIdAsync(world.One, world.Destination);
            var order = await CreateAsync(world.One, OrderBody(quoteId, world.Destination));
            Assert.Equal(HttpStatusCode.Created, order.Status);
            return order.Body.GetProperty("orderId").GetGuid();
        }

        var oldestIncluded = await CreateOrderAsync();
        var newest = await CreateOrderAsync();
        var expired = await CreateOrderAsync();
        var future = await CreateOrderAsync();
        var otherOrder = await CreateOrderAsync();
        await factory.WithDbAsync(async db =>
        {
            var wallet = await db.Set<Wallet>().SingleAsync(w => w.CaptainUserId == captainId);
            var otherWallet = await db.Set<Wallet>().SingleAsync(w => w.CaptainUserId == otherCaptainId);
            // Test-only legacy balance outside ±(2^53 − 1), seeded with SQL: the entity has no public balance setter.
            await db.Database.ExecuteSqlAsync($"UPDATE finance.wallets SET balance_fils = {-9_007_199_254_740_993L} WHERE id = {wallet.Id}");
            void AddDebit(Guid walletId, Guid orderId, DateTimeOffset at, long delta) => db.Add(new WalletEntry
            {
                Id = Guid.NewGuid(), FinancialEffectId = Guid.NewGuid(), WalletId = walletId,
                OrderId = orderId, EntryType = WalletEntryKinds.CommissionDebit, CreatedAt = at, DeltaFils = delta,
            });

            AddDebit(wallet.Id, oldestIncluded, now.AddDays(-7), 0);
            AddDebit(wallet.Id, newest, now, -500);
            AddDebit(wallet.Id, expired, now.AddDays(-7).AddSeconds(-1), -250);
            AddDebit(wallet.Id, future, now.AddSeconds(1), -250);
            AddDebit(otherWallet.Id, otherOrder, now, -250);
            db.Add(new WalletEntry
            {
                Id = Guid.NewGuid(), FinancialEffectId = Guid.NewGuid(), WalletId = wallet.Id,
                EntryType = WalletEntryKinds.ManualAdjustment, DeltaFils = -50, CreatedAt = now,
                ActorUserId = world.Admin.UserId, Reason = "Test adjustment",
            });
            return await db.SaveChangesAsync();
        });

        var response = await factory.CallAsync(HttpMethod.Get, path, captain.AccessToken);
        Assert.True(response.Status == HttpStatusCode.OK, response.Raw);
        Assert.Equal("-9007199254740993", response.Body.GetProperty("balanceFilsExact").GetString());
        var entries = response.Body.GetProperty("debits").EnumerateArray().ToArray();
        Assert.Equal(new[] { newest, oldestIncluded }, entries.Select(entry => entry.GetProperty("orderId").GetGuid()));
        Assert.Equal(500, entries[0].GetProperty("commissionFils").GetInt64());
        Assert.False(string.IsNullOrWhiteSpace(entries[0].GetProperty("merchantName").GetString()));
        Assert.False(string.IsNullOrWhiteSpace(entries[0].GetProperty("deliveryAreaName").GetString()));
        Assert.DoesNotContain("0791112223", response.Raw);
        Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Get, path, world.Admin.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Get, path, world.One.Session.AccessToken)).Status);
    }

    [Fact]
    public async Task The_quoted_fee_is_honored_after_an_Admin_price_change_and_a_new_order_gets_the_current_fee()
    {
        var w = await WorldAsync(fee: 2500);
        var quote = await QuoteAsync(w.One, w.Destination);
        Assert.Equal(HttpStatusCode.Created, quote.Status);
        Assert.Equal(2500, quote.Body.GetProperty("deliveryFeeFils").GetInt64());
        Assert.Equal(factory.Clock.GetUtcNow().AddMinutes(15), quote.Body.GetProperty("expiresAt").GetDateTimeOffset());
        var quoteId = quote.Body.GetProperty("quoteId").GetGuid();

        // The Admin raises the price after the Merchant saw (and maybe quoted) 2.500 JOD.
        await SetPriceAsync(w.Admin, w.One.MerchantId, w.Destination, 3500);

        var created = await CreateAsync(w.One, OrderBody(quoteId, w.Destination, goods: 12350));
        Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
        Assert.Equal(2500, created.Body.GetProperty("deliveryFeeFils").GetInt64());
        Assert.Equal(OrderStatuses.PendingDispatch, created.Body.GetProperty("status").GetString());
        Assert.Equal(OrderKinds.Instant, created.Body.GetProperty("orderKind").GetString());
        Assert.Matches("^SH-[0-9]+$", created.Body.GetProperty("orderNumber").GetString());
        var orderId = created.Body.GetProperty("orderId").GetGuid();
        Assert.Equal($"/api/v1/merchant/orders/{orderId}", created.Headers.Location!.OriginalString);

        // A new order quotes and pays the current price.
        var fresh = await QuoteAsync(w.One, w.Destination);
        Assert.Equal(3500, fresh.Body.GetProperty("deliveryFeeFils").GetInt64());
        var second = await CreateAsync(w.One, OrderBody(fresh.Body.GetProperty("quoteId").GetGuid(), w.Destination));
        Assert.Equal(3500, second.Body.GetProperty("deliveryFeeFils").GetInt64());

        await factory.WithDbAsync(async db =>
        {
            var stored = await db.Set<Order>().SingleAsync(o => o.Id == orderId);
            Assert.Equal(2500, stored.DeliveryFeeFils);
            Assert.Equal(quoteId, stored.QuoteId);
            var audit = await db.Set<AuditEvent>().SingleAsync(e => e.EventType == AuditTypes.OrderCreated && e.ResourceId == orderId.ToString("D"));
            Assert.DoesNotContain("0791112223", audit.Changes ?? "");
            Assert.DoesNotContain("عميل", audit.Changes ?? "");
            return 0;
        });
    }

    [Fact]
    public async Task A_quote_is_bound_to_its_branch_destination_and_one_order()
    {
        var w = await WorldAsync();
        var quoteId = await QuoteIdAsync(w.One, w.Destination);

        // Another branch cannot use it, and the answer is the same as for an unknown quote.
        await CoverAndPriceAsync(w.Admin, w.Two.MerchantId, w.Destination, 2500);
        var stolen = await CreateAsync(w.Two, OrderBody(quoteId, w.Destination));
        Assert.Equal(HttpStatusCode.BadRequest, stolen.Status);
        Assert.Equal("quote_invalid", stolen.Body.GetProperty("errors").GetProperty("quoteId")[0].GetString());
        var unknown = await CreateAsync(w.Two, OrderBody(Guid.NewGuid(), w.Destination));
        Assert.Equal("quote_invalid", unknown.Body.GetProperty("errors").GetProperty("quoteId")[0].GetString());

        // The quote names the destination; a different one is refused.
        var mismatch = await CreateAsync(w.One, OrderBody(quoteId, w.Other));
        Assert.Equal("quote_destination_mismatch", mismatch.Body.GetProperty("errors").GetProperty("destinationAreaId")[0].GetString());

        // One order per quote: a second order (new key) is refused; a same-key retry replays the first.
        var key = Guid.NewGuid().ToString();
        var first = await CreateAsync(w.One, OrderBody(quoteId, w.Destination), key);
        Assert.Equal(HttpStatusCode.Created, first.Status);
        var replay = await CreateAsync(w.One, OrderBody(quoteId, w.Destination), key);
        Assert.Equal(HttpStatusCode.Created, replay.Status);
        Assert.True(replay.Headers.Contains("Idempotent-Replayed"));
        Assert.Equal(first.Body.GetProperty("orderId").GetGuid(), replay.Body.GetProperty("orderId").GetGuid());
        Assert.Equal(first.Body.GetProperty("orderNumber").GetString(), replay.Body.GetProperty("orderNumber").GetString());
        var again = await CreateAsync(w.One, OrderBody(quoteId, w.Destination));
        Assert.Equal(HttpStatusCode.Conflict, again.Status);
        Assert.Equal("quote_already_used", again.Code);
        Assert.Equal(1, await factory.WithDbAsync(db => db.Set<Order>().CountAsync(o => o.QuoteId == quoteId)));
    }

    [Fact]
    public async Task An_expired_quote_is_refused_and_current_eligibility_is_checked_at_submission()
    {
        var w = await WorldAsync();

        // Price switched off after the quote: no order, even though the quote is still valid.
        var priceOff = await QuoteIdAsync(w.One, w.Destination);
        await SetPriceAsync(w.Admin, w.One.MerchantId, w.Destination, 2500, active: false);
        var refused = await CreateAsync(w.One, OrderBody(priceOff, w.Destination));
        Assert.Equal(HttpStatusCode.Conflict, refused.Status);
        Assert.Equal("ordering_unavailable", refused.Code);
        // The branch now has no orderable destination at all, so the blocker list says so.
        Assert.Equal("no_orderable_destination", refused.Body.GetProperty("errors").GetProperty("ordering")[0].GetString());

        // A destination that was never covered cannot be quoted.
        await SetPriceAsync(w.Admin, w.One.MerchantId, w.Destination, 2500);
        var uncovered = await QuoteAsync(w.One, w.Other);
        Assert.Equal(HttpStatusCode.Conflict, uncovered.Status);
        Assert.Equal("destination_not_orderable", uncovered.Body.GetProperty("errors").GetProperty("destinationAreaId")[0].GetString());

        await CoverAndPriceAsync(w.Admin, w.Two.MerchantId, w.Destination, 2500);

        // A commercially inactive branch cannot order with a quote taken before the change.
        var beforeStop = await QuoteIdAsync(w.One, w.Destination);
        var profile = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{w.One.MerchantId}", w.Admin.AccessToken);
        var stop = await factory.CallAsync(HttpMethod.Patch, $"/api/v1/admin/merchants/{w.One.MerchantId}", w.Admin.AccessToken, new
        {
            storeName = profile.Body.GetProperty("storeName").GetString(), categoryCode = "restaurant",
            phoneNumber = profile.Body.GetProperty("storePhoneNumber").GetString(), isActive = false,
        });
        Assert.True(stop.Status == HttpStatusCode.OK, stop.Raw);
        var inactive = await CreateAsync(w.One, OrderBody(beforeStop, w.Destination));
        Assert.Equal("ordering_unavailable", inactive.Code);
        Assert.Equal("merchant_inactive", inactive.Body.GetProperty("errors").GetProperty("ordering")[0].GetString());
        Assert.Equal(0, await factory.WithDbAsync(db => db.Set<Order>().CountAsync(o => o.MerchantId == w.One.MerchantId)));

        // Expiry (provisional 15 minutes): the quote is refused at its expiry instant, before eligibility.
        // Access tokens also live 15 minutes, so the branch signs in again after the clock moves.
        var expiring = await QuoteIdAsync(w.Two, w.Destination);
        factory.Clock.Advance(TimeSpan.FromMinutes(15));
        using var client = factory.Client();
        var two = w.Two with { Session = await client.LoginAsync(w.Two.Username, ApiClient.StrongPassword, ClientTypes.MerchantWeb) };
        var expired = await CreateAsync(two, OrderBody(expiring, w.Destination));
        Assert.Equal(HttpStatusCode.Conflict, expired.Status);
        Assert.Equal("quote_expired", expired.Code);
    }

    [Fact]
    public async Task The_goods_amount_is_stored_exactly_with_omitted_and_zero_kept_apart_and_fields_are_validated()
    {
        var w = await WorldAsync();
        async Task<JsonElement> Create(object body)
        {
            var created = await CreateAsync(w.One, body);
            Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
            return created.Body;
        }
        var exact = await Create(OrderBody(await QuoteIdAsync(w.One, w.Destination), w.Destination, goods: 12350));
        var zero = await Create(OrderBody(await QuoteIdAsync(w.One, w.Destination), w.Destination, goods: 0));
        var omitted = await Create(OrderBody(await QuoteIdAsync(w.One, w.Destination), w.Destination, omitGoods: true, phone: null));
        Assert.Equal(12350, exact.GetProperty("goodsAmountFils").GetInt64());
        Assert.Equal(0, zero.GetProperty("goodsAmountFils").GetInt64());
        Assert.Equal(JsonValueKind.Null, omitted.GetProperty("goodsAmountFils").ValueKind);
        Assert.Equal(JsonValueKind.Null, omitted.GetProperty("customerPhone").ValueKind);
        await factory.WithDbAsync(async db =>
        {
            var ids = new[] { exact, zero, omitted }.Select(o => o.GetProperty("orderId").GetGuid()).ToArray();
            var stored = await db.Set<Order>().Where(o => ids.Contains(o.Id)).ToDictionaryAsync(o => o.Id, o => o.GoodsAmountFils);
            Assert.Equal(12350, stored[ids[0]]);
            Assert.Equal(0, stored[ids[1]]);
            Assert.Null(stored[ids[2]]);
            return 0;
        });

        var quoteId = await QuoteIdAsync(w.One, w.Destination);
        var cases = new (object Body, string Field, string Code)[]
        {
            (OrderBody(quoteId, w.Destination, goods: -1), "goodsAmountFils", "goods_amount_negative"),
            (OrderBody(quoteId, w.Destination, goods: OrderRules.MaxGoodsAmountFils + 1), "goodsAmountFils", "goods_amount_too_large"),
            (OrderBody(quoteId, w.Destination, phone: "0612345678"), "customerPhone", "customer_phone_invalid"),
            (new { destinationAreaId = w.Destination }, "quoteId", "quote_required"),
            (new { quoteId }, "destinationAreaId", "destination_required"),
        };
        foreach (var (body, field, code) in cases)
        {
            var refused = await CreateAsync(w.One, body);
            Assert.Equal(HttpStatusCode.BadRequest, refused.Status);
            Assert.Equal(code, refused.Body.GetProperty("errors").GetProperty(field)[0].GetString());
        }
        // A missing Idempotency-Key is refused before anything is written.
        var noKey = await CreateAsync(w.One, OrderBody(quoteId, w.Destination), key: "");
        Assert.Equal("invalid_idempotency_key", noKey.Code);
    }

    [Fact]
    public async Task Only_the_assigned_Captain_reads_the_goods_amount_beside_the_delivery_fee()
    {
        var w = await WorldAsync(fee: 3000);
        var created = await CreateAsync(w.One, OrderBody(await QuoteIdAsync(w.One, w.Destination), w.Destination, goods: 12350));
        var orderId = created.Body.GetProperty("orderId").GetGuid();
        var number = created.Body.GetProperty("orderNumber").GetString()!;
        var (assigned, assignedSession) = await CaptainAsync(w.Admin);
        var (_, otherSession) = await CaptainAsync(w.Admin);

        // Before any assignment nobody can read it as a Captain.
        Assert.Equal(HttpStatusCode.NotFound, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/captain/orders/{orderId}", assignedSession.AccessToken)).Status);

        var assignmentId = await AssignAsync(orderId, assigned);
        foreach (var reference in new[] { orderId.ToString(), number, number.ToLowerInvariant(), number["SH-".Length..] })
        {
            var read = await factory.CallAsync(HttpMethod.Get, $"/api/v1/captain/orders/{reference}", assignedSession.AccessToken);
            Assert.True(read.Status == HttpStatusCode.OK, reference + " " + read.Raw);
            Assert.Equal(12350, read.Body.GetProperty("goodsAmountFils").GetInt64());
            Assert.Equal(3000, read.Body.GetProperty("deliveryFeeFils").GetInt64());
            Assert.Equal(number, read.Body.GetProperty("orderNumber").GetString());
            Assert.Equal(CatalogueFixtures.Latitude, read.Body.GetProperty("pickup").GetProperty("latitude").GetDouble(), 6);
        }
        // Another Captain, by either identifier, gets "not found"; a Merchant token is refused on the Captain route.
        Assert.Equal(HttpStatusCode.NotFound, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/captain/orders/{orderId}", otherSession.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.NotFound, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/captain/orders/{number}", otherSession.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/captain/orders/{orderId}", w.One.Session.AccessToken)).Status);

        // The assigned Captain now has an active delivery, so suspension is refused (real reader).
        var suspend = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{assigned}/status", w.Admin.AccessToken, new { isActive = false, reason = "test" });
        Assert.Equal("account_has_active_delivery", suspend.Code);

        // Once the assignment ends, the details are no longer readable and suspension is allowed.
        await factory.WithDbAsync(db => db.Set<OrderAssignment>().Where(a => a.Id == assignmentId)
            .ExecuteUpdateAsync(a => a.SetProperty(x => x.EndedAt, factory.Clock.GetUtcNow())));
        Assert.Equal(HttpStatusCode.NotFound, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/captain/orders/{orderId}", assignedSession.AccessToken)).Status);
        var allowed = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/accounts/{assigned}/status", w.Admin.AccessToken, new { isActive = false, reason = "test" });
        Assert.True(allowed.Status == HttpStatusCode.OK, allowed.Raw);
    }

    [Fact]
    public async Task Merchant_reads_are_limited_to_the_own_branch_by_UUID_and_by_number()
    {
        var w = await WorldAsync();
        var created = await CreateAsync(w.One, OrderBody(await QuoteIdAsync(w.One, w.Destination), w.Destination, goods: 500));
        var orderId = created.Body.GetProperty("orderId").GetGuid();
        var number = created.Body.GetProperty("orderNumber").GetString()!;

        foreach (var reference in new[] { orderId.ToString(), number })
        {
            var own = await factory.CallAsync(HttpMethod.Get, $"/api/v1/merchant/orders/{reference}", w.One.Session.AccessToken);
            Assert.Equal(HttpStatusCode.OK, own.Status);
            Assert.Equal(orderId, own.Body.GetProperty("orderId").GetGuid());
            Assert.Equal(HttpStatusCode.NotFound, (await factory.CallAsync(HttpMethod.Get, $"/api/v1/merchant/orders/{reference}", w.Two.Session.AccessToken)).Status);
        }
        Assert.Equal(HttpStatusCode.NotFound, (await factory.CallAsync(HttpMethod.Get, "/api/v1/merchant/orders/not-a-reference", w.One.Session.AccessToken)).Status);

        var mine = await factory.CallAsync(HttpMethod.Get, "/api/v1/merchant/orders", w.One.Session.AccessToken);
        Assert.Equal(orderId, mine.Body[0].GetProperty("orderId").GetGuid());
        var theirs = await factory.CallAsync(HttpMethod.Get, "/api/v1/merchant/orders", w.Two.Session.AccessToken);
        Assert.Equal(0, theirs.Body.GetArrayLength());
        // Admin and Captain tokens are refused on Merchant routes.
        Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Get, "/api/v1/merchant/orders", w.Admin.AccessToken)).Status);
    }

    [Fact]
    public async Task Concurrent_creations_get_distinct_numbers_and_one_quote_yields_one_order()
    {
        var w = await WorldAsync();
        var quotes = new List<Guid>();
        for (var i = 0; i < 8; i++) quotes.Add(await QuoteIdAsync(w.One, w.Destination));
        var results = await Task.WhenAll(quotes.Select(q => CreateAsync(w.One, OrderBody(q, w.Destination))));
        Assert.All(results, r => Assert.Equal(HttpStatusCode.Created, r.Status));
        var numbers = results.Select(r => r.Body.GetProperty("orderNumber").GetString()).ToList();
        Assert.Equal(numbers.Count, numbers.Distinct().Count());

        // Racing submissions of one quote under different keys: exactly one order.
        var shared = await QuoteIdAsync(w.One, w.Destination);
        var race = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => CreateAsync(w.One, OrderBody(shared, w.Destination))));
        Assert.Single(race, r => r.Status == HttpStatusCode.Created);
        Assert.All(race.Where(r => r.Status != HttpStatusCode.Created), r => Assert.Equal("quote_already_used", r.Code));
    }

    [Fact]
    public async Task Each_user_has_one_stable_number_shown_only_in_the_own_account_view()
    {
        var w = await WorldAsync();
        var (captainId, captainSession) = await CaptainAsync(w.Admin);
        var numbers = await factory.WithDbAsync(db => db.Users.Where(u => new[] { w.One.UserId, w.Two.UserId, captainId }.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.UserNumber));
        Assert.Equal(3, numbers.Values.Distinct().Count());
        Assert.All(numbers.Values, n => Assert.True(n >= UserReferences.FirstUserNumber));

        var account = await factory.CallAsync(HttpMethod.Get, "/api/v1/merchant/account", w.One.Session.AccessToken);
        Assert.Equal($"U-{numbers[w.One.UserId]}", account.Body.GetProperty("userNumber").GetString());
        var again = await factory.CallAsync(HttpMethod.Get, "/api/v1/merchant/account", w.One.Session.AccessToken);
        Assert.Equal(account.Body.GetProperty("userNumber").GetString(), again.Body.GetProperty("userNumber").GetString());
        var profile = await factory.CallAsync(HttpMethod.Get, "/api/v1/captain/profile", captainSession.AccessToken);
        Assert.Equal($"U-{numbers[captainId]}", profile.Body.GetProperty("userNumber").GetString());

        // The number is not part of Admin views (own-account view only).
        var adminView = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/merchants/{w.One.MerchantId}", w.Admin.AccessToken);
        Assert.False(adminView.Body.TryGetProperty("userNumber", out _));
    }

    [Fact]
    public void Order_references_parse_UUIDs_and_display_numbers_only()
    {
        var id = Guid.NewGuid();
        Assert.True(OrderReferences.TryParse(id.ToString(), out var parsedId, out var n0) && parsedId == id && n0 == 0);
        Assert.True(OrderReferences.TryParse("SH-10001", out _, out var n1) && n1 == 10001);
        Assert.True(OrderReferences.TryParse("sh-10002", out _, out var n2) && n2 == 10002);
        Assert.True(OrderReferences.TryParse("10003", out _, out var n3) && n3 == 10003);
        foreach (var bad in new[] { "", " ", "SH-", "SH-0", "SH--1", "SH-1e3", "١٠٠٠١", Guid.Empty.ToString(), "SH-99999999999999999999", "U-1001" })
            Assert.False(OrderReferences.TryParse(bad, out _, out _), bad);
        Assert.Equal("SH-10001", OrderReferences.Format(10001));
        Assert.Equal("U-1001", UserReferences.Format(1001));
    }
}
