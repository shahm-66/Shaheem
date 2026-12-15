using System.Net;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Shahm.IntegrationTests.Infrastructure;
using Shahm.Platform.Hosting;

namespace Shahm.IntegrationTests;

/// <summary>
/// Stabilization 2026-12-15, Phase 4: liveness is the process only; readiness is database connectivity on every probe
/// plus, until it first passes, "every migration applied and the API login can use every mapped table and sequence".
/// The anonymous answer never names what failed; the reason is logged.
/// </summary>
public sealed class ReadinessTests
{
    private static async Task<(HttpStatusCode Status, string Body)> GetAsync(ShahmApiFactory factory, string path)
    {
        using var client = factory.Client();
        using var response = await client.GetAsync(path);
        return (response.StatusCode, await response.Content.ReadAsStringAsync());
    }

    private static async Task ExecAsync(string connection, string sql)
    {
        await using var c = new NpgsqlConnection(connection);
        await c.OpenAsync();
        await using var cmd = new NpgsqlCommand(sql, c);
        await cmd.ExecuteNonQueryAsync();
    }

    [Fact]
    public async Task A_migrated_database_is_ready_and_liveness_never_needs_the_database()
    {
        await using var factory = new ShahmApiFactory();
        await factory.InitializeAsync();
        Assert.Equal((HttpStatusCode.OK, "Healthy"), await GetAsync(factory, "/health/ready"));
        Assert.Equal((HttpStatusCode.OK, "Healthy"), await GetAsync(factory, "/health/live"));
        // Npgsql's default pool (100) against a default server (100 minus reserved slots) is reported once.
        Assert.Single(factory.Logs, l => l.StartsWith("Warning", StringComparison.Ordinal) && l.Contains("Connection budget: this instance's pool may open 100", StringComparison.Ordinal));
    }

    [Fact]
    public async Task A_pool_within_the_database_limit_is_logged_without_a_warning()
    {
        var name = "shahm_it_" + Guid.NewGuid().ToString("N")[..12];
        await using var factory = new ShahmApiFactory
        {
            Overrides = new() { ["ConnectionStrings:Shahm"] = new NpgsqlConnectionStringBuilder(ShahmApiFactory.ServerConnection) { Database = name, MaxPoolSize = 20 }.ConnectionString },
            CreateDatabase = false,
        };
        await ExecAsync(ShahmApiFactory.ServerConnection, $"CREATE DATABASE \"{name}\"");
        try
        {
            using (var scope = factory.Services.CreateScope())
                await scope.ServiceProvider.GetRequiredService<Shahm.Platform.Persistence.ShahmDbContext>().Database.MigrateAsync();
            Assert.Equal((HttpStatusCode.OK, "Healthy"), await GetAsync(factory, "/health/ready"));
            Assert.Contains(factory.Logs, l => l.Contains("Connection budget: pool 20 of", StringComparison.Ordinal));
            Assert.DoesNotContain(factory.Logs, l => l.Contains("Connection budget: this instance's pool may open", StringComparison.Ordinal));
        }
        finally
        {
            NpgsqlConnection.ClearAllPools();
            await ExecAsync(ShahmApiFactory.ServerConnection, $"DROP DATABASE IF EXISTS \"{name}\" WITH (FORCE)");
        }
    }

    [Fact]
    public async Task A_reachable_database_without_the_migrations_is_not_ready_but_the_process_is_live()
    {
        var name = "shahm_it_" + Guid.NewGuid().ToString("N")[..12];
        await ExecAsync(ShahmApiFactory.ServerConnection, $"CREATE DATABASE \"{name}\"");
        try
        {
            await using var factory = new ShahmApiFactory
            {
                CreateDatabase = false,
                Overrides = new() { ["ConnectionStrings:Shahm"] = new NpgsqlConnectionStringBuilder(ShahmApiFactory.ServerConnection) { Database = name }.ConnectionString },
            };
            var ready = await GetAsync(factory, "/health/ready");
            Assert.Equal((HttpStatusCode.ServiceUnavailable, "Unhealthy"), ready);
            Assert.Equal(HttpStatusCode.OK, (await GetAsync(factory, "/health/live")).Status);
            Assert.Contains(factory.Logs, l => l.Contains("Schema not ready:", StringComparison.Ordinal) && l.Contains("AuthIdentityR1", StringComparison.Ordinal));
        }
        finally
        {
            NpgsqlConnection.ClearAllPools();
            await ExecAsync(ShahmApiFactory.ServerConnection, $"DROP DATABASE IF EXISTS \"{name}\" WITH (FORCE)");
        }
    }

