using System.Net;
using Npgsql;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Identity.Domain;

namespace Shahm.IntegrationTests;

/// <summary>
/// Runs the API as the restricted Staging login that <c>deploy/staging/runtime-grants.sql</c> creates
/// privileges for. The other suites connect as the schema owner, so a migration that adds a table
/// without extending that file would pass them and fail only on the hosted database.
/// </summary>
public sealed class RuntimeGrantsTests : IAsyncLifetime
{
    private readonly ShahmApiFactory _owner = new();
    private readonly string _role = "shahm_rt_" + Guid.NewGuid().ToString("N")[..12];
    private readonly string _password = Guid.NewGuid().ToString("N");
    private ShahmApiFactory _runtime = null!;

    public async ValueTask InitializeAsync()
    {
        await _owner.InitializeAsync();
        await ExecuteAsync(_owner.ConnectionString, $"CREATE ROLE \"{_role}\" LOGIN PASSWORD '{_password}'");
        await ExecuteAsync(_owner.ConnectionString, GrantsFor(_role));
        _runtime = new ShahmApiFactory { CreateDatabase = false, Overrides = { ["ConnectionStrings:Shahm"] = RuntimeConnection } };
    }

    public async ValueTask DisposeAsync()
    {
        if (_runtime is not null) await _runtime.DisposeAsync();
        await _owner.DisposeAsync();
        await ExecuteAsync(ShahmApiFactory.ServerConnection, $"DROP ROLE IF EXISTS \"{_role}\"");
    }

    private string RuntimeConnection =>
        new NpgsqlConnectionStringBuilder(_owner.ConnectionString) { Username = _role, Password = _password }.ConnectionString;

