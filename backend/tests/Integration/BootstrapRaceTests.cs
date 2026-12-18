using System.Data.Common;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Modules.Identity.Domain;
using Shahm.Modules.Identity.Features.BootstrapAdmin;
using Shahm.Platform.Audit;
using Shahm.Platform.Persistence;

namespace Shahm.IntegrationTests;

/// <summary>
/// First-Admin bootstrap under concurrency (review 2026-12-18). The pre-check used to read the Admins and the username in
/// separate Read Committed statements, so a first Admin committed between them was reported as an existing-account
/// conflict. These tests force that interleaving and pin the other concurrent outcomes, row counts and lock release.
/// </summary>
public sealed class BootstrapRaceTests
{
    /// <summary>The key <see cref="BootstrapAdminService"/> passes to <c>pg_advisory_xact_lock</c>.</summary>
    private const long BootstrapLockKey = 0x5348_414D_0001;

    private static async Task<BootstrapResult> BootstrapAsync(ShahmApiFactory factory, string username, string? password,
        CancellationToken ct = default, Action? passwordRequested = null)
    {
        using var scope = factory.Services.CreateScope();
        var service = ActivatorUtilities.CreateInstance<BootstrapAdminService>(scope.ServiceProvider);
        return await service.RunAsync(username, _ =>
        {
            passwordRequested?.Invoke();
            return Task.FromResult(password);
        }, ct);
    }

    private static Task<int> AdminCountAsync(ShahmApiFactory factory) =>
        factory.WithDbAsync(db => db.UserRoles.CountAsync(r => r.RoleId == ShahmRoles.SeedIds[ShahmRoles.Admin]));

    private static Task<int> BootstrapAuditCountAsync(ShahmApiFactory factory) =>
        factory.WithDbAsync(db => db.Set<AuditEvent>().CountAsync(e => e.EventType == AuditTypes.AdminBootstrapped));

    [Fact]
    public async Task Precheck_reports_already_bootstrapped_when_the_first_admin_commits_between_its_reads()
    {
        var pause = new ReservationReadPause();
        await using var factory = new ShahmApiFactory
        {
            TestServices = s => s.ConfigureDbContext<ShahmDbContext>((_, o) => o.AddInterceptors(pause)),
        };
        await factory.InitializeAsync();

        // Caller A: its pre-check reads "no Admin", then stops before reading the username.
        var callerA = Task.Run(() =>
        {
            ReservationReadPause.ArmCurrentFlow();
            return BootstrapAsync(factory, "shahm_admin", ApiClient.StrongPassword);
        });
        await pause.Reached.Task.WaitAsync(TimeSpan.FromSeconds(30));

        // Caller B creates the first Admin and commits while A is between its two reads.
        var callerB = await BootstrapAsync(factory, "SHAHM_ADMIN", ApiClient.StrongPassword);
        Assert.Equal(BootstrapStatus.Created, callerB.Status);

        pause.Release.SetResult();
        var resultA = await callerA.WaitAsync(TimeSpan.FromSeconds(30));

        // The old pre-check returned ConflictExistingAccount here.
        Assert.Equal(BootstrapStatus.AlreadyBootstrapped, resultA.Status);
        Assert.Equal(callerB.UserId, resultA.UserId);
        Assert.Equal(1, await AdminCountAsync(factory));
        Assert.Equal(1, await BootstrapAuditCountAsync(factory));
        Assert.True(pause.Fired);
    }

