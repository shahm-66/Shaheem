#!/usr/bin/env bash
# SHAHM backup/restore check. Runbook: docs/database/BACKUP_AND_RESTORE.md (stabilization 2026-12-15, corrected for F3).
#
# DISPOSABLE PostgreSQL containers only (it refuses the Debug container). It dumps SRC with pg_dump (custom format),
# restores it into a NEW database restore_check_<epoch> in the same container, then compares a normalized snapshot of
# both databases and fails on ANY difference:
#   schemas, owners and ACLs; tables, views, sequences and indexes with owners and ACLs; columns (type, nullability,
#   default, identity, generated, collation, column ACLs); constraints by full definition; indexes by full definition
#   (method, columns, predicate); sequence settings and positions; views, functions and triggers by definition; function
#   ACLs; extensions and versions; PostGIS geography/geometry columns with type and SRID; default privileges; large-object
#   count; and every table's rows by count and by content (md5 of each row's text, so equal counts with a changed value
#   fail). With RUNTIME_ROLE set it also reads the restored data as that login.
# Not covered (by nature): files outside the database, cluster-wide objects (roles, tablespaces, settings), the
# provider's own backups. SRC is only read. The restored database is kept for inspection; it is never dropped here.
#
# Exit status: 0 = identical; 1 = a difference was found; 3 = a command failed (dump, restore, snapshot, runtime read);
# 2 = refused (Debug target). A failure can never end in 0.
#
#   CONTAINER=<disposable-container> SRC=<database> [RUNTIME_ROLE=<login>] backend/scripts/backup-restore-check.sh
set -Eeuo pipefail
C=${CONTAINER:?set CONTAINER to a disposable PostgreSQL container}; SRC=${SRC:?set SRC to the database to copy}
case "$C" in shahm-pg-postgis-test|*debug*) echo "Refusing $C: not a disposable container." >&2; exit 2;; esac
case "$SRC" in *shahm_debug*) echo "Refusing $SRC: the Debug database." >&2; exit 2;; esac

STAMP=$(date +%s)$$
DST=restore_check_$STAMP
REF=restore_reference_$STAMP
DUMP=/tmp/shahm-$STAMP.dump
REFDUMP=/tmp/shahm-$STAMP-schema.dump
WORK=$(mktemp -d)
# Test hooks (BEFORE_RESTORE_SQL, AFTER_RESTORE_SQL, EXTRA_SNAPSHOT_SQL) exist only for the fault-injection tests.
HOOKS=${BACKUP_CHECK_TEST_HOOKS:-0}

cleanup() {
  local rc=$?
  docker exec "$C" rm -f "$DUMP" "$REFDUMP" >/dev/null 2>&1 || true
  rm -rf "$WORK"
  exit "$rc"
}
trap cleanup EXIT
trap 'echo "FAILED: command at line $LINENO exited with status $?" >&2; exit 3' ERR

q() { docker exec "$C" psql -U postgres -X -v ON_ERROR_STOP=1 -tA -d "$1" -c "$2"; }
now() { python3 -c 'import time; print(time.time())'; }

echo "server: $(q postgres 'show server_version')"
echo "source: $SRC, $(q postgres "select pg_size_pretty(pg_database_size('$SRC'))")"
t0=$(now)
docker exec "$C" pg_dump -U postgres --format=custom --compress=6 --file="$DUMP" "$SRC"
t1=$(now)
echo "dump: $(docker exec "$C" stat -c %s "$DUMP") bytes in $(python3 -c "print(round($t1-$t0,2))") s"
docker exec "$C" createdb -U postgres "$DST"
if [ "$HOOKS" = 1 ] && [ -n "${BEFORE_RESTORE_SQL:-}" ]; then q "$DST" "$BEFORE_RESTORE_SQL" >/dev/null; fi
t2=$(now)
docker exec "$C" pg_restore -U postgres --exit-on-error --single-transaction -d "$DST" "$DUMP"
t3=$(now)
echo "restore: $(python3 -c "print(round($t3-$t2,2))") s into $DST"
if [ "$HOOKS" = 1 ] && [ -n "${AFTER_RESTORE_SQL:-}" ]; then q "$DST" "$AFTER_RESTORE_SQL" >/dev/null; fi

