using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Finance.Contracts;
using Shahm.Modules.Finance.Domain;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Tracking.Domain;
using Shahm.Platform.Audit;
using Shahm.Platform.Persistence;

namespace Shahm.IntegrationTests;

/// <summary>
/// D-A109 Captain wallet: Admin recharges without the old 5.000 JOD ceiling, Admin debits that may go
/// negative, one ledger entry and one audit event per write, the single <c>balance_fils &gt; -1000</c>
/// work rule, exact boundaries, idempotency, concurrency and rollback.
/// </summary>
public sealed class WalletTests(ShahmApiFactory factory) : IClassFixture<ShahmApiFactory>
{
    private async Task<(SignedIn Admin, Guid CaptainId)> CaptainAsync(SignedIn? admin = null)
    {
        admin ??= await factory.AdminAsync();
        var created = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username = ApiClient.NewUsername("wal"), password = ApiClient.StrongPassword, fullName = "كابتن المحفظة", phoneNumber = "0791234567" });
        Assert.Equal(HttpStatusCode.Created, created.Status);
        return (admin, created.Body.GetProperty("userId").GetGuid());
    }

    private Task<ApiResult> RechargeAsync(SignedIn admin, Guid captain, object amountFils, string? method = "cliq", string? reference = null, string? key = null) =>
        factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captains/{captain}/recharges", admin.AccessToken,
            new { amountFils, transferMethod = method, externalReference = reference }, key);

    private Task<ApiResult> DebitAsync(SignedIn admin, Guid captain, object amountFils, string? reason = "تسوية يدوية", string? key = null) =>
        factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captains/{captain}/debits", admin.AccessToken, new { amountFils, reason }, key);

    /// <summary>Sends a raw JSON body exactly as written (no serializer between the test and the API).</summary>
    private async Task<ApiResult> RawAsync(SignedIn admin, string path, string json, string key)
    {
        using var client = factory.Client();
        using var request = ApiClient.Authorized(HttpMethod.Post, path, admin.AccessToken, idempotencyKey: key);
        request.Content = new StringContent(json, System.Text.Encoding.UTF8, "application/json");
        using var response = await client.SendAsync(request);
        var raw = await response.Content.ReadAsStringAsync();
        return new ApiResult(response.StatusCode, raw.Length == 0 ? default : JsonDocument.Parse(raw).RootElement.Clone(), response.Headers, raw);
    }

    /// <summary>Balance, ledger size, wallet audit count and idempotency records for one key.</summary>
    private async Task<(long Balance, int Entries, int Audits, int KeyRecords)> StateAsync(Guid captain, string key) =>
        (await BalanceAsync(captain), (await EntriesAsync(captain)).Count, (await WalletAuditAsync(captain)).Count,
         await factory.WithDbAsync(db => db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM system.idempotency_records WHERE operation_key = {key}").SingleAsync()));

    private Task SetStoredBalanceAsync(Guid captain, long balance) =>
        factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"UPDATE finance.wallets SET balance_fils = {balance} WHERE captain_user_id = {captain}"));

    private Task<long> BalanceAsync(Guid captain) =>
        factory.WithDbAsync(db => db.Set<Wallet>().Where(w => w.CaptainUserId == captain).Select(w => w.BalanceFils).SingleAsync());

    private Task<List<WalletEntry>> EntriesAsync(Guid captain) =>
        factory.WithDbAsync(db => (from e in db.Set<WalletEntry>() join w in db.Set<Wallet>() on e.WalletId equals w.Id
                                   where w.CaptainUserId == captain orderby e.CreatedAt, e.Id select e).AsNoTracking().ToListAsync());

    private Task<List<AuditEvent>> WalletAuditAsync(Guid captain) =>
        factory.WithDbAsync(db => db.Set<AuditEvent>().AsNoTracking().Where(a => a.SubjectUserId == captain && a.EventType.StartsWith("wallet.")).ToListAsync());

    /// <summary>Puts a wallet at an exact balance with one audited debit or recharge from 0.</summary>
    private async Task SetBalanceAsync(SignedIn admin, Guid captain, long target)
    {
        var current = await BalanceAsync(captain);
        if (target > current) Assert.Equal(HttpStatusCode.Created, (await RechargeAsync(admin, captain, target - current)).Status);
        else if (target < current) Assert.Equal(HttpStatusCode.Created, (await DebitAsync(admin, captain, current - target)).Status);
        Assert.Equal(target, await BalanceAsync(captain));
    }

    private async Task<JsonElement> ListedAsync(SignedIn admin, Guid captain)
    {
        var list = await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/captains", admin.AccessToken);
        return list.Body.EnumerateArray().Single(c => c.GetProperty("userId").GetGuid() == captain);
    }

    private async Task<WalletWorkEligibility?> EligibilityAsync(Guid captain, bool lockWallet)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var check = scope.ServiceProvider.GetRequiredService<ICaptainWorkEligibility>();
        await using var tx = await db.Database.BeginTransactionAsync();
        var result = await check.CheckWalletAsync(captain, lockWallet, CancellationToken.None);
        await tx.RollbackAsync();
        return result;
    }

    [Fact]
    public async Task A_6_000_recharge_on_a_4_000_balance_records_10_000_with_one_credit_and_one_audit()
    {
        var (admin, captain) = await CaptainAsync();
        await SetBalanceAsync(admin, captain, 4000);
        var before = (await EntriesAsync(captain)).Count;

        var result = await RechargeAsync(admin, captain, 6000, "bank_transfer", "TRX-77");
        Assert.Equal(HttpStatusCode.Created, result.Status);
        var r = result.Body;
        Assert.Equal("recharge_credit", r.GetProperty("kind").GetString());
        Assert.Equal(6000, r.GetProperty("amountFils").GetInt64());
        Assert.Equal(6000, r.GetProperty("deltaFils").GetInt64());
        Assert.Equal(4000, r.GetProperty("balanceBeforeFils").GetInt64());
        Assert.Equal(10000, r.GetProperty("balanceAfterFils").GetInt64());
        Assert.Equal(("4000", "10000"), (r.GetProperty("balanceBeforeFilsExact").GetString(), r.GetProperty("balanceAfterFilsExact").GetString()));
        Assert.True(r.GetProperty("walletAllowsNewWork").GetBoolean());
        Assert.Equal(10000, await BalanceAsync(captain));
        Assert.Equal(10000, (await ListedAsync(admin, captain)).GetProperty("walletBalanceFils").GetInt64());

        var entries = await EntriesAsync(captain);
        Assert.Equal(before + 1, entries.Count);
        var entry = entries.Single(e => e.Id == r.GetProperty("entryId").GetGuid());
        Assert.Equal((WalletEntryKinds.RechargeCredit, 6000L, admin.UserId), (entry.EntryType, entry.DeltaFils, entry.ActorUserId!.Value));
        var recharge = await factory.WithDbAsync(db => db.Set<WalletRecharge>().SingleAsync(x => x.Id == entry.RechargeId));
        Assert.Equal((6000L, "bank_transfer", "TRX-77", admin.UserId), (recharge.AmountFils, recharge.TransferMethod, recharge.ExternalReference, recharge.ConfirmedByUserId));

        var audit = (await WalletAuditAsync(captain)).Single(a => a.Changes!.Contains(entry.Id.ToString()));
        Assert.Equal(AuditTypes.WalletRecharged, audit.EventType);
        Assert.Equal(admin.UserId, audit.ActorUserId);
        using var changes = JsonDocument.Parse(audit.Changes!);
        Assert.Equal(4000, changes.RootElement.GetProperty("BalanceBeforeFils").GetInt64());
        Assert.Equal(10000, changes.RootElement.GetProperty("BalanceAfterFils").GetInt64());
    }

    [Fact]
    public async Task A_single_recharge_above_5_000_from_zero_is_accepted()
    {
        var (admin, captain) = await CaptainAsync();
        var result = await RechargeAsync(admin, captain, 25_000);
        Assert.Equal(HttpStatusCode.Created, result.Status);
        Assert.Equal(25_000, await BalanceAsync(captain));
    }

    [Fact]
    public async Task A_debit_larger_than_the_balance_goes_negative_as_one_manual_adjustment_outside_commission()
    {
        var (admin, captain) = await CaptainAsync();
        await SetBalanceAsync(admin, captain, 1000);

        var result = await DebitAsync(admin, captain, 3000, "خصم مخالفة");
        Assert.Equal(HttpStatusCode.Created, result.Status);
        Assert.Equal("manual_adjustment", result.Body.GetProperty("kind").GetString());
        Assert.Equal(3000, result.Body.GetProperty("amountFils").GetInt64());
        Assert.Equal(-3000, result.Body.GetProperty("deltaFils").GetInt64());
        Assert.Equal(1000, result.Body.GetProperty("balanceBeforeFils").GetInt64());
        Assert.Equal(-2000, result.Body.GetProperty("balanceAfterFils").GetInt64());
        Assert.False(result.Body.GetProperty("walletAllowsNewWork").GetBoolean());
        Assert.Equal(1001, result.Body.GetProperty("amountNeededForWorkFils").GetInt64());
        Assert.Equal(JsonValueKind.Null, result.Body.GetProperty("rechargeId").ValueKind);
        Assert.Equal(-2000, await BalanceAsync(captain));

        var entry = (await EntriesAsync(captain)).Single(e => e.Id == result.Body.GetProperty("entryId").GetGuid());
        Assert.Equal((WalletEntryKinds.ManualAdjustment, -3000L, "خصم مخالفة"), (entry.EntryType, entry.DeltaFils, entry.Reason));
        Assert.Null(entry.OrderId);
        Assert.Null(entry.RechargeId);
        Assert.Equal(0, await factory.WithDbAsync(db => db.Set<WalletEntry>().CountAsync(e => e.WalletId == entry.WalletId && e.EntryType == WalletEntryKinds.CommissionDebit)));
        var audit = (await WalletAuditAsync(captain)).Single(a => a.EventType == AuditTypes.WalletDebited);
        Assert.Equal("خصم مخالفة", audit.Reason);
    }

    [Fact]
    public async Task Debits_from_zero_and_from_an_already_negative_balance_are_allowed()
    {
        var (admin, captain) = await CaptainAsync();
        var fromZero = await DebitAsync(admin, captain, 500);
        Assert.Equal((0L, -500L), (fromZero.Body.GetProperty("balanceBeforeFils").GetInt64(), fromZero.Body.GetProperty("balanceAfterFils").GetInt64()));
        var fromNegative = await DebitAsync(admin, captain, 2500);
        Assert.Equal((-500L, -3000L), (fromNegative.Body.GetProperty("balanceBeforeFils").GetInt64(), fromNegative.Body.GetProperty("balanceAfterFils").GetInt64()));
        Assert.Equal(-3000, await BalanceAsync(captain));
        Assert.Equal(2, (await EntriesAsync(captain)).Count);
    }

    [Theory]
    [InlineData(-1001, false, 2)]
    [InlineData(-1000, false, 1)]
    [InlineData(-999, true, 0)]
    [InlineData(0, true, 0)]
    [InlineData(4000, true, 0)]
    public async Task The_one_work_rule_is_balance_strictly_above_minus_1000(long balance, bool allowed, long needed)
    {
        var (admin, captain) = await CaptainAsync();
        await SetBalanceAsync(admin, captain, balance);

        foreach (var locked in new[] { false, true })
            Assert.Equal(new WalletWorkEligibility(allowed, balance, needed), await EligibilityAsync(captain, locked));
        var listed = await ListedAsync(admin, captain);
        Assert.Equal(balance, listed.GetProperty("walletBalanceFils").GetInt64());
        Assert.Equal(allowed, listed.GetProperty("walletAllowsNewWork").GetBoolean());
        var detail = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/captains/{captain}", admin.AccessToken);
        Assert.Equal(allowed, detail.Body.GetProperty("walletAllowsNewWork").GetBoolean());
        Assert.Null(await EligibilityAsync(Guid.NewGuid(), lockWallet: false));
    }

    [Fact]
    public async Task Recovery_follows_the_actual_balance_without_side_effects_on_availability_or_status()
    {
        var (admin, captain) = await CaptainAsync();
        var availabilityBefore = await factory.WithDbAsync(db => db.Set<CaptainAvailability>().AsNoTracking().SingleAsync(a => a.CaptainUserId == captain));
        var activeBefore = await factory.WithDbAsync(db => db.Users.Where(u => u.Id == captain).Select(u => u.IsActive).SingleAsync());

        await SetBalanceAsync(admin, captain, -2000);
        Assert.False((await EligibilityAsync(captain, true))!.Allowed);
        Assert.True((await RechargeAsync(admin, captain, 3000)).Body.GetProperty("walletAllowsNewWork").GetBoolean()); // +1000
        Assert.False((await DebitAsync(admin, captain, 2000)).Body.GetProperty("walletAllowsNewWork").GetBoolean()); // -1000: blocked
        var plusOne = await RechargeAsync(admin, captain, 1); // -999: allowed
        Assert.Equal(-999, plusOne.Body.GetProperty("balanceAfterFils").GetInt64());
        Assert.True(plusOne.Body.GetProperty("walletAllowsNewWork").GetBoolean());
        Assert.True((await EligibilityAsync(captain, true))!.Allowed);

        var availabilityAfter = await factory.WithDbAsync(db => db.Set<CaptainAvailability>().AsNoTracking().SingleAsync(a => a.CaptainUserId == captain));
        Assert.Equal((availabilityBefore.IsAvailable, availabilityBefore.ChangedAt), (availabilityAfter.IsAvailable, availabilityAfter.ChangedAt));
        Assert.Equal(activeBefore, await factory.WithDbAsync(db => db.Users.Where(u => u.Id == captain).Select(u => u.IsActive).SingleAsync()));
    }

    [Fact]
    public async Task Recharge_without_a_transfer_method_is_recorded_with_none_D_A110()
    {
        var (admin, captain) = await CaptainAsync();
        var key = Guid.NewGuid().ToString();

        // D-A110: collecting the money is outside the system; an absent or blank method is not recorded.
        var noMethod = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captains/{captain}/recharges", admin.AccessToken, new { amountFils = 7500 }, key);
        Assert.Equal(HttpStatusCode.Created, noMethod.Status);
        Assert.Equal(7500, noMethod.Body.GetProperty("balanceAfterFils").GetInt64());
        var rechargeId = noMethod.Body.GetProperty("rechargeId").GetGuid();
        var stored = await factory.WithDbAsync(db => db.Set<WalletRecharge>().SingleAsync(x => x.Id == rechargeId));
        Assert.Null(stored.TransferMethod);

        // The same key and body replay the first receipt; nothing is credited twice.
        var replay = await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captains/{captain}/recharges", admin.AccessToken, new { amountFils = 7500 }, key);
        Assert.Equal(HttpStatusCode.Created, replay.Status);
        Assert.Equal(noMethod.Body.GetProperty("entryId").GetGuid(), replay.Body.GetProperty("entryId").GetGuid());
        Assert.Equal(7500, await BalanceAsync(captain));

        var blank = await RechargeAsync(admin, captain, 500, method: "   ");
        Assert.Equal(HttpStatusCode.Created, blank.Status);
        Assert.Null((await factory.WithDbAsync(db => db.Set<WalletRecharge>().SingleAsync(x => x.Id == blank.Body.GetProperty("rechargeId").GetGuid()))).TransferMethod);

        // A method that is sent is still checked and stored.
        var withMethod = await RechargeAsync(admin, captain, 500, method: "e_wallet");
        Assert.Equal(HttpStatusCode.Created, withMethod.Status);
        Assert.Equal("e_wallet", (await factory.WithDbAsync(db => db.Set<WalletRecharge>().SingleAsync(x => x.Id == withMethod.Body.GetProperty("rechargeId").GetGuid()))).TransferMethod);
        Assert.Equal(8500, await BalanceAsync(captain));
    }

    [Fact]
    public async Task Invalid_amounts_methods_references_and_reasons_are_field_errors_that_write_nothing()
    {
        var (admin, captain) = await CaptainAsync();
        async Task Expect(Task<ApiResult> call, string field, string code)
        {
            var result = await call;
            Assert.Equal(HttpStatusCode.BadRequest, result.Status);
            Assert.Equal("validation_failed", result.Code);
            Assert.Equal(code, result.Body.GetProperty("errors").GetProperty(field)[0].GetString());
        }

        await Expect(factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captains/{captain}/recharges", admin.AccessToken, new { transferMethod = "cliq" }), "amountFils", "amount_required");
        await Expect(RechargeAsync(admin, captain, 1000.5m), "amountFils", "amount_not_integer");
        await Expect(RechargeAsync(admin, captain, 0), "amountFils", "amount_must_be_positive");
        await Expect(RechargeAsync(admin, captain, -1), "amountFils", "amount_must_be_positive");
        await Expect(RechargeAsync(admin, captain, 9_007_199_254_740_992m), "amountFils", "amount_out_of_range");
        await Expect(RechargeAsync(admin, captain, 1000, method: "cash"), "transferMethod", "transfer_method_invalid");
        await Expect(RechargeAsync(admin, captain, 1000, reference: new string('x', 101)), "externalReference", "external_reference_too_long");
        await Expect(DebitAsync(admin, captain, 0.001m), "amountFils", "amount_not_integer");
        await Expect(DebitAsync(admin, captain, 1000, reason: "   "), "reason", "reason_required");
        await Expect(DebitAsync(admin, captain, 1000, reason: new string('x', 501)), "reason", "reason_too_long");
        await Expect(DebitAsync(admin, Guid.NewGuid(), 1000, reason: null), "reason", "reason_required");
        await Expect(RechargeAsync(admin, captain, true), "amountFils", "amount_must_be_number");
        await Expect(RechargeAsync(admin, captain, new[] { 1000 }), "amountFils", "amount_must_be_number");
        await Expect(RechargeAsync(admin, captain, "1000"), "amountFils", "amount_must_be_number");
        var badId = await factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains/nope/debits", admin.AccessToken, new { amountFils = 1, reason = "x" });
        Assert.Equal("captain_id_invalid", badId.Body.GetProperty("errors").GetProperty("captainId")[0].GetString());
        Assert.Equal("not_found", (await DebitAsync(admin, Guid.NewGuid(), 1000)).Code);

        Assert.Equal(0, await BalanceAsync(captain));
        Assert.Empty(await EntriesAsync(captain));
        Assert.Empty(await WalletAuditAsync(captain));
    }


    public static TheoryData<string, string> RejectedAmountLiterals => new()
    {
        { "1000.00000000000000000000000001", "amount_not_integer" },
        { "1000.0", "amount_not_integer" },
        { "1000.5", "amount_not_integer" },
        { "1e3", "amount_not_integer" },
        { "1E+3", "amount_not_integer" },
        { "\"1000\"", "amount_must_be_number" },
        { "\"1000.00000000000000000000000001\"", "amount_must_be_number" },
        { "true", "amount_must_be_number" },
        { "[1000]", "amount_must_be_number" },
        { "{\"value\":1000}", "amount_must_be_number" },
        { "0", "amount_must_be_positive" },
        { "-0", "amount_must_be_positive" },
        { "-1", "amount_must_be_positive" },
        { "9007199254740992", "amount_out_of_range" },
        { "99999999999999999999999999999999999999", "amount_out_of_range" },
        { "null", "amount_required" },
    };

    [Theory]
    [MemberData(nameof(RejectedAmountLiterals))]
    public async Task Raw_amount_literals_that_are_not_exact_positive_integers_are_refused_on_both_endpoints_without_any_write(string literal, string code)
    {
        var (admin, captain) = await CaptainAsync();
        await SetBalanceAsync(admin, captain, 2500);
        foreach (var (operation, rest) in new[] { ("recharges", "\"transferMethod\":\"cliq\""), ("debits", "\"reason\":\"تسوية\"") })
        {
            var key = Guid.NewGuid().ToString();
            var before = await StateAsync(captain, key);
            var result = await RawAsync(admin, $"/api/v1/admin/captains/{captain}/{operation}", $"{{\"amountFils\":{literal},{rest}}}", key);
            Assert.Equal(HttpStatusCode.BadRequest, result.Status);
            Assert.Equal("validation_failed", result.Code);
            Assert.Equal(code, result.Body.GetProperty("errors").GetProperty("amountFils")[0].GetString());
            var after = await StateAsync(captain, key);
            Assert.Equal(before, after);
            Assert.Equal((2500L, 0), (after.Balance, after.KeyRecords));
        }
    }

    [Fact]
    public async Task Plain_integer_literals_at_the_bounds_are_accepted_exactly_on_both_endpoints()
    {
        var (admin, captain) = await CaptainAsync();
        var one = await RawAsync(admin, $"/api/v1/admin/captains/{captain}/recharges", "{\"amountFils\":1,\"transferMethod\":\"cliq\"}", Guid.NewGuid().ToString());
        Assert.Equal((HttpStatusCode.Created, 1L), (one.Status, one.Body.GetProperty("amountFils").GetInt64()));
        var max = await RawAsync(admin, $"/api/v1/admin/captains/{captain}/debits", "{\"amountFils\":9007199254740991,\"reason\":\"تسوية\"}", Guid.NewGuid().ToString());
        Assert.Equal(HttpStatusCode.Created, max.Status);
        Assert.Equal(9_007_199_254_740_991L, max.Body.GetProperty("amountFils").GetInt64());
        Assert.Equal("-9007199254740990", max.Body.GetProperty("balanceAfterFilsExact").GetString());
        Assert.Equal(-9_007_199_254_740_990L, await BalanceAsync(captain));
        Assert.Equal(2, (await EntriesAsync(captain)).Count);
    }

    [Fact]
    public async Task Preserved_legacy_balances_outside_the_safe_range_stay_exact_in_reads_and_receipts_beside_ordinary_rows()
    {
        var admin = await factory.AdminAsync();
        var (_, bigPositive) = await CaptainAsync(admin);
        var (_, bigNegative) = await CaptainAsync(admin);
        var (_, ordinary) = await CaptainAsync(admin);
        var (_, extremes) = await CaptainAsync(admin);
        // Values written directly, as a pre-D-A109 database could hold them; R5 keeps them as stored.
        await SetStoredBalanceAsync(bigPositive, 9_007_199_254_741_000);
        await SetStoredBalanceAsync(bigNegative, long.MinValue);
        await SetStoredBalanceAsync(extremes, long.MaxValue);
        await SetBalanceAsync(admin, ordinary, -1500);

        var list = await factory.CallAsync(HttpMethod.Get, "/api/v1/admin/captains", admin.AccessToken);
        JsonElement Row(Guid id) => list.Body.EnumerateArray().Single(c => c.GetProperty("userId").GetGuid() == id);
        Assert.Equal(("9007199254741000", true), (Row(bigPositive).GetProperty("walletBalanceFilsExact").GetString(), Row(bigPositive).GetProperty("walletAllowsNewWork").GetBoolean()));
        Assert.Equal(("-9223372036854775808", false), (Row(bigNegative).GetProperty("walletBalanceFilsExact").GetString(), Row(bigNegative).GetProperty("walletAllowsNewWork").GetBoolean()));
        Assert.Equal("9223372036854775807", Row(extremes).GetProperty("walletBalanceFilsExact").GetString());
        Assert.Equal(("-1500", -1500L), (Row(ordinary).GetProperty("walletBalanceFilsExact").GetString(), Row(ordinary).GetProperty("walletBalanceFils").GetInt64()));
        // The numeric field is unchanged and still exact in the JSON text.
        Assert.Contains("\"walletBalanceFils\":-9223372036854775808", list.Raw);
        var detail = await factory.CallAsync(HttpMethod.Get, $"/api/v1/admin/captains/{bigNegative}", admin.AccessToken);
        Assert.Equal("-9223372036854775808", detail.Body.GetProperty("walletBalanceFilsExact").GetString());

        // A debit that brings a preserved balance back into the supported range succeeds, with the exact before-balance.
        var back = await DebitAsync(admin, bigPositive, 1009);
        Assert.Equal(HttpStatusCode.Created, back.Status);
        Assert.Equal("9007199254741000", back.Body.GetProperty("balanceBeforeFilsExact").GetString());
        Assert.Equal(("9007199254739991", 9_007_199_254_739_991L), (back.Body.GetProperty("balanceAfterFilsExact").GetString(), back.Body.GetProperty("balanceAfterFils").GetInt64()));
        Assert.Equal(9_007_199_254_739_991L, await BalanceAsync(bigPositive));

        // Writes whose result stays outside the range are refused; the legacy value is never clamped or rewritten.
        foreach (var (id, stored) in new[] { (bigNegative, long.MinValue), (extremes, long.MaxValue) })
        {
            Assert.Equal("balance_out_of_range", (await RechargeAsync(admin, id, 1)).Body.GetProperty("errors").GetProperty("amountFils")[0].GetString());
            Assert.Equal("balance_out_of_range", (await DebitAsync(admin, id, 1)).Body.GetProperty("errors").GetProperty("amountFils")[0].GetString());
            Assert.Equal(stored, await BalanceAsync(id));
            Assert.Empty(await EntriesAsync(id));
        }
        Assert.Equal(-1500, await BalanceAsync(ordinary));
    }

    [Fact]
    public async Task OpenApi_documents_the_integer_amount_and_the_exact_balance_strings()
    {
        using var client = factory.Client();
        var doc = JsonDocument.Parse(await client.GetStringAsync("/openapi/v1.json")).RootElement;
        JsonElement Resolve(JsonElement schema) =>
            schema.TryGetProperty("$ref", out var r) ? Resolve(doc.GetProperty("components").GetProperty("schemas").GetProperty(r.GetString()!.Split('/')[^1]))
            : schema.TryGetProperty("oneOf", out var options) ? Resolve(options.EnumerateArray().Single(o => o.TryGetProperty("$ref", out _)))
            : schema;
        bool Is(JsonElement schema, string type) =>
            schema.TryGetProperty("type", out var t) && (t.ValueKind == JsonValueKind.Array ? t.EnumerateArray().Any(x => x.GetString() == type) : t.GetString() == type);

        foreach (var path in new[] { "/api/v1/admin/captains/{captainId}/recharges", "/api/v1/admin/captains/{captainId}/debits" })
        {
            var body = Resolve(doc.GetProperty("paths").GetProperty(path).GetProperty("post").GetProperty("requestBody").GetProperty("content").GetProperty("application/json").GetProperty("schema"));
            var amount = Resolve(body.GetProperty("properties").GetProperty("amountFils"));
            Assert.True(Is(amount, "integer"), amount.GetRawText());
            Assert.False(Is(amount, "string"), amount.GetRawText());
            Assert.Equal("int64", amount.GetProperty("format").GetString());
            Assert.Equal(1, amount.GetProperty("minimum").GetInt64());
            Assert.Equal(CaptainWalletRules.MaxExactFils, amount.GetProperty("maximum").GetInt64());
            Assert.False(amount.TryGetProperty("properties", out var props) && props.EnumerateObject().Any(), amount.GetRawText());
        }
        var schemas = doc.GetProperty("components").GetProperty("schemas");
        foreach (var (schema, field) in new[] { ("WalletOperationReceipt", "balanceBeforeFilsExact"), ("WalletOperationReceipt", "balanceAfterFilsExact"),
                     ("AdminCaptainDto", "walletBalanceFilsExact"), ("AdminCaptainDetailDto", "walletBalanceFilsExact") })
            Assert.True(Is(schemas.GetProperty(schema).GetProperty("properties").GetProperty(field), "string"), $"{schema}.{field}");
    }

    [Fact]
    public async Task Results_outside_the_exact_range_are_refused_without_rounding_or_writing()
    {
        var (admin, captain) = await CaptainAsync();
        const long max = CaptainWalletRules.MaxExactFils;
        var top = await RechargeAsync(admin, captain, max);
        Assert.Equal(max, top.Body.GetProperty("balanceAfterFils").GetInt64());
        var over = await RechargeAsync(admin, captain, 1);
        Assert.Equal("balance_out_of_range", over.Body.GetProperty("errors").GetProperty("amountFils")[0].GetString());
        Assert.Equal(max, await BalanceAsync(captain));

        // From +max, debits reach exactly −max and no further.
        Assert.Equal(HttpStatusCode.Created, (await DebitAsync(admin, captain, max)).Status);
        Assert.Equal(-max, (await DebitAsync(admin, captain, max)).Body.GetProperty("balanceAfterFils").GetInt64());
        Assert.Equal("balance_out_of_range", (await DebitAsync(admin, captain, 1)).Body.GetProperty("errors").GetProperty("amountFils")[0].GetString());
        Assert.Equal(-max, await BalanceAsync(captain));
        Assert.Equal(3, (await EntriesAsync(captain)).Count);
    }

    [Fact]
    public async Task Only_an_Admin_may_write_and_an_anonymous_caller_is_unauthenticated()
    {
        var (_, captain) = await CaptainAsync();
        var captainName = ApiClient.NewUsername("wcap");
        await factory.SeedAccountAsync(ShahmRoles.Captain, captainName);
        var merchantName = ApiClient.NewUsername("wmer");
        await factory.SeedAccountAsync(ShahmRoles.Merchant, merchantName);
        using var client = factory.Client();
        var asCaptain = await client.LoginAsync(captainName, ApiClient.StrongPassword, ClientTypes.CaptainMobile);
        var asMerchant = await client.LoginAsync(merchantName, ApiClient.StrongPassword, ClientTypes.MerchantWeb);

        foreach (var token in new[] { asCaptain.AccessToken, asMerchant.AccessToken })
        {
            Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captains/{captain}/recharges", token, new { amountFils = 1000, transferMethod = "cliq" })).Status);
            Assert.Equal(HttpStatusCode.Forbidden, (await factory.CallAsync(HttpMethod.Post, $"/api/v1/admin/captains/{captain}/debits", token, new { amountFils = 1000, reason = "x" })).Status);
        }
        using var anonymous = new HttpRequestMessage(HttpMethod.Post, $"/api/v1/admin/captains/{captain}/debits") { Content = System.Net.Http.Json.JsonContent.Create(new { amountFils = 1000, reason = "x" }) };
        anonymous.Headers.Add("Idempotency-Key", Guid.NewGuid().ToString());
        using var anonymousResponse = await client.SendAsync(anonymous);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousResponse.StatusCode);
        Assert.Equal(0, await BalanceAsync(captain));
        Assert.Empty(await EntriesAsync(captain));
    }

    [Fact]
    public async Task A_lost_reply_is_replayed_once_and_a_reused_key_with_another_payload_kind_or_captain_conflicts()
    {
        var (admin, captain) = await CaptainAsync();
        var (_, other) = await CaptainAsync(admin);
        var key = Guid.NewGuid().ToString();

        var first = await DebitAsync(admin, captain, 1500, "تسوية", key);
        var replay = await DebitAsync(admin, captain, 1500, "تسوية", key);
        Assert.Equal(HttpStatusCode.Created, replay.Status);
        Assert.True(replay.Headers.Contains("Idempotent-Replayed"));
        Assert.Equal(first.Body.GetProperty("entryId").GetGuid(), replay.Body.GetProperty("entryId").GetGuid());
        Assert.Equal(-1500, replay.Body.GetProperty("balanceAfterFils").GetInt64());
        Assert.Equal(-1500, await BalanceAsync(captain));
        Assert.Single(await EntriesAsync(captain));

        Assert.Equal("idempotency_conflict", (await DebitAsync(admin, captain, 1501, "تسوية", key)).Code);
        Assert.Equal("idempotency_conflict", (await DebitAsync(admin, captain, 1500, "سبب آخر", key)).Code);
        Assert.Equal("idempotency_conflict", (await DebitAsync(admin, other, 1500, "تسوية", key)).Code);
        Assert.Equal("idempotency_conflict", (await RechargeAsync(admin, captain, 1500, key: key)).Code);
        Assert.Equal(-1500, await BalanceAsync(captain));
        Assert.Equal(0, await BalanceAsync(other));
        Assert.Single(await EntriesAsync(captain));
        Assert.Single(await WalletAuditAsync(captain));
    }

    [Fact]
    public async Task Concurrent_debits_with_different_keys_serialize_on_the_wallet_lock()
    {
        var (admin, captain) = await CaptainAsync();
        var results = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => DebitAsync(admin, captain, 700)));
        Assert.All(results, r => Assert.Equal(HttpStatusCode.Created, r.Status));
        Assert.Equal(-3500, await BalanceAsync(captain));
        // Each write saw the previous one's result: the before/after values form one unbroken chain.
        var chain = results.Select(r => (Before: r.Body.GetProperty("balanceBeforeFils").GetInt64(), After: r.Body.GetProperty("balanceAfterFils").GetInt64()))
            .OrderByDescending(x => x.Before).ToList();
        Assert.Equal([0L, -700L, -1400L, -2100L, -2800L], chain.Select(x => x.Before));
        Assert.All(chain, x => Assert.Equal(x.Before - 700, x.After));
        Assert.Equal(5, (await EntriesAsync(captain)).Count);
    }

    [Fact]
    public async Task Concurrent_requests_with_the_same_key_post_exactly_one_entry()
    {
        var (admin, captain) = await CaptainAsync();
        var key = Guid.NewGuid().ToString();
        var results = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => RechargeAsync(admin, captain, 6000, key: key)));
        // Each racer either committed, replayed the stored result, or was told the first is still processing.
        Assert.All(results, r => Assert.True(r.Status == HttpStatusCode.Created || r.Code == "concurrent_update", r.Raw));
        Assert.Contains(results, r => r.Status == HttpStatusCode.Created);
        Assert.Equal(6000, await BalanceAsync(captain));
        Assert.Single(await EntriesAsync(captain));
        Assert.Single(await WalletAuditAsync(captain));
    }

    [Fact]
    public async Task A_failure_while_writing_the_ledger_rolls_back_balance_entry_audit_and_key_then_the_same_key_succeeds()
    {
        var (admin, captain) = await CaptainAsync();
        await SetBalanceAsync(admin, captain, 1000);
        var walletId = await factory.WithDbAsync(db => db.Set<Wallet>().Where(w => w.CaptainUserId == captain).Select(w => w.Id).SingleAsync());
        var entriesBefore = (await EntriesAsync(captain)).Count;
        var auditsBefore = (await WalletAuditAsync(captain)).Count;

        // Test-database-only trigger that fails the entry insert for this one wallet.
        // The identifiers come from a Guid (hex only), so composing them into the DDL text is safe.
        var function = "it_fail_wallet_" + walletId.ToString("N")[..12];
        var create = $"""
                CREATE FUNCTION finance.{function}() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN IF NEW.wallet_id = '{walletId}' THEN RAISE EXCEPTION 'injected ledger failure'; END IF; RETURN NEW; END $$;
                CREATE TRIGGER {function} BEFORE INSERT ON finance.wallet_entries FOR EACH ROW EXECUTE FUNCTION finance.{function}();
                """;
        var drop = $"DROP TRIGGER {function} ON finance.wallet_entries; DROP FUNCTION finance.{function}();";
        await factory.WithDbAsync(db => db.Database.ExecuteSqlRawAsync(create));
        var key = Guid.NewGuid().ToString();
        try
        {
            var failed = await DebitAsync(admin, captain, 3000, "تسوية", key);
            Assert.Equal(HttpStatusCode.InternalServerError, failed.Status);
            Assert.DoesNotContain("injected", failed.Raw);
            Assert.Equal(1000, await BalanceAsync(captain));
            Assert.Equal(entriesBefore, (await EntriesAsync(captain)).Count);
            Assert.Equal(auditsBefore, (await WalletAuditAsync(captain)).Count);
            Assert.Equal(0, await factory.WithDbAsync(db => db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM system.idempotency_records WHERE operation_key = {key}").SingleAsync()));
        }
        finally
        {
            await factory.WithDbAsync(db => db.Database.ExecuteSqlRawAsync(drop));
        }

        var retried = await DebitAsync(admin, captain, 3000, "تسوية", key);
        Assert.Equal(HttpStatusCode.Created, retried.Status);
        Assert.Equal(-2000, retried.Body.GetProperty("balanceAfterFils").GetInt64());
        Assert.Equal(-2000, await BalanceAsync(captain));
        Assert.Equal(entriesBefore + 1, (await EntriesAsync(captain)).Count);
    }

    [Fact]
    public async Task The_ledger_refuses_rows_that_break_its_shape()
    {
        var (admin, captain) = await CaptainAsync();
        await SetBalanceAsync(admin, captain, 500);
        var walletId = await factory.WithDbAsync(db => db.Set<Wallet>().Where(w => w.CaptainUserId == captain).Select(w => w.Id).SingleAsync());
        async Task<string> Refused(FormattableString sql)
        {
            var ex = await Assert.ThrowsAsync<Npgsql.PostgresException>(() => factory.WithDbAsync(db => db.Database.ExecuteSqlAsync(sql)));
            return ex.ConstraintName ?? ex.SqlState;
        }
        var now = DateTimeOffset.UtcNow;
        Assert.Equal("ck_wallet_entries_adjustment_shape", await Refused($"INSERT INTO finance.wallet_entries (id, wallet_id, entry_type, delta_fils, financial_effect_id, actor_user_id, created_at) VALUES ({Guid.NewGuid()}, {walletId}, 'manual_adjustment', -5, {Guid.NewGuid()}, {admin.UserId}, {now})"));
        Assert.Equal("ck_wallet_entries_recharge_shape", await Refused($"INSERT INTO finance.wallet_entries (id, wallet_id, entry_type, delta_fils, financial_effect_id, actor_user_id, created_at) VALUES ({Guid.NewGuid()}, {walletId}, 'recharge_credit', 5, {Guid.NewGuid()}, {admin.UserId}, {now})"));
        Assert.Equal("ck_wallet_entries_type", await Refused($"INSERT INTO finance.wallet_entries (id, wallet_id, entry_type, delta_fils, financial_effect_id, actor_user_id, reason, created_at) VALUES ({Guid.NewGuid()}, {walletId}, 'hold', -5, {Guid.NewGuid()}, {admin.UserId}, 'x', {now})"));
        Assert.Equal("ck_wallet_recharges_amount_positive", await Refused($"INSERT INTO finance.wallet_recharges (id, wallet_id, amount_fils, transfer_method, confirmed_by_user_id, confirmed_at) VALUES ({Guid.NewGuid()}, {walletId}, 0, 'cliq', {admin.UserId}, {now})"));
    }

    private Task<int> RechargeCountAsync(Guid captain) =>
        factory.WithDbAsync(db => (from r in db.Set<WalletRecharge>() join w in db.Set<Wallet>() on r.WalletId equals w.Id
                                   where w.CaptainUserId == captain select r).CountAsync());

    /// <summary>Operation × the write made to fail. The debit's ledger insert is covered by the test above.</summary>
    public static TheoryData<string, string> FailurePoints => new()
    {
        { "recharges", "recharge" }, { "recharges", "entry" }, { "recharges", "wallet" }, { "recharges", "audit" }, { "recharges", "idempotency" },
        { "debits", "wallet" }, { "debits", "audit" }, { "debits", "idempotency" },
    };

    /// <summary>
    /// Whichever write of a recharge or debit fails, including the idempotency completion that runs after
    /// the posting was already saved, the command leaves no recharge, entry, balance change, audit or key
    /// behind, and the same key then succeeds exactly once.
    /// </summary>
    [Theory]
    [MemberData(nameof(FailurePoints))]
    public async Task A_failure_at_any_write_of_a_recharge_or_debit_leaves_no_partial_effect(string operation, string failAt)
    {
        var (admin, captain) = await CaptainAsync();
        await SetBalanceAsync(admin, captain, 1000);
        var walletId = await factory.WithDbAsync(db => db.Set<Wallet>().Where(w => w.CaptainUserId == captain).Select(w => w.Id).SingleAsync());
        var key = Guid.NewGuid().ToString();

        // Test-database-only trigger. Every value composed into the DDL comes from a Guid (hex and dashes only).
        // A row lock (FOR UPDATE) fires no UPDATE trigger, so "wallet" fails exactly the balance write.
        var (table, operationOnTable, condition) = failAt switch
        {
            "recharge" => ("finance.wallet_recharges", "INSERT", $"NEW.wallet_id = '{walletId}'"),
            "entry" => ("finance.wallet_entries", "INSERT", $"NEW.wallet_id = '{walletId}'"),
            "wallet" => ("finance.wallets", "UPDATE", $"NEW.id = '{walletId}'"),
            "audit" => ("system.audit_events", "INSERT", $"NEW.subject_user_id = '{captain}'"),
            "idempotency" => ("system.idempotency_records", "UPDATE", $"NEW.operation_key = '{key}'"),
            _ => throw new ArgumentOutOfRangeException(nameof(failAt)),
        };
        var function = $"{table.Split('.')[0]}.it_fail_{Guid.NewGuid():N}";
        var trigger = "it_fail_trg_" + Guid.NewGuid().ToString("N")[..12];
        var create = $"""
                CREATE FUNCTION {function}() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN IF {condition} THEN RAISE EXCEPTION 'injected posting failure'; END IF; RETURN NEW; END $$;
                CREATE TRIGGER {trigger} BEFORE {operationOnTable} ON {table} FOR EACH ROW EXECUTE FUNCTION {function}();
                """;
        var drop = $"DROP TRIGGER {trigger} ON {table}; DROP FUNCTION {function}();";
        Task<ApiResult> Send() => operation == "recharges"
            ? RechargeAsync(admin, captain, 2500, key: key)
            : DebitAsync(admin, captain, 2500, "تسوية", key);

        var before = (State: await StateAsync(captain, key), Recharges: await RechargeCountAsync(captain));
        await factory.WithDbAsync(db => db.Database.ExecuteSqlRawAsync(create));
        try
        {
            var failed = await Send();
            Assert.Equal(HttpStatusCode.InternalServerError, failed.Status);
            Assert.DoesNotContain("injected", failed.Raw);
            Assert.Equal(before, (await StateAsync(captain, key), await RechargeCountAsync(captain)));
        }
        finally
        {
            await factory.WithDbAsync(db => db.Database.ExecuteSqlRawAsync(drop));
        }

        var retried = await Send();
        Assert.Equal(HttpStatusCode.Created, retried.Status);
        var expected = operation == "recharges" ? 3500L : -1500L;
        Assert.Equal(expected, retried.Body.GetProperty("balanceAfterFils").GetInt64());
        Assert.Equal((expected, before.State.Entries + 1, before.State.Audits + 1, 1), await StateAsync(captain, key));
        Assert.Equal(before.Recharges + (operation == "recharges" ? 1 : 0), await RechargeCountAsync(captain));
    }

    /// <summary>
    /// Recharges and debits take the same wallet lock: run together with distinct keys, their receipts form
    /// one unbroken before/after chain, and the final balance equals the sum of the committed ledger deltas.
    /// </summary>
    [Fact]
    public async Task Concurrent_recharges_and_debits_serialize_on_one_lock_and_the_balance_equals_the_ledger_sum()
    {
        var (admin, captain) = await CaptainAsync();
        var results = await Task.WhenAll(Enumerable.Range(0, 8).Select(i => i % 2 == 0 ? RechargeAsync(admin, captain, 1000) : DebitAsync(admin, captain, 700)));
        Assert.All(results, r => Assert.Equal(HttpStatusCode.Created, r.Status));

        var links = results.Select(r => (EntryId: r.Body.GetProperty("entryId").GetGuid(), Before: r.Body.GetProperty("balanceBeforeFils").GetInt64(),
            After: r.Body.GetProperty("balanceAfterFils").GetInt64(), Delta: r.Body.GetProperty("deltaFils").GetInt64())).ToList();
        Assert.All(links, l => Assert.Equal(l.Before + l.Delta, l.After));
        // Every intermediate balance (1000·a − 700·b with a, b ≤ 4) is distinct, so each step has exactly one successor.
        var balance = 0L;
        foreach (var _ in links) balance = Assert.Single(links, l => l.Before == balance).After;
        Assert.Equal(1200, balance);

        var entries = await EntriesAsync(captain);
        Assert.Equal(1200, await BalanceAsync(captain));
        Assert.Equal(1200, entries.Sum(e => e.DeltaFils)); // the wallet started at 0 with no entries
        Assert.Equal(links.Select(l => l.EntryId).Order(), entries.Select(e => e.Id).Order());
        Assert.Equal(4, await RechargeCountAsync(captain));
        Assert.Equal(8, (await WalletAuditAsync(captain)).Count);
    }

    /// <summary>
    /// The recharge fingerprint covers every recharge field: a reused key with another amount, method,
    /// reference or Captain is a conflict and credits nothing. The debit side is covered above.
    /// </summary>
    [Fact]
    public async Task A_reused_recharge_key_with_another_amount_method_reference_or_captain_conflicts()
    {
        var (admin, captain) = await CaptainAsync();
        var (_, other) = await CaptainAsync(admin);
        var key = Guid.NewGuid().ToString();
        Assert.Equal(HttpStatusCode.Created, (await RechargeAsync(admin, captain, 4000, "cliq", "TRX-1", key)).Status);

        foreach (var (amount, method, reference, target) in new (long, string?, string?, Guid)[]
                 {
                     (4001, "cliq", "TRX-1", captain), (4000, "bank_transfer", "TRX-1", captain), (4000, null, "TRX-1", captain),
                     (4000, "cliq", "TRX-2", captain), (4000, "cliq", null, captain), (4000, "cliq", "TRX-1", other),
                 })
            Assert.Equal("idempotency_conflict", (await RechargeAsync(admin, target, amount, method, reference, key)).Code);

        Assert.Equal((4000L, 1, 1), (await BalanceAsync(captain), (await EntriesAsync(captain)).Count, await RechargeCountAsync(captain)));
        Assert.Equal((0L, 0, 0), (await BalanceAsync(other), (await EntriesAsync(other)).Count, await RechargeCountAsync(other)));
    }

    [Fact]
    public async Task The_ledger_appender_refuses_to_post_outside_the_callers_transaction_and_changes_nothing()
    {
        var (admin, captain) = await CaptainAsync();
        await SetBalanceAsync(admin, captain, 1000);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var wallet = await db.Set<Wallet>().SingleAsync(w => w.CaptainUserId == captain);
        Assert.Throws<InvalidOperationException>(() => Shahm.Modules.Finance.Infrastructure.WalletLedgerAppender.Append(
            db, wallet, WalletEntryKinds.ManualAdjustment, -100, admin.UserId, "خارج المعاملة", null, DateTimeOffset.UtcNow));

        Assert.Equal(1000, wallet.BalanceFils);
        Assert.Empty(db.ChangeTracker.Entries<WalletEntry>());
        Assert.Equal((1000L, 1), (await BalanceAsync(captain), (await EntriesAsync(captain)).Count));
    }

    [Fact]
    public async Task The_ledger_appender_stages_both_writes_in_the_callers_transaction_and_never_commits_it()
    {
        var (admin, captain) = await CaptainAsync();
        await SetBalanceAsync(admin, captain, 1000);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        await using (var tx = await db.Database.BeginTransactionAsync())
        {
            var wallet = await db.Set<Wallet>().FromSql($"SELECT * FROM finance.wallets WHERE captain_user_id = {captain} FOR UPDATE").SingleAsync();
            var posting = Shahm.Modules.Finance.Infrastructure.WalletLedgerAppender.Append(
                db, wallet, WalletEntryKinds.ManualAdjustment, -2500, admin.UserId, "داخل المعاملة", null, DateTimeOffset.UtcNow);
            Assert.Equal((1000L, -1500L), (posting.BalanceBeforeFils, posting.BalanceAfterFils));
            Assert.Same(db.Database.CurrentTransaction, tx);
            await db.SaveChangesAsync();
            Assert.Equal(1, await db.Set<WalletEntry>().CountAsync(e => e.Id == posting.EntryId));
            await tx.RollbackAsync();
        }

        Assert.Equal((1000L, 1), (await BalanceAsync(captain), (await EntriesAsync(captain)).Count));
    }
}
