using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Platform.Persistence;

namespace Shahm.IntegrationTests;

/// <summary>
/// Migration safety for R2 to R6 and R8 (R7 is reserved by the D-A114 design): upgrades from R1 to R6 databases with existing rows, the
/// reviewed idempotent SQL files matching the migrations, and the named constraints.
/// </summary>
public sealed class MigrationTests : IAsyncLifetime
{
    private const string R1 = "20261204204606_AuthIdentityR1";
    private const string R2 = "20261205130632_CatalogueMerchantsPricingR2";
    private const string R3 = "20261206092118_CaptainRegistrationR3";
    private const string R4 = "20261206170449_OrdersR4";
    private const string R5 = "20261209122231_FinanceWalletR5";
    private const string R6 = "20261209173021_FinanceRechargeMethodOptionalR6";
    private const string R8 = "20261212110157_FinanceCommissionSettingsR8";
    private const string R9 = "20261215105808_OrdersCommissionSnapshotR9";
    private const string R10 = "20261215113306_OrdersCommissionSnapshotImmutableR10";

    // The database is created but not migrated by the factory: each test drives the migrator itself.
    private readonly ShahmApiFactory _factory = new();

    public async ValueTask InitializeAsync()
    {
        await _factory.InitializeAsync();
        // Start every test from an empty schema by rolling the factory's full migration back to nothing.
        using var scope = _factory.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<ShahmDbContext>().GetService<IMigrator>().MigrateAsync("0");
    }

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task Upgrade_from_R1_keeps_existing_rows_and_adds_the_R2_schema_and_seed()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(R1);
        Assert.Equal([R1], await db.Database.GetAppliedMigrationsAsync());

