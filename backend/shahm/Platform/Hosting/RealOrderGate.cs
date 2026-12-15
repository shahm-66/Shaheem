using System.Net;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Npgsql;
using Shahm.Modules.Dispatch.Domain;
using Shahm.Modules.Orders.Domain;
using Shahm.Platform.Persistence;
using Shahm.Platform.Problems;

namespace Shahm.Platform.Hosting;

/// <summary>
/// The one server-side rule for real orders while D-P65 (source, retention and deletion of Google-derived points and
/// addresses) is open: order creation and progression run only in a <b>local synthetic</b> setup, proven by every layer at
/// once (stabilization correction B1, 2026-12-15). Any single failing layer refuses:
/// <list type="number">
/// <item><b>Build</b>: a Debug build. A Release build never allows them, whatever its environment or settings (compile-time).</item>
/// <item><b>Environment</b>: exactly <c>Development</c> or <c>Testing</c>.</item>
/// <item><b>Opt-in</b>: <c>LocalSynthetic:Enabled</c> is exactly <c>true</c>; missing or any other value is off.</item>
/// <item><b>No trusted proxies</b>: <c>Network:TrustedProxies</c> is empty, so no forwarded header can rewrite the client.</item>
/// <item><b>Local database</b>: every host of the connection string is loopback or a Unix socket.</item>
/// <item><b>Synthetic database marker</b>: the database's comment is exactly
/// <c>shahm-synthetic-v2:&lt;its name&gt;:&lt;the cluster's system identifier&gt;</c>. Only the database owner can set it
/// (the runtime login cannot). The system identifier is unique to the PostgreSQL cluster, so a dump restored anywhere else,
/// a hosted database included, no longer matches even when <c>pg_dump --create</c> carries the comment (D-A128).</item>
/// <item><b>Local listener</b>: every address the server listens on is loopback (a Debug image listening on all interfaces,
/// as a container does, is refused).</item>
/// <item><b>Local request</b>: the socket peer is loopback, the <c>Host</c> header is a loopback name, and no proxy or
/// forwarding header is present.</item>
/// </list>
/// No caller value can open it. These layers are evidence, not proof, of local execution: a proxy on the same machine that
/// strips forwarding headers and rewrites <c>Host</c> passes the request layers, and a loopback database may be a tunnel.
/// What keeps hosted servers out is that they run Release builds (deployment policy, D-A128) and never hold a database marked
/// in their own cluster. Enabling real orders needs D-P65 decided and the owner's approval, then a reviewed change here.
/// </summary>
public sealed class RealOrderGate
{
    /// <summary>The comment prefix that marks a synthetic database; the database's name and the cluster identifier follow it.</summary>
    public const string MarkerPrefix = "shahm-synthetic-v2:";

    /// <summary>The exact marker text for a database in a cluster (as <c>pg_control_system().system_identifier</c> reads).</summary>
    public static string MarkerText(string database, string systemIdentifier) => $"{MarkerPrefix}{database}:{systemIdentifier}";

    /// <summary>The environments that may hold only local synthetic data.</summary>
    public static readonly IReadOnlyList<string> SyntheticEnvironments = LocalDevelopment.Environments;

    /// <summary>Headers a reverse proxy or load balancer adds; their presence means the request did not come from this machine.</summary>
    public static readonly IReadOnlyList<string> ProxyHeaders =
    [
        "Forwarded", "X-Forwarded-For", "X-Forwarded-Host", "X-Forwarded-Proto", "X-Forwarded-Port", "X-Forwarded-Prefix",
        "X-Real-IP", "Via", "X-Original-For", "X-Original-Host", "X-Original-Proto", "X-Client-IP", "X-Cluster-Client-IP",
        "CF-Connecting-IP", "True-Client-IP", "Fastly-Client-IP", "X-Envoy-External-Address", "X-Azure-ClientIP",
    ];

    /// <summary>True only for a Debug build of this assembly (fixed when it was compiled).</summary>
    public const bool CompiledForSynthetic = LocalDevelopment.DebugBuild;

    private readonly IReadOnlyList<string> _staticRefusals;
    private readonly SyntheticDatabaseMarker _marker;
    private readonly IServer? _server;

