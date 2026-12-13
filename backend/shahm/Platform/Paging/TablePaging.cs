using System.Globalization;

namespace Shahm.Platform.Paging;

/// <summary>
/// One numbered page of a live table (D-A119). <see cref="ReturnedCount"/> is the number of rows on this
/// page; <see cref="Total"/> is the number of rows matching the request's scope and filters, from which
/// the client derives the page buttons. A page past the end is empty with the same total.
/// </summary>
public sealed record TablePage<T>(IReadOnlyList<T> Items, int Page, int PageSize, int ReturnedCount, int Total);

/// <summary>The D-A119 page limit and the shared reading of <c>page</c> and <c>pageSize</c>.</summary>
public static class TablePaging
{
    /// <summary>The most rows one live table response carries.</summary>
    public const int PageSize = 10;

    /// <summary>
    /// The collation of every account list sorted by name (D-A119): PostgreSQL's ICU Arabic order, the same on every
    /// database whatever its default locale. Arabic names come before Latin ones, hamza forms of alef sort together and
    /// letter case is secondary. It is deterministic, so only identical names fall through to the ID.
    /// </summary>
    public const string NameCollation = "ar-x-icu";

    /// <summary>The largest page number whose offset still fits in an <see cref="int"/>.</summary>
    public const int MaxPage = int.MaxValue / PageSize;

    /// <summary>Builds the page envelope; <see cref="TablePage{T}.ReturnedCount"/> is always the real row count.</summary>
    public static TablePage<T> Of<T>(IReadOnlyList<T> items, int page, int total) => new(items, page, PageSize, items.Count, total);

    /// <summary>Rows to skip before <paramref name="page"/>.</summary>
    public static int Offset(int page) => (page - 1) * PageSize;

    /// <summary>Reads <c>page</c>: blank is 1; otherwise a positive whole number, or an error under <c>page</c>.</summary>
    public static int ParsePage(string? raw, Dictionary<string, string[]> errors) => ParsePositive(raw, 1, MaxPage, "page", errors);

    /// <summary>
    /// Reads a positive whole number up to <paramref name="max"/>, or <paramref name="fallback"/> when blank. A bad value
    /// adds <c>{field}_invalid</c> or <c>{field}_too_large</c> and is never silently clamped.
    /// </summary>
    public static int ParsePositive(string? raw, int fallback, int max, string field, Dictionary<string, string[]> errors)
    {
        if (string.IsNullOrWhiteSpace(raw)) return fallback;
        if (!int.TryParse(raw, NumberStyles.None, CultureInfo.InvariantCulture, out var value) || value < 1)
            errors[field] = [field + "_invalid"];
        else if (value > max) errors[field] = [field + "_too_large"];
        else return value;
        return fallback;
    }

    /// <summary>A <c>LIKE</c> pattern matching <paramref name="value"/> anywhere, with its wildcards escaped by a backslash.</summary>
    public static string Contains(string value) =>
        "%" + value.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
}