    [Fact]
    public async Task The_runtime_login_can_run_registration_ordering_and_their_reads()
    {
        var admin = await _runtime.AdminAsync();
        var token = admin.AccessToken;

        var submitted = await CaptainRegistrationTests.SubmitAsync(_runtime, CaptainRegistrationTests.Body(ApiClient.NewUsername("app")),
            CaptainRegistrationTests.NewProof(), Guid.NewGuid().ToString());
        Assert.True(submitted.Status == HttpStatusCode.Created, submitted.Raw);
        var requestId = submitted.Body.GetProperty("requestId").GetGuid();
        await OkAsync(HttpMethod.Post, $"/api/v1/admin/captain-registration-requests/{requestId}/approve", token);
        await OkAsync(HttpMethod.Get, "/api/v1/admin/captains", token);

        var rejected = await CaptainRegistrationTests.SubmitAsync(_runtime, CaptainRegistrationTests.Body(ApiClient.NewUsername("app")),
            CaptainRegistrationTests.NewProof(), Guid.NewGuid().ToString());
        await OkAsync(HttpMethod.Post, $"/api/v1/admin/captain-registration-requests/{rejected.Body.GetProperty("requestId").GetGuid()}/reject", token);

        var governorate = await _runtime.CreateGovernorateAsync(token);
        var pickup = await _runtime.CreateAreaAsync(token, governorate, "استلام الصلاحيات");
        var destination = await _runtime.CreateAreaAsync(token, governorate, "توصيل الصلاحيات");
        var (merchantId, _, username) = await _runtime.CreateMerchantAsync(token, pickup);
        await OkAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", token, new { action = "enable", areaIds = new[] { destination } });
        await OkAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{destination}", token, new { deliveryFeeFils = 2500, isActive = true });

        using var client = _runtime.Client();
        var merchant = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        var quote = await _runtime.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", merchant.AccessToken, new { destinationAreaId = destination });
        Assert.True(quote.Status == HttpStatusCode.Created, quote.Raw);
        var order = await _runtime.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", merchant.AccessToken,
            new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = destination, customerPhone = "0791112223" });
        Assert.True(order.Status == HttpStatusCode.Created, order.Raw);
        await OkAsync(HttpMethod.Get, "/api/v1/merchant/orders", merchant.AccessToken);
        await OkAsync(HttpMethod.Get, "/api/v1/admin/merchants", token);
    }

    [Fact]
    public async Task The_runtime_login_can_run_every_finance_route()
    {
        var token = (await _runtime.AdminAsync()).AccessToken;
        var username = ApiClient.NewUsername("cap");
        var created = await _runtime.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", token,
            new { username, password = ApiClient.StrongPassword, fullName = "كابتن الصلاحيات", phoneNumber = "0791234567" });
        Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
        var captainId = created.Body.GetProperty("userId").GetGuid();

        foreach (var (path, body) in new (string, object)[]
                 { ("recharges", new { amountFils = 5000 }), ("debits", new { amountFils = 1500, reason = "تصحيح" }) })
        {
            var written = await _runtime.CallAsync(HttpMethod.Post, $"/api/v1/admin/captains/{captainId}/{path}", token, body);
            Assert.True(written.Status is HttpStatusCode.OK or HttpStatusCode.Created, written.Raw);
        }

        var commission = await _runtime.CallAsync(HttpMethod.Get, "/api/v1/admin/commission", token);
        Assert.True(commission.Status == HttpStatusCode.OK, commission.Raw);
        await OkAsync(HttpMethod.Patch, "/api/v1/admin/commission", token,
            new { commissionRateBps = 2250, expectedUpdatedAt = commission.Body.GetProperty("updatedAt").GetString() });
        await OkAsync(HttpMethod.Get, "/api/v1/admin/commission/history", token);

        using var client = _runtime.Client();
        var captain = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        await OkAsync(HttpMethod.Get, "/api/v1/captain/profile", captain.AccessToken);
        var wallet = await _runtime.CallAsync(HttpMethod.Get, "/api/v1/captain/wallet", captain.AccessToken);
        Assert.True(wallet.Status == HttpStatusCode.OK, wallet.Raw);
        Assert.Equal("3500", wallet.Body.GetProperty("balanceFilsExact").GetString());
    }

    /// <summary>
    /// Review F-01. Today the runtime login cannot UPDATE orders at all. If a later slice grants it
    /// table-level UPDATE (dispatch will need to change the status), the trigger still refuses any
    /// change to the commission snapshot while other columns change normally.
    /// </summary>
    [Fact]
    public async Task The_runtime_login_stores_a_snapshot_and_cannot_change_it_even_with_a_table_update_grant()
    {
        var token = (await _runtime.AdminAsync()).AccessToken;
        var governorate = await _runtime.CreateGovernorateAsync(token);
        var pickup = await _runtime.CreateAreaAsync(token, governorate, "استلام اللقطة");
        var destination = await _runtime.CreateAreaAsync(token, governorate, "توصيل اللقطة");
        var (merchantId, _, username) = await _runtime.CreateMerchantAsync(token, pickup);
        await OkAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", token, new { action = "enable", areaIds = new[] { destination } });
        await OkAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{destination}", token, new { deliveryFeeFils = 2500, isActive = true });
        using var client = _runtime.Client();
        var merchant = await client.LoginAsync(username, ApiClient.StrongPassword, ClientTypes.MerchantWeb);
        var quote = await _runtime.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", merchant.AccessToken, new { destinationAreaId = destination });
        var created = await _runtime.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", merchant.AccessToken,
            new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = destination });
        Assert.True(created.Status == HttpStatusCode.Created, created.Raw);
        var order = created.Body.GetProperty("orderId").GetGuid();
        var change = $"UPDATE orders.orders SET commission_rate_bps_snapshot = 0 WHERE id = '{order}'";

        // Current grants: no UPDATE at all.
        Assert.Equal(PostgresErrorCodes.InsufficientPrivilege, (await Assert.ThrowsAsync<PostgresException>(() => ExecuteAsync(RuntimeConnection, change))).SqlState);

        // A future broad grant: other columns change, the snapshot does not.
        await ExecuteAsync(_owner.ConnectionString, $"GRANT UPDATE ON orders.orders TO \"{_role}\"");
        await ExecuteAsync(RuntimeConnection, $"UPDATE orders.orders SET delivery_notes = 'باب جانبي', updated_at = updated_at + interval '1 second' WHERE id = '{order}'");
        var refused = await Assert.ThrowsAsync<PostgresException>(() => ExecuteAsync(RuntimeConnection, change));
        Assert.Equal((PostgresErrorCodes.CheckViolation, "ck_orders_commission_snapshot_immutable"), (refused.SqlState, refused.ConstraintName));
        await ExecuteAsync(_owner.ConnectionString, $"REVOKE UPDATE ON orders.orders FROM \"{_role}\"");
    }

    [Theory]
    [InlineData("ALTER TABLE orders.orders DISABLE TRIGGER trg_orders_commission_snapshot_immutable")]
    [InlineData("DROP FUNCTION orders.orders_commission_snapshot_immutable() CASCADE")]
    [InlineData("SET session_replication_role = replica")]
    [InlineData("DELETE FROM orders.orders")]
    [InlineData("UPDATE orders.orders SET delivery_fee_fils = 1")]
    [InlineData("INSERT INTO orders.order_assignments DEFAULT VALUES")]
    [InlineData("DELETE FROM accounts.captain_registration_requests")]
    [InlineData("SELECT setval('orders.order_number_seq', 1)")]
    [InlineData("DELETE FROM system.audit_events")]
    [InlineData("CREATE TABLE orders.not_allowed (id int)")]
    // D-A109 wallet ledger is append-only for the runtime login. PostgreSQL checks the table privilege
    // before it reads any row, so `WHERE false` still gets 42501 if the grant is missing, and changes
    // nothing if a wrong grant ever lets the statement through (the test then fails with no exception).
    [InlineData("UPDATE finance.wallet_entries SET delta_fils = delta_fils WHERE false")]
    [InlineData("DELETE FROM finance.wallet_entries WHERE false")]
    [InlineData("UPDATE finance.wallet_recharges SET amount_fils = amount_fils WHERE false")]
    [InlineData("DELETE FROM finance.wallet_recharges WHERE false")]
    public async Task The_runtime_login_is_refused_what_no_route_needs(string sql)
    {
        var error = await Assert.ThrowsAsync<PostgresException>(() => ExecuteAsync(RuntimeConnection, sql));
        Assert.Equal(PostgresErrorCodes.InsufficientPrivilege, error.SqlState);
    }

    private async Task OkAsync(HttpMethod method, string path, string token, object? body = null)
    {
        var result = await _runtime.CallAsync(method, path, token, body);
        Assert.True(result.Status == HttpStatusCode.OK, $"{method} {path}: {(int)result.Status} {result.Raw}");
    }

    /// <summary>The operator's psql script with its variable filled in and the psql-only lines removed.</summary>
    private static string GrantsFor(string role)
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "Shahm.slnx"))) dir = dir.Parent;
        Assert.NotNull(dir);
        var lines = File.ReadAllLines(Path.Combine(dir.FullName, "deploy", "staging", "runtime-grants.sql")).Where(l => !l.StartsWith('\\'));
        return string.Join('\n', lines).Replace(":\"runtime_role\"", $"\"{role}\"").Replace(":'runtime_role'", $"'{role}'");
    }

    private static async Task ExecuteAsync(string connectionString, string sql)
    {
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync();
        await using var command = new NpgsqlCommand(sql, connection);
        await command.ExecuteNonQueryAsync();
    }
}
