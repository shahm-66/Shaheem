using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Finance.Infrastructure;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Audit;
using Shahm.Platform.Persistence;

namespace Shahm.IntegrationTests;

/// <summary>What the stand-in Finance contract does on its next calls.</summary>
public enum TermsMode { Real, Throw, Null, WrongFee, NegativeAmount }

/// <summary>A factory whose Finance terms contract can be made to fail; it still reads the real rate first.</summary>
public sealed class SnapshotFactory : ShahmApiFactory
{
    private int _calls;

    public SnapshotFactory() => TestServices = services =>
    {
        services.AddScoped<CommissionTermsProvider>();
        services.AddScoped<ICommissionTermsProvider>(sp => new SwitchableTerms(sp.GetRequiredService<CommissionTermsProvider>(), this));
    };

    /// <summary>The behaviour of the next calls; every test sets it.</summary>
    public TermsMode Mode { get; set; }

    /// <summary>How many times order creation asked Finance for terms.</summary>
    public int Calls => Volatile.Read(ref _calls);

    private sealed class SwitchableTerms(CommissionTermsProvider real, SnapshotFactory owner) : ICommissionTermsProvider
    {
        public async Task<CommissionTerms> GetForSnapshotAsync(long deliveryFeeFils, CancellationToken ct)
        {
            Interlocked.Increment(ref owner._calls);
            var terms = await real.GetForSnapshotAsync(deliveryFeeFils, ct);
            return owner.Mode switch
            {
                TermsMode.Throw => throw new InvalidOperationException("Finance is unavailable (test)."),
                TermsMode.Null => null!,
                TermsMode.WrongFee => terms with { DeliveryFeeFils = deliveryFeeFils + 500 },
                TermsMode.NegativeAmount => terms with { CommissionAmountFils = -1 },
                _ => terms,
            };
        }
    }
}

/// <summary>
/// D-A116 for Merchant orders: the commission snapshot is taken from Finance in the order-creation
/// transaction, from the locked quote's fee, and never changes afterwards. Failures save nothing.
/// Admin external orders have no server route yet, so they are not covered here.
/// </summary>
public sealed class OrderCommissionSnapshotTests(SnapshotFactory factory) : IClassFixture<SnapshotFactory>
{
    private sealed record World(SignedIn Admin, Guid MerchantId, Guid Destination, SignedIn Merchant);

