using System.Net;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Dispatch.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Hosting;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.IntegrationTests;

/// <summary>
/// D-A129: the real-order restriction below the API. Migration <c>OrderWriteGuardR11</c> adds a database trigger that refuses
/// creating or advancing order work on any database not marked synthetic in its own cluster, whatever writes it (EF saves,
/// bulk updates, raw SQL, the runtime login or the owner). Cancellation and expiry stay allowed. The trigger and the API's
/// <see cref="OrderWriteRules"/> are run over the same transitions.
/// </summary>
public sealed class OrderWriteDatabaseGuardTests : IAsyncLifetime
{
    private readonly RestrictedApiFactory _factory = new();
    public ValueTask InitializeAsync() => _factory.InitializeAsync();
    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    private string Runtime => new NpgsqlConnectionStringBuilder(_factory.ConnectionString) { Username = _factory.RuntimeRole, Password = null }.ConnectionString;

    private static async Task ExecAsync(string connection, string sql)
    {
        await using var c = new NpgsqlConnection(connection);
        await c.OpenAsync();
        await using var cmd = new NpgsqlCommand(sql, c);
        await cmd.ExecuteNonQueryAsync();
    }

    private static string? SqlState(Exception e)
    {
        for (Exception? x = e; x is not null; x = x.InnerException)
            if (x is PostgresException pg) return pg.SqlState;
        return null;
    }