    public RealOrderGate(IHostEnvironment environment, IConfiguration configuration, SyntheticDatabaseMarker marker, ILogger<RealOrderGate> logger,
        IServer? server = null)
    {
        _marker = marker;
        _server = server;
        _staticRefusals = StaticRefusals(CompiledForSynthetic, environment.EnvironmentName, configuration[LocalDevelopment.SyntheticOrdersKey],
            TrustedProxies.Read(configuration).Count, configuration.GetConnectionString("Shahm"));
        if (_staticRefusals.Count == 0)
            logger.LogWarning("Order operations: local synthetic mode is configured; each request must still prove a synthetic database and a local caller.");
        else
            logger.LogInformation("Order operations: refused on this host ({Reasons}).", string.Join(", ", _staticRefusals));
    }

    /// <summary>The layers that fail before any request (fixed words; empty when all hold).</summary>
    public IReadOnlyList<string> StaticRefusalReasons => _staticRefusals;

    /// <summary>Every layer, for a request about to run an order command. Refusal reasons are fixed words.</summary>
    public async ValueTask<IReadOnlyList<string>> RefusalsAsync(HttpContext? http, CancellationToken ct)
    {
        if (_staticRefusals.Count > 0) return _staticRefusals;
        var refusals = new List<string>(ListenRefusals(ListenAddresses));
        refusals.AddRange(RequestRefusals(http));
        if (!await _marker.IsMarkedAsync(ct)) refusals.Add("database_marker");
        return refusals;
    }

    /// <summary>As <see cref="RefusalsAsync"/>, for a synchronous save: the marker comes from the last check (unknown = refused).</summary>
    public IReadOnlyList<string> RefusalsCached(HttpContext? http)
    {
        if (_staticRefusals.Count > 0) return _staticRefusals;
        var refusals = new List<string>(ListenRefusals(ListenAddresses));
        refusals.AddRange(RequestRefusals(http));
        if (_marker.LastKnown != true) refusals.Add("database_marker");
        return refusals;
    }

    /// <summary>The layers decided by the build and the configuration.</summary>
    public static IReadOnlyList<string> StaticRefusals(bool compiledForSynthetic, string environment, string? optIn, int trustedProxyCount, string? connectionString)
    {
        var refusals = new List<string>();
        if (!compiledForSynthetic) refusals.Add("release_build");
        if (!SyntheticEnvironments.Contains(environment, StringComparer.Ordinal)) refusals.Add("environment");
        if (!string.Equals(optIn?.Trim(), "true", StringComparison.OrdinalIgnoreCase)) refusals.Add("opt_in");
        if (trustedProxyCount > 0) refusals.Add("trusted_proxies");
        if (!IsLocalDatabase(connectionString)) refusals.Add("database_host");
        return refusals;
    }

    /// <summary>The addresses the server reports it listens on (none for an in-memory test server).</summary>
    public IReadOnlyList<string> ListenAddresses =>
        _server?.Features.Get<IServerAddressesFeature>()?.Addresses.ToArray() ?? [];

    /// <summary><c>listen_address</c> when any listener is not loopback (all interfaces, a LAN or public address).</summary>
    public static IReadOnlyList<string> ListenRefusals(IEnumerable<string> addresses) =>
        addresses.All(IsLoopbackListenAddress) ? [] : ["listen_address"];

    /// <summary>A Kestrel listen address bound to loopback only, or a Unix socket.</summary>
    public static bool IsLoopbackListenAddress(string address)
    {
        BindingAddress parsed;
        try { parsed = BindingAddress.Parse(address); }
        catch (FormatException) { return false; }
        if (parsed.IsUnixPipe) return true;
        return IsLoopbackHost(parsed.Host);
    }

    /// <summary>
    /// The layers decided by the request. Without a request (test fixtures; no product code writes orders outside a request)
    /// they are not evaluated: the build, environment, opt-in, database and marker layers still apply.
    /// </summary>
    public static IReadOnlyList<string> RequestRefusals(HttpContext? http)
    {
        if (http is null) return [];
        var refusals = new List<string>();
        if (!IsLoopback(http.Connection.RemoteIpAddress)) refusals.Add("remote_address");
        if (!IsLoopbackHost(http.Request.Host.Host)) refusals.Add("host_header");
        if (ProxyHeaders.Any(h => http.Request.Headers.ContainsKey(h))) refusals.Add("proxy_headers");
        return refusals;
    }