    private async Task<World> WorldAsync(long fee = 2500)
    {
        factory.Mode = TermsMode.Real;
        var admin = await factory.AdminAsync();
        var gov = await factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var destination = await factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        var (merchantId, _, username) = await factory.CreateMerchantAsync(admin.AccessToken, pickup);
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", admin.AccessToken,
            new { action = "enable", areaIds = new[] { destination } })).Status);
        await SetPriceAsync(admin, merchantId, destination, fee);
        using var client = factory.Client();
        return new World(admin, merchantId, destination, await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.MerchantWeb));
    }

    private async Task SetPriceAsync(SignedIn admin, Guid merchantId, Guid areaId, long fee, bool active = true) =>
        Assert.Equal(HttpStatusCode.OK, (await factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{areaId}", admin.AccessToken,
            new { deliveryFeeFils = fee, isActive = active })).Status);

    /// <summary>Sets the rate as a new version one second after the current one (fixture only, no audit row).</summary>
    private Task SetRateAsync(int rateBps) => factory.WithDbAsync(db => db.Database.ExecuteSqlAsync(
        $"UPDATE finance.commission_settings SET commission_rate_bps = {rateBps}, updated_at = updated_at + interval '1 second'"));

    private Task<CommissionSettings> RateAsync() => factory.WithDbAsync(db => db.Set<CommissionSettings>().AsNoTracking().SingleAsync());

    private async Task<Guid> QuoteAsync(World w)
    {
        var quote = await factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", w.Merchant.AccessToken, new { destinationAreaId = w.Destination }, key: "");
        Assert.True(quote.Status == HttpStatusCode.Created, quote.Raw);
        return quote.Body.GetProperty("quoteId").GetGuid();
    }

    private Task<ApiResult> CreateAsync(World w, Guid quoteId, string? key = null) =>
        factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", w.Merchant.AccessToken,
            new { quoteId, destinationAreaId = w.Destination, customerName = "عميل", customerPhone = "0791112223" }, key);

    private Task<Order> OrderAsync(Guid orderId) => factory.WithDbAsync(db => db.Set<Order>().AsNoTracking().SingleAsync(o => o.Id == orderId));

    private Task<int> OrdersForQuoteAsync(Guid quoteId) => factory.WithDbAsync(db => db.Set<Order>().CountAsync(o => o.QuoteId == quoteId));

    private Task<int> CreationAuditsAsync() => factory.WithDbAsync(db => db.Set<AuditEvent>().CountAsync(e => e.EventType == AuditTypes.OrderCreated));

    private static (int?, long?) Snapshot(Order o) => (o.CommissionRateBpsSnapshot, o.CommissionAmountFilsSnapshot);

    [Fact]
    public async Task A_new_order_stores_the_finance_terms_computed_from_the_locked_quote_fee()
    {
        var w = await WorldAsync(fee: 2500);
        await SetRateAsync(2000);
        var rate = await RateAsync();
        var quoteId = await QuoteAsync(w);
        // The Admin raises the price after the quote: the order and its commission keep the quoted fee.
        await SetPriceAsync(w.Admin, w.MerchantId, w.Destination, 3500);

        var created = await CreateAsync(w, quoteId);

        Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
        var order = await OrderAsync(created.Body.GetProperty("orderId").GetGuid());
        Assert.Equal(2500, order.DeliveryFeeFils);
        Assert.Equal((2000, 500L), Snapshot(order));
        Assert.Equal(rate.UpdatedAt, order.CommissionRateEffectiveFromSnapshot);
        Assert.NotEqual(order.CreatedAt, order.CommissionRateEffectiveFromSnapshot);

        // The API contract is unchanged: the commission is internal order data.
        Assert.DoesNotContain("commission", created.Raw, StringComparison.OrdinalIgnoreCase);
        var read = await factory.CallAsync(HttpMethod.Get, $"/api/v1/merchant/orders/{order.Id}", w.Merchant.AccessToken);
        Assert.DoesNotContain("commission", read.Raw, StringComparison.OrdinalIgnoreCase);

        var audit = await factory.WithDbAsync(db => db.Set<AuditEvent>().AsNoTracking()
            .SingleAsync(e => e.EventType == AuditTypes.OrderCreated && e.ResourceId == order.Id.ToString("D")));
        var changes = JsonDocument.Parse(audit.Changes!).RootElement;
        Assert.Equal(2000, changes.GetProperty("commissionRateBps").GetInt32());
        Assert.Equal(500, changes.GetProperty("commissionAmountFils").GetInt64());
    }

    [Fact]
    public async Task A_rate_change_applies_only_to_orders_created_after_it()
    {
        var w = await WorldAsync(fee: 2500);
        await SetRateAsync(2000);
        var first = await CreateAsync(w, await QuoteAsync(w));
        var firstId = first.Body.GetProperty("orderId").GetGuid();

        factory.Clock.Advance(TimeSpan.FromSeconds(1));
        var version = (await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/commission", w.Admin.AccessToken)).Body.GetProperty("updatedAt").GetString();
        var changed = await factory.CallAsync(HttpMethod.Patch, "/api/v1/admin/commission", w.Admin.AccessToken, new { commissionRateBps = 2500, expectedUpdatedAt = version });
        Assert.True(changed.Status == HttpStatusCode.OK, changed.Raw);

        var second = await CreateAsync(w, await QuoteAsync(w));
        var secondOrder = await OrderAsync(second.Body.GetProperty("orderId").GetGuid());
        Assert.Equal((2500, 625L), Snapshot(secondOrder));
        Assert.Equal(changed.Body.GetProperty("updatedAt").GetDateTimeOffset(), secondOrder.CommissionRateEffectiveFromSnapshot);

        var firstOrder = await OrderAsync(firstId);
        Assert.Equal((2000, 500L), Snapshot(firstOrder));
        Assert.True(firstOrder.CommissionRateEffectiveFromSnapshot < secondOrder.CommissionRateEffectiveFromSnapshot);
    }

    [Fact]
    public async Task A_same_key_retry_replays_the_original_order_without_asking_finance_again()
    {
        var w = await WorldAsync(fee: 2500);
        await SetRateAsync(2000);
        var quoteId = await QuoteAsync(w);
        var key = Guid.NewGuid().ToString();
        var first = await CreateAsync(w, quoteId, key);
        Assert.Equal(HttpStatusCode.Created, first.Status);
        var calls = factory.Calls;

        await SetRateAsync(3000);
        var replay = await CreateAsync(w, quoteId, key);

        Assert.Equal(HttpStatusCode.Created, replay.Status);
        Assert.True(replay.Headers.Contains("Idempotent-Replayed"));
        Assert.Equal(first.Body.GetProperty("orderId").GetGuid(), replay.Body.GetProperty("orderId").GetGuid());
        Assert.Equal(calls, factory.Calls);
        Assert.Equal(1, await OrdersForQuoteAsync(quoteId));
        Assert.Equal((2000, 500L), Snapshot(await OrderAsync(first.Body.GetProperty("orderId").GetGuid())));
    }

    [Fact]
    public async Task Concurrent_same_key_requests_create_one_order_with_one_snapshot()
    {
        var w = await WorldAsync(fee: 3000);
        await SetRateAsync(2000);
        var quoteId = await QuoteAsync(w);
        var key = Guid.NewGuid().ToString();

        var results = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => CreateAsync(w, quoteId, key)));

        // Each request either created or replayed the order, or found it still processing (409).
        Assert.All(results, r => Assert.True(r.Status is HttpStatusCode.Created or HttpStatusCode.Conflict, r.Raw));
        Assert.Contains(results, r => r.Status == HttpStatusCode.Created);
        Assert.Single(results.Where(r => r.Status == HttpStatusCode.Created).Select(r => r.Body.GetProperty("orderId").GetGuid()).Distinct());
        Assert.Equal(1, await OrdersForQuoteAsync(quoteId));
        var order = await factory.WithDbAsync(db => db.Set<Order>().AsNoTracking().SingleAsync(o => o.QuoteId == quoteId));
        Assert.Equal((2000, 600L), Snapshot(order));
    }

    [Theory]
    [InlineData(TermsMode.Throw)]
    [InlineData(TermsMode.Null)]
    [InlineData(TermsMode.WrongFee)]
    [InlineData(TermsMode.NegativeAmount)]
    public async Task A_failed_snapshot_saves_nothing_and_a_same_key_retry_can_then_succeed(TermsMode mode)
    {
        var w = await WorldAsync(fee: 2500);
        await SetRateAsync(2000);
        var quoteId = await QuoteAsync(w);
        var key = Guid.NewGuid().ToString();
        var audits = await CreationAuditsAsync();

        factory.Mode = mode;
        var failed = await CreateAsync(w, quoteId, key);

        Assert.Equal(HttpStatusCode.InternalServerError, failed.Status);
        Assert.Equal("internal_error", failed.Code);
        Assert.Equal(0, await OrdersForQuoteAsync(quoteId));
        Assert.Equal(audits, await CreationAuditsAsync());
        Assert.Equal(0, await factory.WithDbAsync(db => db.Database.SqlQuery<int>(
            $"SELECT count(*)::int AS \"Value\" FROM system.idempotency_records WHERE operation_key::text = {key}").SingleAsync()));

        factory.Mode = TermsMode.Real;
        var retry = await CreateAsync(w, quoteId, key);

        Assert.True(retry.Status == HttpStatusCode.Created, retry.Raw);
        Assert.False(retry.Headers.Contains("Idempotent-Replayed"));
        Assert.Equal((2000, 500L), Snapshot(await OrderAsync(retry.Body.GetProperty("orderId").GetGuid())));
    }

    [Fact]
    public async Task Refused_orders_are_refused_before_finance_is_asked_and_save_nothing()
    {
        var w = await WorldAsync(fee: 2500);
        var expired = await QuoteAsync(w);
        // Expire the quote itself; advancing the clock 15 minutes would also expire the access token.
        await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync(
            $"UPDATE orders.delivery_quotes SET created_at = {factory.Clock.GetUtcNow().AddMinutes(-20)}, expires_at = {factory.Clock.GetUtcNow()} WHERE id = {expired}"));
        var calls = factory.Calls;

        var late = await CreateAsync(w, expired);
        Assert.Equal("quote_expired", late.Code);

        var quoteId = await QuoteAsync(w);
        await SetPriceAsync(w.Admin, w.MerchantId, w.Destination, 2500, active: false);
        var unavailable = await CreateAsync(w, quoteId);
        Assert.Equal("ordering_unavailable", unavailable.Code);

        Assert.Equal(calls, factory.Calls);
        Assert.Equal(0, await OrdersForQuoteAsync(expired));
        Assert.Equal(0, await OrdersForQuoteAsync(quoteId));
    }

    [Fact]
    public async Task An_order_created_while_a_rate_change_is_open_waits_and_stores_one_consistent_version()
    {
        var w = await WorldAsync(fee: 2500);
        await SetRateAsync(2000);
        var quoteId = await QuoteAsync(w);

        // A rate change in progress: the row is locked and already holds the new rate and version.
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        await using var change = await db.Database.BeginTransactionAsync();
        await db.Database.ExecuteSqlAsync($"SELECT 1 FROM finance.commission_settings WHERE id = 1 FOR UPDATE");
        await db.Database.ExecuteSqlAsync($"UPDATE finance.commission_settings SET commission_rate_bps = 3500, updated_at = updated_at + interval '1 second'");

        var creating = CreateAsync(w, quoteId);
        await WaitUntilASnapshotIsBlockedAsync();
        Assert.False(creating.IsCompleted);
        await change.CommitAsync();

        var created = await creating;
        Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
        var order = await OrderAsync(created.Body.GetProperty("orderId").GetGuid());
        var rate = await RateAsync();
        Assert.Equal((3500, 875L), Snapshot(order));
        Assert.Equal(rate.UpdatedAt, order.CommissionRateEffectiveFromSnapshot);
    }

    /// <summary>Runs one statement as the schema owner and returns the constraint that refused it.</summary>
    private async Task<string?> RefusedByAsync(FormattableString sql)
    {
        var error = await Assert.ThrowsAsync<Npgsql.PostgresException>(() => factory.WithDbAsync(db => db.Database.ExecuteSqlAsync(sql)));
        Assert.Equal(Npgsql.PostgresErrorCodes.CheckViolation, error.SqlState);
        return error.ConstraintName;
    }

    private const string Immutable = "ck_orders_commission_snapshot_immutable";

    /// <summary>Review F-01: the database refuses every change to a stored snapshot, even from the owner; other columns change.</summary>
    [Fact]
    public async Task The_database_refuses_any_change_to_a_stored_snapshot_but_not_to_other_columns()
    {
        var w = await WorldAsync(fee: 2500);
        await SetRateAsync(2000);
        var created = await CreateAsync(w, await QuoteAsync(w));
        Assert.Equal(HttpStatusCode.Created, created.Status);
        var id = created.Body.GetProperty("orderId").GetGuid();
        var before = await OrderAsync(id);

        await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync(
            $"UPDATE orders.orders SET delivery_notes = 'الباب الخلفي', status = 'cancelled', updated_at = updated_at + interval '1 second' WHERE id = {id}"));

        Assert.Equal(Immutable, await RefusedByAsync($"UPDATE orders.orders SET commission_rate_bps_snapshot = 2500 WHERE id = {id}"));
        Assert.Equal(Immutable, await RefusedByAsync($"UPDATE orders.orders SET commission_amount_fils_snapshot = 625 WHERE id = {id}"));
        Assert.Equal(Immutable, await RefusedByAsync(
            $"UPDATE orders.orders SET commission_rate_effective_from_snapshot = commission_rate_effective_from_snapshot + interval '1 second' WHERE id = {id}"));
        Assert.Equal(Immutable, await RefusedByAsync($"""
            UPDATE orders.orders SET commission_rate_bps_snapshot = 2500, commission_amount_fils_snapshot = 625,
              commission_rate_effective_from_snapshot = commission_rate_effective_from_snapshot + interval '1 second' WHERE id = {id}
            """));
        Assert.Equal(Immutable, await RefusedByAsync($"""
            UPDATE orders.orders SET commission_rate_bps_snapshot = NULL, commission_amount_fils_snapshot = NULL,
              commission_rate_effective_from_snapshot = NULL WHERE id = {id}
            """));

        var after = await OrderAsync(id);
        Assert.Equal((2000, 500L), Snapshot(after));
        Assert.Equal(before.CommissionRateEffectiveFromSnapshot, after.CommissionRateEffectiveFromSnapshot);
        Assert.Equal(("الباب الخلفي", OrderStatuses.Cancelled), (after.DeliveryNotes, after.Status));
    }

    /// <summary>Review F-01: an order from before snapshots stays readable and updatable, and its NULL snapshot cannot be filled later.</summary>
    [Fact]
    public async Task A_legacy_order_stays_readable_and_updatable_but_its_missing_snapshot_cannot_be_filled()
    {
        var w = await WorldAsync(fee: 2500);
        await SetRateAsync(2000);
        var source = (await CreateAsync(w, await QuoteAsync(w))).Body.GetProperty("orderId").GetGuid();
        var (legacy, quoteId) = (Guid.NewGuid(), await QuoteAsync(w));
        // Stands for a row written before R9: the snapshot columns are not written at all.
        await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"""
            INSERT INTO orders.orders (id, merchant_id, created_by_user_id, pickup_location_id, destination_area_id, quote_id, order_kind, status,
              merchant_name_snapshot, pickup_point_snapshot, destination_label_snapshot, delivery_fee_fils, created_at, updated_at)
            SELECT {legacy}, merchant_id, created_by_user_id, pickup_location_id, destination_area_id, {quoteId}, order_kind, status,
              merchant_name_snapshot, pickup_point_snapshot, destination_label_snapshot, delivery_fee_fils, created_at, updated_at
            FROM orders.orders WHERE id = {source}
            """));

        var read = await factory.CallAsync(HttpMethod.Get, $"/api/v1/merchant/orders/{legacy}", w.Merchant.AccessToken);
        Assert.True(read.Status == HttpStatusCode.OK, read.Raw);
        await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync(
            $"UPDATE orders.orders SET delivery_notes = 'طلب قديم', updated_at = updated_at + interval '1 second' WHERE id = {legacy}"));

        Assert.Equal(Immutable, await RefusedByAsync($"UPDATE orders.orders SET commission_rate_bps_snapshot = 2000 WHERE id = {legacy}"));
        Assert.Equal(Immutable, await RefusedByAsync($"""
            UPDATE orders.orders SET commission_rate_bps_snapshot = 2000, commission_amount_fils_snapshot = 500,
              commission_rate_effective_from_snapshot = {factory.Clock.GetUtcNow()} WHERE id = {legacy}
            """));

        var after = await OrderAsync(legacy);
        Assert.Equal(((int?)null, (long?)null), Snapshot(after));
        Assert.Null(after.CommissionRateEffectiveFromSnapshot);
        Assert.Equal("طلب قديم", after.DeliveryNotes);
    }

    /// <summary>
    /// Test-only fault for review F-03, installed by the schema owner in this disposable database. The
    /// audit insert for a created order fails, which happens after the order INSERT in the same
    /// transaction. Before failing, the trigger checks that the order row (with its snapshot) is there and
    /// counts it in a sequence; sequences are not rolled back, so the count survives as evidence.
    /// </summary>
    private const string FailAuditAfterOrderInsert = """
        CREATE SCHEMA test_fault;
        CREATE SEQUENCE test_fault.order_rows_seen;
        CREATE FUNCTION test_fault.fail_order_audit() RETURNS trigger LANGUAGE plpgsql AS $fault$
        BEGIN
          IF NEW.event_type = 'order.created' THEN
            IF EXISTS (SELECT 1 FROM orders.orders WHERE id = NEW.resource_id::uuid AND commission_rate_bps_snapshot IS NOT NULL) THEN
              PERFORM nextval('test_fault.order_rows_seen');
            END IF;
            RAISE EXCEPTION 'test fault after the order insert';
          END IF;
          RETURN NEW;
        END;
        $fault$;
        CREATE TRIGGER trg_test_fail_order_audit BEFORE INSERT ON system.audit_events
          FOR EACH ROW EXECUTE FUNCTION test_fault.fail_order_audit();
        """;

    /// <summary>Review F-03: a failure after the order row is inserted rolls everything back, and the same key then succeeds once.</summary>
    [Fact]
    public async Task A_failure_after_the_order_insert_rolls_back_order_audit_and_key_and_the_same_key_then_succeeds()
    {
        var w = await WorldAsync(fee: 2500);
        await SetRateAsync(2000);
        var rate = await RateAsync();
        var quoteId = await QuoteAsync(w);
        var key = Guid.NewGuid().ToString();
        var allOrders = await factory.WithDbAsync(db => db.Set<Order>().CountAsync());
        var allAudits = await factory.WithDbAsync(db => db.Set<AuditEvent>().CountAsync());
        var calls = factory.Calls;

        await factory.WithDbAsync(db => db.Database.ExecuteSqlRawAsync(FailAuditAfterOrderInsert));
        long seen;
        try
        {
            var failed = await CreateAsync(w, quoteId, key);
            Assert.Equal(HttpStatusCode.InternalServerError, failed.Status);
            Assert.Equal("internal_error", failed.Code);
            seen = await factory.WithDbAsync(db => db.Database.SqlQuery<long>(
                $"SELECT CASE WHEN is_called THEN last_value ELSE 0 END AS \"Value\" FROM test_fault.order_rows_seen").SingleAsync());
        }
        finally
        {
            await factory.WithDbAsync(db => db.Database.ExecuteSqlRawAsync("DROP SCHEMA test_fault CASCADE"));
        }

        // The order row with its snapshot existed inside the failed transaction; Finance was asked once.
        Assert.Equal(1L, seen);
        Assert.Equal(calls + 1, factory.Calls);
        // Nothing of it was committed: no order, no audit row of any kind, no idempotency record.
        Assert.Equal(0, await OrdersForQuoteAsync(quoteId));
        Assert.Equal(allOrders, await factory.WithDbAsync(db => db.Set<Order>().CountAsync()));
        Assert.Equal(allAudits, await factory.WithDbAsync(db => db.Set<AuditEvent>().CountAsync()));
        Assert.Equal(0, await factory.WithDbAsync(db => db.Database.SqlQuery<int>(
            $"SELECT count(*)::int AS \"Value\" FROM system.idempotency_records WHERE operation_key::text = {key}").SingleAsync()));

        // The fault removed, the same key runs again (no replay) and creates exactly one order.
        var retry = await CreateAsync(w, quoteId, key);
        Assert.True(retry.Status == HttpStatusCode.Created, retry.Raw);
        Assert.False(retry.Headers.Contains("Idempotent-Replayed"));
        var id = retry.Body.GetProperty("orderId").GetGuid();
        Assert.Equal(1, await OrdersForQuoteAsync(quoteId));
        Assert.Equal(1, await factory.WithDbAsync(db => db.Set<AuditEvent>().CountAsync(e => e.EventType == AuditTypes.OrderCreated && e.ResourceId == id.ToString("D"))));
        var order = await OrderAsync(id);
        Assert.Equal((2000, 500L), Snapshot(order));
        Assert.Equal(rate.UpdatedAt, order.CommissionRateEffectiveFromSnapshot);
        Assert.Equal(calls + 2, factory.Calls);

        // A replay of that key returns the same order without asking Finance again.
        var replay = await CreateAsync(w, quoteId, key);
        Assert.True(replay.Headers.Contains("Idempotent-Replayed"));
        Assert.Equal(id, replay.Body.GetProperty("orderId").GetGuid());
        Assert.Equal(calls + 2, factory.Calls);
        Assert.Equal(1, await OrdersForQuoteAsync(quoteId));
    }

    private async Task WaitUntilASnapshotIsBlockedAsync()
    {
        for (var i = 0; i < 100; i++)
        {
            var blocked = await factory.WithDbAsync(db => db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM pg_stat_activity
                WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%commission_settings%FOR SHARE%'
                """).SingleAsync());
            if (blocked > 0) return;
            await Task.Delay(100);
        }
        Assert.Fail("Order creation never waited for the open rate change.");
    }
}
