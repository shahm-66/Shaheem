using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Identity.Contracts;
using Shahm.Modules.Identity.Domain;
using Shahm.Platform.Audit;
using Shahm.Platform.Persistence;

namespace Shahm.IntegrationTests;

/// <summary>
/// The Admin-managed global commission rate: read, guarded atomic update, audit history, access
/// control, and the Finance terms contract that a future order snapshot will store.
/// Tests of one class run one after another, so each may reset the single settings row.
/// </summary>
public sealed class CommissionTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private const string Path = "/api/v1/admin/commission";

    private Task<ApiResult> ReadAsync(SignedIn admin) => factory.CallAsync(HttpMethod.Get, Path, admin.AccessToken);

    private Task<ApiResult> ChangeAsync(SignedIn user, object? rateBps, string? expected, string? key = null) =>
        factory.CallAsync(HttpMethod.Patch, Path, user.AccessToken, new { commissionRateBps = rateBps, expectedUpdatedAt = expected }, key);

    private async Task<string> VersionAsync(SignedIn admin) => (await ReadAsync(admin)).Body.GetProperty("updatedAt").GetString()!;

    private Task<CommissionSettings> StoredAsync() => factory.WithDbAsync(db => db.Set<CommissionSettings>().AsNoTracking().SingleAsync());

    private Task<List<AuditEvent>> AuditAsync() => factory.WithDbAsync(db =>
        db.Set<AuditEvent>().AsNoTracking().Where(e => e.EventType == AuditTypes.CommissionRateChanged).OrderBy(e => e.OccurredAt).ToListAsync());

    /// <summary>Sets the stored rate directly, without an audit row (fixture only).</summary>
    private Task SetStoredAsync(int rateBps) =>
        factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE finance.commission_settings SET commission_rate_bps = {rateBps}"));

    [Fact]
    public async Task A_new_database_starts_at_twenty_percent_with_no_admin_on_record()
    {
        // A database of its own: the other tests change the shared one.
        await using var fresh = new ShahmApiFactory();
        await fresh.InitializeAsync();
        var admin = await fresh.AdminAsync();

        var read = await fresh.CallAsync(HttpMethod.Get, Path, admin.AccessToken);
        var history = await fresh.CallAsync(HttpMethod.Get, Path + "/history", admin.AccessToken);

        Assert.Equal(HttpStatusCode.OK, read.Status);
        Assert.Equal(2000, read.Body.GetProperty("commissionRateBps").GetInt32());
        Assert.Equal(0, history.Body.GetArrayLength());
        Assert.Null(await fresh.WithDbAsync(db => db.Set<CommissionSettings>().Select(s => s.UpdatedByUserId).SingleAsync()));
    }

    [Fact]
    public async Task An_Admin_changes_the_rate_with_one_complete_audit_event()
    {
        var admin = await factory.AdminAsync();
        await SetStoredAsync(2000);
        var auditsBefore = (await AuditAsync()).Count;
        factory.Clock.Advance(TimeSpan.FromSeconds(1));

        var changed = await ChangeAsync(admin, 2550, await VersionAsync(admin));

        Assert.Equal(HttpStatusCode.OK, changed.Status);
        Assert.Equal(2550, changed.Body.GetProperty("commissionRateBps").GetInt32());
        // The answer is exactly what the next read returns, so it can guard the next change.
        Assert.Equal((await ReadAsync(admin)).Body.GetProperty("updatedAt").GetDateTimeOffset(), changed.Body.GetProperty("updatedAt").GetDateTimeOffset());
        var stored = await StoredAsync();
        Assert.Equal((2550, (Guid?)admin.UserId), (stored.CommissionRateBps, stored.UpdatedByUserId));

        var audits = await AuditAsync();
        Assert.Equal(auditsBefore + 1, audits.Count);
        var audit = audits[^1];
        Assert.Equal(admin.UserId, audit.ActorUserId);
        Assert.NotNull(audit.SessionId);
        Assert.Equal(TimeSpan.Zero, audit.OccurredAt.Offset);
        Assert.Equal(factory.Clock.GetUtcNow(), audit.OccurredAt);
        var step = JsonDocument.Parse(audit.Changes!).RootElement.GetProperty("commissionRateBps");
        Assert.Equal((2000, 2550), (step.GetProperty("from").GetInt32(), step.GetProperty("to").GetInt32()));
    }

    [Fact]
    public async Task History_lists_changes_newest_first_with_the_admin_and_keeps_older_rows()
    {
        var (first, second) = (await factory.AdminAsync(), await factory.AdminAsync());
        await SetStoredAsync(2000);
        factory.Clock.Advance(TimeSpan.FromSeconds(1));
        Assert.Equal(HttpStatusCode.OK, (await ChangeAsync(first, 1000, await VersionAsync(first))).Status);
        factory.Clock.Advance(TimeSpan.FromSeconds(1));
        Assert.Equal(HttpStatusCode.OK, (await ChangeAsync(second, 1500, await VersionAsync(second))).Status);

        var history = await factory.CallAsync(HttpMethod.Get, Path + "/history?limit=2", first.AccessToken);

        Assert.Equal(HttpStatusCode.OK, history.Status);
        var rows = history.Body.EnumerateArray().Select(r => (
            From: r.GetProperty("previousRateBps").GetInt32(), To: r.GetProperty("newRateBps").GetInt32(), Admin: r.GetProperty("adminUserId").GetGuid())).ToList();
        Assert.Equal([(1000, 1500, second.UserId), (2000, 1000, first.UserId)], rows);
        Assert.Equal(second.Body.GetProperty("user").GetProperty("username").GetString(), history.Body[0].GetProperty("adminUsername").GetString());
        Assert.Equal("Test " + ShahmRoles.Admin, history.Body[0].GetProperty("adminFullName").GetString());
        Assert.EndsWith("+00:00", history.Body[0].GetProperty("changedAt").GetString());

        foreach (var limit in new[] { "0", "51", "x", "-1" })
            Assert.Equal("validation_failed", (await factory.CallAsync(HttpMethod.Get, $"{Path}/history?limit={limit}", first.AccessToken)).Code);
    }

    [Theory]
    [InlineData("null", "commission_rate_required")]
    [InlineData("-1", "commission_rate_out_of_range")]
    [InlineData("10001", "commission_rate_out_of_range")]
    [InlineData("2000", "commission_rate_unchanged")]
    [InlineData("\"2500\"", null)]
    [InlineData("\"NaN\"", null)]
    [InlineData("\"Infinity\"", null)]
    [InlineData("\"\"", null)]
    [InlineData("NaN", null)]
    [InlineData("12.5", null)]
    [InlineData("99999999999", null)]
    [InlineData("true", null)]
    public async Task Refuses_an_unsupported_rate_and_changes_nothing(string literal, string? fieldCode)
    {
        var admin = await factory.AdminAsync();
        await SetStoredAsync(2000);
        var version = await VersionAsync(admin);
        var audits = (await AuditAsync()).Count;

        using var client = factory.Client();
        using var request = ApiClient.Authorized(HttpMethod.Patch, Path, admin.AccessToken, idempotencyKey: Guid.NewGuid().ToString());
        request.Content = new StringContent($"{{\"commissionRateBps\":{literal},\"expectedUpdatedAt\":\"{version}\"}}", System.Text.Encoding.UTF8, "application/json");
        using var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var problem = await response.ProblemAsync();
        Assert.Equal(fieldCode is null ? "invalid_request" : "validation_failed", problem.GetProperty("code").GetString());
        if (fieldCode is not null) Assert.Contains(fieldCode, problem.GetRawText());
        Assert.Equal(2000, (await StoredAsync()).CommissionRateBps);
        Assert.Equal(audits, (await AuditAsync()).Count);
    }

    [Fact]
    public async Task Requires_the_version_the_change_was_based_on()
    {
        var admin = await factory.AdminAsync();
        await SetStoredAsync(2000);
        var stale = await VersionAsync(admin);
        Assert.Equal(HttpStatusCode.OK, (await ChangeAsync(admin, 2100, stale)).Status);

        var missing = await ChangeAsync(admin, 2200, null);
        var refused = await ChangeAsync(admin, 2200, stale);

        Assert.Contains("expected_updated_at_required", missing.Raw);
        Assert.Equal((HttpStatusCode.Conflict, "concurrent_update"), (refused.Status, refused.Code));
        Assert.Contains("commission_changed", refused.Raw);
        Assert.Equal(2100, (await StoredAsync()).CommissionRateBps);
    }

    [Fact]
    public async Task Concurrent_Admin_changes_from_one_version_apply_exactly_once()
    {
        var admins = new[] { await factory.AdminAsync(), await factory.AdminAsync(), await factory.AdminAsync(), await factory.AdminAsync() };
        await SetStoredAsync(2000);
        var version = await VersionAsync(admins[0]);
        var audits = (await AuditAsync()).Count;

        var results = await Task.WhenAll(admins.Select((a, i) => ChangeAsync(a, 3000 + i, version)));

        var winner = Assert.Single(results, r => r.Status == HttpStatusCode.OK);
        Assert.All(results.Where(r => r != winner), r => Assert.Equal("concurrent_update", r.Code));
        Assert.Equal(winner.Body.GetProperty("commissionRateBps").GetInt32(), (await StoredAsync()).CommissionRateBps);
        Assert.Equal(audits + 1, (await AuditAsync()).Count);
    }

    [Fact]
    public async Task The_same_key_replays_the_first_answer_and_another_rate_conflicts()
    {
        var admin = await factory.AdminAsync();
        await SetStoredAsync(2000);
        var version = await VersionAsync(admin);
        var audits = (await AuditAsync()).Count;
        var key = Guid.NewGuid().ToString();

        var first = await ChangeAsync(admin, 2300, version, key);
        var replay = await ChangeAsync(admin, 2300, version, key);
        var other = await ChangeAsync(admin, 2400, version, key);
        var noKey = await ChangeAsync(admin, 2400, version, "");

        Assert.Equal(HttpStatusCode.OK, first.Status);
        Assert.Equal(HttpStatusCode.OK, replay.Status);
        // The replay is the same JSON; jsonb may order its members differently.
        Assert.True(JsonElement.DeepEquals(first.Body, replay.Body), replay.Raw);
        Assert.Equal("true", replay.Headers.GetValues("Idempotent-Replayed").Single());
        Assert.Equal("idempotency_conflict", other.Code);
        Assert.Equal("invalid_idempotency_key", noKey.Code);
        Assert.Equal(audits + 1, (await AuditAsync()).Count);
    }

    [Fact]
    public async Task Captain_Merchant_and_anonymous_callers_are_refused()
    {
        var admin = await factory.AdminAsync();
        await SetStoredAsync(2000);
        var version = await VersionAsync(admin);
        foreach (var (role, client) in new[] { (ShahmRoles.Captain, ClientTypes.CaptainMobile), (ShahmRoles.Merchant, ClientTypes.MerchantWeb) })
        {
            var username = ApiClient.NewUsername("com");
            await factory.SeedAccountAsync(role, username);
            using var http = factory.Client();
            var user = await http.LoginAsync(username, ApiClient.StrongPassword, client);
            Assert.Equal(HttpStatusCode.Forbidden, (await ReadAsync(user)).Status);
            Assert.Equal(HttpStatusCode.Forbidden, (await ChangeAsync(user, 100, version)).Status);
            Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Get, Path + "/history", user.AccessToken)).Status);
        }

        using var anonymous = factory.Client();
        using var read = await anonymous.GetAsync(Path);
        using var history = await anonymous.GetAsync(Path + "/history");
        using var write = await anonymous.PatchAsync(Path, new StringContent("{\"commissionRateBps\":100}", System.Text.Encoding.UTF8, "application/json"));

        Assert.All(new[] { read, history, write }, r => Assert.Equal(HttpStatusCode.Unauthorized, r.StatusCode));
        Assert.Equal(2000, (await StoredAsync()).CommissionRateBps);
    }

    [Fact]
    public async Task An_admin_identity_in_the_body_is_ignored()
    {
        var (admin, other) = (await factory.AdminAsync(), await factory.AdminAsync());
        await SetStoredAsync(2000);
        factory.Clock.Advance(TimeSpan.FromSeconds(1));

        var changed = await factory.CallAsync(HttpMethod.Patch, Path, admin.AccessToken,
            new { commissionRateBps = 2600, expectedUpdatedAt = await VersionAsync(admin), updatedByUserId = other.UserId, adminUserId = other.UserId });

        Assert.Equal(HttpStatusCode.OK, changed.Status);
        Assert.Equal(admin.UserId, (await StoredAsync()).UpdatedByUserId);
        Assert.Equal(admin.UserId, (await AuditAsync())[^1].ActorUserId);
    }

    [Fact]
    public async Task A_failed_audit_write_leaves_the_rate_unchanged_and_the_same_key_then_succeeds()
    {
        var admin = await factory.AdminAsync();
        await SetStoredAsync(2000);
        var version = await VersionAsync(admin);
        var audits = (await AuditAsync()).Count;
        var key = Guid.NewGuid().ToString();
        // Test-database-only trigger that fails the audit insert of a rate change.
        await factory.WithDbAsync(db => db.Database.ExecuteSqlRawAsync($"""
            CREATE FUNCTION system.it_fail_commission_audit() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN IF NEW.event_type = '{AuditTypes.CommissionRateChanged}' THEN RAISE EXCEPTION 'injected audit failure'; END IF; RETURN NEW; END $$;
            CREATE TRIGGER it_fail_commission_audit BEFORE INSERT ON system.audit_events FOR EACH ROW EXECUTE FUNCTION system.it_fail_commission_audit();
            """));
        try
        {
            var failed = await ChangeAsync(admin, 2700, version, key);
            Assert.Equal(HttpStatusCode.InternalServerError, failed.Status);
            Assert.DoesNotContain("injected", failed.Raw);
            Assert.Equal(2000, (await StoredAsync()).CommissionRateBps);
            Assert.Equal(audits, (await AuditAsync()).Count);
        }
        finally
        {
            await factory.WithDbAsync(db => db.Database.ExecuteSqlRawAsync(
                "DROP TRIGGER it_fail_commission_audit ON system.audit_events; DROP FUNCTION system.it_fail_commission_audit();"));
        }

        Assert.Equal(HttpStatusCode.OK, (await ChangeAsync(admin, 2700, version, key)).Status);
        Assert.Equal(audits + 1, (await AuditAsync()).Count);
    }

    [Fact]
    public async Task Terms_taken_before_a_change_keep_the_old_rate_and_later_terms_use_the_new_one()
    {
        var admin = await factory.AdminAsync();
        await SetStoredAsync(2000);

        var orderA = await TermsAsync(2500);
        var changed = await ChangeAsync(admin, 2500, await VersionAsync(admin));
        var orderB = await TermsAsync(2500);

        Assert.Equal((2500L, 2000, 500L), (orderA.DeliveryFeeFils, orderA.CommissionRateBps, orderA.CommissionAmountFils));
        Assert.Equal((2500L, 2500, 625L), (orderB.DeliveryFeeFils, orderB.CommissionRateBps, orderB.CommissionAmountFils));
        Assert.Equal(changed.Body.GetProperty("updatedAt").GetDateTimeOffset(), orderB.RateEffectiveFrom);
    }

    [Fact]
    public async Task A_rate_change_waits_for_an_open_snapshot_transaction_and_never_applies_to_it()
    {
        var admin = await factory.AdminAsync();
        await SetStoredAsync(2000);
        var version = await VersionAsync(admin);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var provider = scope.ServiceProvider.GetRequiredService<ICommissionTermsProvider>();
        await using var snapshot = await db.Database.BeginTransactionAsync();
        var before = await provider.GetForSnapshotAsync(1000, CancellationToken.None);

        var change = ChangeAsync(admin, 4000, version);
        await WaitUntilAnUpdateIsBlockedAsync();
        Assert.False(change.IsCompleted);
        var again = await provider.GetForSnapshotAsync(1000, CancellationToken.None);
        await snapshot.CommitAsync();

        Assert.Equal(HttpStatusCode.OK, (await change).Status);
        Assert.Equal((2000, 200L), (before.CommissionRateBps, before.CommissionAmountFils));
        Assert.Equal(before, again);
        Assert.Equal((4000, 400L), await TermsAsync(1000) is var after ? (after.CommissionRateBps, after.CommissionAmountFils) : default);
    }

    [Fact]
    public async Task Terms_read_during_concurrent_changes_always_match_one_audited_rate()
    {
        var admin = await factory.AdminAsync();
        await SetStoredAsync(2000);
        var rates = new[] { 1000, 1500, 2500, 3500, 4500 };

        var writer = Task.Run(async () =>
        {
            foreach (var rate in rates) Assert.Equal(HttpStatusCode.OK, (await ChangeAsync(admin, rate, await VersionAsync(admin))).Status);
        });
        var readers = Enumerable.Range(0, 4).Select(_ => Task.Run(async () =>
        {
            var seen = new List<CommissionTerms>();
            do seen.Add(await TermsAsync(3000)); while (!writer.IsCompleted);
            return seen;
        })).ToList();
        await writer;

        foreach (var versions in (await Task.WhenAll(readers)).SelectMany(t => t).GroupBy(t => t.RateEffectiveFrom))
        {
            var terms = Assert.Single(versions.Distinct());
            Assert.Contains(terms.CommissionRateBps, rates.Append(2000));
            Assert.Equal(CommissionRules.AmountFils(3000, terms.CommissionRateBps), terms.CommissionAmountFils);
        }
    }

    [Fact]
    public async Task Terms_need_the_callers_transaction()
    {
        using var scope = factory.Services.CreateScope();
        var provider = scope.ServiceProvider.GetRequiredService<ICommissionTermsProvider>();
        await Assert.ThrowsAsync<InvalidOperationException>(() => provider.GetForSnapshotAsync(1000, CancellationToken.None));
    }

    [Fact]
    public async Task A_rate_change_moves_no_wallet_money_and_the_schema_has_no_hold()
    {
        var admin = await factory.AdminAsync();
        var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username = ApiClient.NewUsername("com"), password = ApiClient.StrongPassword, fullName = "كابتن", phoneNumber = "0791234567" });
        var captain = created.Body.GetProperty("userId").GetGuid();
        Assert.Equal(HttpStatusCode.Created, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captains/{captain}/recharges", admin.AccessToken, new { amountFils = 4000 })).Status);
        await SetStoredAsync(2000);
        var before = await WalletsAsync();

        await ChangeAsync(admin, 5000, await VersionAsync(admin));
        await TermsAsync(2500);

        Assert.Equal(before, await WalletsAsync());
        Assert.Empty(await factory.WithDbAsync(db => db.Database.SqlQuery<string>($"""
            SELECT table_name || '.' || column_name AS "Value" FROM information_schema.columns
            WHERE table_schema IN ('finance', 'orders') AND (table_name ~ '(hold|reserv)' OR column_name ~ '(hold|held|reserv)')
            """).ToListAsync()));
    }

    private Task<(long Balance, int Entries)> WalletsAsync() => factory.WithDbAsync(async db =>
        (await db.Set<Wallet>().SumAsync(w => w.BalanceFils), await db.Set<WalletEntry>().CountAsync()));

    /// <summary>One snapshot caller: reads the terms in its own transaction and commits.</summary>
    private async Task<CommissionTerms> TermsAsync(long deliveryFeeFils)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        await using var tx = await db.Database.BeginTransactionAsync();
        var terms = await scope.ServiceProvider.GetRequiredService<ICommissionTermsProvider>().GetForSnapshotAsync(deliveryFeeFils, CancellationToken.None);
        await tx.CommitAsync();
        return terms;
    }

    private async Task WaitUntilAnUpdateIsBlockedAsync()
    {
        for (var i = 0; i < 100; i++)
        {
            var blocked = await factory.WithDbAsync(db => db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM pg_stat_activity
                WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%commission_settings%FOR UPDATE%'
                """).SingleAsync());
            if (blocked > 0) return;
            await Task.Delay(100);
        }
        Assert.Fail("The rate change never waited for the snapshot transaction.");
    }
}