        // R1-shaped fixture rows written with plain SQL, as an existing deployment would hold them.
        var captain = Guid.NewGuid();
        var admin = Guid.NewGuid();
        var now = DateTimeOffset.UtcNow;
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO auth.users (id, username, normalized_username, password_hash, lockout_enabled, access_failed_count, is_active, created_at, updated_at)
            VALUES ({captain}, 'Fixture_Cap', 'fixture_cap', 'x', true, 0, true, {now}, {now}), ({admin}, 'fixture_adm', 'fixture_adm', 'x', true, 0, true, {now}, {now})
            """);
        await db.Database.ExecuteSqlAsync($"INSERT INTO auth.username_reservations VALUES ('fixture_cap', {captain}, {now})");
        await db.Database.ExecuteSqlAsync($"INSERT INTO accounts.user_profiles VALUES ({captain}, 'Fixture Captain', {now})");
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO accounts.captains (user_id, phone_number, created_at, updated_at, admin_rating, rated_by_user_id, rated_at, admin_notes)
            VALUES ({captain}, '0791234567', {now}, {now}, 4.25, {admin}, {now}, 'internal')
            """);

        await migrator.MigrateAsync(R2);
        Assert.Equal([R1, R2], await db.Database.GetAppliedMigrationsAsync());
        Assert.Equal(4.25m, await db.Database.SqlQuery<decimal>($"SELECT admin_rating AS \"Value\" FROM accounts.captains WHERE user_id = {captain}").SingleAsync());
        Assert.Equal(1, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM auth.username_reservations WHERE user_id = {captain}").SingleAsync());
        Assert.Equal(
            ["restaurant", "sweets_shop", "online_company", "online_page", "cafe", "retail", "grocery", "pharmacy", "bakery", "other"],
            await db.Database.SqlQuery<string>($"SELECT code AS \"Value\" FROM reference.merchant_categories ORDER BY sort_order").ToListAsync());
        Assert.Equal("3.6", await db.Database.SqlQuery<string>($"SELECT substring(extversion from '^[0-9]+\\.[0-9]+') AS \"Value\" FROM pg_extension WHERE extname = 'postgis'").SingleAsync());

        // The seed is idempotent: re-running it neither duplicates nor overwrites rows.
        await db.Database.ExecuteSqlAsync($"UPDATE reference.merchant_categories SET name_ar = 'معدّل' WHERE code = 'cafe'");
        await db.Database.ExecuteSqlRawAsync(SeedSql());
        Assert.Equal(10, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM reference.merchant_categories").SingleAsync());
        Assert.Equal("معدّل", await db.Database.SqlQuery<string>($"SELECT name_ar AS \"Value\" FROM reference.merchant_categories WHERE code = 'cafe'").SingleAsync());

        var constraints = await db.Database.SqlQuery<string>($"""
            SELECT conname AS "Value" FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
            WHERE n.nspname IN ('reference', 'accounts', 'pricing')
            UNION SELECT indexname FROM pg_indexes WHERE schemaname IN ('reference', 'accounts', 'pricing')
            """).ToListAsync();
        foreach (var name in new[] { "uq_areas_scoped_normalized_name", "uq_areas_id_governorate", "fk_areas_parent_within_governorate", "ck_areas_not_own_parent",
                     "uq_merchants_user", "fk_merchants_category", "ck_merchants_store_phone", "uq_merchant_pickups_merchant", "uq_merchant_pickups_id_merchant",
                     "ck_merchant_pickups_not_null_island", "ck_merchant_area_prices_fee_step", "ck_merchant_area_prices_fee_positive", "pk_merchant_area_coverage" })
            Assert.Contains(name, constraints);
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM information_schema.referential_constraints WHERE delete_rule = 'CASCADE'").SingleAsync());
        Assert.Equal("geography", await db.Database.SqlQuery<string>(
            $"SELECT udt_name::text AS \"Value\" FROM information_schema.columns WHERE table_schema = 'accounts' AND table_name = 'merchant_pickup_locations' AND column_name = 'pickup_point'").SingleAsync());
    }

    [Fact]
    public async Task Down_to_R1_removes_R2_and_keeps_R1_rows_then_up_again_succeeds()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync();
        await migrator.MigrateAsync(R1);
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_namespace WHERE nspname IN ('reference', 'pricing') AND EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = pg_namespace.oid)").SingleAsync());
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_proc WHERE proname IN ('normalize_area_name', 'areas_enforce_single_level')").SingleAsync());
        await migrator.MigrateAsync();
        Assert.Empty(await db.Database.GetPendingMigrationsAsync());
    }

    [Fact]
    public void Reviewed_idempotent_sql_matches_the_migrations()
    {
        using var scope = _factory.Services.CreateScope();
        var migrator = scope.ServiceProvider.GetRequiredService<ShahmDbContext>().GetService<IMigrator>();
        var r1 = migrator.GenerateScript(null, R1, MigrationsSqlGenerationOptions.Idempotent);
        var r2 = migrator.GenerateScript(R1, R2, MigrationsSqlGenerationOptions.Idempotent);
        var r3 = migrator.GenerateScript(R2, R3, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(r3), Normalize(ReadSql("CaptainRegistrationR3.idempotent.sql")));
        var r4 = migrator.GenerateScript(R3, R4, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(r4), Normalize(ReadSql("OrdersR4.idempotent.sql")));
        var r5 = migrator.GenerateScript(R4, R5, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(r5), Normalize(ReadSql("FinanceWalletR5.idempotent.sql")));
        var r6 = migrator.GenerateScript(R5, R6, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(r6), Normalize(ReadSql("FinanceRechargeMethodOptionalR6.idempotent.sql")));
        var r8 = migrator.GenerateScript(R6, R8, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(r8), Normalize(ReadSql("FinanceCommissionSettingsR8.idempotent.sql")));
        var r9 = migrator.GenerateScript(R8, R9, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(r9), Normalize(ReadSql("OrdersCommissionSnapshotR9.idempotent.sql")));
        var r10 = migrator.GenerateScript(R9, R10, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(r10), Normalize(ReadSql("OrdersCommissionSnapshotImmutableR10.idempotent.sql")));
        // The committed R1 file carries one extra trailing newline from its original save; content is otherwise identical.
        Assert.Equal(Normalize(r1), Normalize(ReadSql("AuthIdentityR1.idempotent.sql")));
        Assert.Equal(Normalize(r2), Normalize(ReadSql("CatalogueMerchantsPricingR2.idempotent.sql")));
    }

    [Fact]
    public async Task Upgrade_from_R2_keeps_existing_accounts_signing_in_and_adds_the_registration_table()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(R2);

        // Representative R2 rows written with plain SQL: an active Captain (profile, rating, wallet with a
        // balance, availability), an Admin and a Merchant, each with their single role.
        var hasher = new Microsoft.AspNetCore.Identity.PasswordHasher<Shahm.Modules.Identity.Domain.ShahmUser>();
        var hash = hasher.HashPassword(null!, ApiClient.StrongPassword);
        var (captain, admin, merchant) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
        var now = DateTimeOffset.UtcNow;
        foreach (var (id, name) in new[] { (captain, "r2_captain"), (admin, "r2_admin"), (merchant, "r2_merchant") })
        {
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO auth.users (id, username, normalized_username, password_hash, security_stamp, lockout_enabled, access_failed_count, is_active, created_at, updated_at)
                VALUES ({id}, {name}, {name}, {hash}, {Guid.NewGuid().ToString("N")}, true, 0, true, {now}, {now})
                """);
            await db.Database.ExecuteSqlAsync($"INSERT INTO auth.username_reservations VALUES ({name}, {id}, {now})");
            await db.Database.ExecuteSqlAsync($"INSERT INTO accounts.user_profiles VALUES ({id}, {"Fixture " + name}, {now})");
        }
        foreach (var (id, role) in new[] { (captain, "Captain"), (admin, "Admin"), (merchant, "Merchant") })
            await db.Database.ExecuteSqlAsync($"INSERT INTO auth.user_roles (user_id, role_id) SELECT {id}, id FROM auth.roles WHERE name = {role}");
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO accounts.captains (user_id, phone_number, created_at, updated_at, admin_rating, rated_by_user_id, rated_at, admin_notes)
            VALUES ({captain}, '0791234567', {now}, {now}, 0, {admin}, {now}, NULL)
            """);
        await db.Database.ExecuteSqlAsync($"INSERT INTO finance.wallets (id, captain_user_id, balance_fils, created_at, updated_at) VALUES ({Guid.NewGuid()}, {captain}, 1500, {now}, {now})");
        await db.Database.ExecuteSqlAsync($"INSERT INTO tracking.captain_availability (captain_user_id, is_available, changed_at, changed_by_user_id) VALUES ({captain}, false, {now}, {admin})");
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO accounts.merchants (id, user_id, store_name, category_code, store_phone_number, is_active, created_at, updated_at, created_by_user_id)
            VALUES ({Guid.NewGuid()}, {merchant}, 'متجر تجريبي', 'restaurant', '0790000000', true, {now}, {now}, {admin})
            """);

        await migrator.MigrateAsync();
        Assert.Equal([R1, R2, R3, R4, R5, R6, R8, R9, R10], await db.Database.GetAppliedMigrationsAsync());
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM accounts.captain_registration_requests").SingleAsync());
        Assert.Equal(1500L, await db.Database.SqlQuery<long>($"SELECT balance_fils AS \"Value\" FROM finance.wallets WHERE captain_user_id = {captain}").SingleAsync());

        // Existing accounts keep the same sign-in predicate: the upgrade needs no backfill.
        using var client = _factory.Client();
        var signedCaptain = await client.LoginAsync("r2_captain", ApiClient.StrongPassword, Shahm.Modules.Identity.Domain.ClientTypes.CaptainMobile);
        var profile = await _factory.CallAsync(HttpMethod.Get, "/api/v1/captain/profile", signedCaptain.AccessToken);
        Assert.Equal(System.Net.HttpStatusCode.OK, profile.Status);
        Assert.Equal(1500, profile.Body.GetProperty("walletBalanceFils").GetInt64());
        Assert.Equal(0m, profile.Body.GetProperty("rating").GetDecimal());
        var signedAdmin = await client.LoginAsync("r2_admin", ApiClient.StrongPassword, Shahm.Modules.Identity.Domain.ClientTypes.AdminWeb);
        await client.LoginAsync("r2_merchant", ApiClient.StrongPassword, Shahm.Modules.Identity.Domain.ClientTypes.MerchantWeb);
        var queue = await _factory.CallAsync(HttpMethod.Get, "/api/v1/admin/captain-registration-requests", signedAdmin.AccessToken);
        Assert.Equal(0, queue.Body.GetArrayLength());
        var captains = await _factory.CallAsync(HttpMethod.Get, "/api/v1/admin/captains", signedAdmin.AccessToken);
        Assert.Contains(captains.Body.EnumerateArray(), c => c.GetProperty("userId").GetGuid() == captain);

        var names = await db.Database.SqlQuery<string>($"""
            SELECT conname AS "Value" FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'accounts'
            UNION SELECT indexname FROM pg_indexes WHERE schemaname = 'accounts'
            """).ToListAsync();
        foreach (var name in new[] { "pk_captain_registration_requests", "ck_captain_registration_status", "ck_captain_registration_decision",
                     "ck_captain_registration_phone", "ck_captain_registration_full_name", "ck_captain_registration_digests",
                     "uq_captain_registration_user", "uq_captain_registration_operation", "ix_captain_registration_pending_queue",
                     "fk_captain_registration_user", "fk_captain_registration_reviewer" })
            Assert.Contains(name, names);
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM information_schema.referential_constraints WHERE delete_rule = 'CASCADE'").SingleAsync());

        // Down to R2 removes only the new table and keeps every R2 row.
        await migrator.MigrateAsync(R2);
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_tables WHERE tablename = 'captain_registration_requests'").SingleAsync());
        Assert.Equal(3, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM auth.users").SingleAsync());
        await migrator.MigrateAsync();
    }

    [Fact]
    public async Task Upgrade_from_R3_numbers_existing_users_in_creation_order_and_continues_the_sequence()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(R3);

        // Three R3 accounts inserted out of creation order: numbering must follow created_at, then id.
        var hash = new Microsoft.AspNetCore.Identity.PasswordHasher<Shahm.Modules.Identity.Domain.ShahmUser>().HashPassword(null!, ApiClient.StrongPassword);
        var t0 = new DateTimeOffset(2026, 12, 1, 8, 0, 0, TimeSpan.Zero);
        var (oldest, middle, newest) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
        foreach (var (id, name, at) in new[] { (newest, "r3_newest", t0.AddDays(2)), (oldest, "r3_oldest", t0), (middle, "r3_middle", t0.AddDays(1)) })
        {
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO auth.users (id, username, normalized_username, password_hash, security_stamp, lockout_enabled, access_failed_count, is_active, created_at, updated_at)
                VALUES ({id}, {name}, {name}, {hash}, {Guid.NewGuid().ToString("N")}, true, 0, true, {at}, {at})
                """);
            await db.Database.ExecuteSqlAsync($"INSERT INTO auth.username_reservations VALUES ({name}, {id}, {at})");
            await db.Database.ExecuteSqlAsync($"INSERT INTO accounts.user_profiles VALUES ({id}, {"Fixture " + name}, {at})");
            await db.Database.ExecuteSqlAsync($"INSERT INTO auth.user_roles (user_id, role_id) SELECT {id}, id FROM auth.roles WHERE name = 'Admin'");
        }

        await migrator.MigrateAsync(R4);
        Assert.Equal([R1, R2, R3, R4], await db.Database.GetAppliedMigrationsAsync());
        async Task<long> NumberOf(Guid id) => await db.Database.SqlQuery<long>($"SELECT user_number AS \"Value\" FROM auth.users WHERE id = {id}").SingleAsync();
        Assert.Equal(1001L, await NumberOf(oldest));
        Assert.Equal(1002L, await NumberOf(middle));
        Assert.Equal(1003L, await NumberOf(newest));

        // A new account continues after the backfill, and the stored numbers never change.
        var added = await _factory.SeedAccountAsync(Shahm.Modules.Identity.Domain.ShahmRoles.Admin, ApiClient.NewUsername("r4"));
        Assert.Equal(1004L, await NumberOf(added));
        Assert.Equal(1001L, await NumberOf(oldest));

        var names = await db.Database.SqlQuery<string>($"""
            SELECT conname AS "Value" FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname IN ('orders', 'auth')
            UNION SELECT indexname FROM pg_indexes WHERE schemaname IN ('orders', 'auth')
            """).ToListAsync();
        foreach (var name in new[] { "uq_users_user_number", "pk_orders", "uq_orders_order_number", "uq_orders_quote_id", "ck_orders_status", "ck_orders_kind",
                     "ck_orders_fee_step", "ck_orders_goods_amount_range", "ck_orders_customer_phone", "fk_orders_quote", "fk_orders_pickup_location",
                     "pk_delivery_quotes", "ck_delivery_quotes_fee_step", "ck_delivery_quotes_expiry", "fk_delivery_quotes_merchant",
                     "pk_order_assignments", "uq_order_assignments_active_order", "fk_order_assignments_captain" })
            Assert.Contains(name, names);
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM information_schema.referential_constraints WHERE delete_rule = 'CASCADE'").SingleAsync());

        // Down to R3 removes the order tables, sequences and the user number, and keeps every account.
        await migrator.MigrateAsync(R3);
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM information_schema.columns WHERE table_schema = 'auth' AND column_name = 'user_number'").SingleAsync());
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_tables WHERE schemaname = 'orders'").SingleAsync());
        Assert.Equal(4, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM auth.users").SingleAsync());
        await migrator.MigrateAsync();
    }

    [Fact]
    public async Task Upgrade_from_R4_keeps_signed_balances_exactly_and_adds_an_empty_append_only_ledger()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(R4);

        // R4 wallets holding a positive, a zero and a negative balance (D-A109 keeps them exactly; no backfill).
        var hash = new Microsoft.AspNetCore.Identity.PasswordHasher<Shahm.Modules.Identity.Domain.ShahmUser>().HashPassword(null!, ApiClient.StrongPassword);
        var now = DateTimeOffset.UtcNow;
        var balances = new Dictionary<Guid, long> { [Guid.NewGuid()] = 4000, [Guid.NewGuid()] = 0, [Guid.NewGuid()] = -1001 };
        foreach (var (id, balance) in balances)
        {
            var name = "r4w_" + id.ToString("N")[..8];
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO auth.users (id, username, normalized_username, password_hash, security_stamp, lockout_enabled, access_failed_count, is_active, created_at, updated_at)
                VALUES ({id}, {name}, {name}, {hash}, {Guid.NewGuid().ToString("N")}, true, 0, true, {now}, {now})
                """);
            await db.Database.ExecuteSqlAsync($"INSERT INTO accounts.user_profiles VALUES ({id}, {"Fixture " + name}, {now})");
            await db.Database.ExecuteSqlAsync($"INSERT INTO accounts.captains (user_id, phone_number, created_at, updated_at) VALUES ({id}, '0791234567', {now}, {now})");
            await db.Database.ExecuteSqlAsync($"INSERT INTO finance.wallets (id, captain_user_id, balance_fils, created_at, updated_at) VALUES ({Guid.NewGuid()}, {id}, {balance}, {now}, {now})");
        }

        await migrator.MigrateAsync(R5);
        Assert.Equal([R1, R2, R3, R4, R5], await db.Database.GetAppliedMigrationsAsync());
        foreach (var (id, balance) in balances)
            Assert.Equal(balance, await db.Database.SqlQuery<long>($"SELECT balance_fils AS \"Value\" FROM finance.wallets WHERE captain_user_id = {id}").SingleAsync());
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM finance.wallet_entries").SingleAsync());

        var names = await db.Database.SqlQuery<string>($"""
            SELECT conname AS "Value" FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'finance'
            UNION SELECT indexname FROM pg_indexes WHERE schemaname = 'finance'
            """).ToListAsync();
        foreach (var name in new[] { "pk_wallet_recharges", "ck_wallet_recharges_amount_positive", "ck_wallet_recharges_transfer_method", "ck_wallet_recharges_reference_length",
                     "fk_wallet_recharges_wallet", "fk_wallet_recharges_confirmed_by", "pk_wallet_entries", "ck_wallet_entries_type", "ck_wallet_entries_recharge_shape",
                     "ck_wallet_entries_commission_shape", "ck_wallet_entries_adjustment_shape", "ck_wallet_entries_reason_length", "uq_wallet_entries_financial_effect",
                     "uq_wallet_entries_recharge", "uq_wallet_entries_commission_order", "ix_wallet_entries_wallet_created", "fk_wallet_entries_wallet",
                     "fk_wallet_entries_recharge", "fk_wallet_entries_order", "fk_wallet_entries_actor" })
            Assert.Contains(name, names);
        // There is no balance check constraint: negative balances are valid (D-A109).
        Assert.DoesNotContain(names, n => n.StartsWith("ck_wallets_", StringComparison.Ordinal));
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM information_schema.referential_constraints WHERE delete_rule = 'CASCADE'").SingleAsync());

        // Down to R4 drops only the ledger tables and keeps every balance.
        await migrator.MigrateAsync(R4);
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_tables WHERE schemaname = 'finance' AND tablename IN ('wallet_entries', 'wallet_recharges')").SingleAsync());
        foreach (var (id, balance) in balances)
            Assert.Equal(balance, await db.Database.SqlQuery<long>($"SELECT balance_fils AS \"Value\" FROM finance.wallets WHERE captain_user_id = {id}").SingleAsync());
        await migrator.MigrateAsync();
    }

    /// <summary>
    /// R5 → R6 (D-A110): existing recharges keep their transfer method, the column becomes optional while
    /// unknown values are still refused, and down to R5 restores NOT NULL once no NULL row remains.
    /// </summary>
    [Fact]
    public async Task Upgrade_from_R5_keeps_recharge_methods_and_makes_the_transfer_method_optional()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(R5);

        // One Captain with a wallet, one confirming Admin, and two R5 recharges that each carry a method.
        var hash = new Microsoft.AspNetCore.Identity.PasswordHasher<Shahm.Modules.Identity.Domain.ShahmUser>().HashPassword(null!, ApiClient.StrongPassword);
        var now = DateTimeOffset.UtcNow;
        var (captain, admin, wallet) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
        foreach (var id in new[] { captain, admin })
        {
            var name = "r5r_" + id.ToString("N")[..8];
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO auth.users (id, username, normalized_username, password_hash, security_stamp, lockout_enabled, access_failed_count, is_active, created_at, updated_at)
                VALUES ({id}, {name}, {name}, {hash}, {Guid.NewGuid().ToString("N")}, true, 0, true, {now}, {now})
                """);
            await db.Database.ExecuteSqlAsync($"INSERT INTO accounts.user_profiles VALUES ({id}, {"Fixture " + name}, {now})");
        }
        await db.Database.ExecuteSqlAsync($"INSERT INTO accounts.captains (user_id, phone_number, created_at, updated_at) VALUES ({captain}, '0791234567', {now}, {now})");
        await db.Database.ExecuteSqlAsync($"INSERT INTO finance.wallets (id, captain_user_id, balance_fils, created_at, updated_at) VALUES ({wallet}, {captain}, 0, {now}, {now})");
        var methods = new Dictionary<Guid, string> { [Guid.NewGuid()] = "cliq", [Guid.NewGuid()] = "bank_transfer" };
        foreach (var (id, method) in methods)
            await InsertRecharge(db, id, wallet, method, admin, now);

        await migrator.MigrateAsync(R6);
        Assert.Equal([R1, R2, R3, R4, R5, R6], await db.Database.GetAppliedMigrationsAsync());
        foreach (var (id, method) in methods)
            Assert.Equal(method, await db.Database.SqlQuery<string>($"SELECT transfer_method AS \"Value\" FROM finance.wallet_recharges WHERE id = {id}").SingleAsync());
        Assert.Equal("YES", await TransferMethodNullable(db));

        // A recharge without a method is accepted; an unknown method is still refused by the check.
        var withoutMethod = Guid.NewGuid();
        await InsertRecharge(db, withoutMethod, wallet, null, admin, now);
        var refused = await Assert.ThrowsAsync<Npgsql.PostgresException>(() => InsertRecharge(db, Guid.NewGuid(), wallet, "cash", admin, now));
        Assert.Equal("23514", refused.SqlState);
        Assert.Equal("ck_wallet_recharges_transfer_method", refused.ConstraintName);

        // Down to R5 is refused while a NULL row exists (the migration runs in one transaction, so R6 stays applied).
        await Assert.ThrowsAsync<Npgsql.PostgresException>(() => migrator.MigrateAsync(R5));
        Assert.Equal([R1, R2, R3, R4, R5, R6], await db.Database.GetAppliedMigrationsAsync());

        // With no NULL row left, down to R5 restores NOT NULL and keeps the existing methods.
        await db.Database.ExecuteSqlAsync($"DELETE FROM finance.wallet_recharges WHERE id = {withoutMethod}");
        await migrator.MigrateAsync(R5);
        Assert.Equal([R1, R2, R3, R4, R5], await db.Database.GetAppliedMigrationsAsync());
        Assert.Equal("NO", await TransferMethodNullable(db));
        foreach (var (id, method) in methods)
            Assert.Equal(method, await db.Database.SqlQuery<string>($"SELECT transfer_method AS \"Value\" FROM finance.wallet_recharges WHERE id = {id}").SingleAsync());
        var notNull = await Assert.ThrowsAsync<Npgsql.PostgresException>(() => InsertRecharge(db, Guid.NewGuid(), wallet, null, admin, now));
        Assert.Equal("23502", notNull.SqlState);
        await migrator.MigrateAsync();
    }

    /// <summary>
    /// R6 → R8: one settings row at 20% with no Admin is added, existing audit rows and wallets stay, the
    /// named constraints refuse a second row or an unsupported rate, and the script can run twice.
    /// </summary>
    [Fact]
    public async Task Upgrade_from_R6_adds_one_commission_setting_and_keeps_existing_rows()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(R6);
        var (audit, now) = (Guid.NewGuid(), DateTimeOffset.UtcNow);
        await db.Database.ExecuteSqlAsync($"INSERT INTO system.audit_events (id, event_type, outcome, changes, occurred_at) VALUES ({audit}, 'wallet.recharged', 'success', '{{}}'::jsonb, {now})");

        var reviewed = ReadSql("FinanceCommissionSettingsR8.idempotent.sql");
        await db.Database.ExecuteSqlRawAsync(reviewed);
        await db.Database.ExecuteSqlRawAsync(reviewed);

        Assert.Equal([R1, R2, R3, R4, R5, R6, R8], await db.Database.GetAppliedMigrationsAsync());
        Assert.Equal("1|2000|true", await db.Database.SqlQuery<string>(
            $"SELECT id || '|' || commission_rate_bps || '|' || (updated_by_user_id IS NULL) AS \"Value\" FROM finance.commission_settings").SingleAsync());
        Assert.Equal(1, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM system.audit_events WHERE id = {audit}").SingleAsync());

        async Task<string?> RefusedBy(FormattableString sql) => (await Assert.ThrowsAsync<Npgsql.PostgresException>(() => db.Database.ExecuteSqlAsync(sql))).ConstraintName;
        Assert.Equal("ck_commission_settings_singleton", await RefusedBy($"INSERT INTO finance.commission_settings VALUES (2, 2000, {now}, NULL)"));
        Assert.Equal("ck_commission_settings_rate", await RefusedBy($"UPDATE finance.commission_settings SET commission_rate_bps = 10001"));
        Assert.Equal("ck_commission_settings_rate", await RefusedBy($"UPDATE finance.commission_settings SET commission_rate_bps = -1"));
        Assert.Equal("fk_commission_settings_updated_by", await RefusedBy($"UPDATE finance.commission_settings SET updated_by_user_id = {Guid.NewGuid()}"));
    }

    /// <summary>
    /// R8 → R9 (D-A116): an order that existed before snapshots keeps every value and gets no commission:
    /// all three snapshot columns stay NULL (unknown, not zero), nothing is taken from the current rate, the
    /// order stays readable, and the named constraints refuse a partial or negative snapshot.
    /// </summary>
    [Fact]
    public async Task Upgrade_from_R8_keeps_existing_orders_with_no_commission_snapshot()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync();

        // A real order through the API, then back to R8: the row is what an R8 deployment holds today.
        var admin = await _factory.AdminAsync();
        var gov = await _factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await _factory.CreateAreaAsync(admin.AccessToken, gov, "استلام قديم");
        var destination = await _factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل قديم");
        var (merchantId, _, username) = await _factory.CreateMerchantAsync(admin.AccessToken, pickup);
        await _factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", admin.AccessToken, new { action = "enable", areaIds = new[] { destination } });
        await _factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{destination}", admin.AccessToken, new { deliveryFeeFils = 2500, isActive = true });
        using var client = _factory.Client();
        var merchant = await client.LoginAsync(username, ApiClient.StrongPassword, Shahm.Modules.Identity.Domain.ClientTypes.MerchantWeb);
        var quote = await _factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", merchant.AccessToken, new { destinationAreaId = destination }, key: "");
        var created = await _factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", merchant.AccessToken,
            new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = destination, goodsAmountFils = 12350 });
        Assert.True(created.Status == System.Net.HttpStatusCode.Created, created.Raw);
        var order = created.Body.GetProperty("orderId").GetGuid();
        await migrator.MigrateAsync(R8);

        FormattableString original = $"""
            SELECT md5(concat_ws('|', id, order_number, merchant_id, created_by_user_id, pickup_location_id, destination_area_id, quote_id, order_kind, status,
                merchant_name_snapshot, pickup_point_snapshot, destination_label_snapshot, customer_name, customer_phone, delivery_notes,
                delivery_fee_fils, goods_amount_fils, created_at, updated_at)) AS "Value" FROM orders.orders WHERE id = {order}
            """;
        var before = await db.Database.SqlQuery<string>(original).SingleAsync();
        await db.Database.ExecuteSqlAsync($"UPDATE finance.commission_settings SET commission_rate_bps = 3000");

        var reviewed = ReadSql("OrdersCommissionSnapshotR9.idempotent.sql");
        await db.Database.ExecuteSqlRawAsync(reviewed);
        await db.Database.ExecuteSqlRawAsync(reviewed);

        Assert.Equal([R1, R2, R3, R4, R5, R6, R8, R9], await db.Database.GetAppliedMigrationsAsync());
        Assert.Equal(before, await db.Database.SqlQuery<string>(original).SingleAsync());
        Assert.Equal(1, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM orders.orders").SingleAsync());
        Assert.Equal("true|true|true", await db.Database.SqlQuery<string>($"""
            SELECT (commission_rate_bps_snapshot IS NULL) || '|' || (commission_amount_fils_snapshot IS NULL) || '|' || (commission_rate_effective_from_snapshot IS NULL) AS "Value"
            FROM orders.orders WHERE id = {order}
            """).SingleAsync());

        // The legacy order stays readable through the unchanged API.
        var read = await _factory.CallAsync(HttpMethod.Get, $"/api/v1/merchant/orders/{order}", merchant.AccessToken);
        Assert.Equal(System.Net.HttpStatusCode.OK, read.Status);
        Assert.Equal(12350, read.Body.GetProperty("goodsAmountFils").GetInt64());

        // The legacy-order report query: open orders without a snapshot, by status (OrderStatuses.Terminal = delivered, cancelled).
        Assert.Equal("pending_dispatch:1", await db.Database.SqlQuery<string>($"""
            SELECT status || ':' || count(*) AS "Value" FROM orders.orders
            WHERE commission_rate_bps_snapshot IS NULL AND status NOT IN ('delivered', 'cancelled') GROUP BY status
            """).SingleAsync());

        async Task<string?> RefusedBy(FormattableString sql) => (await Assert.ThrowsAsync<Npgsql.PostgresException>(() => db.Database.ExecuteSqlAsync(sql))).ConstraintName;
        var at = DateTimeOffset.UtcNow;
        Assert.Equal("ck_orders_commission_snapshot_complete", await RefusedBy($"UPDATE orders.orders SET commission_rate_bps_snapshot = 2000 WHERE id = {order}"));
        Assert.Equal("ck_orders_commission_snapshot_complete", await RefusedBy(
            $"UPDATE orders.orders SET commission_rate_bps_snapshot = 2000, commission_amount_fils_snapshot = 500 WHERE id = {order}"));
        Assert.Equal("ck_orders_commission_amount_non_negative", await RefusedBy(
            $"UPDATE orders.orders SET commission_rate_bps_snapshot = 2000, commission_amount_fils_snapshot = -1, commission_rate_effective_from_snapshot = {at} WHERE id = {order}"));
        Assert.Equal("ck_orders_commission_rate_non_negative", await RefusedBy(
            $"UPDATE orders.orders SET commission_rate_bps_snapshot = -1, commission_amount_fils_snapshot = 0, commission_rate_effective_from_snapshot = {at} WHERE id = {order}"));

        // Down to R8 keeps the order but drops the snapshot columns: destructive for snapshots taken after R9.
        await migrator.MigrateAsync(R8);
        Assert.Equal(before, await db.Database.SqlQuery<string>(original).SingleAsync());
        Assert.Equal(0, await db.Database.SqlQuery<int>(
            $"SELECT count(*)::int AS \"Value\" FROM information_schema.columns WHERE table_schema = 'orders' AND column_name LIKE 'commission%'").SingleAsync());
        await migrator.MigrateAsync();
    }

    /// <summary>
    /// R9 → R10 (D-A116, review F-01): the reviewed script adds only the immutability trigger and can run
    /// twice; existing snapshot values are untouched. Down removes only the trigger: the snapshot values
    /// stay, and the columns become updatable again (so Down is a development rollback, not a production one).
    /// </summary>
    [Fact]
    public async Task R10_adds_only_the_snapshot_protection_and_down_keeps_every_value()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync();

        var admin = await _factory.AdminAsync();
        var gov = await _factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await _factory.CreateAreaAsync(admin.AccessToken, gov, "استلام محمي");
        var destination = await _factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل محمي");
        var (merchantId, _, username) = await _factory.CreateMerchantAsync(admin.AccessToken, pickup);
        await _factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", admin.AccessToken, new { action = "enable", areaIds = new[] { destination } });
        await _factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{destination}", admin.AccessToken, new { deliveryFeeFils = 2500, isActive = true });
        using var client = _factory.Client();
        var merchant = await client.LoginAsync(username, ApiClient.StrongPassword, Shahm.Modules.Identity.Domain.ClientTypes.MerchantWeb);
        var quote = await _factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", merchant.AccessToken, new { destinationAreaId = destination }, key: "");
        var created = await _factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", merchant.AccessToken,
            new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = destination });
        Assert.True(created.Status == System.Net.HttpStatusCode.Created, created.Raw);
        var order = created.Body.GetProperty("orderId").GetGuid();

        FormattableString snapshot = $"""
            SELECT commission_rate_bps_snapshot || '|' || commission_amount_fils_snapshot || '|' || commission_rate_effective_from_snapshot AS "Value"
            FROM orders.orders WHERE id = {order}
            """;
        var stored = await db.Database.SqlQuery<string>(snapshot).SingleAsync();
        FormattableString triggers = $"SELECT count(*)::int AS \"Value\" FROM pg_trigger WHERE tgname = 'trg_orders_commission_snapshot_immutable'";

        // Down to R9: only the trigger goes; the values stay.
        await migrator.MigrateAsync(R9);
        Assert.Equal(0, await db.Database.SqlQuery<int>(triggers).SingleAsync());
        Assert.Equal(stored, await db.Database.SqlQuery<string>(snapshot).SingleAsync());

        // The reviewed script, twice: protection back, values unchanged, a change refused.
        var reviewed = ReadSql("OrdersCommissionSnapshotImmutableR10.idempotent.sql");
        await db.Database.ExecuteSqlRawAsync(reviewed);
        await db.Database.ExecuteSqlRawAsync(reviewed);
        Assert.Equal([R1, R2, R3, R4, R5, R6, R8, R9, R10], await db.Database.GetAppliedMigrationsAsync());
        Assert.Equal(1, await db.Database.SqlQuery<int>(triggers).SingleAsync());
        Assert.Equal(stored, await db.Database.SqlQuery<string>(snapshot).SingleAsync());
        var refused = await Assert.ThrowsAsync<Npgsql.PostgresException>(() =>
            db.Database.ExecuteSqlAsync($"UPDATE orders.orders SET commission_amount_fils_snapshot = 0 WHERE id = {order}"));
        Assert.Equal(("23514", "ck_orders_commission_snapshot_immutable"), (refused.SqlState, refused.ConstraintName));
    }

    /// <summary>Writes one recharge row with plain SQL, as an existing deployment would hold it.</summary>
    private static Task<int> InsertRecharge(ShahmDbContext db, Guid id, Guid wallet, string? method, Guid admin, DateTimeOffset at) =>
        db.Database.ExecuteSqlAsync($"""
            INSERT INTO finance.wallet_recharges (id, wallet_id, amount_fils, transfer_method, external_reference, confirmed_by_user_id, confirmed_at)
            VALUES ({id}, {wallet}, 1000, {method}, NULL, {admin}, {at})
            """);

    /// <summary>information_schema's YES/NO for whether finance.wallet_recharges.transfer_method accepts NULL.</summary>
    private static Task<string> TransferMethodNullable(ShahmDbContext db) =>
        db.Database.SqlQuery<string>($"""
            SELECT is_nullable::text AS "Value" FROM information_schema.columns
            WHERE table_schema = 'finance' AND table_name = 'wallet_recharges' AND column_name = 'transfer_method'
            """).SingleAsync();

    private static string Normalize(string sql) => sql.TrimStart('﻿').Replace("\r\n", "\n").TrimEnd('\n');

    private static string ReadSql(string name)
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !Directory.Exists(Path.Combine(dir.FullName, "shahm", "Platform", "Persistence", "Migrations", "sql")))
            dir = dir.Parent;
        Assert.NotNull(dir);
        return File.ReadAllText(Path.Combine(dir!.FullName, "shahm", "Platform", "Persistence", "Migrations", "sql", name));
    }

    /// <summary>The seed statement as shipped in the reviewed SQL (extracted, so the test runs the real text).</summary>
    private static string SeedSql()
    {
        var sql = ReadSql("CatalogueMerchantsPricingR2.idempotent.sql");
        var start = sql.IndexOf("INSERT INTO reference.merchant_categories", StringComparison.Ordinal);
        var end = sql.IndexOf("ON CONFLICT DO NOTHING;", start, StringComparison.Ordinal) + "ON CONFLICT DO NOTHING;".Length;
        return sql[start..end];
    }
}
