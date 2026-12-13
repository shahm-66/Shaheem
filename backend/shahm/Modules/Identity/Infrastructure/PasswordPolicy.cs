using System.Reflection;
using System.Text;
using Microsoft.Extensions.Options;
using Shahm.Modules.Identity.Security;

namespace Shahm.Modules.Identity.Infrastructure;

/// <summary>
/// The one policy for every new password (owner rules, D-P53): Admin, Merchant and Captain accounts,
/// Captain self-registration, Admin password resets and the first-Admin bootstrap command.
/// <list type="bullet">
/// <item>8–128 Unicode code points;</item>
/// <item>at least one <c>A–Z</c>, one <c>a–z</c>, one <c>0–9</c> and one underscore <c>_</c> (U+005F);</item>
/// <item>no other character, spaces included;</item>
/// <item>not a common password and not containing the username.</item>
/// </list>
/// It is never applied at sign-in (D-A65), so passwords set under an earlier policy keep working. The
/// value is checked exactly as entered and locally only; it is never trimmed, normalized, logged or sent
/// anywhere, and the result holds codes only.
/// </summary>
public sealed class PasswordPolicy(IOptions<AuthOptions> options)
{
    /// <summary>The only permitted symbol: ASCII underscore (owner clarification, 2026-12-13).</summary>
    public const char Underscore = '_';

    /// <summary>
    /// Shortest username, without its underscores, that is also searched for with underscores ignored. Below
    /// this, a name such as <c>a___</c> would refuse every password holding an "a".
    /// </summary>
    private const int MinFoldedUsernameLength = 3;

    private readonly PasswordPolicyOptions _options = options.Value.Password;
    private readonly HashSet<string> _blocked = LoadBlocklist();

    /// <summary>
    /// Returns the code of every rule the password breaks, length first; empty when it is acceptable.
    /// An empty password reports only <c>password_required</c>.
    /// </summary>
    public IReadOnlyList<string> Validate(string? password, string? username)
    {
        if (string.IsNullOrEmpty(password)) return ["password_required"];

        var errors = new List<string>();
        var codePoints = password.EnumerateRunes().Count();
        if (codePoints < _options.MinCodePoints) errors.Add("password_too_short");
        if (codePoints > _options.MaxCodePoints) errors.Add("password_too_long");

        if (!password.Any(char.IsAsciiLetterUpper)) errors.Add("password_missing_uppercase");
        if (!password.Any(char.IsAsciiLetterLower)) errors.Add("password_missing_lowercase");
        if (!password.Any(char.IsAsciiDigit)) errors.Add("password_missing_digit");
        if (!password.Contains(Underscore)) errors.Add("password_missing_underscore");
        if (password.Any(c => !char.IsAsciiLetterOrDigit(c) && c != Underscore)) errors.Add("password_invalid_character");

        // Every valid password holds an underscore, so both comparisons ignore it; otherwise "Password123_"
        // would pass as uncommon. Only these copies change: the password itself is kept as entered.
        var folded = Fold(password);
        if (_blocked.Contains(folded) || IsSingleRepeatedRune(folded) || IsRepeatedBlockedWord(folded))
            errors.Add("password_too_common");
        if (!string.IsNullOrEmpty(username) && ContainsUsername(password, folded, username))
            errors.Add("password_contains_username");
        return errors;
    }

    /// <summary>The comparison copy: lower case, without underscores.</summary>
    private static string Fold(string value) => value.Replace(Underscore.ToString(), "").ToLowerInvariant();

    /// <summary>
    /// Finds the username as it is written, or with underscores ignored on both sides: usernames may hold them
    /// too, so <c>nadia_k</c> is found in <c>NadiaK_47</c> and in <c>Na_dia_k47</c>.
    /// </summary>
    private static bool ContainsUsername(string password, string folded, string username)
    {
        if (password.Contains(username, StringComparison.OrdinalIgnoreCase)) return true;
        var foldedUsername = Fold(username);
        return foldedUsername.Length >= MinFoldedUsernameLength && folded.Contains(foldedUsername, StringComparison.Ordinal);
    }

    private static bool IsSingleRepeatedRune(string password)
    {
        Rune? first = null;
        foreach (var rune in password.EnumerateRunes())
        {
            first ??= rune;
            if (rune != first) return false;
        }
        return true;
    }

    /// <summary>Catches padding such as "passwordpassword" built from a blocked word.</summary>
    private bool IsRepeatedBlockedWord(string folded)
    {
        for (var size = 3; size <= folded.Length / 2; size++)
        {
            if (folded.Length % size != 0) continue;
            var unit = folded[..size];
            if (!_blocked.Contains(unit)) continue;
            var repeated = string.Concat(Enumerable.Repeat(unit, folded.Length / size));
            if (repeated == folded) return true;
        }
        return false;
    }

    private static HashSet<string> LoadBlocklist()
    {
        var assembly = Assembly.GetExecutingAssembly();
        var name = assembly.GetManifestResourceNames().Single(n => n.EndsWith("common-passwords.txt", StringComparison.Ordinal));
        using var stream = assembly.GetManifestResourceStream(name)!;
        using var reader = new StreamReader(stream);
        var set = new HashSet<string>(StringComparer.Ordinal);
        while (reader.ReadLine() is { } line)
        {
            var entry = line.Trim();
            if (entry.Length == 0 || entry.StartsWith('#')) continue;
            set.Add(Fold(entry)); // Folded like the password, so an entry with an underscore still matches.
        }
        return set;
    }
}
