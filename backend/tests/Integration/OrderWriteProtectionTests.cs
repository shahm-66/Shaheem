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

    /// <summary>Two synthetic orders created through the API while the database is still marked.</summary>
    private async Task<(Guid First, Guid Second, string SecondNumber, SignedIn Merchant)> OrdersAsync()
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
        for (var i = 0; i < 2; i++)
        {
            var quote = await _factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", merchant.AccessToken, new { destinationAreaId = destination }, key: "");
            var order = await _factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", merchant.AccessToken, new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = destination });
            Assert.True(order.Status == HttpStatusCode.Created, order.Raw);
            numbers.Add(order.Body.GetProperty("orderNumber").GetString()!);
        }
        var ids = await _factory.WithDbAsync(db => db.Set<Order>().OrderBy(o => o.CreatedAt).Select(o => o.Id).ToListAsync());
        return (ids[0], ids[1], numbers[1], merchant);
    }

    private Task UnmarkAsync() => ExecAsync(ShahmApiFactory.ServerConnection, $"COMMENT ON DATABASE \"{_factory.DatabaseName}\" IS NULL");

    [Fact]
    public async Task On_an_unmarked_database_no_write_path_can_create_or_advance_orders_and_cancelling_still_works()
    {
        var (first, second, secondNumber, merchant) = await OrdersAsync();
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

    /// <summary>The trigger and <see cref="OrderWriteRules"/> agree on every status transition and event (temporary tables).</summary>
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
        // Temporary tables named like the guarded ones (TG_TABLE_NAME is what the trigger function reads).
        await RunAsync("""
            CREATE TEMP TABLE orders (status text, pickup_arrived_at timestamptz);
            CREATE TEMP TABLE order_offers (status text);
            CREATE TEMP TABLE order_assignments (order_id uuid, captain_user_id uuid, assigned_at timestamptz, offer_id uuid, start_reason text, actor_user_id uuid, ended_at timestamptz);
            CREATE TEMP TABLE order_events (event_type text);
            """);
        foreach (var t in new[] { "orders", "order_offers", "order_assignments", "order_events" })
            await RunAsync($"CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON pg_temp.{t} FOR EACH ROW EXECUTE FUNCTION system.shahm_refuse_order_work_unless_synthetic()");
        foreach (var t in new[] { "orders", "order_offers", "order_assignments" })
            Assert.True(await RefusedAsync(t == "orders" ? "INSERT INTO pg_temp.orders VALUES ('pending_dispatch', NULL)"
                : t == "order_offers" ? "INSERT INTO pg_temp.order_offers VALUES ('open')" : "INSERT INTO pg_temp.order_assignments (order_id) VALUES (gen_random_uuid())"), t);

        // Seed rows with the trigger off (temporary tables belong to this login).
        await RunAsync("ALTER TABLE pg_temp.orders DISABLE TRIGGER guard; ALTER TABLE pg_temp.order_offers DISABLE TRIGGER guard; ALTER TABLE pg_temp.order_assignments DISABLE TRIGGER guard");
        foreach (var status in OrderStatuses.All) await RunAsync($"INSERT INTO pg_temp.orders VALUES ('{status}', NULL)");
        foreach (var status in OfferStatuses.All) await RunAsync($"INSERT INTO pg_temp.order_offers VALUES ('{status}')");
        await RunAsync("INSERT INTO pg_temp.order_assignments VALUES (gen_random_uuid(), gen_random_uuid(), now(), NULL, 'offer', NULL, NULL), (gen_random_uuid(), gen_random_uuid(), now(), NULL, 'offer', NULL, now())");
        await RunAsync("ALTER TABLE pg_temp.orders ENABLE TRIGGER guard; ALTER TABLE pg_temp.order_offers ENABLE TRIGGER guard; ALTER TABLE pg_temp.order_assignments ENABLE TRIGGER guard");

        foreach (var from in OrderStatuses.All)
            foreach (var to in OrderStatuses.All.Where(s => s != from))
                Assert.True(await RefusedAsync($"UPDATE pg_temp.orders SET status = '{to}' WHERE status = '{from}'") == !OrderWriteRules.OrderStatusChangeAllowed(from, to), $"order {from} → {to}");
        Assert.True(await RefusedAsync("UPDATE pg_temp.orders SET pickup_arrived_at = now() WHERE status = 'accepted'"));
        foreach (var from in OfferStatuses.All)
            foreach (var to in OfferStatuses.All.Where(s => s != from))
                Assert.True(await RefusedAsync($"UPDATE pg_temp.order_offers SET status = '{to}' WHERE status = '{from}'") == !OrderWriteRules.OfferStatusChangeAllowed(to), $"offer {from} → {to}");
        Assert.False(await RefusedAsync("UPDATE pg_temp.order_assignments SET ended_at = now() WHERE ended_at IS NULL"));
        Assert.True(await RefusedAsync("UPDATE pg_temp.order_assignments SET ended_at = NULL WHERE ended_at IS NOT NULL"));
        Assert.True(await RefusedAsync("UPDATE pg_temp.order_assignments SET captain_user_id = gen_random_uuid() WHERE ended_at IS NULL"));
        foreach (var type in OrderEventTypes.All)
            Assert.True(await RefusedAsync($"INSERT INTO pg_temp.order_events VALUES ('{type}')") == OrderWriteRules.AdvancingEvents.Contains(type), $"event {type}");

        // Marked in this cluster: the same advancing writes are allowed (the database knows only the marker layer).
        var cluster = (string)(await new NpgsqlCommand("SELECT system_identifier::text FROM pg_control_system()", c).ExecuteScalarAsync())!;
        await RunAsync($"COMMENT ON DATABASE \"{_factory.DatabaseName}\" IS '{RealOrderGate.MarkerText(_factory.DatabaseName, cluster)}'");
        Assert.False(await RefusedAsync("UPDATE pg_temp.orders SET status = 'accepted' WHERE status = 'pending_dispatch'"));
        Assert.False(await RefusedAsync("INSERT INTO pg_temp.order_events VALUES ('offer_accepted')"));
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
