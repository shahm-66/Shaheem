using System.Globalization;

namespace Shahm.Modules.Identity.Contracts;

/// <summary>
/// Display numbers for users (owner decision 2026-12-06, Slice B §3). The database keeps a plain unique
/// number; this is the only place that formats it, so the still-open display format can change without
/// a migration. Provisional format: <c>U-1001</c>. Authorization never depends on the number.
/// </summary>
public static class UserReferences
{
    /// <summary>Prefix of a user display number.</summary>
    public const string Prefix = "U-";
    /// <summary>First user number issued by <c>auth.user_number_seq</c>.</summary>
    public const long FirstUserNumber = 1001;

    /// <summary>Formats a user number, for example <c>U-1001</c>.</summary>
    public static string Format(long userNumber) => Prefix + userNumber.ToString(CultureInfo.InvariantCulture);
}
