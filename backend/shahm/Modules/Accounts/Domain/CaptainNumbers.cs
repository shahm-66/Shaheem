using System.Globalization;

namespace Shahm.Modules.Accounts.Domain;

/// <summary>
/// The Captain registration number (D-A120): a permanent business number issued when the approved Captain roster row
/// is created. The database keeps a plain positive number from <c>accounts.captain_number_seq</c>; this class is the
/// only place that formats or parses it. Shown to Admins as <c>KP-0001</c>, with more digits when needed. It is not
/// the account's own <c>U-…</c> number (D-A106), and authorization never depends on it.
/// </summary>
public static class CaptainNumbers
{
    /// <summary>Prefix of the display code.</summary>
    public const string Prefix = "KP-";

    /// <summary>Formats a number, for example <c>KP-0001</c> or <c>KP-12345</c>.</summary>
    public static string Format(long number) => Prefix + number.ToString("D4", CultureInfo.InvariantCulture);

    /// <summary>
    /// Reads a complete code: the prefix in any letter case, then digits with or without leading zeros (Arabic-Indic
    /// digits too). Bare digits are not a code, because the directory search reads them as part of a phone number.
    /// </summary>
    public static bool TryParse(string? raw, out long number)
    {
        number = 0;
        var value = raw?.Trim() ?? "";
        if (!value.StartsWith(Prefix, StringComparison.OrdinalIgnoreCase)) return false;
        var typed = value[Prefix.Length..];
        var digits = PhoneNumbers.Digits(typed);
        return digits.Length == typed.Length && digits.Length is > 0 and <= 18
            && long.TryParse(digits, NumberStyles.None, CultureInfo.InvariantCulture, out number) && number > 0;
    }
}