    /// <summary>True when every host of the connection string is loopback or a Unix socket path.</summary>
    public static bool IsLocalDatabase(string? connectionString)
    {
        if (string.IsNullOrWhiteSpace(connectionString)) return false;
        string? hosts;
        try { hosts = new NpgsqlConnectionStringBuilder(connectionString).Host; }
        catch (ArgumentException) { return false; }
        if (string.IsNullOrWhiteSpace(hosts)) return false;
        foreach (var raw in hosts.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
        {
            if (raw.StartsWith('/')) continue; // a Unix socket directory on this machine
            var host = raw.StartsWith('[') ? raw[1..raw.IndexOf(']')] : raw.Count(c => c == ':') == 1 ? raw[..raw.IndexOf(':')] : raw;
            if (!IsLoopbackHost(host)) return false;
        }
        return true;
    }

    /// <summary>A loopback address, including an IPv4-mapped one.</summary>
    public static bool IsLoopback(IPAddress? address) =>
        address is not null && (IPAddress.IsLoopback(address) || (address.IsIPv4MappedToIPv6 && IPAddress.IsLoopback(address.MapToIPv4())));

    /// <summary><c>localhost</c> or a loopback literal (a name is never resolved).</summary>
    public static bool IsLoopbackHost(string? host) =>
        !string.IsNullOrEmpty(host)
        && (string.Equals(host, "localhost", StringComparison.OrdinalIgnoreCase)
            || (IPAddress.TryParse(host.Trim('[', ']'), out var ip) && IsLoopback(ip)));
}

/// <summary>
/// Reads the synthetic-database marker (the database comment, bound to the database name and the cluster's system
/// identifier) through the API's own connection. A positive answer is
/// reused for five minutes, a negative one for thirty seconds; a failure counts as unmarked and is not kept.
/// </summary>
public sealed class SyntheticDatabaseMarker(IServiceScopeFactory scopes, TimeProvider clock)
{
    private static readonly TimeSpan KeepMarked = TimeSpan.FromMinutes(5), KeepUnmarked = TimeSpan.FromSeconds(30);
    private readonly Lock _gate = new();
    private (bool Marked, DateTimeOffset At)? _last;

    /// <summary>The last answer, or null when none is current.</summary>
    public bool? LastKnown
    {
        get
        {
            lock (_gate) return _last is { } l && clock.GetUtcNow() - l.At < (l.Marked ? KeepMarked : KeepUnmarked) ? l.Marked : null;
        }
    }

    public async ValueTask<bool> IsMarkedAsync(CancellationToken ct)
    {
        if (LastKnown is { } known) return known;
        bool marked;
        try
        {
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<ShahmDbContext>();
            // The comment, the database's name and the cluster's system identifier, in one statement.
            var row = await db.Database.SqlQuery<string>($"""
                SELECT coalesce(shobj_description(d.oid, 'pg_database'), '') || '|' || current_database()
                       || '|' || (SELECT system_identifier FROM pg_control_system())::text AS "Value"
                FROM pg_database d WHERE d.datname = current_database()
                """).SingleAsync(ct);
            var parts = row.Split('|');
            marked = parts.Length == 3 && parts[0] == RealOrderGate.MarkerText(parts[1], parts[2]);
        }
        catch (Exception e) when (e is NpgsqlException or InvalidOperationException or TimeoutException)
        {
            return false;
        }
        lock (_gate) _last = (marked, clock.GetUtcNow());
        return marked;
    }
}

/// <summary>Thrown when a write would create or advance an order while <see cref="RealOrderGate"/> refuses it.</summary>
public sealed class RealOrdersBlockedException() : InvalidOperationException("Order creation and progression are not enabled on this deployment (D-P65).");

/// <summary>The route convention that puts <see cref="RealOrderGate"/> in front of an order command.</summary>
public static class RealOrderGateConventions
{
    /// <summary>
    /// Answers <c>403 orders_not_enabled</c> before the handler runs (so before any idempotency record, lock or write)
    /// when any layer refuses. Declare <see cref="ApiProblems.OrdersNotEnabled"/> in the route's problems too.
    /// </summary>
    public static RouteHandlerBuilder RequireRealOrderGate(this RouteHandlerBuilder builder) =>
        builder.AddEndpointFilter(async (context, next) =>
        {
            var http = context.HttpContext;
            var refusals = await http.RequestServices.GetRequiredService<RealOrderGate>().RefusalsAsync(http, http.RequestAborted);
            if (refusals.Count == 0) return await next(context);
            http.RequestServices.GetRequiredService<ILogger<RealOrderGate>>()
                .LogInformation("Order command refused ({Reasons}).", string.Join(", ", refusals));
            return ApiProblems.Result(ApiProblems.OrdersNotEnabled, http);
        });
}

/// <summary>
/// What counts as creating or advancing order work (D-A129, hardened in R12). One rule set, used by the EF backstop below and
/// mirrored by the database trigger function of migration <c>OrderWriteGuardHardeningR12</c> (a test runs both over the same
/// changes). Outside a synthetic database only de-escalation is allowed, and only these columns may change; every other
/// column (identity, ownership, snapshots, customer data, timestamps) is immutable:
/// <list type="bullet">
/// <item>Order: <c>status</c> with <c>updated_at</c>, plus <c>cancelled_at</c> when cancelling. Cancel from
/// <see cref="OrderStatuses.MerchantCancellable"/> before the first arrival (D-A91); back to <c>pending_dispatch</c> from an
/// offer (expiry); <c>dispatch_expired</c> from any status (current behaviour kept: no approved source states).</item>
/// <item>Offer: <c>open → expired</c> setting <c>responded_at</c>, or <c>open → withdrawn</c> setting <c>withdrawn_at</c>.</item>
/// <item>Assignment: <c>ended_at</c> from null to a time, once.</item>
/// <item>Event: inserting a cancellation or expiry event; the history is append-only (no update or delete).</item>
/// </list>
/// </summary>
public static class OrderWriteRules
{
    /// <summary>The SQLSTATE the database trigger raises; the API answers it with <c>403 orders_not_enabled</c>.</summary>
    public const string RefusalSqlState = "SH065";

