namespace Shahm.Modules.Catalogue.Infrastructure;

/// <summary>
/// The twelve Jordanian governorates seeded by migration R9 (D-A125), in the product's order: the list the web
/// demo already used (<c>web_frontend/src/domain/governorates.ts</c>). The IDs are fixed so a fresh database gets
/// the same keys everywhere; a governorate that already existed with the same name keeps its own ID. No English
/// name is seeded, because none is approved. Areas and subdivisions are not seeded: the official area catalogue
/// is still open (CR-1.4 §1.2).
/// </summary>
public static class GovernorateSeed
{
    /// <summary>One seeded governorate: display position, fixed ID for a new row, Arabic name.</summary>
    public sealed record Entry(int SortOrder, Guid Id, string NameAr);

    /// <summary>The twelve entries, ordered by <see cref="Entry.SortOrder"/>.</summary>
    public static readonly IReadOnlyList<Entry> Governorates =
    [
        new(1, Guid.Parse("5e3d0000-0000-4000-8000-000000000001"), "عمّان"),
        new(2, Guid.Parse("5e3d0000-0000-4000-8000-000000000002"), "إربد"),
        new(3, Guid.Parse("5e3d0000-0000-4000-8000-000000000003"), "الزرقاء"),
        new(4, Guid.Parse("5e3d0000-0000-4000-8000-000000000004"), "البلقاء"),
        new(5, Guid.Parse("5e3d0000-0000-4000-8000-000000000005"), "مادبا"),
        new(6, Guid.Parse("5e3d0000-0000-4000-8000-000000000006"), "جرش"),
        new(7, Guid.Parse("5e3d0000-0000-4000-8000-000000000007"), "عجلون"),
        new(8, Guid.Parse("5e3d0000-0000-4000-8000-000000000008"), "المفرق"),
        new(9, Guid.Parse("5e3d0000-0000-4000-8000-000000000009"), "الكرك"),
        new(10, Guid.Parse("5e3d0000-0000-4000-8000-00000000000a"), "الطفيلة"),
        new(11, Guid.Parse("5e3d0000-0000-4000-8000-00000000000b"), "معان"),
        new(12, Guid.Parse("5e3d0000-0000-4000-8000-00000000000c"), "العقبة"),
    ];

    /// <summary>
    /// The R9 seed. For each entry, an existing governorate whose name matches (same <c>normalize_area_name</c>
    /// after Arabic diacritics and tatweel are removed, so «عمان» matches «عمّان») keeps its ID, name and status and
    /// only receives the position; otherwise the entry is inserted active with its fixed ID. Two existing rows
    /// matching one entry, or a position already held by another row, stop the migration with an error: nothing is
    /// merged or deleted. Safe to run again: a second run finds every entry and changes nothing.
    /// </summary>
    public static string Sql()
    {
        var values = string.Join(",\n", Governorates.Select(g => $"      ({g.SortOrder}, '{g.Id:D}'::uuid, '{g.NameAr}')"));
        return $$"""
            DO $seed$
            DECLARE
              entry record;
              matches uuid[];
              holder uuid;
            BEGIN
              FOR entry IN SELECT * FROM (VALUES
            {{values}}
              ) AS v(sort_order, id, name_ar) ORDER BY sort_order LOOP
                SELECT array_agg(g.id ORDER BY g.id) INTO matches
                FROM reference.governorates AS g
                WHERE reference.normalize_area_name(regexp_replace(g.name_ar, '[ً-ٰٟـ]', '', 'g'))
                    = reference.normalize_area_name(regexp_replace(entry.name_ar, '[ً-ٰٟـ]', '', 'g'));
                IF coalesce(array_length(matches, 1), 0) > 1 THEN
                  RAISE EXCEPTION 'governorate_seed_conflict: % existing governorates match %; resolve them before migrating', array_length(matches, 1), entry.name_ar;
                END IF;
                SELECT g.id INTO holder FROM reference.governorates AS g
                WHERE g.sort_order = entry.sort_order AND (matches IS NULL OR g.id <> matches[1]);
                IF holder IS NOT NULL THEN
                  RAISE EXCEPTION 'governorate_seed_conflict: position % is held by governorate %', entry.sort_order, holder;
                END IF;
                IF matches IS NULL THEN
                  INSERT INTO reference.governorates (id, name_ar, name_en, is_active, sort_order, created_at, updated_at)
                  VALUES (entry.id, entry.name_ar, NULL, true, entry.sort_order, now(), now());
                ELSE
                  UPDATE reference.governorates SET sort_order = entry.sort_order
                  WHERE id = matches[1] AND sort_order IS DISTINCT FROM entry.sort_order;
                END IF;
              END LOOP;
            END
            $seed$;
            """;
    }
}
