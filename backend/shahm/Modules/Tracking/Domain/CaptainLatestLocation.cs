using NetTopologySuite.Geometries;

namespace Shahm.Modules.Tracking.Domain;

/// <summary>
/// The latest location fix one Captain reported (<c>tracking.captain_latest_locations</c>, one row per
/// Captain, D-A57/D-A98: no per-second archive). The fix belongs to the session that sent it; a fix
/// from an ended or replaced session never counts. Freshness is measured from <see cref="ReceivedAt"/>
/// (server time); <see cref="CapturedAt"/> (device time) only orders samples within one session, so a
/// late or repeated sample cannot reset freshness.
/// </summary>
public sealed class CaptainLatestLocation
{
    /// <summary>The Captain (primary key).</summary>
    public Guid CaptainUserId { get; set; }
    /// <summary>The session whose access token reported the fix.</summary>
    public Guid SessionId { get; set; }
    /// <summary>The position (X = longitude, Y = latitude).</summary>
    public Point Point { get; set; } = null!;
    /// <summary>The device's accuracy radius in metres.</summary>
    public double AccuracyMeters { get; set; }
    /// <summary>Device time of the fix, as reported; used only to ignore older samples.</summary>
    public DateTimeOffset CapturedAt { get; set; }
    /// <summary>Server time the fix was stored (UTC).</summary>
    public DateTimeOffset ReceivedAt { get; set; }
}