    [Fact]
    public async Task Concurrent_same_name_case_variants_and_other_names_create_exactly_one_admin()
    {
        await using var factory = new ShahmApiFactory();
        await factory.InitializeAsync();
        string[] names = ["shahm_admin", "SHAHM_ADMIN", "Shahm_Admin", "shahm_admin", "other_admin", "third.admin"];
        var passwords = names.Select((_, i) => $"{ApiClient.StrongPassword}{i}").ToArray();

        var results = await Task.WhenAll(names.Select((name, i) => Task.Run(() => BootstrapAsync(factory, name, passwords[i]))));

        var winnerIndex = Assert.Single(Enumerable.Range(0, names.Length), i => results[i].Status == BootstrapStatus.Created);
        var winner = results[winnerIndex];
        var winnerKey = UsernameRules.Normalize(UsernameRules.Canonicalize(names[winnerIndex]));
        for (var i = 0; i < names.Length; i++)
        {
            if (i == winnerIndex) continue;
            var sameName = UsernameRules.Normalize(UsernameRules.Canonicalize(names[i])) == winnerKey;
            Assert.Equal(sameName ? BootstrapStatus.AlreadyBootstrapped : BootstrapStatus.ConflictDifferentAdmin, results[i].Status);
            if (sameName) Assert.Equal(winner.UserId, results[i].UserId);
        }

        var id = winner.UserId!.Value;
        Assert.Equal(1, await AdminCountAsync(factory));
        Assert.Equal(1, await BootstrapAuditCountAsync(factory));
        Assert.Equal(1, await factory.WithDbAsync(db => db.Users.CountAsync()));
        Assert.Equal([winnerKey], await factory.WithDbAsync(db => db.Set<UsernameReservation>().Select(r => r.NormalizedUsername).ToListAsync()));
        Assert.Equal(1, await factory.WithDbAsync(db => db.Set<UserProfile>().CountAsync(p => p.UserId == id)));

        // The stored password is the winner's; a repeat neither asks for a password nor changes it.
        var hash = await factory.PasswordHashAsync(id);
        var asked = false;
        var repeat = await BootstrapAsync(factory, names[winnerIndex].ToUpperInvariant(), "CompletelyOther88_", passwordRequested: () => asked = true);
        Assert.Equal(BootstrapStatus.AlreadyBootstrapped, repeat.Status);
        Assert.False(asked);
        Assert.Equal(hash, await factory.PasswordHashAsync(id));
        using var client = factory.Client();
        var login = await client.LoginAsync(winner.Username!, passwords[winnerIndex], ClientTypes.AdminWeb);
        Assert.False(string.IsNullOrEmpty(login.AccessToken));
    }

    [Fact]
    public async Task Existing_and_reserved_names_stay_genuine_conflicts_without_a_password_prompt()
    {
        await using var factory = new ShahmApiFactory();
        await factory.InitializeAsync();
        var merchantName = ApiClient.NewUsername("taken");
        var merchantId = await factory.SeedAccountAsync(ShahmRoles.Merchant, merchantName);
        var merchantHash = await factory.PasswordHashAsync(merchantId);
        // A name kept reserved after its account moved to another name (D-A97): never reusable.
        await factory.WithDbAsync(async db =>
        {
            db.Set<UsernameReservation>().Add(new UsernameReservation { NormalizedUsername = "retired_name", UserId = merchantId, ReservedAt = DateTimeOffset.UtcNow });
            return await db.SaveChangesAsync();
        });

        foreach (var name in new[] { merchantName, merchantName.ToUpperInvariant(), "retired_name", "RETIRED_NAME" })
        {
            var asked = false;
            var result = await BootstrapAsync(factory, name, ApiClient.StrongPassword, passwordRequested: () => asked = true);
            Assert.Equal(BootstrapStatus.ConflictExistingAccount, result.Status);
            Assert.False(asked);
        }

        // Nothing was written by the refusals; a free name still becomes the first Admin.
        Assert.Equal(0, await AdminCountAsync(factory));
        Assert.Equal(BootstrapStatus.Created, (await BootstrapAsync(factory, "free_admin", ApiClient.StrongPassword)).Status);
        // Once an Admin exists, its decision comes first (unchanged precedence): another name is a different-Admin conflict.
        Assert.Equal(BootstrapStatus.ConflictDifferentAdmin, (await BootstrapAsync(factory, merchantName, ApiClient.StrongPassword)).Status);

        Assert.Equal([ShahmRoles.SeedIds[ShahmRoles.Merchant]],
            await factory.WithDbAsync(db => db.UserRoles.Where(r => r.UserId == merchantId).Select(r => r.RoleId).ToListAsync()));
        Assert.Equal(merchantHash, await factory.PasswordHashAsync(merchantId));
        Assert.Equal(1, await AdminCountAsync(factory));
        Assert.Equal(1, await BootstrapAuditCountAsync(factory));
    }