    /// <summary>Synthetic orders created through the API while the database is still marked, oldest first.</summary>
    private async Task<(SignedIn Admin, SignedIn Merchant, List<Guid> Ids, List<string> Numbers)> OrdersAsync(int count = 2)
    {
        var admin = await _factory.AdminAsync();
        var gov = await _factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await _factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var destination = await _factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        var (merchantId, _, merchantUser) = await _factory.CreateMerchantAsync(admin.AccessToken, pickup);
        await _factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", admin.AccessToken, new { action = "enable", areaIds = new[] { destination } });
        await _factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{destination}", admin.AccessToken, new { deliveryFeeFils = 2500, isActive = true });
        using var client = _factory.Client();
        var merchant = await client.LoginAsync(merchantUser, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        var numbers = new List<string>();
        for (var i = 0; i < count; i++)
        {
            var quote = await _factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", merchant.AccessToken, new { destinationAreaId = destination }, key: "");
            var order = await _factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", merchant.AccessToken, new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = destination });
            Assert.True(order.Status == HttpStatusCode.Created, order.Raw);
            numbers.Add(order.Body.GetProperty("orderNumber").GetString()!);
        }
        var ids = await _factory.WithDbAsync(db => db.Set<Order>().OrderBy(o => o.CreatedAt).ThenBy(o => o.OrderNumber).Select(o => o.Id).ToListAsync());
        return (admin, merchant, ids, numbers);
    }

    /// <summary>A new Captain, Available with a fresh, precise fix near the pickup (so private offers can be sent).</summary>
    private async Task<(Guid Id, SignedIn Session)> ReadyCaptainAsync(SignedIn admin)
    {
        var username = ApiClient.NewUsername("cap");
        var created = await _factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username, password = ApiClient.StrongPassword, fullName = "كابتن " + username[^4..], phoneNumber = "0791234567" });
        Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
        using var client = _factory.Client();
        var session = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        Assert.Equal(HttpStatusCode.OK, (await _factory.CallAsync(HttpMethod.Put, "/api/v1/captain/availability", session.AccessToken, new { isAvailable = true })).Status);
        var report = await _factory.CallAsync(HttpMethod.Put, "/api/v1/captain/location", session.AccessToken, new
        {
            latitude = CatalogueFixtures.Latitude + 0.01, longitude = CatalogueFixtures.Longitude, accuracyMeters = 20,
            capturedAt = _factory.Clock.GetUtcNow(),
        }, key: "");
        Assert.True((int)report.Status < 300, report.Raw);
        return (created.Body.GetProperty("userId").GetGuid(), session);
    }

    /// <summary>Sends a private offer for the order to the Captain and returns its id.</summary>
    private async Task<Guid> OfferAsync(SignedIn admin, string number, Guid captainId)
    {
        var offered = await _factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/orders/{number}/private-offer", admin.AccessToken, new { captainUserId = captainId });
        Assert.True(offered.Status == HttpStatusCode.Created, offered.Raw);
        return await _factory.WithDbAsync(db => db.Set<OrderOffer>().Where(f => f.CaptainUserId == captainId).Select(f => f.Id).SingleAsync());
    }

    /// <summary>The whole stored row as JSON, read by the owner: a refused write must leave it exactly as it was.</summary>
    private async Task<string> RowAsync(string table, Guid id)
    {
        await using var c = new NpgsqlConnection(_factory.ConnectionString);
        await c.OpenAsync();
        await using var cmd = new NpgsqlCommand($"SELECT to_jsonb(t)::text FROM {table} t WHERE id = '{id}'", c);
        return (string)(await cmd.ExecuteScalarAsync())!;
    }

    /// <summary>Runs <paramref name="sql"/> as the given login, asserts SQLSTATE SH065 and that the row did not change.</summary>
    private async Task AssertRefusedAsync(string connection, string table, Guid id, string sql)
    {
        var before = await RowAsync(table, id);
        var error = await Assert.ThrowsAnyAsync<Exception>(() => ExecAsync(connection, sql));
        Assert.True(SqlState(error) == OrderWriteRules.RefusalSqlState, $"{sql}: {error.Message}");
        Assert.Equal(before, await RowAsync(table, id));
    }

    private Task UnmarkAsync() => ExecAsync(ShahmApiFactory.ServerConnection, $"COMMENT ON DATABASE \"{_factory.DatabaseName}\" IS NULL");

    [Fact]
    public async Task On_an_unmarked_database_no_write_path_can_create_or_advance_orders_and_cancelling_still_works()
    {
        var (_, merchant, ids, numbers) = await OrdersAsync();
        var (first, second, secondNumber) = (ids[0], ids[1], numbers[1]);
        await UnmarkAsync();

        // Raw SQL as the runtime login: every advancing write is refused by the trigger (SQLSTATE SH065).
        foreach (var sql in new[]
                 {
                     $"UPDATE orders.orders SET status = 'accepted' WHERE id = '{first}'",
                     $"UPDATE orders.orders SET status = 'offered_privately' WHERE id = '{first}'",
                     $"UPDATE orders.orders SET pickup_arrived_at = now() WHERE id = '{first}'",
                     "INSERT INTO orders.orders (id) VALUES (gen_random_uuid())",
                     "INSERT INTO dispatch.order_offers (id) VALUES (gen_random_uuid())",
                     "INSERT INTO orders.order_assignments (id) VALUES (gen_random_uuid())",
                     $"INSERT INTO orders.order_events (id, order_id, event_type) VALUES (gen_random_uuid(), '{first}', 'offer_accepted')",
                 })
            Assert.Equal(OrderWriteRules.RefusalSqlState, SqlState(await Assert.ThrowsAnyAsync<Exception>(() => ExecAsync(Runtime, sql))));

        // The owner is refused too (the trigger is not a grant); deleting needs a privilege the runtime login lacks.
        Assert.Equal(OrderWriteRules.RefusalSqlState, SqlState(await Assert.ThrowsAnyAsync<Exception>(() =>
            ExecAsync(_factory.ConnectionString, $"UPDATE orders.orders SET status = 'accepted' WHERE id = '{first}'"))));
        Assert.Equal("42501", SqlState(await Assert.ThrowsAnyAsync<Exception>(() => ExecAsync(Runtime, $"DELETE FROM orders.orders WHERE id = '{first}'"))));
        // The runtime login cannot switch the trigger off or replace its function.
        Assert.Equal("42501", SqlState(await Assert.ThrowsAnyAsync<Exception>(() =>
            ExecAsync(Runtime, "ALTER TABLE orders.orders DISABLE TRIGGER trg_orders_real_order_guard"))));
        Assert.Equal("42501", SqlState(await Assert.ThrowsAnyAsync<Exception>(() =>
            ExecAsync(Runtime, "CREATE OR REPLACE FUNCTION system.shahm_database_is_synthetic() RETURNS boolean LANGUAGE sql AS 'SELECT true'"))));

        // EF bulk update through the API's own context (runtime login): bypasses SaveChanges, still refused by the database.
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
            var bulk = await Assert.ThrowsAnyAsync<Exception>(() =>
                db.Set<Order>().Where(o => o.Id == first).ExecuteUpdateAsync(s => s.SetProperty(o => o.Status, OrderStatuses.Accepted)));
            Assert.Equal(OrderWriteRules.RefusalSqlState, SqlState(bulk));
            // An EF save without a request: refused by the API's backstop or, if its marker answer is still cached, the database.
            var tracked = await db.Set<Order>().SingleAsync(o => o.Id == first);
            tracked.Status = OrderStatuses.Accepted;
            var saved = await Assert.ThrowsAnyAsync<Exception>(() => db.SaveChangesAsync());
            Assert.True(saved is RealOrdersBlockedException || SqlState(saved) == OrderWriteRules.RefusalSqlState, saved.ToString());
        }
        Assert.Equal(OrderStatuses.PendingDispatch, await _factory.WithDbAsync(db => db.Set<Order>().Where(o => o.Id == first).Select(o => o.Status).SingleAsync()));
        Assert.Null(await _factory.WithDbAsync(db => db.Set<Order>().Where(o => o.Id == first).Select(o => o.PickupArrivedAt).SingleAsync()));

        // Allowed: cancelling, by raw SQL and through the Merchant's own API route.
        await ExecAsync(Runtime, $"UPDATE orders.orders SET status = 'cancelled', cancelled_at = now() WHERE id = '{first}'");
        var cancelled = await _factory.CallAsync(HttpMethod.Post, $"/api/v1/merchant/orders/{secondNumber}/cancel", merchant.AccessToken);
        Assert.True(cancelled.Status == HttpStatusCode.OK, cancelled.Raw);
        Assert.Equal(OrderStatuses.Cancelled, await _factory.WithDbAsync(db => db.Set<Order>().Where(o => o.Id == second).Select(o => o.Status).SingleAsync()));
    }

    /// <summary>
    /// R12: on an unmarked database direct SQL can neither rewrite what an order, offer or assignment already records nor
    /// take a step that is not a cancellation or expiry, as the runtime login or the owner; the refused row stays unchanged.
    /// </summary>
    [Fact]
    public async Task On_an_unmarked_database_direct_SQL_cannot_rewrite_orders_offers_assignments_or_history()
    {
        // Marked: A has an open offer, B an accepted offer and an active assignment, C an arrival; D stays pending.
        var (admin, merchant, ids, numbers) = await OrdersAsync(4);
        var (a, b, c, d) = (ids[0], ids[1], ids[2], ids[3]);
        var (captainA, captainB, captainC) = (await ReadyCaptainAsync(admin), await ReadyCaptainAsync(admin), await ReadyCaptainAsync(admin));
        var offerA = await OfferAsync(admin, numbers[0], captainA.Id);
        var offerB = await OfferAsync(admin, numbers[1], captainB.Id);
        Assert.Equal(HttpStatusCode.OK, (await _factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/offers/{offerB}/accept", captainB.Session.AccessToken)).Status);
        var offerC = await OfferAsync(admin, numbers[2], captainC.Id);
        Assert.Equal(HttpStatusCode.OK, (await _factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/offers/{offerC}/accept", captainC.Session.AccessToken)).Status);
        Assert.Equal(HttpStatusCode.OK, (await _factory.CallAsync(HttpMethod.Post, $"/api/v1/captain/orders/{numbers[2]}/arrival", captainC.Session.AccessToken)).Status);
        var assignmentB = await _factory.WithDbAsync(db => db.Set<OrderAssignment>().Where(x => x.OrderId == b).Select(x => x.Id).SingleAsync());
        await UnmarkAsync();

        foreach (var login in new[] { Runtime, _factory.ConnectionString })
        {
            // Orders: identity, ownership, snapshots, customer data and timestamps are immutable; arrival can be neither set nor cleared.
            foreach (var set in new[]
                     {
                         "merchant_id = gen_random_uuid()", "destination_area_id = gen_random_uuid()", "delivery_fee_fils = delivery_fee_fils + 500",
                         "customer_name = 'غيره'", "customer_phone = '0790000000'", "merchant_name_snapshot = 'متجر آخر'",
                         "destination_label_snapshot = 'آخر'", "order_number = order_number + 100000", "created_by_user_id = gen_random_uuid()",
                         "created_at = created_at - interval '1 day'", "updated_at = updated_at + interval '1 second'",
                         "pickup_arrived_at = now()", "status = 'accepted', updated_at = now()",
                         "status = 'cancelled', cancelled_at = now(), customer_name = 'غيره'",
                     })
                await AssertRefusedAsync(login, "orders.orders", a, $"UPDATE orders.orders SET {set} WHERE id = '{a}'");
            await AssertRefusedAsync(login, "orders.orders", c, $"UPDATE orders.orders SET pickup_arrived_at = NULL WHERE id = '{c}'");
            await AssertRefusedAsync(login, "orders.orders", c, $"UPDATE orders.orders SET pickup_arrived_at = pickup_arrived_at - interval '1 minute' WHERE id = '{c}'");
            // D-A91: no cancellation after the first arrival, whoever writes.
            await AssertRefusedAsync(login, "orders.orders", c, $"UPDATE orders.orders SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = '{c}'");

            // Offers: never retargeted or re-timed; an accepted offer is never expired or withdrawn; timestamps follow the transition.
            foreach (var set in new[]
                     {
                         "order_id = gen_random_uuid()", "captain_user_id = gen_random_uuid()", "offer_mode = 'public_round'",
                         "created_by_user_id = gen_random_uuid()", "created_at = created_at - interval '1 minute'",
                         "expires_at = expires_at + interval '1 hour'", "status = 'accepted', responded_at = now()",
                         "status = 'expired'", "status = 'withdrawn'", "status = 'expired', responded_at = now(), withdrawn_at = now()",
                         "status = 'withdrawn', withdrawn_at = now(), responded_at = now()", "responded_at = now()",
                     })
                await AssertRefusedAsync(login, "dispatch.order_offers", offerA, $"UPDATE dispatch.order_offers SET {set} WHERE id = '{offerA}'");
            foreach (var set in new[] { "status = 'expired', responded_at = responded_at + interval '1 second'", "status = 'withdrawn', withdrawn_at = now()", "status = 'open', responded_at = NULL" })
                await AssertRefusedAsync(login, "dispatch.order_offers", offerB, $"UPDATE dispatch.order_offers SET {set} WHERE id = '{offerB}'");

            // Assignments: never retargeted or rewritten while active.
            foreach (var set in new[]
                     {
                         "captain_user_id = gen_random_uuid()", "order_id = gen_random_uuid()", "offer_id = gen_random_uuid()",
                         "assigned_at = assigned_at - interval '1 minute'", "start_reason = 'manual'", "actor_user_id = gen_random_uuid()",
                         "ended_at = now(), captain_user_id = gen_random_uuid()",
                     })
                await AssertRefusedAsync(login, "orders.order_assignments", assignmentB, $"UPDATE orders.order_assignments SET {set} WHERE id = '{assignmentB}'");
        }

        // Allowed: the Merchant's cancellation through the API ends B's assignment and keeps the accepted offer as it was.
        var acceptedOffer = await RowAsync("dispatch.order_offers", offerB);
        var cancelled = await _factory.CallAsync(HttpMethod.Post, $"/api/v1/merchant/orders/{numbers[1]}/cancel", merchant.AccessToken);
        Assert.True(cancelled.Status == HttpStatusCode.OK, cancelled.Raw);
        Assert.Equal(acceptedOffer, await RowAsync("dispatch.order_offers", offerB));
        Assert.NotNull(await _factory.WithDbAsync(db => db.Set<OrderAssignment>().Where(x => x.Id == assignmentB).Select(x => x.EndedAt).SingleAsync()));

        foreach (var login in new[] { Runtime, _factory.ConnectionString })
        {
            // An ended assignment is final: not reopened, not re-ended, not retargeted.
            foreach (var set in new[] { "ended_at = NULL", "ended_at = ended_at + interval '1 second'", "captain_user_id = gen_random_uuid()" })
                await AssertRefusedAsync(login, "orders.order_assignments", assignmentB, $"UPDATE orders.order_assignments SET {set} WHERE id = '{assignmentB}'");
            // A cancelled order is final too: its time, status and snapshots stay.
            foreach (var set in new[] { "cancelled_at = cancelled_at + interval '1 second'", "status = 'pending_dispatch', cancelled_at = NULL", "delivery_fee_fils = 0" })
                await AssertRefusedAsync(login, "orders.orders", b, $"UPDATE orders.orders SET {set} WHERE id = '{b}'");
        }

        // History is append-only for the owner as well (the runtime login has no UPDATE or DELETE grant).
        var eventId = await _factory.WithDbAsync(db => db.Set<OrderEvent>().Where(e => e.OrderId == b && e.EventType == OrderEventTypes.OrderCancelled).Select(e => e.Id).SingleAsync());
        await AssertRefusedAsync(_factory.ConnectionString, "orders.order_events", eventId, $"UPDATE orders.order_events SET occurred_at = occurred_at - interval '1 day' WHERE id = '{eventId}'");
        await AssertRefusedAsync(_factory.ConnectionString, "orders.order_events", eventId, $"DELETE FROM orders.order_events WHERE id = '{eventId}'");
        Assert.Equal("42501", SqlState(await Assert.ThrowsAnyAsync<Exception>(() => ExecAsync(Runtime, $"UPDATE orders.order_events SET occurred_at = now() WHERE id = '{eventId}'"))));

        // Allowed by direct SQL (runtime login): expiry of A's open offer, as the API records it, and the order back to pending.
        await ExecAsync(Runtime, $"""
            BEGIN;
            UPDATE dispatch.order_offers SET status = 'expired', responded_at = expires_at WHERE id = '{offerA}';
            INSERT INTO orders.order_events (id, order_id, event_type, offer_id, occurred_at) SELECT gen_random_uuid(), '{a}', 'offer_expired', '{offerA}', expires_at FROM dispatch.order_offers WHERE id = '{offerA}';
            UPDATE orders.orders SET status = 'pending_dispatch', updated_at = now() WHERE id = '{a}';
            COMMIT;
            """);
        // An expired offer is final.
        await AssertRefusedAsync(Runtime, "dispatch.order_offers", offerA, $"UPDATE dispatch.order_offers SET status = 'withdrawn', withdrawn_at = now() WHERE id = '{offerA}'");
        // dispatch_expired keeps its R11 rule (no approved source states), and cancelling from it before arrival is allowed.
        await ExecAsync(Runtime, $"UPDATE orders.orders SET status = 'dispatch_expired', updated_at = now() WHERE id = '{d}'");
        await ExecAsync(Runtime, $"UPDATE orders.orders SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = '{d}'");
        var states = await _factory.WithDbAsync(db => db.Set<Order>().Where(o => ids.Contains(o.Id)).ToDictionaryAsync(o => o.Id, o => o.Status));
        Assert.Equal([OrderStatuses.PendingDispatch, OrderStatuses.Cancelled, OrderStatuses.Accepted, OrderStatuses.Cancelled], ids.Select(id => states[id]));

        // The EF backstop refuses the same rewrite before the database is reached (or the database refuses it).
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var tracked = await db.Set<Order>().SingleAsync(o => o.Id == a);
        tracked.CustomerName = "غيره";
        var saved = await Assert.ThrowsAnyAsync<Exception>(() => db.SaveChangesAsync());
        Assert.True(saved is RealOrdersBlockedException || SqlState(saved) == OrderWriteRules.RefusalSqlState, saved.ToString());
    }

    /// <summary>
    /// The trigger and <see cref="OrderWriteRules"/> agree on every status transition, with the timestamps each one writes, on
    /// column rewrites and on events (temporary tables named like the guarded ones, with the columns the rules read).
    /// </summary>
    [Fact]
    public async Task The_database_trigger_and_the_API_rules_agree_on_every_transition()
    {
        await UnmarkAsync();
        await using var c = new NpgsqlConnection(_factory.ConnectionString);
        await c.OpenAsync();
        async Task<bool> RefusedAsync(string sql)
        {
            await using var tx = await c.BeginTransactionAsync();
            try { await new NpgsqlCommand(sql, c, tx).ExecuteNonQueryAsync(); return false; }
            catch (PostgresException e) when (e.SqlState == OrderWriteRules.RefusalSqlState) { return true; }
            finally { await tx.RollbackAsync(); }
        }
        async Task RunAsync(string sql) => await new NpgsqlCommand(sql, c).ExecuteNonQueryAsync();
        var cases = 0;
        async Task CheckAsync(string sql, bool allowed)
        {
            cases++;
            Assert.True(await RefusedAsync(sql) == !allowed, $"{sql}: rules say {(allowed ? "allowed" : "refused")}");
        }
        // TG_TABLE_NAME is what the trigger function reads.
        await RunAsync("""
            CREATE TEMP TABLE orders (id int, status text, pickup_arrived_at timestamptz, cancelled_at timestamptz, updated_at timestamptz,
                                      customer_name text, delivery_fee_fils bigint, merchant_id uuid);
            CREATE TEMP TABLE order_offers (id int, status text, responded_at timestamptz, withdrawn_at timestamptz, captain_user_id uuid, expires_at timestamptz);
            CREATE TEMP TABLE order_assignments (id int, order_id uuid, captain_user_id uuid, assigned_at timestamptz, offer_id uuid,
                                                 start_reason text, actor_user_id uuid, ended_at timestamptz);
            CREATE TEMP TABLE order_events (id int, event_type text, occurred_at timestamptz);
            """);
        foreach (var t in new[] { "orders", "order_offers", "order_assignments", "order_events" })
            await RunAsync($"CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON pg_temp.{t} FOR EACH ROW EXECUTE FUNCTION system.shahm_refuse_order_work_unless_synthetic()");
        await CheckAsync("INSERT INTO pg_temp.orders (id, status) VALUES (0, 'pending_dispatch')", false);
        await CheckAsync("INSERT INTO pg_temp.order_offers (id, status) VALUES (0, 'open')", false);
        await CheckAsync("INSERT INTO pg_temp.order_assignments (id) VALUES (0)", false);

        // Seed with the trigger off (temporary tables belong to this login): every order status with and without an arrival,
        // every offer status with the timestamps its CHECK requires, an active and an ended assignment, one event.
        await RunAsync("ALTER TABLE pg_temp.orders DISABLE TRIGGER guard; ALTER TABLE pg_temp.order_offers DISABLE TRIGGER guard; ALTER TABLE pg_temp.order_assignments DISABLE TRIGGER guard; ALTER TABLE pg_temp.order_events DISABLE TRIGGER guard");
        var orders = new List<(int Id, string Status, bool Arrived)>();
        foreach (var status in OrderStatuses.All)
            foreach (var arrived in new[] { false, true })
            {
                orders.Add((orders.Count + 1, status, arrived));
                await RunAsync($"INSERT INTO pg_temp.orders VALUES ({orders.Count}, '{status}', {(arrived ? "'2026-01-01'" : "NULL")}, " +
                    $"{(status == OrderStatuses.Cancelled ? "'2026-01-02'" : "NULL")}, '2026-01-01', 'c', 2500, gen_random_uuid())");
            }
        var offers = new List<(int Id, string Status)>();
        foreach (var status in OfferStatuses.All)
        {
            offers.Add((offers.Count + 1, status));
            var responded = status is OfferStatuses.Accepted or OfferStatuses.Expired;
            await RunAsync($"INSERT INTO pg_temp.order_offers VALUES ({offers.Count}, '{status}', {(responded ? "'2026-01-01'" : "NULL")}, " +
                $"{(status == OfferStatuses.Withdrawn ? "'2026-01-01'" : "NULL")}, gen_random_uuid(), '2026-01-01')");
        }
        await RunAsync("INSERT INTO pg_temp.order_assignments VALUES (1, gen_random_uuid(), gen_random_uuid(), '2026-01-01', NULL, 'private_offer', NULL, NULL), (2, gen_random_uuid(), gen_random_uuid(), '2026-01-01', NULL, 'private_offer', NULL, '2026-01-02')");
        await RunAsync("INSERT INTO pg_temp.order_events VALUES (1, 'order_cancelled', '2026-01-01')");
        await RunAsync("ALTER TABLE pg_temp.orders ENABLE TRIGGER guard; ALTER TABLE pg_temp.order_offers ENABLE TRIGGER guard; ALTER TABLE pg_temp.order_assignments ENABLE TRIGGER guard; ALTER TABLE pg_temp.order_events ENABLE TRIGGER guard");

        // Orders: every transition with the timestamps it writes (cancelled_at set on entering cancelled, cleared on leaving it),
        // then single-column rewrites and a cancellation that also rewrites a snapshot.
        foreach (var o in orders)
        {
            var wasCancelled = o.Status == OrderStatuses.Cancelled;
            foreach (var to in OrderStatuses.All.Where(s => s != o.Status))
            {
                var toCancelled = to == OrderStatuses.Cancelled;
                var set = $"status = '{to}', updated_at = updated_at + interval '1 second'" +
                    (toCancelled == wasCancelled ? "" : toCancelled ? ", cancelled_at = '2026-02-01'" : ", cancelled_at = NULL");
                string[] changed = toCancelled == wasCancelled ? ["status", "updated_at"] : ["status", "updated_at", "cancelled_at"];
                await CheckAsync($"UPDATE pg_temp.orders SET {set} WHERE id = {o.Id}", OrderWriteRules.OrderUpdateAllowed(changed, o.Status, to, o.Arrived, wasCancelled));
            }
            foreach (var (set, changed) in new (string, string[])[]
                     {
                         ("updated_at = updated_at + interval '1 second'", ["updated_at"]), ("customer_name = 'x'", ["customer_name"]),
                         ("delivery_fee_fils = 3000", ["delivery_fee_fils"]), ("merchant_id = gen_random_uuid()", ["merchant_id"]),
                         ("cancelled_at = '2000-01-01'", ["cancelled_at"]), ("status = status, customer_name = customer_name", []),
                         ($"pickup_arrived_at = {(o.Arrived ? "NULL" : "'2026-03-01'")}", ["pickup_arrived_at"]),
                     })
                await CheckAsync($"UPDATE pg_temp.orders SET {set} WHERE id = {o.Id}", OrderWriteRules.OrderUpdateAllowed(changed, o.Status, o.Status, o.Arrived, wasCancelled));
            if (!wasCancelled)
                await CheckAsync($"UPDATE pg_temp.orders SET status = 'cancelled', cancelled_at = '2026-02-01', customer_name = 'x' WHERE id = {o.Id}",
                    OrderWriteRules.OrderUpdateAllowed(["status", "cancelled_at", "customer_name"], o.Status, OrderStatuses.Cancelled, o.Arrived, false));
        }

        // Offers: every transition with every combination of the two timestamps, then single-column rewrites.
        foreach (var f in offers)
        {
            var wasResponded = f.Status is OfferStatuses.Accepted or OfferStatuses.Expired;
            var wasWithdrawn = f.Status == OfferStatuses.Withdrawn;
            foreach (var to in OfferStatuses.All.Where(s => s != f.Status))
                foreach (var (responded, withdrawn) in new[] { (false, false), (true, false), (false, true), (true, true) })
                {
                    var set = $"status = '{to}'" + (responded ? ", responded_at = '2026-02-01'" : "") + (withdrawn ? ", withdrawn_at = '2026-02-01'" : "");
                    var changed = new List<string> { "status" };
                    if (responded) changed.Add("responded_at");
                    if (withdrawn) changed.Add("withdrawn_at");
                    await CheckAsync($"UPDATE pg_temp.order_offers SET {set} WHERE id = {f.Id}", OrderWriteRules.OfferUpdateAllowed(changed, f.Status, to, wasResponded, wasWithdrawn));
                }
            foreach (var (set, changed) in new (string, string[])[]
                     {
                         ("captain_user_id = gen_random_uuid()", ["captain_user_id"]), ("expires_at = '2027-01-01'", ["expires_at"]),
                         ("responded_at = '2026-02-01'", ["responded_at"]), ("withdrawn_at = '2026-02-01'", ["withdrawn_at"]),
                     })
                await CheckAsync($"UPDATE pg_temp.order_offers SET {set} WHERE id = {f.Id}", OrderWriteRules.OfferUpdateAllowed(changed, f.Status, f.Status, wasResponded, wasWithdrawn));
        }

        // Assignments: ending, re-ending, reopening and retargeting, on the active (1) and the ended (2) row.
        foreach (var (id, wasEnded) in new[] { (1, false), (2, true) })
            foreach (var (set, changed) in new (string, string[])[]
                     {
                         ("ended_at = '2026-02-01'", ["ended_at"]), ("ended_at = NULL", wasEnded ? ["ended_at"] : []),
                         ("captain_user_id = gen_random_uuid()", ["captain_user_id"]), ("order_id = gen_random_uuid()", ["order_id"]),
                         ("assigned_at = '2026-02-01'", ["assigned_at"]), ("start_reason = 'manual'", ["start_reason"]),
                         ("ended_at = '2026-02-01', actor_user_id = gen_random_uuid()", ["ended_at", "actor_user_id"]),
                     })
                await CheckAsync($"UPDATE pg_temp.order_assignments SET {set} WHERE id = {id}", OrderWriteRules.AssignmentUpdateAllowed(changed, wasEnded));

        // Events: progress events need the marker, cancellation and expiry events do not; the history is append-only.
        foreach (var type in OrderEventTypes.All)
            await CheckAsync($"INSERT INTO pg_temp.order_events VALUES (2, '{type}', now())", !OrderWriteRules.AdvancingEvents.Contains(type));
        await CheckAsync("UPDATE pg_temp.order_events SET occurred_at = now() WHERE id = 1", false);
        await CheckAsync("DELETE FROM pg_temp.order_events WHERE id = 1", false);
        Assert.True(cases > 300, $"{cases} cases");

        // Marked in this cluster: the same writes are allowed (the database knows only the marker layer), and a delete really deletes.
        var cluster = (string)(await new NpgsqlCommand("SELECT system_identifier::text FROM pg_control_system()", c).ExecuteScalarAsync())!;
        await RunAsync($"COMMENT ON DATABASE \"{_factory.DatabaseName}\" IS '{RealOrderGate.MarkerText(_factory.DatabaseName, cluster)}'");
        Assert.False(await RefusedAsync("UPDATE pg_temp.orders SET status = 'accepted', customer_name = 'x' WHERE status = 'pending_dispatch'"));
        Assert.False(await RefusedAsync("UPDATE pg_temp.order_assignments SET ended_at = NULL WHERE id = 2"));
        Assert.False(await RefusedAsync("INSERT INTO pg_temp.order_events VALUES (2, 'offer_accepted', now())"));
        await RunAsync("DELETE FROM pg_temp.order_events WHERE id = 1");
        Assert.Equal(0L, (long)(await new NpgsqlCommand("SELECT count(*) FROM pg_temp.order_events", c).ExecuteScalarAsync())!);
    }

    /// <summary>The column names in <see cref="OrderWriteRules"/> are the mapped columns of the entities the EF backstop reads.</summary>
    [Fact]
    public void The_rule_columns_exist_in_the_model()
    {
        using var scope = _factory.Services.CreateScope();
        var model = scope.ServiceProvider.GetRequiredService<ShahmDbContext>().Model;
        foreach (var (entity, columns) in new (Type, IReadOnlyList<string>)[]
                 {
                     (typeof(Order), OrderWriteRules.OrderMutableColumns), (typeof(OrderOffer), OrderWriteRules.OfferMutableColumns),
                     (typeof(OrderAssignment), OrderWriteRules.AssignmentMutableColumns),
                 })
        {
            var mapped = model.FindEntityType(entity)!.GetProperties().Select(p => p.GetColumnName()).ToHashSet();
            Assert.All(columns, column => Assert.Contains(column, mapped));
        }
        Assert.Equal(OrderStatuses.MerchantCancellable, Shahm.Modules.Dispatch.Features.OrderLifecycleEndpoints.CancellableStatuses);
    }

    [Fact]
    public void The_API_answers_the_database_refusal_as_orders_not_enabled() =>
        Assert.Equal(ApiProblems.OrdersNotEnabled,
            ShahmExceptionHandler.Classify(new DbUpdateException("save failed", new PostgresException("refused", "ERROR", "ERROR", OrderWriteRules.RefusalSqlState))));
}

/// <summary>
/// D-A129: the API's code never writes the order tables in bulk or with raw SQL, so every order write passes the EF backstop
/// (and the database trigger stays a second line, not the only one). Lock reads (<c>SELECT … FOR UPDATE</c>) are allowed.
/// </summary>
public sealed class OrderWritePathTests
{
    private static readonly Regex RawWrite = new(@"(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(orders\.(orders|order_assignments|order_events)|dispatch\.order_offers)\b",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex BulkWrite = new(@"Set<(Order|OrderOffer|OrderAssignment|OrderEvent)>\(\)[^;]*Execute(Update|Delete)", RegexOptions.Compiled | RegexOptions.Singleline);

    [Fact]
    public void No_bulk_or_raw_SQL_writes_to_the_order_tables_outside_migrations()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !Directory.Exists(Path.Combine(dir.FullName, "shahm", "Modules"))) dir = dir.Parent;
        Assert.NotNull(dir);
        var files = Directory.EnumerateFiles(Path.Combine(dir!.FullName, "shahm"), "*.cs", SearchOption.AllDirectories)
            .Where(f => !f.Contains($"{Path.DirectorySeparatorChar}Migrations{Path.DirectorySeparatorChar}")
                && !f.Contains($"{Path.DirectorySeparatorChar}bin{Path.DirectorySeparatorChar}") && !f.Contains($"{Path.DirectorySeparatorChar}obj{Path.DirectorySeparatorChar}"))
            .ToList();
        Assert.NotEmpty(files);
        var offenders = files.Where(f => { var text = File.ReadAllText(f); return RawWrite.IsMatch(text) || BulkWrite.IsMatch(text); }).ToList();
        Assert.Empty(offenders);
        // The patterns themselves find what they are meant to find.
        Assert.Matches(RawWrite, "UPDATE orders.orders SET status = 'accepted'");
        Assert.Matches(BulkWrite, "db.Set<Order>().Where(o => o.Id == id).ExecuteUpdateAsync(s => s)");
        Assert.DoesNotMatch(RawWrite, "SELECT * FROM orders.orders WHERE id = {id} FOR UPDATE");
    }
}
