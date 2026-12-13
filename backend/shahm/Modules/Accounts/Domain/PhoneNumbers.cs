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
    public static string Digits(string raw)
    {
        var digits = new System.Text.StringBuilder(raw.Length);
        foreach (var ch in raw)
        {
            if (ch is >= '0' and <= '9') digits.Append(ch);
            else if (ch is >= '٠' and <= '٩') digits.Append((char)('0' + (ch - '٠')));
            else if (ch is >= '۰' and <= '۹') digits.Append((char)('0' + (ch - '۰')));
        }
        return digits.ToString();
    }

    /// <summary>
    /// The digits to look for in stored phones when <paramref name="search"/> reads as a (partial) phone number, else
    /// blank. A name search that merely contains a digit («مطعم 7») must not match every phone with that digit.
    /// </summary>
    public static string SearchDigits(string search) =>
        search.All(c => char.IsDigit(c) || c is ' ' or '+' or '-' or '(' or ')') ? Digits(search) : "";
}
