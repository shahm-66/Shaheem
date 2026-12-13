using System.Diagnostics;
using Npgsql;

namespace Shahm.IntegrationTests.Infrastructure;

/// <summary>
/// Holds a row lock in a separate PostgreSQL transaction so a test can make an API request wait on it.
/// <see cref="WaitUntilBlockedAsync"/> confirms that another backend is actually waiting on this one
/// (<c>pg_blocking_pids</c>) before the test moves the fake clock. Disposing always rolls back, so the
/// lock is released even when the test fails.
/// </summary>
public sealed class HeldRowLock : IAsyncDisposable
{
    private readonly NpgsqlConnection _connection;
    /// <summary>The caller's own string: an opened connection no longer reports its password.</summary>
    private readonly string _connectionString;
    private readonly NpgsqlTransaction _transaction;
    private readonly int _pid;

    private HeldRowLock(string connectionString, NpgsqlConnection connection, NpgsqlTransaction transaction, int pid)
    {
        _connectionString = connectionString;
        _connection = connection;
        _transaction = transaction;
        _pid = pid;
    }

    /// <summary>
    /// Opens a connection, begins a transaction and runs <paramref name="lockSql"/>, which must take the
    /// lock (for example <c>SELECT 1 FROM finance.wallets WHERE captain_user_id = @id FOR UPDATE</c>) and
    /// lock at least one row.
    /// </summary>
    public static async Task<HeldRowLock> AcquireAsync(string connectionString, string lockSql, params (string Name, object Value)[] parameters)
    {
        var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync();
        try
        {
            var transaction = await connection.BeginTransactionAsync();
            await using (var pidCommand = new NpgsqlCommand("SELECT pg_backend_pid()", connection, transaction))
            {
                var pid = (int)(await pidCommand.ExecuteScalarAsync())!;
                await using var lockCommand = new NpgsqlCommand($"SELECT count(*)::int FROM ({lockSql}) AS locked", connection, transaction);
                foreach (var (name, value) in parameters) lockCommand.Parameters.AddWithValue(name, value);
                var rows = (int)(await lockCommand.ExecuteScalarAsync())!;
                if (rows == 0) throw new InvalidOperationException("The lock statement locked no row.");
                return new HeldRowLock(connectionString, connection, transaction, pid);
            }
        }
        catch
        {
            await connection.DisposeAsync();
            throw;
        }
    }

    /// <summary>
    /// Polls until another backend is blocked by this transaction's lock, or fails after
    /// <paramref name="timeout"/> (default 15 s). Also fails at once if <paramref name="request"/> finishes
    /// first, since it then never waited.
    /// </summary>
    public async Task WaitUntilBlockedAsync(Task request, TimeSpan? timeout = null)
    {
        var limit = timeout ?? TimeSpan.FromSeconds(15);
        var watch = Stopwatch.StartNew();
        await using var probe = new NpgsqlConnection(_connectionString);
        await probe.OpenAsync();
        await using var command = new NpgsqlCommand(
            "SELECT count(*)::int FROM pg_stat_activity WHERE @pid = ANY(pg_blocking_pids(pid))", probe);
        command.Parameters.AddWithValue("pid", _pid);
        while (true)
        {
            if (request.IsCompleted) throw new InvalidOperationException("The request finished before it waited on the held lock.");
            if ((int)(await command.ExecuteScalarAsync())! > 0) return;
            if (watch.Elapsed > limit) throw new TimeoutException("No request blocked on the held lock in time.");
            await Task.Delay(20);
        }
    }

    /// <summary>Releases the lock (rollback) and closes the connection. Safe to call more than once.</summary>
    public async ValueTask DisposeAsync()
    {
        if (_connection.State == System.Data.ConnectionState.Open)
        {
            try { await _transaction.RollbackAsync(); } catch (InvalidOperationException) { /* already completed */ }
        }
        await _transaction.DisposeAsync();
        await _connection.DisposeAsync();
    }
}