    [Fact]
    public async Task Missing_runtime_grants_keep_the_instance_not_ready_until_applied_and_a_later_revoke_is_seen_after_the_recheck_time()
    {
        await using var factory = new RestrictedApiFactory();
        await factory.InitializeAsync();
        await ExecAsync(factory.ConnectionString, $"REVOKE ALL ON orders.order_events FROM \"{factory.RuntimeRole}\"");

        var ready = await GetAsync(factory, "/health/ready");
        Assert.Equal((HttpStatusCode.ServiceUnavailable, "Unhealthy"), ready);
        Assert.Contains(factory.Logs, l => l.Contains("Runtime permissions missing: SELECT on table orders.order_events; INSERT on table orders.order_events.", StringComparison.Ordinal));

        await ExecAsync(factory.ConnectionString, $"GRANT SELECT, INSERT ON orders.order_events TO \"{factory.RuntimeRole}\"");
        Assert.Equal((HttpStatusCode.OK, "Healthy"), await GetAsync(factory, "/health/ready"));

        // A pass is reused for five minutes (documented delay): a revoke inside that time is not seen yet...
        await ExecAsync(factory.ConnectionString, $"REVOKE ALL ON orders.order_events FROM \"{factory.RuntimeRole}\"");
        factory.Clock.Advance(TimeSpan.FromMinutes(5) - TimeSpan.FromSeconds(1));
        Assert.Equal((HttpStatusCode.OK, "Healthy"), await GetAsync(factory, "/health/ready"));
        // ...and is reported once it has passed.
        factory.Clock.Advance(TimeSpan.FromSeconds(1));
        Assert.Equal((HttpStatusCode.ServiceUnavailable, "Unhealthy"), await GetAsync(factory, "/health/ready"));
    }

    /// <summary>Codex's reproduction: only UPDATE on the availability table missing (SELECT and INSERT kept) is not ready.</summary>
    [Fact]
    public async Task A_missing_update_alone_is_not_ready_and_the_switch_works_again_once_granted()
    {
        await using var factory = new RestrictedApiFactory();
        await factory.InitializeAsync();
        await ExecAsync(factory.ConnectionString, $"REVOKE UPDATE ON tracking.captain_availability FROM \"{factory.RuntimeRole}\"");
        Assert.Equal((HttpStatusCode.ServiceUnavailable, "Unhealthy"), await GetAsync(factory, "/health/ready"));
        Assert.Contains(factory.Logs, l => l.Contains("Runtime permissions missing: UPDATE on table tracking.captain_availability.", StringComparison.Ordinal));
        Assert.Equal(HttpStatusCode.OK, (await GetAsync(factory, "/health/live")).Status);
        await ExecAsync(factory.ConnectionString, $"GRANT UPDATE ON tracking.captain_availability TO \"{factory.RuntimeRole}\"");
        Assert.Equal((HttpStatusCode.OK, "Healthy"), await GetAsync(factory, "/health/ready"));
    }

