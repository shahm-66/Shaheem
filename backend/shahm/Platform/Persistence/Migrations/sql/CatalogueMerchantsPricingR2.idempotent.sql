START TRANSACTION;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
        IF NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname = 'reference') THEN
            CREATE SCHEMA reference;
        END IF;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
        IF NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname = 'pricing') THEN
            CREATE SCHEMA pricing;
        END IF;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE EXTENSION IF NOT EXISTS postgis;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE FUNCTION reference.normalize_area_name(input_name text)
    RETURNS text
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $normalize$
      WITH ecma_space(chars) AS (
        VALUES (U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
      )
      SELECT pg_catalog.regexp_replace(
        pg_catalog.translate(
          pg_catalog.translate(
            pg_catalog.lower(pg_catalog.btrim(input_name, chars) COLLATE pg_catalog."und-x-icu"),
            'أإآةى', 'اااهي'
          ),
          chars, pg_catalog.repeat(' ', pg_catalog.char_length(chars))
        ) COLLATE pg_catalog."C",
        ' +', ' ', 'g'
      )
      FROM ecma_space;
    $normalize$;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE TABLE reference.governorates (
        id uuid NOT NULL,
        name_ar character varying(100) NOT NULL,
        name_en character varying(100),
        is_active boolean NOT NULL,
        created_at timestamp with time zone NOT NULL,
        updated_at timestamp with time zone NOT NULL,
        CONSTRAINT pk_governorates PRIMARY KEY (id),
        CONSTRAINT ck_governorates_name_not_blank CHECK (btrim(name_ar) <> '')
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE TABLE reference.merchant_categories (
        code character varying(40) NOT NULL,
        name_ar character varying(100) NOT NULL,
        sort_order integer NOT NULL,
        is_selectable boolean NOT NULL,
        CONSTRAINT pk_merchant_categories PRIMARY KEY (code),
        CONSTRAINT ck_merchant_categories_code CHECK (code ~ '^[a-z][a-z0-9_]*$')
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE TABLE reference.areas (
        id uuid NOT NULL,
        governorate_id uuid NOT NULL,
        parent_area_id uuid,
        name_ar character varying(100) NOT NULL,
        normalized_name text COLLATE "C" GENERATED ALWAYS AS (reference.normalize_area_name(name_ar)) STORED NOT NULL,
        name_en character varying(100),
        is_active boolean NOT NULL,
        aliases text[] NOT NULL DEFAULT ('{}'::text[]),
        admin_notes character varying(1000),
        created_at timestamp with time zone NOT NULL,
        updated_at timestamp with time zone NOT NULL,
        CONSTRAINT pk_areas PRIMARY KEY (id),
        CONSTRAINT uq_areas_id_governorate UNIQUE (id, governorate_id),
        CONSTRAINT ck_areas_name_not_blank CHECK (btrim(name_ar) <> ''),
        CONSTRAINT ck_areas_not_own_parent CHECK (parent_area_id IS NULL OR parent_area_id <> id),
        CONSTRAINT fk_areas_governorate FOREIGN KEY (governorate_id) REFERENCES reference.governorates (id) ON DELETE RESTRICT,
        CONSTRAINT fk_areas_parent_within_governorate FOREIGN KEY (parent_area_id, governorate_id) REFERENCES reference.areas (id, governorate_id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE TABLE accounts.merchants (
        id uuid NOT NULL,
        user_id uuid NOT NULL,
        store_name character varying(100) NOT NULL,
        category_code character varying(40),
        store_phone_number character varying(10) NOT NULL,
        is_active boolean NOT NULL,
        created_at timestamp with time zone NOT NULL,
        updated_at timestamp with time zone NOT NULL,
        created_by_user_id uuid NOT NULL,
        CONSTRAINT pk_merchants PRIMARY KEY (id),
        CONSTRAINT ck_merchants_store_name_not_blank CHECK (btrim(store_name) <> ''),
        CONSTRAINT ck_merchants_store_phone CHECK (store_phone_number ~ '^[0-9]{10}$'),
        CONSTRAINT fk_merchants_category FOREIGN KEY (category_code) REFERENCES reference.merchant_categories (code) ON DELETE RESTRICT,
        CONSTRAINT fk_merchants_created_by FOREIGN KEY (created_by_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT,
        CONSTRAINT fk_merchants_user FOREIGN KEY (user_id) REFERENCES auth.users (id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE TABLE pricing.merchant_area_coverage (
        merchant_id uuid NOT NULL,
        area_id uuid NOT NULL,
        enabled_at timestamp with time zone NOT NULL,
        enabled_by_user_id uuid NOT NULL,
        CONSTRAINT pk_merchant_area_coverage PRIMARY KEY (merchant_id, area_id),
        CONSTRAINT fk_merchant_area_coverage_area FOREIGN KEY (area_id) REFERENCES reference.areas (id) ON DELETE RESTRICT,
        CONSTRAINT fk_merchant_area_coverage_enabled_by FOREIGN KEY (enabled_by_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT,
        CONSTRAINT fk_merchant_area_coverage_merchant FOREIGN KEY (merchant_id) REFERENCES accounts.merchants (id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE TABLE pricing.merchant_area_prices (
        merchant_id uuid NOT NULL,
        area_id uuid NOT NULL,
        delivery_fee_fils bigint NOT NULL,
        is_active boolean NOT NULL,
        updated_at timestamp with time zone NOT NULL,
        updated_by_user_id uuid NOT NULL,
        CONSTRAINT pk_merchant_area_prices PRIMARY KEY (merchant_id, area_id),
        CONSTRAINT ck_merchant_area_prices_fee_positive CHECK (delivery_fee_fils > 0),
        CONSTRAINT ck_merchant_area_prices_fee_step CHECK (delivery_fee_fils % 500 = 0),
        CONSTRAINT fk_merchant_area_prices_area FOREIGN KEY (area_id) REFERENCES reference.areas (id) ON DELETE RESTRICT,
        CONSTRAINT fk_merchant_area_prices_merchant FOREIGN KEY (merchant_id) REFERENCES accounts.merchants (id) ON DELETE RESTRICT,
        CONSTRAINT fk_merchant_area_prices_updated_by FOREIGN KEY (updated_by_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE TABLE accounts.merchant_pickup_locations (
        id uuid NOT NULL,
        merchant_id uuid NOT NULL,
        area_id uuid NOT NULL,
        pickup_point geography(Point,4326) NOT NULL,
        is_active boolean NOT NULL,
        created_at timestamp with time zone NOT NULL,
        updated_at timestamp with time zone NOT NULL,
        updated_by_user_id uuid NOT NULL,
        CONSTRAINT pk_merchant_pickup_locations PRIMARY KEY (id),
        CONSTRAINT uq_merchant_pickups_id_merchant UNIQUE (id, merchant_id),
        CONSTRAINT ck_merchant_pickups_coordinates CHECK (ST_X(pickup_point::geometry) BETWEEN -180 AND 180 AND ST_Y(pickup_point::geometry) BETWEEN -90 AND 90),
        CONSTRAINT ck_merchant_pickups_not_null_island CHECK (NOT (ST_X(pickup_point::geometry) = 0 AND ST_Y(pickup_point::geometry) = 0)),
        CONSTRAINT fk_merchant_pickups_area FOREIGN KEY (area_id) REFERENCES reference.areas (id) ON DELETE RESTRICT,
        CONSTRAINT fk_merchant_pickups_merchant FOREIGN KEY (merchant_id) REFERENCES accounts.merchants (id) ON DELETE RESTRICT,
        CONSTRAINT fk_merchant_pickups_updated_by FOREIGN KEY (updated_by_user_id) REFERENCES auth.users (id) ON DELETE RESTRICT
    );
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE INDEX ix_areas_parent_area_id ON reference.areas (parent_area_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE INDEX ix_areas_parent_area_id_governorate_id ON reference.areas (parent_area_id, governorate_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE UNIQUE INDEX uq_areas_scoped_normalized_name ON reference.areas (governorate_id, parent_area_id, normalized_name) NULLS NOT DISTINCT;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE INDEX ix_merchant_area_coverage_area_id ON pricing.merchant_area_coverage (area_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE INDEX ix_merchant_area_coverage_enabled_by_user_id ON pricing.merchant_area_coverage (enabled_by_user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE INDEX ix_merchant_area_prices_area_id ON pricing.merchant_area_prices (area_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE INDEX ix_merchant_area_prices_updated_by_user_id ON pricing.merchant_area_prices (updated_by_user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE UNIQUE INDEX uq_merchant_categories_sort_order ON reference.merchant_categories (sort_order);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE INDEX ix_merchant_pickup_locations_updated_by_user_id ON accounts.merchant_pickup_locations (updated_by_user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE INDEX ix_merchant_pickups_area_id ON accounts.merchant_pickup_locations (area_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE UNIQUE INDEX uq_merchant_pickups_merchant ON accounts.merchant_pickup_locations (merchant_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE INDEX ix_merchants_category_code ON accounts.merchants (category_code);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE INDEX ix_merchants_created_by_user_id ON accounts.merchants (created_by_user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE UNIQUE INDEX uq_merchants_user ON accounts.merchants (user_id);
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    CREATE FUNCTION reference.areas_enforce_single_level()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $trigger$
    BEGIN
      IF NEW.parent_area_id IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM reference.areas p WHERE p.id = NEW.parent_area_id AND p.parent_area_id IS NOT NULL) THEN
          RAISE EXCEPTION 'a subdivision cannot have subdivisions'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'ck_areas_single_level', TABLE = 'areas', SCHEMA = 'reference';
        END IF;
        IF EXISTS (SELECT 1 FROM reference.areas c WHERE c.parent_area_id = NEW.id) THEN
          RAISE EXCEPTION 'an area with subdivisions cannot become a subdivision'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'ck_areas_single_level', TABLE = 'areas', SCHEMA = 'reference';
        END IF;
      END IF;
      RETURN NEW;
    END;
    $trigger$;

    CREATE TRIGGER trg_areas_single_level
      BEFORE INSERT OR UPDATE OF parent_area_id ON reference.areas
      FOR EACH ROW EXECUTE FUNCTION reference.areas_enforce_single_level();
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    INSERT INTO reference.merchant_categories (code, name_ar, sort_order, is_selectable) VALUES
      ('restaurant',     'مطاعم',               1, true),
      ('sweets_shop',    'محل حلويات',          2, true),
      ('online_company', 'شركات أون لاين',      3, true),
      ('online_page',    'صفحات أون لاين',      4, true),
      ('cafe',           'مقهى',                101, false),
      ('retail',         'متجر / محل تجاري',    102, false),
      ('grocery',        'بقالة / سوبر ماركت',  103, false),
      ('pharmacy',       'صيدلية',              104, false),
      ('bakery',         'مخبز',                105, false),
      ('other',          'أخرى',                106, false)
    ON CONFLICT DO NOTHING;
    END IF;
END $EF$;

DO $EF$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM system.__ef_migrations_history WHERE "migration_id" = '20261205130632_CatalogueMerchantsPricingR2') THEN
    INSERT INTO system.__ef_migrations_history (migration_id, product_version)
    VALUES ('20261205130632_CatalogueMerchantsPricingR2', '10.0.16');
    END IF;
END $EF$;
COMMIT;

