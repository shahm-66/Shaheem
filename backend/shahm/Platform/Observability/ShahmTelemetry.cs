using System.Diagnostics.Metrics;

namespace Shahm.Platform.Observability;

/// <summary>
/// SHAHM's own metrics (stabilization task 2026-12-15, Phase 5). Vendor-neutral <see cref="System.Diagnostics.Metrics"/>
/// instruments on the meter <see cref="MeterName"/>: nothing is exported until an operator attaches a collector, and an
/// absent collector costs nothing and never stops the API. ASP.NET Core (<c>Microsoft.AspNetCore.Hosting</c>: request
/// count, status and duration per route template) and Npgsql (<c>Npgsql</c>: command duration, connection pool use and
/// waits) publish the rest.
/// <para>
/// Privacy and cardinality rule for every tag here: only fixed, code-defined words (event types, outcomes). Never a user,
/// order, offer or session id, a coordinate, an address, a URL, a token or any request body.
/// </para>
/// </summary>
public static class ShahmTelemetry
{
    /// <summary>The meter name to enable in a collector (for example <c>dotnet-counters monitor --counters Shahm.Api</c>).</summary>
    public const string MeterName = "Shahm.Api";

    private static readonly Meter Meter = new(MeterName);

    /// <summary>Committed order history events. Tag <c>shahm.event</c>: offered_privately, offer_expired, offer_accepted, pickup_arrived, order_cancelled.</summary>
    public static readonly Counter<long> OrderEvents = Meter.CreateCounter<long>("shahm.order.events", unit: "{event}",
        description: "Order history events committed to the database (offer lifecycle, arrival, cancellation).");

    /// <summary>
    /// Committed audit rows whose outcome is not a success: refused sign-ins, refresh reuse, refused Admin actions.
    /// Tags <c>shahm.audit_event</c> (the audit type) and <c>shahm.outcome</c> (denied, failure).
    /// </summary>
    public static readonly Counter<long> AuditRefusals = Meter.CreateCounter<long>("shahm.audit.refusals", unit: "{event}",
        description: "Audited refusals and failures (authentication and authorization included), counted at commit.");

    /// <summary>Captain location reports. Tag <c>shahm.result</c>: stored, ignored (older or repeated sample), invalid, not_captain.</summary>
    public static readonly Counter<long> LocationReports = Meter.CreateCounter<long>("shahm.location.reports", unit: "{report}",
        description: "Captain foreground location reports by result.");

    /// <summary>Database time of one location report (upsert and read-back). Same <c>shahm.result</c> tag.</summary>
    public static readonly Histogram<double> LocationReportDuration = Meter.CreateHistogram<double>("shahm.location.report.duration", unit: "s",
        description: "Database time of a Captain location report.");

    /// <summary>Point-address lookups at the external provider. Tag <c>shahm.outcome</c>: answered, unavailable, quota_exhausted, failed.</summary>
    public static readonly Counter<long> AddressLookups = Meter.CreateCounter<long>("shahm.address.lookups", unit: "{lookup}",
        description: "Point-address lookups by outcome (Google Geocoding when configured).");
}
