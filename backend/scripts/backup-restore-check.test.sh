#!/usr/bin/env bash
# Fault-injection tests for backup-restore-check.sh (stabilization correction 2026-12-15, F3). DISPOSABLE containers only.
# Each case restores SRC again and, through the checker's test-only hooks, breaks the restored copy or a step; the
# checker must report it and exit non-zero (1 = difference, 3 = failed command). The clean case must exit 0. SRC must be
# byte-identical (plain schema+data dump) before and after.
#
#   CONTAINER=<disposable-container> SRC=<migrated database> RUNTIME_ROLE=<its runtime login> backend/scripts/backup-restore-check.test.sh
set -uo pipefail
C=${CONTAINER:?}; SRC=${SRC:?}; ROLE=${RUNTIME_ROLE:?}
case "$C" in shahm-pg-postgis-test|*debug*) echo "Refusing $C" >&2; exit 2;; esac
CHECK="$(cd "$(dirname "$0")" && pwd)/backup-restore-check.sh"
fingerprint() { docker exec "$C" pg_dump -U postgres --format=plain "$SRC" | grep -v '^-- Dumped \|^\\restrict \|^\\unrestrict ' | shasum -a 256 | cut -c1-64; }

LOG=$(mktemp)
trap 'rm -f "$LOG"' EXIT
before=$(fingerprint)
failures=0
run() { # name, expected exit, env assignments...
  local name=$1 expected=$2; shift 2
  env -u RUNTIME_ROLE BACKUP_CHECK_TEST_HOOKS=1 CONTAINER="$C" "$@" "$CHECK" > "$LOG" 2>&1
  local rc=$?
  local verdict=ok
  if [ "$rc" != "$expected" ]; then verdict="WRONG (wanted $expected)"; failures=$((failures + 1)); fi
  printf '%-44s exit %s  %s  %s\n' "$name" "$rc" "$verdict" "$(grep -E '^(RESULT|FAILED)' "$LOG" | head -1)"
}

run "clean restore"                                0 SRC="$SRC" RUNTIME_ROLE="$ROLE"
run "changed row, same count"                      1 SRC="$SRC" AFTER_RESTORE_SQL="UPDATE reference.areas SET name_ar = name_ar || 'x' WHERE id = (SELECT min(id::text)::uuid FROM reference.areas)"
run "same-name index, wrong column"                1 SRC="$SRC" AFTER_RESTORE_SQL="DROP INDEX reference.ix_areas_parent_area_id; CREATE INDEX ix_areas_parent_area_id ON reference.areas (name_ar)"
run "altered check constraint"                     1 SRC="$SRC" AFTER_RESTORE_SQL="ALTER TABLE orders.orders DROP CONSTRAINT ck_orders_fee_step; ALTER TABLE orders.orders ADD CONSTRAINT ck_orders_fee_step CHECK ((delivery_fee_fils % 250::bigint) = 0)"
run "check constraint: cast type only"           1 SRC="$SRC" AFTER_RESTORE_SQL="ALTER TABLE orders.orders DROP CONSTRAINT ck_orders_fee_step; ALTER TABLE orders.orders ADD CONSTRAINT ck_orders_fee_step CHECK ((delivery_fee_fils::numeric % 500) = 0)"
run "check constraint: operator grouping only"     1 SRC="$SRC" AFTER_RESTORE_SQL="ALTER TABLE orders.orders DROP CONSTRAINT ck_orders_goods_amount_range; ALTER TABLE orders.orders ADD CONSTRAINT ck_orders_goods_amount_range CHECK ((goods_amount_fils IS NULL OR goods_amount_fils >= 0) AND goods_amount_fils <= 99999999)"
run "missing table grant"                          1 SRC="$SRC" AFTER_RESTORE_SQL="REVOKE UPDATE ON tracking.captain_availability FROM \"$ROLE\""
run "missing sequence permission (catalog)"        1 SRC="$SRC" AFTER_RESTORE_SQL="REVOKE USAGE ON SEQUENCE orders.order_number_seq FROM \"$ROLE\""
run "missing sequence permission (runtime read)"   3 SRC="$SRC" RUNTIME_ROLE="$ROLE" AFTER_RESTORE_SQL="REVOKE USAGE ON SEQUENCE orders.order_number_seq FROM \"$ROLE\""
run "dump failure (no such database)"              3 SRC="shahm_no_such_database_$$"
run "restore failure (conflicting object)"         3 SRC="$SRC" BEFORE_RESTORE_SQL="CREATE SCHEMA auth"
run "comparison command failure"                   3 SRC="$SRC" EXTRA_SNAPSHOT_SQL="SELECT 1 / 0;"

after=$(fingerprint)
if [ "$before" = "$after" ]; then echo "source unchanged: $before"; else echo "SOURCE CHANGED: $before -> $after"; failures=$((failures + 1)); fi
[ "$failures" -eq 0 ] && echo "ALL CASES OK" || { echo "$failures CASE(S) WRONG"; exit 1; }