    [Fact]
    public async Task A_rejected_password_rolls_back_everything_and_releases_the_lock()
    {
        await using var factory = new ShahmApiFactory();
        await factory.InitializeAsync();

        var rejected = await BootstrapAsync(factory, "shahm_admin", "too short");
        Assert.Equal(BootstrapStatus.PasswordRejected, rejected.Status);
        Assert.Equal(0, await factory.WithDbAsync(db => db.Users.CountAsync()));
        Assert.Equal(0, await factory.WithDbAsync(db => db.Set<UsernameReservation>().CountAsync()));
        Assert.Equal(0, await factory.WithDbAsync(db => db.Set<UserProfile>().CountAsync()));
        Assert.Equal(0, await BootstrapAuditCountAsync(factory));

        // The transaction-scoped lock ended with the rollback: the next bootstrap is not blocked.
        var created = await BootstrapAsync(factory, "shahm_admin", ApiClient.StrongPassword).WaitAsync(TimeSpan.FromSeconds(30));
        Assert.Equal(BootstrapStatus.Created, created.Status);
    }

    [Fact]
    public async Task Cancelling_while_waiting_for_the_lock_writes_nothing_and_releases_it()
    {
        await using var factory = new ShahmApiFactory();
        await factory.InitializeAsync();

        // Another session holds the bootstrap lock, so the bootstrap waits after its pre-check.
        await using var holder = new NpgsqlConnection(factory.ConnectionString);
        await holder.OpenAsync();
        await using var holderTx = await holder.BeginTransactionAsync();
        await using (var take = new NpgsqlCommand($"SELECT pg_advisory_xact_lock({BootstrapLockKey})", holder, holderTx))
            await take.ExecuteNonQueryAsync();

        using var cancel = new CancellationTokenSource();
        var waiting = Task.Run(() => BootstrapAsync(factory, "shahm_admin", ApiClient.StrongPassword, cancel.Token));
        await WaitForLockWaitersAsync(factory, expected: 1);
        cancel.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => waiting.WaitAsync(TimeSpan.FromSeconds(30)));
        await holderTx.RollbackAsync();

        Assert.Equal(0, await factory.WithDbAsync(db => db.Users.CountAsync()));
        Assert.Equal(0, await BootstrapAuditCountAsync(factory));
        await WaitForLockWaitersAsync(factory, expected: 0);
        var created = await BootstrapAsync(factory, "shahm_admin", ApiClient.StrongPassword).WaitAsync(TimeSpan.FromSeconds(30));
        Assert.Equal(BootstrapStatus.Created, created.Status);
    }

    /// <summary>
    /// Waits, bounded, until the number of sessions blocked on an advisory lock in this database is <paramref name="expected"/>.
    /// This observes the database state; it does not delay the code under test.
    /// </summary>
    private static async Task WaitForLockWaitersAsync(ShahmApiFactory factory, int expected)
    {
        await using var connection = new NpgsqlConnection(factory.ConnectionString);
        await connection.OpenAsync();
        var deadline = DateTime.UtcNow.AddSeconds(30);
        while (true)
        {
            await using var count = new NpgsqlCommand("""
                SELECT count(*)::int FROM pg_locks
                WHERE locktype = 'advisory' AND NOT granted
                  AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
                """, connection);
            if ((int)(await count.ExecuteScalarAsync())! == expected) return;
            if (DateTime.UtcNow > deadline) throw new TimeoutException($"Expected {expected} advisory lock waiter(s).");
            await Task.Delay(20);
        }
    }

    /// <summary>
    /// Stops the first username-reservation query of the armed async flow until <see cref="Release"/> completes, so a test
    /// can commit another bootstrap between the pre-check's two reads. Unarmed flows pass through untouched.
    /// </summary>
    private sealed class ReservationReadPause : DbCommandInterceptor
    {
        private static readonly AsyncLocal<bool> Armed = new();
        private int _fired;

        public TaskCompletionSource Reached { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Release { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public bool Fired => Volatile.Read(ref _fired) == 1;

        /// <summary>Arms the pause for the calling async flow only.</summary>
        public static void ArmCurrentFlow() => Armed.Value = true;

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
        {
            await PauseIfFirstAsync(command, cancellationToken);
            return result;
        }

        public override async ValueTask<InterceptionResult<object>> ScalarExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<object> result, CancellationToken cancellationToken = default)
        {
            await PauseIfFirstAsync(command, cancellationToken);
            return result;
        }

        private async Task PauseIfFirstAsync(DbCommand command, CancellationToken ct)
        {
            if (!Armed.Value || !command.CommandText.Contains("username_reservations", StringComparison.Ordinal)) return;
            if (Interlocked.Exchange(ref _fired, 1) != 0) return;
            Reached.TrySetResult();
            await Release.Task.WaitAsync(ct);
        }
    }
}