    /// <summary>History events that record progress (an offer, its acceptance, the arrival).</summary>
    public static readonly IReadOnlyList<string> AdvancingEvents =
        [OrderEventTypes.OfferedPrivately, OrderEventTypes.OfferAccepted, OrderEventTypes.PickupArrived];

    /// <summary>The <c>orders.orders</c> columns a de-escalation may change.</summary>
    public static readonly IReadOnlyList<string> OrderMutableColumns = ["status", "cancelled_at", "updated_at"];

    /// <summary>The <c>dispatch.order_offers</c> columns a de-escalation may change.</summary>
    public static readonly IReadOnlyList<string> OfferMutableColumns = ["status", "responded_at", "withdrawn_at"];

    /// <summary>The <c>orders.order_assignments</c> column ending an assignment may change.</summary>
    public static readonly IReadOnlyList<string> AssignmentMutableColumns = ["ended_at"];

    /// <summary>
    /// An order status change that de-escalates: cancelling before the first arrival from a cancellable status (D-A91),
    /// expiry back to <c>pending_dispatch</c>, or <c>dispatch_expired</c>.
    /// </summary>
    public static bool OrderStatusChangeAllowed(string from, string to, bool arrived) => to switch
    {
        OrderStatuses.Cancelled => OrderStatuses.MerchantCancellable.Contains(from) && !arrived,
        OrderStatuses.PendingDispatch => from is OrderStatuses.OfferedPrivately or OrderStatuses.AwaitingCaptain,
        // No approved rule names the statuses dispatch_expired may follow; the R11 behaviour (any) is kept (open question).
        OrderStatuses.DispatchExpired => true,
        _ => false,
    };

    /// <summary>
    /// An update of one order row: <paramref name="changed"/> are the columns whose value differs; the other arguments are
    /// the stored (old) and new status and the stored arrival and cancellation times.
    /// </summary>
    public static bool OrderUpdateAllowed(IReadOnlyCollection<string> changed, string from, string to, bool arrived, bool wasCancelledAt) =>
        changed.Count == 0
        || (changed.All(OrderMutableColumns.Contains) && changed.Contains("status")
            && (!changed.Contains("cancelled_at") || (to == OrderStatuses.Cancelled && !wasCancelledAt))
            && OrderStatusChangeAllowed(from, to, arrived));

    /// <summary>
    /// An update of one offer row: only an open offer closes, by expiry (setting <c>responded_at</c>) or withdrawal
    /// (setting <c>withdrawn_at</c>); an accepted, expired or withdrawn offer never changes.
    /// </summary>
    public static bool OfferUpdateAllowed(IReadOnlyCollection<string> changed, string from, string to, bool wasResponded, bool wasWithdrawn) =>
        changed.Count == 0
        || (changed.All(OfferMutableColumns.Contains) && changed.Contains("status") && from == OfferStatuses.Open
            && to switch
            {
                OfferStatuses.Expired => changed.Contains("responded_at") && !changed.Contains("withdrawn_at") && !wasResponded,
                OfferStatuses.Withdrawn => changed.Contains("withdrawn_at") && !changed.Contains("responded_at") && !wasWithdrawn,
                _ => false,
            });

