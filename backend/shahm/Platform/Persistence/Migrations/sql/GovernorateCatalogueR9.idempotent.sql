START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261214145315_GovernorateCatalogueR9') THEN
    ALTER TABLE reference.governorates ADD sort_order integer;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261214145315_GovernorateCatalogueR9') THEN
    DO $seed$
    DECLARE
      entry record;
      matches uuid[];
      holder uuid;
    BEGIN
      FOR entry IN SELECT * FROM (VALUES
          (1, '5e3d0000-0000-4000-8000-000000000001'::uuid, 'عمّان'),
          (2, '5e3d0000-0000-4000-8000-000000000002'::uuid, 'إربد'),
          (3, '5e3d0000-0000-4000-8000-000000000003'::uuid, 'الزرقاء'),
          (4, '5e3d0000-0000-4000-8000-000000000004'::uuid, 'البلقاء'),
          (5, '5e3d0000-0000-4000-8000-000000000005'::uuid, 'مادبا'),
          (6, '5e3d0000-0000-4000-8000-000000000006'::uuid, 'جرش'),
          (7, '5e3d0000-0000-4000-8000-000000000007'::uuid, 'عجلون'),
          (8, '5e3d0000-0000-4000-8000-000000000008'::uuid, 'المفرق'),
          (9, '5e3d0000-0000-4000-8000-000000000009'::uuid, 'الكرك'),
          (10, '5e3d0000-0000-4000-8000-00000000000a'::uuid, 'الطفيلة'),
          (11, '5e3d0000-0000-4000-8000-00000000000b'::uuid, 'معان'),
          (12, '5e3d0000-0000-4000-8000-00000000000c'::uuid, 'العقبة')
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
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261214145315_GovernorateCatalogueR9') THEN
    CREATE UNIQUE INDEX uq_governorates_sort_order ON reference.governorates (sort_order);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261214145315_GovernorateCatalogueR9') THEN
    ALTER TABLE reference.governorates ADD CONSTRAINT ck_governorates_sort_order_positive CHECK (sort_order IS NULL OR sort_order > 0);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261214145315_GovernorateCatalogueR9') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261214145315_GovernorateCatalogueR9', '10.0.16');
    END IF;
END $EF$;
COMMIT;

