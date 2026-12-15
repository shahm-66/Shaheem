using System.Text;

namespace Shahm.Platform.Text;

internal static class PhoneDigits
{
    public static string Extract(string raw)
    {
        var digits = new StringBuilder(raw.Length);
        foreach (var ch in raw)
        {
            if (ch is >= '0' and <= '9') digits.Append(ch);
            else if (ch is >= '٠' and <= '٩') digits.Append((char)('0' + (ch - '٠')));
            else if (ch is >= '۰' and <= '۹') digits.Append((char)('0' + (ch - '۰')));
        }
        return digits.ToString();
    }
}
