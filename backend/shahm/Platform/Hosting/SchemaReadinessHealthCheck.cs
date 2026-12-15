using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Shahm.Platform.Persistence;

namespace Shahm.Platform.Hosting;

/// <summary>
/// Remembers when <see cref="SchemaReadinessHealthCheck"/> last passed in this process (singleton). A pass is reused for
/// <see cref="RecheckAfter"/>; after that the catalog check runs again, so a permission revoked after a pass shows up within
/// that time (stabilization correction 2026-12-15, F2). The connection-budget line is logged on the first pass only.
/// </summary>
internal sealed class SchemaReadinessState
{
    /// <summary>How long a passed check is trusted before it is repeated: the longest delay before a later revoke is seen.</summary>
    public static readonly TimeSpan RecheckAfter = TimeSpan.FromMinutes(5);

    private readonly Lock _gate = new();
    private DateTimeOffset? _passedAt;
    private bool _budgetLogged;

    /// <summary>True while the last pass is younger than <see cref="RecheckAfter"/>.</summary>
    public bool IsFresh(DateTimeOffset now)
    {
        lock (_gate) return _passedAt is { } at && now - at < RecheckAfter;
    }

    /// <summary>Records a pass; returns true the first time (the caller then logs the connection budget once).</summary>
    public bool MarkPassed(DateTimeOffset now)
    {
        lock (_gate)
        {
            _passedAt = now;
            var first = !_budgetLogged;
            _budgetLogged = true;
            return first;
        }
    }

    /// <summary>Forgets a pass, so the next probe checks again.</summary>
    public void Invalidate()
    {
        lock (_gate) _passedAt = null;
    }
}