    /// <summary>An update of one assignment row: only ending an active assignment, once.</summary>
    public static bool AssignmentUpdateAllowed(IReadOnlyCollection<string> changed, bool wasEnded) =>
        changed.Count == 0 || (changed.Count == 1 && changed.Contains("ended_at") && !wasEnded);

    /// <summary>True when the tracked change creates or advances order work, or rewrites what must not change.</summary>
    public static bool Advances(EntityEntry entry) => entry.State switch
    {
        EntityState.Added => entry.Entity is Order or OrderOffer or OrderAssignment
            || (entry.Entity is OrderEvent e && AdvancingEvents.Contains(e.EventType)),
        EntityState.Modified => entry.Entity switch
        {
            Order => !OrderUpdateAllowed(ChangedColumns(entry),
                Original<string>(entry, nameof(Order.Status)), Current<string>(entry, nameof(Order.Status)),
                Original<DateTimeOffset?>(entry, nameof(Order.PickupArrivedAt)) is not null,
                Original<DateTimeOffset?>(entry, nameof(Order.CancelledAt)) is not null),
            OrderOffer => !OfferUpdateAllowed(ChangedColumns(entry),
                Original<string>(entry, nameof(OrderOffer.Status)), Current<string>(entry, nameof(OrderOffer.Status)),
                Original<DateTimeOffset?>(entry, nameof(OrderOffer.RespondedAt)) is not null,
                Original<DateTimeOffset?>(entry, nameof(OrderOffer.WithdrawnAt)) is not null),
            OrderAssignment => !AssignmentUpdateAllowed(ChangedColumns(entry),
                Original<DateTimeOffset?>(entry, nameof(OrderAssignment.EndedAt)) is not null),
            OrderEvent => true, // the history is append-only
            _ => false,
        },
        EntityState.Deleted => entry.Entity is OrderEvent, // the history is append-only
        _ => false,
    };

    /// <summary>The column names of the properties whose value differs from the loaded one.</summary>
    private static List<string> ChangedColumns(EntityEntry entry) =>
        [.. entry.Properties.Where(p => p.IsModified && !Equals(p.OriginalValue, p.CurrentValue)).Select(p => p.Metadata.GetColumnName())];

    private static T Original<T>(EntityEntry entry, string property) => (T)entry.Property(property).OriginalValue!;
    private static T Current<T>(EntityEntry entry, string property) => (T)entry.Property(property).CurrentValue!;
}

/// <summary>
/// The application backstop behind the route filter: unless every layer holds, an EF save that creates or advances order
/// work (<see cref="OrderWriteRules.Advances"/>: added orders, offers, assignments, progress events, and modifications that
/// accept, arrive or reopen) is refused before any SQL is sent, with or without a request. Cancelling, expiry and every
/// non-order write stay allowed. This interceptor sees EF saves only: bulk updates (<c>ExecuteUpdate</c>/<c>ExecuteDelete</c>)
/// and raw SQL bypass it, so the database trigger (migrations <c>OrderWriteGuardR11</c> and <c>OrderWriteGuardHardeningR12</c>) refuses the same writes on any database that is
/// not marked synthetic, and an architecture test forbids bulk or raw writes to the order tables in the API's code.
/// </summary>
internal sealed class RealOrderWriteGuard(RealOrderGate gate, IHttpContextAccessor http) : SaveChangesInterceptor
{
    public override InterceptionResult<int> SavingChanges(DbContextEventData eventData, InterceptionResult<int> result)
    {
        if (AdvancesOrderWork(eventData.Context) && gate.RefusalsCached(http.HttpContext).Count > 0) throw new RealOrdersBlockedException();
        return result;
    }

    public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
    {
        if (AdvancesOrderWork(eventData.Context) && (await gate.RefusalsAsync(http.HttpContext, cancellationToken)).Count > 0)
            throw new RealOrdersBlockedException();
        return result;
    }

    private static bool AdvancesOrderWork(DbContext? context) =>
        context is not null && context.ChangeTracker.Entries().Any(OrderWriteRules.Advances);
}