# One normalized, ordered text snapshot per database (read-only queries; nothing is created in either database).
# Two comparisons. (1) Source vs restored, normalized: an ACL as its effective value (NULL = the owner's default) and a
# CHECK's text without casts, parentheses and spaces, because PostgreSQL reprints a restored expression differently
# (`ANY ((ARRAY['a'::varchar])::text[])` comes back as `ANY (ARRAY[('a'::varchar)::text])`); it covers data and sequences.
# (2) Restored vs an independent reference restore of the source's schema, EXACT (casts and parentheses included), so a
# changed cast type or operator grouping in a CHECK is caught (F3 correction, 2026-12-15). Objects that belong to an extension (PostGIS) are compared through
# the extension's name and version, plus any ACL changed on them.
cat > "$WORK/snapshot.sql" <<'SQL'
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
\pset fieldsep '|'
SELECT 'schema', nspname, pg_get_userbyid(nspowner), coalesce(nspacl, acldefault('n'::"char", nspowner))::text FROM pg_namespace WHERE oid IN (SELECT oid FROM (SELECT oid, nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema') x) ORDER BY 2;
SELECT 'relation', n.nspname || '.' || c.relname, c.relkind, pg_get_userbyid(c.relowner),
       CASE WHEN c.relkind IN ('i', 'I') THEN '' ELSE coalesce(c.relacl, acldefault((CASE c.relkind WHEN 'S' THEN 's' ELSE 'r' END)::"char", c.relowner))::text END,
       c.relpersistence, c.relrowsecurity
  FROM pg_class c JOIN (SELECT oid, nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema') n ON n.oid = c.relnamespace
 WHERE c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f', 'i', 'I')
   AND NOT EXISTS (SELECT 1 FROM (SELECT classid, objid FROM pg_depend WHERE deptype = 'e') e WHERE e.classid = 'pg_class'::regclass AND e.objid = c.oid) ORDER BY 2;
SELECT 'column', n.nspname || '.' || c.relname || '.' || a.attname, a.attnum, format_type(a.atttypid, a.atttypmod), a.attnotnull,
       coalesce(pg_get_expr(d.adbin, d.adrelid), ''), a.attidentity, a.attgenerated, coalesce(a.attacl::text, ''), coalesce(co.collname, '')
  FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN (SELECT oid, nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema') n ON n.oid = c.relnamespace
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  LEFT JOIN pg_collation co ON co.oid = a.attcollation AND a.attcollation <> 0
 WHERE a.attnum > 0 AND NOT a.attisdropped AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
   AND NOT EXISTS (SELECT 1 FROM (SELECT classid, objid FROM pg_depend WHERE deptype = 'e') e WHERE e.classid = 'pg_class'::regclass AND e.objid = c.oid) ORDER BY 2;
SELECT 'constraint', n.nspname || '.' || coalesce(cl.relname, '-') || '.' || co.conname, co.contype,
       CASE WHEN co.contype = 'c' AND :'exact' <> 'on' THEN regexp_replace(pg_get_constraintdef(co.oid), '::[a-z_ ]+(\[\])?|[()[:space:]]', '', 'g')
            ELSE pg_get_constraintdef(co.oid) END,
       co.condeferrable, co.condeferred, co.convalidated
  FROM pg_constraint co JOIN (SELECT oid, nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema') n ON n.oid = co.connamespace LEFT JOIN pg_class cl ON cl.oid = co.conrelid
 WHERE NOT EXISTS (SELECT 1 FROM (SELECT classid, objid FROM pg_depend WHERE deptype = 'e') e WHERE e.classid = 'pg_class'::regclass AND e.objid = co.conrelid) ORDER BY 2;
SELECT 'index', schemaname || '.' || indexname, indexdef FROM pg_indexes WHERE schemaname IN (SELECT nspname FROM (SELECT oid, nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema') x) ORDER BY 2;
SELECT 'sequence', schemaname || '.' || sequencename, data_type, start_value, min_value, max_value, increment_by, cycle, cache_size, coalesce(last_value::text, 'null')
  FROM pg_sequences WHERE schemaname IN (SELECT nspname FROM (SELECT oid, nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema') x) ORDER BY 2;
SELECT 'view', schemaname || '.' || viewname, md5(definition) FROM pg_views WHERE schemaname IN (SELECT nspname FROM (SELECT oid, nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema') x) ORDER BY 2;
SELECT 'function', p.oid::regprocedure::text, pg_get_userbyid(p.proowner), coalesce(p.proacl, acldefault('f'::"char", p.proowner))::text, md5(pg_get_functiondef(p.oid))
  FROM pg_proc p JOIN (SELECT oid, nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema') n ON n.oid = p.pronamespace
 WHERE p.prokind IN ('f', 'p') AND NOT EXISTS (SELECT 1 FROM (SELECT classid, objid FROM pg_depend WHERE deptype = 'e') e WHERE e.classid = 'pg_proc'::regclass AND e.objid = p.oid) ORDER BY 2;
SELECT 'function-acl', p.oid::regprocedure::text, coalesce(p.proacl, acldefault('f'::"char", p.proowner))::text
  FROM pg_proc p JOIN (SELECT oid, nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema') n ON n.oid = p.pronamespace WHERE coalesce(p.proacl, acldefault('f'::"char", p.proowner)) <> acldefault('f'::"char", p.proowner) ORDER BY 2;
SELECT 'trigger', n.nspname || '.' || c.relname || '.' || t.tgname, pg_get_triggerdef(t.oid), t.tgenabled
  FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN (SELECT oid, nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema') n ON n.oid = c.relnamespace WHERE NOT t.tgisinternal ORDER BY 2;
SELECT 'extension', e.extname, e.extversion, n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace ORDER BY 2;
SELECT 'default-acl', pg_get_userbyid(d.defaclrole), coalesce(n.nspname, ''), d.defaclobjtype, d.defaclacl::text
  FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace ORDER BY 2, 3, 4;
SELECT 'large-objects', count(*) FROM pg_largeobject_metadata;
SELECT format('SELECT %L, f_table_schema || %L || f_table_name || %L || f_geography_column, type, srid FROM geography_columns ORDER BY 2', 'geography', '.', '.')
 WHERE to_regclass('public.geography_columns') IS NOT NULL \gexec
SELECT format('SELECT %L, f_table_schema || %L || f_table_name || %L || f_geometry_column, type, srid FROM geometry_columns ORDER BY 2', 'geometry', '.', '.')
 WHERE to_regclass('public.geometry_columns') IS NOT NULL \gexec
SELECT format('SELECT %L, count(*), coalesce(md5(string_agg(md5(t::text), %L ORDER BY md5(t::text))), %L) FROM %s t',
              'data|' || n.nspname || '.' || c.relname, '', 'empty', c.oid::regclass)
  FROM pg_class c JOIN (SELECT oid, nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema') n ON n.oid = c.relnamespace
 WHERE c.relkind IN ('r', 'p') AND NOT EXISTS (SELECT 1 FROM (SELECT classid, objid FROM pg_depend WHERE deptype = 'e') e WHERE e.classid = 'pg_class'::regclass AND e.objid = c.oid)
 ORDER BY n.nspname, c.relname \gexec
SQL
if [ "$HOOKS" = 1 ] && [ -n "${EXTRA_SNAPSHOT_SQL:-}" ]; then printf '%s\n' "$EXTRA_SNAPSHOT_SQL" >> "$WORK/snapshot.sql"; fi

snapshot() { docker exec -i "$C" psql -U postgres -X -q -v exact="${3:-off}" -d "$1" < "$WORK/snapshot.sql" > "$2"; }
snapshot "$SRC" "$WORK/source.txt"
snapshot "$DST" "$WORK/restored.txt"

# Exact schema check (F3 correction): PostgreSQL reprints a restored CHECK expression, so the source cannot be compared
# exactly. An INDEPENDENT schema-only dump of the source, restored into a reference database, is what a correct restore
# must look like: the restored copy's schema (CHECK text with every cast and parenthesis, ACLs, indexes, …) must equal it
# exactly. Data and sequence positions are not in a schema-only dump and are compared with the source above.
docker exec "$C" pg_dump -U postgres --format=custom --schema-only --file="$REFDUMP" "$SRC"
docker exec "$C" createdb -U postgres "$REF"
docker exec "$C" pg_restore -U postgres --exit-on-error --single-transaction -d "$REF" "$REFDUMP"
snapshot "$REF" "$WORK/reference-exact.txt" on
snapshot "$DST" "$WORK/restored-exact.txt" on
grep -v -e '^data|' -e '^sequence|' "$WORK/reference-exact.txt" > "$WORK/reference-schema.txt" || true
grep -v -e '^data|' -e '^sequence|' "$WORK/restored-exact.txt" > "$WORK/restored-schema.txt" || true
echo "compared: $(wc -l < "$WORK/source.txt" | tr -d ' ') snapshot lines ($(grep -c '^data|' "$WORK/source.txt") tables by content)"

if [ -n "${RUNTIME_ROLE:-}" ]; then
  # The restored copy must serve the runtime login: its grants came back and its reads work.
  read_back=$(q "$DST" "SET ROLE \"$RUNTIME_ROLE\"; SELECT count(*) >= 0 FROM orders.orders; SELECT count(*) >= 0 FROM tracking.captain_latest_locations;
            SELECT count(id) >= 0 FROM system.audit_events; SELECT has_sequence_privilege('orders.order_number_seq', 'USAGE');" | grep -v '^SET$' | tr -d '\n')
  if [ "$read_back" != "tttt" ]; then echo "FAILED: runtime login $RUNTIME_ROLE cannot use the restored copy ($read_back)" >&2; exit 3; fi
  echo "runtime read as $RUNTIME_ROLE: ok"
fi

if ! diff -u "$WORK/reference-schema.txt" "$WORK/restored-schema.txt" > "$WORK/diff-exact.txt"; then
  echo "RESULT: FAIL (exact schema differs from an independent restore of the source; restored copy kept as $DST)" >&2
  head -n 60 "$WORK/diff-exact.txt" >&2
  exit 1
fi
if ! diff -u "$WORK/source.txt" "$WORK/restored.txt" > "$WORK/diff.txt"; then
  echo "RESULT: FAIL ($(grep -c '^[-+][^-+]' "$WORK/diff.txt") differing lines; restored copy kept as $DST)" >&2
  head -n 60 "$WORK/diff.txt" >&2
  exit 1
fi
echo "RESULT: PASS (0 differences, exact schema and normalized source comparison; restored copy kept as $DST, reference as $REF)"
