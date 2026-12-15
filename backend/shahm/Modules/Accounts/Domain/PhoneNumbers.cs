using Shahm.Platform.Text;

namespace Shahm.Modules.Accounts.Domain;

/// <summary>
/// Phone rule shared with the web portal (FU-1.2 §1.3): Arabic-Indic digits become Latin digits,
/// other characters are dropped, and the result must be exactly 10 digits (leading zero kept).
/// </summary>
public static class PhoneNumbers
{
    public static string? Normalize(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var digits = Digits(raw);
        return digits.Length == 10 ? digits : null;
    }

    /// <summary>
    /// Every digit of <paramref name="raw"/> as a Latin digit, in order, whatever the length (used to
    /// search stored phone numbers by a partial number typed with Arabic-Indic or Latin digits).
    /// </summary>
    public static string Digits(string raw) => PhoneDigits.Extract(raw);
}