    /// <summary>
    /// Each required privilege, removed on its own, is reported, alone and by name; restored, nothing is missing. A function
    /// is executable through PUBLIC, so its case revokes from PUBLIC (in this test database only).
    /// </summary>
    [Fact]
    public async Task Every_required_privilege_is_checked_one_by_one()
    {
        await using var factory = new RestrictedApiFactory();
        await factory.InitializeAsync();
        var role = $"\"{factory.RuntimeRole}\"";
        async Task<List<string>> MissingAsync()
        {
            using var scope = factory.Services.CreateScope();
            return await SchemaReadinessHealthCheck.MissingPrivilegesAsync(scope.ServiceProvider.GetRequiredService<Shahm.Platform.Persistence.ShahmDbContext>(), default);
        }
        Assert.Empty(await MissingAsync());
        foreach (var r in RuntimePermissionMatrix.All)
        {
            var (revoke, grant) = r.Kind switch
            {
                RuntimePermissionMatrix.Schema => ($"REVOKE USAGE ON SCHEMA {r.Object} FROM {role}", $"GRANT USAGE ON SCHEMA {r.Object} TO {role}"),
                RuntimePermissionMatrix.Sequence => ($"REVOKE USAGE ON SEQUENCE {r.Object} FROM {role}", $"GRANT USAGE ON SEQUENCE {r.Object} TO {role}"),
                RuntimePermissionMatrix.Function => ($"REVOKE EXECUTE ON FUNCTION {r.Object} FROM PUBLIC", $"GRANT EXECUTE ON FUNCTION {r.Object} TO PUBLIC"),
                RuntimePermissionMatrix.Column => ($"REVOKE SELECT ({r.Object.Split(':')[1]}) ON {r.Object.Split(':')[0]} FROM {role}",
                    $"GRANT SELECT ({r.Object.Split(':')[1]}) ON {r.Object.Split(':')[0]} TO {role}"),
                _ => ($"REVOKE {r.Privilege} ON {r.Object} FROM {role}", $"GRANT {r.Privilege} ON {r.Object} TO {role}"),
            };
            await ExecAsync(factory.ConnectionString, revoke);
            Assert.Equal([r.ToString()], await MissingAsync());
            await ExecAsync(factory.ConnectionString, grant);
        }
        Assert.Empty(await MissingAsync());
        Assert.Equal((HttpStatusCode.OK, "Healthy"), await GetAsync(factory, "/health/ready"));
    }

