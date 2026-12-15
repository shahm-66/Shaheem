using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Platform.Persistence;

namespace Shahm.IntegrationTests;

/// <summary>
/// Migration safety for R2 to R12: upgrades from R1, R2, R3, R4, R5, R6, C1, C2, R7, R8 and R9 databases with existing rows, the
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
    private const string C1 = "20261211224107_DispatchPrivateOfferC1";
    private const string C2 = "20261211230538_OrderArrivalCancellationC2";
    private const string R7 = "20261211232742_OrdersAdminExternalR7";
    private const string R8 = "20261213111421_CaptainNumberR8";
    private const string R9 = "20261214145315_GovernorateCatalogueR9";
    private const string R10 = "20261215123811_PickupSourceR10";
    private const string R11 = "20261215144258_OrderWriteGuardR11";
    private const string R12 = "20261215163429_OrderWriteGuardHardeningR12";

    // The database is created but not migrated by the factory: each test drives the migrator itself.
    private readonly ShahmApiFactory _factory = new();

    public async ValueTask InitializeAsync()
    {
        await _factory.InitializeAsync();
        // Start every test from an empty schema by rolling the factory's full migration back to nothing.
        using var scope = _factory.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<ShahmDbContext>().GetService<IMigrator>().MigrateAsync("0");
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
    }

    public ValueTask DisposeAsync() => _factory.DisposeAsync();

    [Fact]
    public async Task Upgrade_from_R1_keeps_existing_rows_and_adds_the_R2_schema_and_seed()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(R1);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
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

        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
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
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        await migrator.MigrateAsync(R1);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_namespace WHERE nspname IN ('reference', 'pricing') AND EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = pg_namespace.oid)").SingleAsync());
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_proc WHERE proname IN ('normalize_area_name', 'areas_enforce_single_level')").SingleAsync());
        await migrator.MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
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
        var c1 = migrator.GenerateScript(R6, C1, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(c1), Normalize(ReadSql("DispatchPrivateOfferC1.idempotent.sql")));
        var c2 = migrator.GenerateScript(C1, C2, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(c2), Normalize(ReadSql("OrderArrivalCancellationC2.idempotent.sql")));
        var r7 = migrator.GenerateScript(C2, R7, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(r7), Normalize(ReadSql("OrdersAdminExternalR7.idempotent.sql")));
        var r8 = migrator.GenerateScript(R7, R8, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(r8), Normalize(ReadSql("CaptainNumberR8.idempotent.sql")));
        var r9 = migrator.GenerateScript(R8, R9, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(r9), Normalize(ReadSql("GovernorateCatalogueR9.idempotent.sql")));
        var r10 = migrator.GenerateScript(R9, R10, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(r10), Normalize(ReadSql("PickupSourceR10.idempotent.sql")));
        var r11 = migrator.GenerateScript(R10, R11, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(r11), Normalize(ReadSql("OrderWriteGuardR11.idempotent.sql")));
        var r12 = migrator.GenerateScript(R11, R12, MigrationsSqlGenerationOptions.Idempotent);
        Assert.Equal(Normalize(r12), Normalize(ReadSql("OrderWriteGuardHardeningR12.idempotent.sql")));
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
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated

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

        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal([R1, R2, R3, R4, R5, R6, C1, C2, R7, R8, R9, R10, R11, R12], await db.Database.GetAppliedMigrationsAsync());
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
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_tables WHERE tablename = 'captain_registration_requests'").SingleAsync());
        Assert.Equal(3, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM auth.users").SingleAsync());
        await migrator.MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
    }

    [Fact]
    public async Task Upgrade_from_R3_numbers_existing_users_in_creation_order_and_continues_the_sequence()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(R3);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated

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

        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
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
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM information_schema.columns WHERE table_schema = 'auth' AND column_name = 'user_number'").SingleAsync());
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_tables WHERE schemaname = 'orders'").SingleAsync());
        Assert.Equal(4, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM auth.users").SingleAsync());
        await migrator.MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
    }

    [Fact]
    public async Task Upgrade_from_R4_keeps_signed_balances_exactly_and_adds_an_empty_append_only_ledger()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(R4);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated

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

        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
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
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_tables WHERE schemaname = 'finance' AND tablename IN ('wallet_entries', 'wallet_recharges')").SingleAsync());
        foreach (var (id, balance) in balances)
            Assert.Equal(balance, await db.Database.SqlQuery<long>($"SELECT balance_fils AS \"Value\" FROM finance.wallets WHERE captain_user_id = {id}").SingleAsync());
        await migrator.MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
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
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated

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

        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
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
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal([R1, R2, R3, R4, R5, R6], await db.Database.GetAppliedMigrationsAsync());

        // With no NULL row left, down to R5 restores NOT NULL and keeps the existing methods.
        await db.Database.ExecuteSqlAsync($"DELETE FROM finance.wallet_recharges WHERE id = {withoutMethod}");
        await migrator.MigrateAsync(R5);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal([R1, R2, R3, R4, R5], await db.Database.GetAppliedMigrationsAsync());
        Assert.Equal("NO", await TransferMethodNullable(db));
        foreach (var (id, method) in methods)
            Assert.Equal(method, await db.Database.SqlQuery<string>($"SELECT transfer_method AS \"Value\" FROM finance.wallet_recharges WHERE id = {id}").SingleAsync());
        var notNull = await Assert.ThrowsAsync<Npgsql.PostgresException>(() => InsertRecharge(db, Guid.NewGuid(), wallet, null, admin, now));
        Assert.Equal("23502", notNull.SqlState);
        await migrator.MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
    }

    /// <summary>
    /// R6 → C1 (D-A117): an existing order and an R4-shape assignment written before dispatch survive
    /// unchanged (new columns NULL), the dispatch tables and partial unique indexes are added, and down
    /// to R6 removes only the C1 objects.
    /// </summary>
    [Fact]
    public async Task Upgrade_from_R6_keeps_orders_and_assignments_and_adds_dispatch_tables()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated

        // An order created through the API at the latest version, then the database is taken back to R6.
        var (admin, orderId) = await CreateOrderAsync();
        var captain = await _factory.CallAsync(HttpMethod.Post, "/api/v1/admin/captains", admin.AccessToken,
            new { username = ApiClient.NewUsername("c1m"), password = ApiClient.StrongPassword, fullName = "كابتن ترحيل", phoneNumber = "0791234567" });
        var captainId = captain.Body.GetProperty("userId").GetGuid();

        await migrator.MigrateAsync(R6);

        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_tables WHERE schemaname = 'dispatch' OR (schemaname, tablename) IN (('orders', 'order_events'), ('tracking', 'captain_latest_locations'))").SingleAsync());
        var assignedAt = new DateTimeOffset(2026, 12, 6, 10, 0, 0, TimeSpan.Zero);
        var legacy = Guid.NewGuid();
        await db.Database.ExecuteSqlAsync($"INSERT INTO orders.order_assignments (id, order_id, captain_user_id, assigned_at) VALUES ({legacy}, {orderId}, {captainId}, {assignedAt})");

        await migrator.MigrateAsync(C1);

        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal([R1, R2, R3, R4, R5, R6, C1], await db.Database.GetAppliedMigrationsAsync());
        var kept = await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM orders.order_assignments
            WHERE id = {legacy} AND order_id = {orderId} AND captain_user_id = {captainId} AND assigned_at = {assignedAt}
              AND ended_at IS NULL AND offer_id IS NULL AND start_reason IS NULL AND actor_user_id IS NULL
            """).SingleAsync();
        Assert.Equal(1, kept);
        Assert.Equal(0L, await db.Database.SqlQuery<long>($"SELECT goods_amount_fils AS \"Value\" FROM orders.orders WHERE id = {orderId}").SingleAsync());
        var names = await db.Database.SqlQuery<string>($"""
            SELECT conname AS "Value" FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname IN ('orders', 'dispatch', 'tracking')
            UNION SELECT indexname FROM pg_indexes WHERE schemaname IN ('orders', 'dispatch', 'tracking')
            """).ToListAsync();
        foreach (var name in new[] { "pk_order_offers", "uq_order_offers_open_order", "ck_order_offers_status", "ck_order_offers_mode", "fk_order_offers_order",
                     "uq_order_assignments_active_captain", "uq_order_assignments_offer", "fk_order_assignments_offer", "ck_order_assignments_start_reason",
                     "pk_order_events", "ck_order_events_type", "fk_order_events_order", "pk_captain_latest_locations", "fk_captain_latest_locations_session" })
            Assert.Contains(name, names);
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM information_schema.referential_constraints WHERE delete_rule = 'CASCADE'").SingleAsync());
        // The legacy live assignment already counts: the Captain cannot hold a second one.
        var second = await Assert.ThrowsAsync<Npgsql.PostgresException>(() => db.Database.ExecuteSqlAsync(
            $"INSERT INTO orders.order_assignments (id, order_id, captain_user_id, assigned_at) VALUES ({Guid.NewGuid()}, {orderId}, {captainId}, {assignedAt})"));
        Assert.Equal("23505", second.SqlState);

        // Down to R6 removes only the C1 objects; the order and the assignment stay.
        await migrator.MigrateAsync(R6);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_tables WHERE schemaname = 'dispatch' OR (schemaname, tablename) IN (('orders', 'order_events'), ('tracking', 'captain_latest_locations'))").SingleAsync());
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM information_schema.columns WHERE table_schema = 'orders' AND table_name = 'order_assignments' AND column_name = 'offer_id'").SingleAsync());
        Assert.Equal(1, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM orders.order_assignments WHERE id = {legacy}").SingleAsync());
        await db.Database.ExecuteSqlAsync($"UPDATE orders.order_assignments SET ended_at = assigned_at WHERE id = {legacy}");
        await migrator.MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
    }

    /// <summary>A Merchant order created through the API at the latest version; returns the Admin session and the order id.</summary>
    private async Task<(SignedIn Admin, Guid OrderId)> CreateOrderAsync()
    {
        var admin = await _factory.AdminAsync();
        var gov = await _factory.CreateGovernorateAsync(admin.AccessToken);
        var pickup = await _factory.CreateAreaAsync(admin.AccessToken, gov, "استلام " + Guid.NewGuid().ToString("N")[..6]);
        var destination = await _factory.CreateAreaAsync(admin.AccessToken, gov, "توصيل " + Guid.NewGuid().ToString("N")[..6]);
        var (merchantId, _, merchantName) = await _factory.CreateMerchantAsync(admin.AccessToken, pickup);
        Assert.Equal(System.Net.HttpStatusCode.OK, (await _factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/coverage", admin.AccessToken, new { action = "enable", areaIds = new[] { destination } })).Status);
        Assert.Equal(System.Net.HttpStatusCode.OK, (await _factory.CallAsync(HttpMethod.Put, $"/api/v1/admin/merchants/{merchantId}/pricing/{destination}", admin.AccessToken, new { deliveryFeeFils = 2000, isActive = true })).Status);
        using var client = _factory.Client();
        var merchant = await client.LoginAsync(merchantName, ApiClient.StrongPassword, Shahm.Modules.Identity.Domain.ClientTypes.MerchantWeb);
        var quote = await _factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/delivery-quotes", merchant.AccessToken, new { destinationAreaId = destination }, key: "");
        var order = await _factory.CallAsync(HttpMethod.Post, "/api/v1/merchant/orders", merchant.AccessToken,
            new { quoteId = quote.Body.GetProperty("quoteId").GetGuid(), destinationAreaId = destination, goodsAmountFils = 0 });
        return (admin, order.Body.GetProperty("orderId").GetGuid());
    }

    /// <summary>
    /// C1 → C2 (D-A117): an order stored as cancelled before C2 gets its cancellation time from its last
    /// update, the arrival and cancellation constraints hold, and down to C1 refuses once C2 history exists.
    /// </summary>
    [Fact]
    public async Task Upgrade_from_C1_backfills_cancelled_orders_and_adds_arrival_and_cancellation()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        var (_, orderId) = await CreateOrderAsync();

        await migrator.MigrateAsync(C1);

        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM information_schema.columns WHERE table_schema = 'orders' AND table_name = 'orders' AND column_name IN ('pickup_arrived_at', 'cancelled_at')").SingleAsync());
        var updatedAt = new DateTimeOffset(2026, 12, 11, 9, 30, 0, TimeSpan.Zero);
        await db.Database.ExecuteSqlAsync($"UPDATE orders.orders SET status = 'cancelled', updated_at = {updatedAt} WHERE id = {orderId}");

        await migrator.MigrateAsync(C2);

        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal([R1, R2, R3, R4, R5, R6, C1, C2], await db.Database.GetAppliedMigrationsAsync());
        Assert.Equal(updatedAt, await db.Database.SqlQuery<DateTimeOffset>($"SELECT cancelled_at AS \"Value\" FROM orders.orders WHERE id = {orderId}").SingleAsync());
        var names = await db.Database.SqlQuery<string>($"SELECT conname AS \"Value\" FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'orders'").ToListAsync();
        foreach (var name in new[] { "ck_orders_cancelled_at", "ck_orders_cancel_before_arrival", "ck_orders_arrival_after_created", "ck_orders_cancelled_after_created", "ck_order_events_type" })
            Assert.Contains(name, names);
        // A cancelled order can never also carry an arrival, and a cancellation time needs the cancelled status.
        var both = await Assert.ThrowsAsync<Npgsql.PostgresException>(() => db.Database.ExecuteSqlAsync($"UPDATE orders.orders SET pickup_arrived_at = {updatedAt} WHERE id = {orderId}"));
        Assert.Equal("23514", both.SqlState);
        var orphan = await Assert.ThrowsAsync<Npgsql.PostgresException>(() => db.Database.ExecuteSqlAsync($"UPDATE orders.orders SET status = 'pending_dispatch' WHERE id = {orderId}"));
        Assert.Equal("23514", orphan.SqlState);

        // With C2 history, down to C1 refuses instead of deleting it; without it, down succeeds.
        await db.Database.ExecuteSqlAsync($"INSERT INTO orders.order_events (id, order_id, event_type, occurred_at) VALUES ({Guid.NewGuid()}, {orderId}, 'order_cancelled', {updatedAt})");
        await Assert.ThrowsAsync<Npgsql.PostgresException>(() => migrator.MigrateAsync(C1));
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        await db.Database.ExecuteSqlAsync($"DELETE FROM orders.order_events WHERE order_id = {orderId} AND event_type = 'order_cancelled'");
        await migrator.MigrateAsync(C1);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal("cancelled", await db.Database.SqlQuery<string>($"SELECT status AS \"Value\" FROM orders.orders WHERE id = {orderId}").SingleAsync());
        await migrator.MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
    }

    /// <summary>
    /// C2 → R7 (D-A114/D-A116): an existing order becomes a Merchant portal order with every external column
    /// NULL, the origin and shape checks hold, and down to C2 refuses once an Admin external order exists.
    /// </summary>
    [Fact]
    public async Task Upgrade_from_C2_marks_existing_orders_merchant_portal_and_enforces_the_external_shape()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        var (_, orderId) = await CreateOrderAsync();

        await migrator.MigrateAsync(C2);

        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM information_schema.columns WHERE table_schema = 'orders' AND table_name = 'orders' AND column_name = 'origin'").SingleAsync());
        await migrator.MigrateAsync(R7);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal([R1, R2, R3, R4, R5, R6, C1, C2, R7], await db.Database.GetAppliedMigrationsAsync());
        Assert.Equal("merchant_portal", await db.Database.SqlQuery<string>($"SELECT origin AS \"Value\" FROM orders.orders WHERE id = {orderId}").SingleAsync());
        Assert.Equal(1, await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM orders.orders WHERE id = {orderId} AND destination_point IS NULL AND destination_address_text IS NULL
              AND destination_building_details IS NULL AND destination_place_id IS NULL AND zone_review_confirmed_at IS NULL
            """).SingleAsync());
        var names = await db.Database.SqlQuery<string>($"SELECT conname AS \"Value\" FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'orders'").ToListAsync();
        foreach (var name in new[] { "ck_orders_origin", "ck_orders_admin_external_shape", "ck_orders_destination_address_not_blank", "ck_orders_destination_building_not_blank" })
            Assert.Contains(name, names);
        Assert.Equal(1, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_indexes WHERE schemaname = 'orders' AND indexname = 'ix_orders_origin_created_at'").SingleAsync());

        // A Merchant order cannot carry an exact destination; an external order needs a point, a review time,
        // no goods amount, and address plus building details within 500 characters (code points) together.
        async Task Rejected(FormattableString sql) =>
            Assert.Equal("23514", (await Assert.ThrowsAsync<Npgsql.PostgresException>(() => db.Database.ExecuteSqlAsync(sql))).SqlState);
        var now = DateTimeOffset.UtcNow;
        await Rejected($"UPDATE orders.orders SET destination_address_text = 'عنوان' WHERE id = {orderId}");
        await Rejected($"UPDATE orders.orders SET origin = 'admin_external' WHERE id = {orderId}");
        await Rejected($"UPDATE orders.orders SET origin = 'other' WHERE id = {orderId}");
        await Rejected($"""
            UPDATE orders.orders SET origin = 'admin_external', destination_point = 'SRID=4326;POINT(35.9 31.95)'::geography,
              zone_review_confirmed_at = {now}, destination_address_text = {new string('ع', 300)}, destination_building_details = {new string('ب', 201)},
              goods_amount_fils = NULL WHERE id = {orderId}
            """);
        await Rejected($"""
            UPDATE orders.orders SET origin = 'admin_external', destination_point = 'SRID=4326;POINT(35.9 31.95)'::geography,
              zone_review_confirmed_at = {now}, destination_building_details = '   ', goods_amount_fils = NULL WHERE id = {orderId}
            """);
        // 250 emoji (two UTF-16 units each) plus 250 letters is exactly 500 characters and is accepted.
        await db.Database.ExecuteSqlAsync($"""
            UPDATE orders.orders SET origin = 'admin_external', destination_point = 'SRID=4326;POINT(35.9 31.95)'::geography,
              zone_review_confirmed_at = {now}, destination_address_text = {string.Concat(Enumerable.Repeat("🏠", 250))},
              destination_building_details = {new string('ب', 250)}, goods_amount_fils = NULL WHERE id = {orderId}
            """);

        // With an external order, down to C2 refuses instead of dropping its destination; without one, down succeeds.
        await Assert.ThrowsAsync<Npgsql.PostgresException>(() => migrator.MigrateAsync(C2));
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        await db.Database.ExecuteSqlAsync($"""
            UPDATE orders.orders SET origin = 'merchant_portal', destination_point = NULL, destination_address_text = NULL,
              destination_building_details = NULL, zone_review_confirmed_at = NULL WHERE id = {orderId}
            """);
        await migrator.MigrateAsync(C2);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        await migrator.MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
    }

    /// <summary>
    /// R7 → R8 (D-A120): existing Captains are numbered by approval time, or by roster creation when no approval was
    /// recorded, with the user id breaking ties; the sequence continues after them. Runs the reviewed SQL file twice,
    /// so the operator's script is what is tested and a second run changes nothing.
    /// </summary>
    [Fact]
    public async Task Upgrade_from_R7_numbers_existing_captains_by_approval_and_continues_the_sequence()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(R7);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated

        var t0 = new DateTimeOffset(2026, 12, 1, 8, 0, 0, TimeSpan.Zero);
        var admin = Guid.Parse("00000000-0000-4000-8000-0000000000ff");
        async Task<Guid> AddAsync(string name, int tail, DateTimeOffset createdAt, DateTimeOffset? decidedAt, string? status)
        {
            var id = tail == 0xff ? admin : Guid.Parse($"00000000-0000-4000-8000-0000000000{tail:x2}");
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO auth.users (id, username, normalized_username, password_hash, security_stamp, lockout_enabled, access_failed_count, is_active, created_at, updated_at)
                VALUES ({id}, {name}, {name}, 'x', 'x', true, 0, true, {createdAt}, {createdAt})
                """);
            if (status is not null)
                await db.Database.ExecuteSqlAsync($"""
                    INSERT INTO accounts.captain_registration_requests (id, user_id, full_name, phone_number, status, submitted_at, reviewed_by_user_id, decided_at, submission_operation_id, submission_fingerprint, proof_digest)
                    VALUES ({Guid.NewGuid()}, {id}, {name}, '0791234567', {status}, {createdAt}, {(status == "pending" ? null : admin)}, {decidedAt}, {Guid.NewGuid()}, {new string('a', 64)}, {new string('b', 64)})
                    """);
            if (status is null or "approved" && tail != 0xff)
            {
                await db.Database.ExecuteSqlAsync($"INSERT INTO accounts.user_profiles VALUES ({id}, {name}, {createdAt})");
                await db.Database.ExecuteSqlAsync($"INSERT INTO accounts.captains (user_id, phone_number, created_at, updated_at) VALUES ({id}, '0791234567', {createdAt}, {createdAt})");
            }
            return id;
        }
        await AddAsync("r7_admin", 0xff, t0.AddDays(-9), null, null);
        await db.Database.ExecuteSqlAsync($"DELETE FROM accounts.captains WHERE user_id = {admin}");
        // Inserted out of order. The late approval was created first, so creation time alone would number it 1.
        var late = await AddAsync("r7_late", 0x10, t0, t0.AddDays(5), "approved");
        var tieHigh = await AddAsync("r7_tie_high", 0x22, t0.AddDays(2), null, null);
        var tieLow = await AddAsync("r7_tie_low", 0x21, t0.AddDays(1), t0.AddDays(2), "approved");
        var direct = await AddAsync("r7_direct", 0x30, t0.AddDays(1), null, null);
        await AddAsync("r7_pending", 0x40, t0, null, "pending");
        await AddAsync("r7_rejected", 0x41, t0, t0.AddDays(1), "rejected");

        // A raw command: EF would read the braces of the script as parameters.
        await db.Database.OpenConnectionAsync();
        async Task RunScriptAsync()
        {
            await using var command = db.Database.GetDbConnection().CreateCommand();
            command.CommandText = ReadSql("CaptainNumberR8.idempotent.sql").TrimStart('\uFEFF');
            await command.ExecuteNonQueryAsync();
        }
        async Task<long[]> NumbersAsync()
        {
            var numbers = new List<long>();
            foreach (var id in new[] { direct, tieLow, tieHigh, late })
                numbers.Add(await db.Database.SqlQuery<long>($"SELECT captain_number AS \"Value\" FROM accounts.captains WHERE user_id = {id}").SingleAsync());
            return [.. numbers];
        }
        await RunScriptAsync();
        Assert.Equal([R1, R2, R3, R4, R5, R6, C1, C2, R7, R8], await db.Database.GetAppliedMigrationsAsync());
        Assert.Equal(new long[] { 1, 2, 3, 4 }, await NumbersAsync());
        await RunScriptAsync();
        Assert.Equal(new long[] { 1, 2, 3, 4 }, await NumbersAsync());

        // The next Captain continues after the backfill; only positive, unique, present numbers are accepted.
        var next = await AddAsync("r8_next", 0x50, t0.AddDays(9), null, null);
        Assert.Equal(5, await db.Database.SqlQuery<long>($"SELECT captain_number AS \"Value\" FROM accounts.captains WHERE user_id = {next}").SingleAsync());
        async Task RejectedAsync(string state, FormattableString sql) =>
            Assert.Equal(state, (await Assert.ThrowsAsync<Npgsql.PostgresException>(() => db.Database.ExecuteSqlAsync(sql))).SqlState);
        await RejectedAsync("23505", $"UPDATE accounts.captains SET captain_number = 1 WHERE user_id = {next}");
        await RejectedAsync("23514", $"UPDATE accounts.captains SET captain_number = 0 WHERE user_id = {next}");
        await RejectedAsync("23502", $"UPDATE accounts.captains SET captain_number = NULL WHERE user_id = {next}");

        // Down keeps the Captains; up again issues the same numbers to the same people.
        await migrator.MigrateAsync(R7);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal(5, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM accounts.captains").SingleAsync());
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM pg_sequences WHERE sequencename = 'captain_number_seq'").SingleAsync());
        await migrator.MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal(new long[] { 1, 2, 3, 4 }, await NumbersAsync());
    }

    /// <summary>The twelve governorates of D-A125 in the product's order, as the R9 seed defines them.</summary>
    private static readonly string[] SeededNames =
        ["عمّان", "إربد", "الزرقاء", "البلقاء", "مادبا", "جرش", "عجلون", "المفرق", "الكرك", "الطفيلة", "معان", "العقبة"];

    /// <summary>Runs one reviewed SQL file as a raw command (EF would read the script's braces as parameters).</summary>
    private static async Task RunSqlFileAsync(ShahmDbContext db, string file)
    {
        await db.Database.OpenConnectionAsync();
        await using var command = db.Database.GetDbConnection().CreateCommand();
        command.CommandText = ReadSql(file).TrimStart('\uFEFF');
        await command.ExecuteNonQueryAsync();
    }

    /// <summary>Governorates as (sort order, id, Arabic name), seeded first in order, then the others by name.</summary>
    private static async Task<List<(int? Sort, Guid Id, string Name)>> GovernoratesAsync(ShahmDbContext db)
    {
        var rows = await db.Database.SqlQuery<GovernorateRow>(
            $"SELECT sort_order AS \"Sort\", id AS \"Id\", name_ar AS \"Name\" FROM reference.governorates ORDER BY sort_order NULLS LAST, name_ar").ToListAsync();
        return [.. rows.Select(r => (r.Sort, r.Id, r.Name))];
    }

    private sealed record GovernorateRow(int? Sort, Guid Id, string Name);

    /// <summary>
    /// A fresh database (D-A125): the full migration chain seeds exactly the twelve governorates, active, in the
    /// product's order, with the fixed IDs of <c>GovernorateSeed</c> and no English name.
    /// </summary>
    [Fact]
    public async Task Fresh_database_seeds_the_twelve_governorates_in_order_with_fixed_ids()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        await db.GetService<IMigrator>().MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal([R9, R10, R11, R12], (await db.Database.GetAppliedMigrationsAsync()).TakeLast(4)); // R10 to R12 follow R9

        var rows = await GovernoratesAsync(db);
        Assert.Equal(SeededNames, rows.Select(r => r.Name));
        Assert.Equal(Enumerable.Range(1, 12).Select(i => (int?)i), rows.Select(r => r.Sort));
        Assert.Equal(Shahm.Modules.Catalogue.Infrastructure.GovernorateSeed.Governorates.Select(g => g.Id), rows.Select(r => r.Id));
        Assert.Equal(12, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM reference.governorates WHERE is_active AND name_en IS NULL").SingleAsync());
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM reference.areas").SingleAsync());
    }

    /// <summary>
    /// R8 → R9 with existing data: a governorate typed by an Admin as «عمان» (no shadda) is the seeded «عمّان»; it keeps
    /// its ID, spelling, status and areas and only gets position 1. A governorate with another name is left unordered.
    /// The other eleven are inserted. The reviewed SQL file runs twice and the second run changes nothing. The new
    /// constraints hold; Down keeps every row; Up again restores the same positions.
    /// </summary>
    [Fact]
    public async Task Upgrade_from_R8_reconciles_existing_governorates_and_seeds_the_rest()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(R8);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated

        var now = DateTimeOffset.UtcNow;
        var amman = Guid.Parse("00000000-0000-4000-8000-00000000a001");
        var other = Guid.Parse("00000000-0000-4000-8000-00000000a002");
        var area = Guid.Parse("00000000-0000-4000-8000-00000000a003");
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO reference.governorates (id, name_ar, name_en, is_active, created_at, updated_at)
            VALUES ({amman}, 'عمان', 'Amman (typed)', false, {now}, {now}), ({other}, 'محافظة تجريبية', NULL, true, {now}, {now})
            """);
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO reference.areas (id, governorate_id, parent_area_id, name_ar, is_active, created_at, updated_at)
            VALUES ({area}, {amman}, NULL, 'خلدا', true, {now}, {now})
            """);

        await RunSqlFileAsync(db, "GovernorateCatalogueR9.idempotent.sql");
        Assert.Equal(R9, (await db.Database.GetAppliedMigrationsAsync()).Last());
        var first = await GovernoratesAsync(db);
        await RunSqlFileAsync(db, "GovernorateCatalogueR9.idempotent.sql");
        Assert.Equal(first, await GovernoratesAsync(db));

        Assert.Equal(13, first.Count);
        Assert.Equal((1, amman, "عمان"), (first[0].Sort!.Value, first[0].Id, first[0].Name));
        Assert.Equal(SeededNames.Skip(1), first.Skip(1).Take(11).Select(r => r.Name));
        Assert.Equal((null, other), (first[12].Sort, first[12].Id));
        Assert.Equal("Amman (typed)", await db.Database.SqlQuery<string>($"SELECT name_en AS \"Value\" FROM reference.governorates WHERE id = {amman}").SingleAsync());
        Assert.False(await db.Database.SqlQuery<bool>($"SELECT is_active AS \"Value\" FROM reference.governorates WHERE id = {amman}").SingleAsync());
        Assert.Equal(amman, await db.Database.SqlQuery<Guid>($"SELECT governorate_id AS \"Value\" FROM reference.areas WHERE id = {area}").SingleAsync());

        async Task RejectedAsync(string state, FormattableString sql) =>
            Assert.Equal(state, (await Assert.ThrowsAsync<Npgsql.PostgresException>(() => db.Database.ExecuteSqlAsync(sql))).SqlState);
        await RejectedAsync("23505", $"UPDATE reference.governorates SET sort_order = 2 WHERE id = {other}");
        await RejectedAsync("23514", $"UPDATE reference.governorates SET sort_order = 0 WHERE id = {other}");

        // Down keeps every governorate and area; Up again gives the same positions to the same rows.
        await migrator.MigrateAsync(R8);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal(13, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM reference.governorates").SingleAsync());
        Assert.Equal(0, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM information_schema.columns WHERE table_schema = 'reference' AND table_name = 'governorates' AND column_name = 'sort_order'").SingleAsync());
        await migrator.MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        Assert.Equal(first, await GovernoratesAsync(db));
    }

    /// <summary>
    /// Two existing governorates that both match one seeded name («إربد» and «اربد») stop R9 with a named error, and
    /// the transaction leaves the database at R8 with both rows untouched: nothing is merged or deleted.
    /// </summary>
    [Fact]
    public async Task Upgrade_from_R8_stops_when_two_governorates_match_one_seeded_name()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        await db.GetService<IMigrator>().MigrateAsync(R8);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        var now = DateTimeOffset.UtcNow;
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO reference.governorates (id, name_ar, is_active, created_at, updated_at)
            VALUES ({Guid.NewGuid()}, 'إربد', true, {now}, {now}), ({Guid.NewGuid()}, 'اربد', true, {now}, {now})
            """);

        var error = await Assert.ThrowsAsync<Npgsql.PostgresException>(() => RunSqlFileAsync(db, "GovernorateCatalogueR9.idempotent.sql"));
        Assert.Contains("governorate_seed_conflict", error.MessageText);
        await db.Database.ExecuteSqlRawAsync("ROLLBACK");
        Assert.Equal(R8, (await db.Database.GetAppliedMigrationsAsync()).Last());
        Assert.Equal(2, await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM reference.governorates").SingleAsync());
    }

    /// <summary>
    /// The shipped grants file lets the least-privilege runtime login insert a Captain, which draws both display
    /// numbers, and read them back, but never reset a sequence or change the schema.
    /// </summary>
    [Fact]
    public async Task Runtime_grants_allow_issuing_captain_numbers_but_not_resetting_the_sequence()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        await db.GetService<IMigrator>().MigrateAsync();
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated
        var role = "rt_" + Guid.NewGuid().ToString("N")[..12];
        // The psql file without its client commands (lines starting with a backslash) and its variables.
        var grants = string.Join('\n', File.ReadAllLines(Path.Combine(BackendRoot(), "deploy", "staging", "runtime-grants.sql")).Where(l => !l.StartsWith('\\')))
            .Replace(":\"runtime_role\"", role).Replace(":'runtime_role'", $"'{role}'");

        await db.Database.OpenConnectionAsync();
        async Task<object?> RunAsync(string sql)
        {
            await using var command = db.Database.GetDbConnection().CreateCommand();
            command.CommandText = sql;
            return await command.ExecuteScalarAsync();
        }
        async Task DeniedAsync(string sql) =>
            Assert.Equal("42501", (await Assert.ThrowsAsync<Npgsql.PostgresException>(() => RunAsync(sql))).SqlState);

        await RunAsync($"CREATE ROLE {role}");
        try
        {
            await RunAsync(grants);
            await RunAsync($"SET ROLE {role}");
            var id = Guid.NewGuid();
            await RunAsync($"""
                INSERT INTO auth.users (id, username, normalized_username, password_hash, security_stamp, lockout_enabled, access_failed_count, is_active, created_at, updated_at)
                VALUES ('{id}', 'rt_captain', 'rt_captain', 'x', 'x', true, 0, true, now(), now())
                """);
            await RunAsync($"INSERT INTO accounts.user_profiles VALUES ('{id}', 'Runtime', now())");
            Assert.Equal(1L, await RunAsync($"INSERT INTO accounts.captains (user_id, phone_number, created_at, updated_at) VALUES ('{id}', '0791234567', now(), now()) RETURNING captain_number"));
            await DeniedAsync("SELECT setval('accounts.captain_number_seq', 1, false)");
            await DeniedAsync("ALTER TABLE accounts.captains DROP COLUMN captain_number");
            await DeniedAsync($"DELETE FROM accounts.captains WHERE user_id = '{id}'");
        }
        finally
        {
            await RunAsync("RESET ROLE");
            await RunAsync($"DROP OWNED BY {role}");
            await RunAsync($"DROP ROLE {role}");
        }
    }

    /// <summary>Writes one recharge row with plain SQL, as an existing deployment would hold it.</summary>
    private static Task<int> InsertRecharge(ShahmDbContext db, Guid id, Guid wallet, string? method, Guid admin, DateTimeOffset at) =>
        db.Database.ExecuteSqlAsync($"""
            INSERT INTO finance.wallet_recharges (id, wallet_id, amount_fils, transfer_method, external_reference, confirmed_by_user_id, confirmed_at)
            VALUES ({id}, {wallet}, 1000, {method}, NULL, {admin}, {at})
            """);

    /// <summary>
    /// R10 (D-A128): an existing pickup point becomes <c>legacy_unknown</c> (its source was never recorded); afterwards the
    /// column has no default, so a write that states no source fails, and only the known categories can be stored.
    /// </summary>
    [Fact]
    public async Task Upgrade_to_R10_marks_existing_pickups_legacy_unknown_and_requires_a_known_source_afterwards()
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(R9);
        await _factory.ReapplyRuntimeGrantsAsync(); // runtime-role mode: grants for the objects this migration recreated

        var (admin, merchantUser, merchant, gov, area, pickup) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
        var now = DateTimeOffset.UtcNow;
        foreach (var (id, name) in new[] { (admin, "r9_admin"), (merchantUser, "r9_merchant") })
            await db.Database.ExecuteSqlAsync($"""
                INSERT INTO auth.users (id, username, normalized_username, password_hash, lockout_enabled, access_failed_count, is_active, created_at, updated_at)
                VALUES ({id}, {name}, {name}, 'x', true, 0, true, {now}, {now})
                """);
        await db.Database.ExecuteSqlAsync($"INSERT INTO reference.governorates (id, name_ar, name_en, is_active, created_at, updated_at) VALUES ({gov}, 'محافظة R9', 'R9', true, {now}, {now})");
        await db.Database.ExecuteSqlAsync($"INSERT INTO reference.areas (id, governorate_id, name_ar, is_active, created_at, updated_at) VALUES ({area}, {gov}, 'منطقة R9', true, {now}, {now})");
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO accounts.merchants (id, user_id, store_name, category_code, store_phone_number, is_active, created_at, updated_at, created_by_user_id)
            VALUES ({merchant}, {merchantUser}, 'متجر R9', 'restaurant', '0790000000', true, {now}, {now}, {admin})
            """);
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO accounts.merchant_pickup_locations (id, merchant_id, area_id, pickup_point, is_active, created_at, updated_at, updated_by_user_id)
            VALUES ({pickup}, {merchant}, {area}, 'SRID=4326;POINT(35.9 31.95)'::geography, true, {now}, {now}, {admin})
            """);

        await migrator.MigrateAsync(R10);
        await _factory.ReapplyRuntimeGrantsAsync();
        Assert.Equal("legacy_unknown", await db.Database.SqlQuery<string>($"SELECT source AS \"Value\" FROM accounts.merchant_pickup_locations WHERE id = {pickup}").SingleAsync());
        Assert.Equal(0, await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM information_schema.columns
            WHERE table_schema = 'accounts' AND table_name = 'merchant_pickup_locations' AND column_name = 'source' AND column_default IS NOT NULL
            """).SingleAsync());

        // No default: a write that names no source is refused by NOT NULL; an unknown category by the CHECK constraint.
        var noSource = await Assert.ThrowsAsync<Npgsql.PostgresException>(() => db.Database.ExecuteSqlAsync(
            $"UPDATE accounts.merchant_pickup_locations SET source = NULL WHERE id = {pickup}"));
        Assert.Equal("23502", noSource.SqlState);
        var unknown = await Assert.ThrowsAsync<Npgsql.PostgresException>(() => db.Database.ExecuteSqlAsync(
            $"UPDATE accounts.merchant_pickup_locations SET source = 'GOOGLE_PLACES' WHERE id = {pickup}"));
        Assert.Equal(("23514", "ck_merchant_pickups_source"), (unknown.SqlState, unknown.ConstraintName));
    }

    /// <summary>information_schema's YES/NO for whether finance.wallet_recharges.transfer_method accepts NULL.</summary>
    private static Task<string> TransferMethodNullable(ShahmDbContext db) =>
        db.Database.SqlQuery<string>($"""
            SELECT is_nullable::text AS "Value" FROM information_schema.columns
            WHERE table_schema = 'finance' AND table_name = 'wallet_recharges' AND column_name = 'transfer_method'
            """).SingleAsync();

    private static string Normalize(string sql) => sql.TrimStart('﻿').Replace("\r\n", "\n").TrimEnd('\n');

    private static string ReadSql(string name) =>
        File.ReadAllText(Path.Combine(BackendRoot(), "shahm", "Platform", "Persistence", "Migrations", "sql", name));

    private static string BackendRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !Directory.Exists(Path.Combine(dir.FullName, "shahm", "Platform", "Persistence", "Migrations", "sql")))
            dir = dir.Parent;
        Assert.NotNull(dir);
        return dir!.FullName;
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
