# Backup and restore runbook (provider-neutral)

**Status on 2026-12-15:** a local restore has been **verified on a disposable database only**. No hosted backup, schedule or
restore exists or has been tested. Task record: [stabilization and production readiness](../changes/2026-12-15-stabilization-and-production-readiness.md).

## 1. Choices the owner must make (with the hosting decision, D-P67)

| Choice | Meaning | Proposal to discuss (not approved) |
|---|---|---|
| RPO | Most data that may be lost | ≤ 15 minutes (needs point-in-time recovery, PITR) |
| RTO | Longest time to be back | ≤ 2 hours |
| Frequency | Full snapshots plus continuous WAL | Daily snapshot + PITR |
| Retention | How long backups are kept | 14 days of PITR, 4 weekly, 3 monthly |
| Encryption and keys | Who holds the key | Provider-managed at rest; owner decides on customer-managed keys |
| Access | Who may read or restore a backup | Owner and named operators only; never the runtime login |
| Restore approval | Who may restore over production | Owner approval; always restore to a **new** database first |
| Verification | How often a restore is proven | Monthly restore drill using the checks in §3 |

A provider's free tier may have no backups at all (Render's free PostgreSQL expires after 30 days and has none). Do not
put real data on such a tier.

## 2. Procedure

1. **Back up** with the provider's snapshot or PITR, or with `pg_dump --format=custom --compress=6 --file=<file> <db>` run
   as the operator (owner) login with a client of the same major version as the server (18). Never with the runtime login.
2. **Store** the file encrypted, outside the database host, with restricted access.
3. **Restore** always into a **new, empty database**: `createdb <new>` then
   `pg_restore --exit-on-error --single-transaction -d <new> <file>`. The PostGIS extension must be available on the target.
4. **Verify** (§3) before pointing anything at it.
5. **Grants:** re-run [`backend/deploy/staging/runtime-grants.sql`](../../backend/deploy/staging/runtime-grants.sql) when the
   target's runtime login has a different name.
6. **Switch** the API's connection string only after the checks pass, then confirm `/health/ready` (it fails while
   migrations or grants are missing; [operations](../backend/OPERATIONS.md#1-health-liveness-and-readiness)).

Never restore over the source, never drop a database or backup as part of a drill, and never use the Debug database.

## 3. Verification

[`backend/scripts/backup-restore-check.sh`](../../backend/scripts/backup-restore-check.sh) does steps 1, 3 and 4 inside a disposable
container and compares a normalized snapshot of source and copy (corrected 2026-12-15, F3; the earlier version compared
counts and could exit 0 after a difference):

- schemas, tables, views, sequences and indexes with owners and effective ACLs; columns with type, nullability, default,
  identity, generated expression, collation and column ACLs; default privileges;
- constraints and indexes by **full definition** (method, columns, predicate). Against the source, CHECK text is
  compared without casts, parentheses and spaces, because PostgreSQL reprints restored expressions differently; so the
  restored schema is **also** compared **exactly** (casts and parentheses included) with an independent reference: a
  second, schema-only dump of the source restored into its own throwaway database (F3 follow-up, 2026-12-15);
- sequence settings and positions; views, functions and triggers by definition; function ACLs; extensions and versions;
  PostGIS columns with type and SRID; the large-object count;
- every table's rows by count **and content** (md5 of each row's text), migration history included;
- with `RUNTIME_ROLE=<login>`, reads of the restored copy as that login.

**Exit status:** `0` identical, `1` a difference (the first 60 diff lines are printed), `3` a command failed (dump, restore,
snapshot, runtime read), `2` refused (Debug target). No failure ends in `0`. Not covered: files outside the database,
cluster-wide objects (roles, tablespaces, settings), the provider's own backups. The restored copy is kept for inspection.

[`backend/scripts/backup-restore-check.test.sh`](../../backend/scripts/backup-restore-check.test.sh) proves this with fault
injection on disposable copies; the source must stay byte-identical (plain dump) throughout.

## 4. Local exercise, 2026-12-15

The first exercise below used the earlier, count-based checker (superseded the same day; see "Corrected checker").

| Item | Value |
|---|---|
| Environment | `postgis/postgis:18-3.6` (PostgreSQL 18.6, PostGIS 3.6.4), disposable container, amd64 emulated on macOS arm64 |
| Source | A database populated by `RuntimeGrantsTests` (every module: accounts, catalogue, pricing, quotes, orders, offers, assignments, events, locations, wallet, registration, audit, sessions), 18 MB |
| Dump | 136,517 bytes, 0.39 s |
| Restore | 0.86 s, single transaction |
| Result | **PASS:** 33 tables, 0 differences; migrations R1–R9; constraints `c:69, f:64, n:174, p:33, u:2`; 109 indexes; PostGIS 3.6.4; geography identical; sequences identical; 78 grants; next order number 10003 after 10002 |

### Corrected checker, 2026-12-15

Fault injection (`backup-restore-check.test.sh`, disposable container, PostgreSQL 18.6 / PostGIS 3.6.4):

| Case | Exit |
|---|---|
| Clean restore (900 snapshot lines, 33 tables by content, runtime read ok) | **0** |
| Changed row, same count | **1** |
| Same-name index on the wrong column | **1** |
| Altered CHECK constraint | **1** |
| CHECK cast type only (`::numeric`; text without casts unchanged) | **1** (follow-up; missed before) |
| CHECK operator grouping only (parentheses; tokens unchanged) | **1** (follow-up; missed before) |
| Missing table grant | **1** |
| Missing sequence permission (catalog) | **1** |
| Missing sequence permission (runtime read) | **3** |
| Dump failure (no such database) | **3** |
| Restore failure (conflicting object) | **3** |
| Comparison command failure | **3** |

Source unchanged (SHA-256 of its plain dump identical before and after). Follow-up run (2026-12-15, after the exact
reference comparison): **12/12 cases as expected**, source unchanged. CI runs the same harness on a throwaway container.

## 5. What this does not prove

- A hosted provider's snapshot, PITR, retention, encryption or restore speed.
- Behaviour at production size (minutes or hours rather than seconds) or under load.
- Cross-version restores, or restores into a different provider.
- Who can access backups in the chosen account.

These remain **pending** the provider decision and a hosted drill.
