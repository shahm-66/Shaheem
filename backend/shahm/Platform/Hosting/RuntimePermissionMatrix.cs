namespace Shahm.Platform.Hosting;

/// <summary>
/// Every database privilege the API's runtime login needs, one entry per object and operation (stabilization correction
/// 2026-12-15, F2). It is the same set that <c>backend/deploy/staging/runtime-grants.sql</c> grants (a test keeps the two
/// equal), plus the functions the API calls, which PostgreSQL lets <c>PUBLIC</c> execute by default. Readiness checks each
/// entry, so a single missing privilege (for example only <c>UPDATE</c> on one table) keeps the instance not ready. Add an
/// entry in the same change as a new table, column read, sequence, lock or function call.
/// </summary>
public static class RuntimePermissionMatrix
{
    /// <summary>One required privilege. <see cref="Object"/> is <c>schema.table:column</c> for a column.</summary>
    public sealed record Requirement(string Kind, string Object, string Privilege)
    {
        public override string ToString() => $"{Privilege} on {Kind} {Object}";
    }

    public const string Schema = "schema", Table = "table", Column = "column", Sequence = "sequence", Function = "function";

    /// <summary>The whole matrix.</summary>
    public static readonly IReadOnlyList<Requirement> All = Build();

    private static List<Requirement> Build()
    {
        var all = new List<Requirement>();
        foreach (var s in new[] { "auth", "accounts", "finance", "tracking", "system", "reference", "pricing", "orders", "dispatch" })
            all.Add(new(Schema, s, "USAGE"));

        void T(string table, params string[] privileges) => all.AddRange(privileges.Select(p => new Requirement(Table, table, p)));
        // Identity: sign-in, sessions, refresh rotation, Admin reset/suspend (row locks need UPDATE).
        T("auth.users", "SELECT", "INSERT", "UPDATE");
        T("auth.roles", "SELECT");
        T("auth.user_roles", "SELECT", "INSERT");
        T("auth.user_sessions", "SELECT", "INSERT", "UPDATE");
        T("auth.refresh_tokens", "SELECT", "INSERT", "UPDATE");
        T("auth.username_reservations", "SELECT", "INSERT");
        foreach (var t in new[] { "auth.user_claims", "auth.user_logins", "auth.user_tokens", "auth.role_claims" }) T(t, "SELECT");
        // Accounts, wallet, availability, catalogue, Merchants, pricing.
        T("accounts.user_profiles", "SELECT", "INSERT", "UPDATE");
        T("accounts.captains", "SELECT", "INSERT", "UPDATE");
        T("finance.wallets", "SELECT", "INSERT", "UPDATE");
        T("tracking.captain_availability", "SELECT", "INSERT", "UPDATE");
        T("reference.governorates", "SELECT", "INSERT", "UPDATE");
        T("reference.areas", "SELECT", "INSERT", "UPDATE");
        T("reference.merchant_categories", "SELECT");
        T("accounts.merchants", "SELECT", "INSERT", "UPDATE");
        T("accounts.merchant_pickup_locations", "SELECT", "INSERT", "UPDATE");
        T("pricing.merchant_area_prices", "SELECT", "INSERT", "UPDATE");
        T("pricing.merchant_area_coverage", "SELECT", "INSERT", "DELETE");
        // Ledger: append-only.
        T("finance.wallet_recharges", "SELECT", "INSERT");
        T("finance.wallet_entries", "SELECT", "INSERT");
        // Registration, orders, dispatch, location.
        T("accounts.captain_registration_requests", "SELECT", "INSERT", "UPDATE");
        T("orders.delivery_quotes", "SELECT", "INSERT", "UPDATE");
        T("orders.orders", "SELECT", "INSERT", "UPDATE");
        T("orders.order_events", "SELECT", "INSERT");
        T("dispatch.order_offers", "SELECT", "INSERT", "UPDATE");
        T("orders.order_assignments", "SELECT", "INSERT", "UPDATE");
        T("tracking.captain_latest_locations", "SELECT", "INSERT", "UPDATE");
        // Platform: idempotency, append-only audit, read-only migration history (readiness itself).
        T("system.idempotency_records", "SELECT", "INSERT", "UPDATE");
        T("system.audit_events", "INSERT");
        T("system.__ef_migrations_history", "SELECT");
        // The price-copy history reads eight audit columns; subject, session and reason are not granted.
        foreach (var c in new[] { "id", "actor_user_id", "event_type", "resource_type", "resource_id", "outcome", "occurred_at", "changes" })
            all.Add(new(Column, "system.audit_events:" + c, "SELECT"));
        foreach (var s in new[] { "auth.user_number_seq", "accounts.captain_number_seq", "orders.order_number_seq" })
            all.Add(new(Sequence, s, "USAGE"));
        // Functions the API's SQL calls (PUBLIC may execute them by default; a revoke would break these routes).
        foreach (var f in new[]
                 {
                     "public.st_makepoint(double precision,double precision)", "public.st_setsrid(geometry,integer)",
                     "public.st_x(geometry)", "public.st_y(geometry)", "reference.normalize_area_name(text)",
                     "pg_catalog.pg_advisory_xact_lock(bigint)", "pg_catalog.hashtextextended(text,bigint)",
                 })
            all.Add(new(Function, f, "EXECUTE"));
        return all;
    }
}
