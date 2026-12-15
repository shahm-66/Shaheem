using Microsoft.EntityFrameworkCore;
using Shahm.Modules.Catalogue.Domain;
using Shahm.Platform.Persistence;

namespace Shahm.Modules.Catalogue.Infrastructure;

/// <summary>Match keys of one existing area: its name key and its alias keys.</summary>
/// <summary>An area's matching keys, its status and its display name (the name only labels preview messages).</summary>
public sealed record AreaKey(Guid Id, Guid? ParentAreaId, string NameKey, IReadOnlyList<string> AliasKeys, bool IsActive, string NameAr);

/// <summary>
/// Area-name matching backed by the database function <c>reference.normalize_area_name</c>, so the
/// API, the generated column and the unique constraint always use the same key.
/// </summary>
public sealed class AreaNames(ShahmDbContext db)
{
    /// <summary>Normalizes the inputs in one round trip, preserving order.</summary>
    public async Task<string[]> NormalizeAsync(IReadOnlyList<string> inputs, CancellationToken ct)
    {
        if (inputs.Count == 0) return [];
        var array = inputs.ToArray();
        var keys = await db.Database.SqlQuery<string>(
            $"SELECT reference.normalize_area_name(t.x) AS \"Value\" FROM unnest({array}) WITH ORDINALITY AS t(x, n) ORDER BY t.n")
            .ToListAsync(ct);
        return [.. keys];
    }

    /// <summary>
    /// Serializes area writes in one governorate for the rest of the transaction, so the
    /// application-level alias checks and the single-level trigger cannot race.
    /// </summary>
    public Task LockGovernorateAsync(Guid governorateId, CancellationToken ct) =>
        db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({"reference.areas:" + governorateId.ToString("D")}, 0))", ct);

    /// <summary>All areas and subdivisions of a governorate with their name and alias keys.</summary>
    public async Task<List<AreaKey>> KeysAsync(Guid governorateId, CancellationToken ct)
    {
        var rows = await db.Set<Area>().AsNoTracking().Where(a => a.GovernorateId == governorateId)
            .Select(a => new { a.Id, a.ParentAreaId, a.NormalizedName, a.Aliases, a.IsActive, a.NameAr }).ToListAsync(ct);
        var aliasInputs = rows.SelectMany(r => r.Aliases).ToList();
        var aliasKeys = await NormalizeAsync(aliasInputs, ct);
        var result = new List<AreaKey>(rows.Count);
        var offset = 0;
        foreach (var r in rows)
        {
            result.Add(new AreaKey(r.Id, r.ParentAreaId, r.NormalizedName, aliasKeys[offset..(offset + r.Aliases.Length)], r.IsActive, r.NameAr));
            offset += r.Aliases.Length;
        }
        return result;
    }

    /// <summary>
    /// Version of a governorate's area rows for preview/confirm (D-A100): any added, renamed,
    /// re-aliased or re-parented row changes it.
    /// </summary>
    public static IEnumerable<string> VersionLines(IEnumerable<AreaKey> keys) =>
        keys.Select(k => $"{k.Id:N}|{k.ParentAreaId:N}|{k.NameKey}|{string.Join(',', k.AliasKeys.Order(StringComparer.Ordinal))}");
}

/// <summary>Validation of area text fields shared by single writes and bundles.</summary>
public static class AreaInput
{
    /// <summary>Returns a field error code for a required area name, or null.</summary>
    public static string? ValidateName(string? name) =>
        string.IsNullOrWhiteSpace(name) ? "name_required"
        : name.Trim().Length > CatalogueLimits.NameMaxLength ? "name_too_long" : null;

    /// <summary>Trims aliases and drops blanks; returns an error code when the list is too long or an alias too long.</summary>
    public static (string[] Aliases, string? Error) CleanAliases(IEnumerable<string?>? aliases)
    {
        var cleaned = (aliases ?? []).Where(a => !string.IsNullOrWhiteSpace(a)).Select(a => a!.Trim()).ToArray();
        if (cleaned.Length > CatalogueLimits.MaxAliases) return (cleaned, "aliases_too_many");
        if (cleaned.Any(a => a.Length > CatalogueLimits.NameMaxLength)) return (cleaned, "alias_too_long");
        return (cleaned, null);
    }
}