/// <summary>
/// Readiness: the database holds every migration this build knows, and the API's own login holds <b>every</b> privilege in
/// <see cref="RuntimePermissionMatrix"/> (each table operation, the audit columns, schema and sequence usage, and the
/// functions the SQL calls). It uses PostgreSQL's catalog functions only: no table is read and nothing is written. A pass
/// is reused for <see cref="SchemaReadinessState.RecheckAfter"/>; <see cref="PostgresHealthCheck"/> still checks
/// connectivity on every probe. The failure detail (which migration, which privilege) goes to the health-check log, never
/// to the anonymous response.
/// </summary>
internal sealed class SchemaReadinessHealthCheck(ShahmDbContext db, SchemaReadinessState state, TimeProvider clock,
    IServiceProvider services, ILogger<SchemaReadinessHealthCheck> logger) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        if (state.IsFresh(clock.GetUtcNow())) return HealthCheckResult.Healthy();

        var pending = (await db.Database.GetPendingMigrationsAsync(ct)).ToList();
        if (pending.Count > 0)
        {
            state.Invalidate();
            return HealthCheckResult.Unhealthy($"Schema not ready: {pending.Count} migration(s) not applied, first {pending[0]}.");
        }

        var missing = await MissingPrivilegesAsync(db, ct);
        if (missing.Count > 0)
        {
            state.Invalidate();
            return HealthCheckResult.Unhealthy($"Runtime permissions missing: {string.Join("; ", missing)}.");
        }

        // F2 (2026-12-15): the login must not hold more than it needs. Outside a local development run (where Debug and
        // the tests connect as the database owner) an over-privileged login is not ready; locally it is only logged.
        // The environment name alone never relaxes this (D-A128).
        var excess = await ExcessPrivilegesAsync(db, ct);
        if (excess.Count > 0)
        {
            if (!LocalDevelopment.IsActive(services))
            {
                state.Invalidate();
                return HealthCheckResult.Unhealthy($"Runtime login is over-privileged: {string.Join("; ", excess)}.");
            }
            logger.LogWarning("Runtime login is over-privileged (allowed in local development mode only): {Excess}.", string.Join("; ", excess));
        }

        if (state.MarkPassed(clock.GetUtcNow()))
        {
            logger.LogInformation("Readiness: every migration is applied and the runtime login holds all {Count} required privileges.",
                RuntimePermissionMatrix.All.Count);
            await WarnAboutConnectionBudgetAsync(ct);
        }
        return HealthCheckResult.Healthy();
    }

    /// <summary>
    /// The entries of <see cref="RuntimePermissionMatrix"/> the current login lacks, in matrix order (one statement). An
    /// object that does not exist counts as missing.
    /// </summary>
    internal static async Task<List<string>> MissingPrivilegesAsync(ShahmDbContext db, CancellationToken ct)
    {
        var matrix = RuntimePermissionMatrix.All;
        var kinds = matrix.Select(r => r.Kind).ToArray();
        var objects = matrix.Select(r => r.Object).ToArray();
        var privileges = matrix.Select(r => r.Privilege).ToArray();
        var schemas = matrix.Where(r => r.Kind == RuntimePermissionMatrix.Schema).Select(r => r.Object).ToArray();
        // An object in a schema the login cannot use is not looked up (PostgreSQL would refuse the lookup itself): the
        // schema's own entry reports the cause. An unusable schema outside the matrix (public, pg_catalog) marks it missing.
        var missing = await db.Database.SqlQuery<int>($"""
            SELECT m.i::int AS "Value"
            FROM unnest({kinds}::text[], {objects}::text[], {privileges}::text[]) WITH ORDINALITY AS m(k, o, p, i)
            WHERE NOT coalesce(CASE
                WHEN m.k = 'schema' THEN to_regnamespace(m.o) IS NOT NULL AND has_schema_privilege(m.o, m.p)
                WHEN to_regnamespace(split_part(m.o, '.', 1)) IS NULL THEN FALSE
                WHEN NOT has_schema_privilege(split_part(m.o, '.', 1), 'USAGE') THEN split_part(m.o, '.', 1) = ANY({schemas}::text[])
                ELSE CASE m.k
                WHEN 'sequence' THEN to_regclass(m.o) IS NOT NULL AND has_sequence_privilege(m.o, m.p)
                WHEN 'function' THEN to_regprocedure(m.o) IS NOT NULL AND has_function_privilege(m.o, m.p)
                WHEN 'column' THEN to_regclass(split_part(m.o, ':', 1)) IS NOT NULL
                    AND has_column_privilege(split_part(m.o, ':', 1), split_part(m.o, ':', 2), m.p)
                ELSE to_regclass(m.o) IS NOT NULL AND has_table_privilege(m.o, m.p)
                END
            END, FALSE)
            ORDER BY m.i
            """).ToListAsync(ct);
        return [.. missing.Select(i => matrix[i - 1].ToString())];
    }

    /// <summary>The PostgreSQL roles whose membership alone grants far more than the runtime login needs.</summary>
    internal static readonly string[] PrivilegedRoles =
    [
        "pg_read_all_data", "pg_write_all_data", "pg_execute_server_program", "pg_read_server_files", "pg_write_server_files",
        "pg_signal_backend", "pg_checkpoint", "pg_maintain", "pg_create_subscription", "pg_monitor", "pg_read_all_settings",
        "pg_read_all_stats", "pg_database_owner",
    ];

    /// <summary>
    /// What the current login holds beyond the matrix (fixed descriptions, no data): superuser, role or database creation,
    /// replication, row-level-security bypass, ownership of the database or of an application schema or object, membership
    /// (direct or inherited, with or without INHERIT or SET) of a privileged predefined role, or membership of any role that
    /// itself has one of these; and, since D-A129, object privileges the grants file does not give (table privileges such as
    /// DELETE, TRUNCATE, TRIGGER or REFERENCES, sequence privileges, CREATE on an application schema or the database),
    /// whether granted directly, through a role or to PUBLIC. Function EXECUTE is not compared: PostgreSQL grants it to
    /// PUBLIC by default for every function (PostGIS included).
    /// </summary>
    internal static async Task<List<string>> ExcessPrivilegesAsync(ShahmDbContext db, CancellationToken ct)
    {
        var schemas = RuntimePermissionMatrix.All.Where(r => r.Kind == RuntimePermissionMatrix.Schema).Select(r => r.Object).ToArray();
        var excess = await RoleAndOwnershipExcessAsync(db, schemas, ct);
        var objects = await ObjectPrivilegeExcessAsync(db, schemas, ct);
        // One line, so a fully privileged login (hundreds of extra grants) stays readable in the readiness answer.
        if (objects.Count > 0)
            excess.Add($"has {objects.Count} object privilege(s) beyond runtime-grants.sql, e.g. {string.Join(", ", objects.Take(3))}");
        return excess;
    }

    /// <summary>Object privileges held beyond <see cref="RuntimePermissionMatrix"/> on the application schemas.</summary>
    internal static Task<List<string>> ObjectPrivilegeExcessAsync(ShahmDbContext db, string[] schemas, CancellationToken ct)
    {
        var allowedTables = RuntimePermissionMatrix.All.Where(r => r.Kind == RuntimePermissionMatrix.Table).Select(r => $"{r.Object}:{r.Privilege}").ToArray();
        var allowedSequences = RuntimePermissionMatrix.All.Where(r => r.Kind == RuntimePermissionMatrix.Sequence).Select(r => $"{r.Object}:{r.Privilege}").ToArray();
        return db.Database.SqlQuery<string>($"""
            SELECT p.priv || ' on ' || n.nspname || '.' || c.relname AS "Value"
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p(priv)
            WHERE n.nspname = ANY ({schemas}::text[]) AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
              AND has_table_privilege(c.oid, p.priv)
              AND NOT (n.nspname || '.' || c.relname || ':' || p.priv) = ANY ({allowedTables}::text[])
            UNION ALL
            SELECT p.priv || ' on sequence ' || n.nspname || '.' || c.relname
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            CROSS JOIN unnest(ARRAY['USAGE', 'SELECT', 'UPDATE']) AS p(priv)
            WHERE n.nspname = ANY ({schemas}::text[]) AND c.relkind = 'S'
              AND has_sequence_privilege(c.oid, p.priv)
              AND NOT (n.nspname || '.' || c.relname || ':' || p.priv) = ANY ({allowedSequences}::text[])
            UNION ALL
            SELECT 'CREATE on schema ' || n.nspname FROM pg_namespace n
            WHERE n.nspname = ANY ({schemas}::text[]) AND has_schema_privilege(n.oid, 'CREATE')
            UNION ALL
            SELECT 'CREATE on the database' WHERE has_database_privilege(current_database(), 'CREATE')
            ORDER BY 1
            """).ToListAsync(ct);
    }

    private static Task<List<string>> RoleAndOwnershipExcessAsync(ShahmDbContext db, string[] schemas, CancellationToken ct)
    {
        return db.Database.SqlQuery<string>($"""
            WITH me AS (SELECT oid, rolname, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = current_user),
            mine AS (SELECT g.oid, g.rolname, g.rolsuper, g.rolcreaterole, g.rolcreatedb, g.rolreplication, g.rolbypassrls
                     FROM pg_roles g, me WHERE g.oid <> me.oid AND pg_has_role(me.oid, g.oid, 'MEMBER'))
            SELECT 'superuser' AS "Value" FROM me WHERE rolsuper
            UNION ALL SELECT 'can create roles' FROM me WHERE rolcreaterole
            UNION ALL SELECT 'can create databases' FROM me WHERE rolcreatedb
            UNION ALL SELECT 'replication' FROM me WHERE rolreplication
            UNION ALL SELECT 'bypasses row-level security' FROM me WHERE rolbypassrls
            UNION ALL SELECT 'owns the database' FROM me, pg_database d WHERE d.datname = current_database() AND d.datdba = me.oid
            UNION ALL SELECT 'owns schema ' || n.nspname FROM me, pg_namespace n WHERE n.nspowner = me.oid AND n.nspname = ANY ({schemas}::text[])
            UNION ALL SELECT 'owns objects in ' || n.nspname FROM me, pg_namespace n
              WHERE n.nspname = ANY ({schemas}::text[]) AND EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = n.oid AND c.relowner = me.oid)
            UNION ALL SELECT 'member of ' || rolname FROM mine WHERE rolname = ANY ({PrivilegedRoles}::text[])
            UNION ALL SELECT 'member of privileged role ' || rolname FROM mine
              WHERE NOT rolname = ANY ({PrivilegedRoles}::text[]) AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls
                OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname = ANY ({schemas}::text[]) AND n.nspowner = mine.oid))
            ORDER BY 1
            """).ToListAsync(ct);
    }

    /// <summary>
    /// Once per process: compares this instance's maximum pool (<c>Maximum Pool Size</c> in the connection string, Npgsql
    /// default 100) with what the server accepts for ordinary logins (<c>max_connections</c> minus the reserved slots) and
    /// with the login's own limit. It warns when this single instance could exhaust either; it never fails readiness. The
    /// budget across instances, workers and operators is an operator decision (docs/backend/OPERATIONS.md).
    /// </summary>
    private async Task WarnAboutConnectionBudgetAsync(CancellationToken ct)
    {
        var pool = new Npgsql.NpgsqlConnectionStringBuilder(db.Database.GetConnectionString()).MaxPoolSize;
        var server = await db.Database.SqlQuery<int>($"""
            SELECT (current_setting('max_connections')::int - current_setting('superuser_reserved_connections')::int
                    - coalesce(nullif(current_setting('reserved_connections', true), '')::int, 0)) AS "Value"
            """).SingleAsync(ct);
        var role = await db.Database.SqlQuery<int>($"SELECT rolconnlimit AS \"Value\" FROM pg_roles WHERE rolname = current_user").SingleAsync(ct);
        var cap = role >= 0 ? Math.Min(server, role) : server;
        if (pool >= cap)
            logger.LogWarning("Connection budget: this instance's pool may open {Pool} connections but the database accepts {Cap} for this login. "
                + "Set Maximum Pool Size in the connection string from the budget (instances × pool + workers + operator reserve ≤ cap).", pool, cap);
        else
            logger.LogInformation("Connection budget: pool {Pool} of {Cap} connections the database accepts for this login.", pool, cap);
    }
}