    /// <summary>
    /// The matrix asks for exactly what the shipped grants file grants (nothing more, so no unneeded privilege is demanded,
    /// and nothing less), plus the function calls; and it names every table and sequence the model maps.
    /// </summary>
    [Fact]
    public void The_matrix_equals_the_shipped_grants_and_covers_the_model()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "deploy", "staging", "runtime-grants.sql"))) dir = dir.Parent;
        var granted = new HashSet<string>();
        foreach (var line in File.ReadLines(Path.Combine(dir!.FullName, "deploy", "staging", "runtime-grants.sql")))
        {
            var m = System.Text.RegularExpressions.Regex.Match(line, @"^GRANT (.+?) ON (SCHEMA |SEQUENCE )?(.+?)\s+TO :""runtime_role"";");
            if (!m.Success) continue;
            var objects = m.Groups[3].Value.Split(',').Select(o => o.Trim());
            var column = System.Text.RegularExpressions.Regex.Match(m.Groups[1].Value, @"^SELECT \((.+)\)$");
            foreach (var o in objects)
            {
                if (column.Success)
                    foreach (var c in column.Groups[1].Value.Split(',')) granted.Add($"SELECT on column {o}:{c.Trim()}");
                else
                    foreach (var p in m.Groups[1].Value.Split(',').Select(p => p.Trim()))
                        granted.Add($"{p} on {(m.Groups[2].Value == "SCHEMA " ? "schema" : m.Groups[2].Value == "SEQUENCE " ? "sequence" : "table")} {o}");
            }
        }
        var required = RuntimePermissionMatrix.All.Where(r => r.Kind != RuntimePermissionMatrix.Function).Select(r => r.ToString()).ToHashSet();
        Assert.Equal(granted.Order(), required.Order());
        Assert.Equal(RuntimePermissionMatrix.All.Count, RuntimePermissionMatrix.All.Distinct().Count());
        Assert.DoesNotContain(RuntimePermissionMatrix.All, r => r.Privilege is "TRUNCATE" or "REFERENCES" or "TRIGGER" or "CREATE");

        using var factory = new ShahmApiFactory { CreateDatabase = false, Overrides = new() { ["ConnectionStrings:Shahm"] = "Host=127.0.0.1;Port=1;Database=none" } };
        using var scope = factory.Services.CreateScope();
        var model = scope.ServiceProvider.GetRequiredService<Shahm.Platform.Persistence.ShahmDbContext>().Model;
        var tables = RuntimePermissionMatrix.All.Where(r => r.Kind == RuntimePermissionMatrix.Table).Select(r => r.Object).ToHashSet();
        foreach (var entity in model.GetEntityTypes().Where(e => e.GetTableName() is not null))
            Assert.Contains($"{entity.GetSchema()}.{entity.GetTableName()}", tables);
        var sequences = RuntimePermissionMatrix.All.Where(r => r.Kind == RuntimePermissionMatrix.Sequence).Select(r => r.Object).ToHashSet();
        foreach (var sequence in model.GetSequences()) Assert.Contains($"{sequence.Schema}.{sequence.Name}", sequences);
    }

    private static Dictionary<string, string?> ProductionProfile(string connection) => new()
    {
        ["ConnectionStrings:Shahm"] = connection,
        ["Auth:PolicyProfile"] = "synthetic-test-profile",
        ["Auth:Approvals:SessionPolicyDecision"] = "synthetic-test-reference",
        ["Auth:Approvals:PasswordPolicyDecision"] = "D-P53",
        ["Auth:Approvals:UsernameReservationDecision"] = "synthetic-test-reference",
    };

    /// <summary>F2: outside the local environments a login with more than it needs is not ready; locally it is only logged.</summary>
    [Fact]
    public async Task An_over_privileged_login_is_not_ready_in_Production_and_only_logged_locally()
    {
        await using var setup = new RestrictedApiFactory();
        await setup.InitializeAsync();
        var runtime = new NpgsqlConnectionStringBuilder(setup.ConnectionString) { Username = setup.RuntimeRole, Password = null }.ConnectionString;

        await using (var asOwner = new ShahmApiFactory { EnvironmentName = "Production", CreateDatabase = false, Overrides = ProductionProfile(setup.ConnectionString) })
        {
            Assert.Equal((HttpStatusCode.ServiceUnavailable, "Unhealthy"), await GetAsync(asOwner, "/health/ready"));
            Assert.Contains(asOwner.Logs, l => l.Contains("Runtime login is over-privileged: ", StringComparison.Ordinal)
                && l.Contains("superuser", StringComparison.Ordinal) && l.Contains("owns the database", StringComparison.Ordinal));
        }
        await using (var asRuntime = new ShahmApiFactory { EnvironmentName = "Production", CreateDatabase = false, Overrides = ProductionProfile(runtime) })
            Assert.Equal((HttpStatusCode.OK, "Healthy"), await GetAsync(asRuntime, "/health/ready"));
        // D-A128: Testing without the local opt-in is a hosted-style run, so the environment name does not relax it.
        var hostedTesting = new Dictionary<string, string?>(ProductionProfile(setup.ConnectionString))
        {
            ["LocalDevelopment:Enabled"] = "", ["LocalSynthetic:Enabled"] = "", ["Auth:Browser:AllowedOrigins:0"] = "https://admin.example",
            ["TeamAccess:Members:0:Name"] = "tester", ["TeamAccess:Members:0:TokenSha256"] = ApiClient.NewTeamToken().Digest,
        };
        await using (var hostedOwner = new ShahmApiFactory { CreateDatabase = false, Overrides = hostedTesting })
            Assert.Equal((HttpStatusCode.ServiceUnavailable, "Unhealthy"), await GetAsync(hostedOwner, "/health/ready"));
        // A local development run (Testing + opt-in, the owner login of the normal test suite): ready, with a warning.
        await using var localOwner = new ShahmApiFactory { CreateDatabase = false, Overrides = new() { ["ConnectionStrings:Shahm"] = setup.ConnectionString } };
        Assert.Equal((HttpStatusCode.OK, "Healthy"), await GetAsync(localOwner, "/health/ready"));
        Assert.Contains(localOwner.Logs, l => l.Contains("Runtime login is over-privileged (allowed in local development mode only)", StringComparison.Ordinal));
    }

    /// <summary>F2: each kind of excess, given to the runtime login on its own, is reported by name and clears when removed.</summary>
    [Fact]
    public async Task Each_kind_of_excess_privilege_is_reported()
    {
        await using var factory = new RestrictedApiFactory();
        await factory.InitializeAsync();
        var role = $"\"{factory.RuntimeRole}\"";
        var helper = $"\"{factory.RuntimeRole}_helper\"";
        async Task<List<string>> ExcessAsync()
        {
            using var scope = factory.Services.CreateScope();
            return await SchemaReadinessHealthCheck.ExcessPrivilegesAsync(scope.ServiceProvider.GetRequiredService<Shahm.Platform.Persistence.ShahmDbContext>(), default);
        }
        Assert.Empty(await ExcessAsync());
        var cases = new (string Grant, string Revoke, string Expected)[]
        {
            ($"ALTER ROLE {role} CREATEDB", $"ALTER ROLE {role} NOCREATEDB", "can create databases"),
            ($"ALTER ROLE {role} CREATEROLE", $"ALTER ROLE {role} NOCREATEROLE", "can create roles"),
            ($"ALTER ROLE {role} BYPASSRLS", $"ALTER ROLE {role} NOBYPASSRLS", "bypasses row-level security"),
            ($"ALTER ROLE {role} REPLICATION", $"ALTER ROLE {role} NOREPLICATION", "replication"),
            ($"GRANT pg_read_all_data TO {role}", $"REVOKE pg_read_all_data FROM {role}", "member of pg_read_all_data"),
            ($"GRANT pg_write_all_data TO {role}", $"REVOKE pg_write_all_data FROM {role}", "member of pg_write_all_data"),
            ($"ALTER TABLE reference.areas OWNER TO {role}", "ALTER TABLE reference.areas OWNER TO CURRENT_USER", "owns objects in reference"),
            ($"CREATE ROLE {helper} CREATEROLE NOLOGIN; GRANT {helper} TO {role}", $"REVOKE {helper} FROM {role}; DROP ROLE {helper}",
                $"member of privileged role {factory.RuntimeRole}_helper"),
            // D-A129: membership that is not inherited still lets the login SET ROLE, so it is reported too.
            ($"GRANT pg_write_all_data TO {role} WITH INHERIT FALSE", $"REVOKE pg_write_all_data FROM {role}", "member of pg_write_all_data"),
            // D-A129: object privileges beyond runtime-grants.sql, granted directly or to PUBLIC.
            ($"GRANT DELETE ON orders.orders TO {role}", $"REVOKE DELETE ON orders.orders FROM {role}",
                "has 1 object privilege(s) beyond runtime-grants.sql, e.g. DELETE on orders.orders"),
            ($"GRANT TRUNCATE ON system.audit_events TO {role}", $"REVOKE TRUNCATE ON system.audit_events FROM {role}",
                "has 1 object privilege(s) beyond runtime-grants.sql, e.g. TRUNCATE on system.audit_events"),
            ("GRANT TRIGGER ON reference.areas TO PUBLIC", "REVOKE TRIGGER ON reference.areas FROM PUBLIC",
                "has 1 object privilege(s) beyond runtime-grants.sql, e.g. TRIGGER on reference.areas"),
            ($"GRANT CREATE ON SCHEMA reference TO {role}", $"REVOKE CREATE ON SCHEMA reference FROM {role}",
                "has 1 object privilege(s) beyond runtime-grants.sql, e.g. CREATE on schema reference"),
            ($"GRANT UPDATE ON SEQUENCE orders.order_number_seq TO {role}", $"REVOKE UPDATE ON SEQUENCE orders.order_number_seq FROM {role}",
                "has 1 object privilege(s) beyond runtime-grants.sql, e.g. UPDATE on sequence orders.order_number_seq"),
            ($"GRANT CREATE ON DATABASE \"{factory.DatabaseName}\" TO {role}", $"REVOKE CREATE ON DATABASE \"{factory.DatabaseName}\" FROM {role}",
                "has 1 object privilege(s) beyond runtime-grants.sql, e.g. CREATE on the database"),
        };
        foreach (var (grant, revoke, expected) in cases)
        {
            await ExecAsync(factory.ConnectionString, grant);
            // A role or ownership finding comes first; roles such as pg_write_all_data or ownership also bring object
            // privileges, reported after it in one summary line.
            var found = await ExcessAsync();
            Assert.True(found.Count > 0 && found[0] == expected, $"{grant}: {string.Join(" | ", found)}");
            await ExecAsync(factory.ConnectionString, revoke);
        }
        Assert.Empty(await ExcessAsync());
    }
}

