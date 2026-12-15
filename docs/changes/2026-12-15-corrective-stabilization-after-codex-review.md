# 2026-12-15 — Corrective stabilization after Codex's review (F1–F6)

Source: the owner's task "SHAHM — Corrective Stabilization After Codex Review", with Codex's report
`SHAHM_Codex_Independent_Review_of_2026-12-15_Stabilization.md` (the 51 KB copy in Codex's review folder, newer than the
Downloads copy) as the evidence. Implementer: Claude Code. Branch `merge/yousef-omar`, HEAD
`85b47c71d70d933791051f68e9524111e0abb464`. **Local and uncommitted**: no commit, push, deployment, hosted database or Debug
change. Follows [the stabilization pass](2026-12-15-stabilization-and-production-readiness.md).

## Starting point

142 short-status entries, 95 tracked files changed (1,552 insertions, 848 deletions), `git diff --check` clean;
skip-worktree on the three iOS files (untouched). `shahem/` and the four availability-label files preserved.

## F1 — D-P65 fail-closed guard (Critical)

**D-P65 stays open.** The technical guard behind its "no real orders" rule is now in the server:

- `RealOrderGate` (`backend/shahm/Platform/Hosting/RealOrderGate.cs`): order creation and progression are allowed only when
  the process's hosting environment is exactly `Development` (Debug) or `Testing` (integration tests). Staging, Production
  and any other name are refused. Nothing a caller sends is read; there is no configuration switch to open it.
- **Route filter** (`RequireRealOrderGate`) on the five commands Codex reproduced: `POST /merchant/orders`,
  `POST /admin/orders/external`, `POST /admin/orders/{orderRef}/private-offer`, `POST /captain/offers/{offerId}/accept`,
  `POST /captain/orders/{orderRef}/arrival`. Answer `403 orders_not_enabled` before the handler (no idempotency record, lock
  or write). Declared in each operation's error codes.
- **Persistence backstop** (`RealOrderWriteGuard`): while the gate is closed, a save that adds an order, offer, assignment
  or `offered_privately`/`offer_accepted`/`pickup_arrived` event is refused before any SQL, whichever code path tries it.
  Mapped to the same `403`.
- **Kept open:** quotes (merchant, area and fee only; no Google-derived data), every read, Merchant cancellation (recovery),
  availability, location, catalogue, pricing, accounts, wallets.
- **Tests (`RealOrderGateTests`, 10):** a Testing host prepares synthetic orders in every state; a **Production-profile host
  on the restricted runtime login** then gets `403 orders_not_enabled` for each command, also with bypass attempts (extra
  headers, query values, body fields), and nothing is written (order, offer, assignment and event counts unchanged; the open
  offer stays open; no arrival). Quotes `201`; reads, cancellation, availability, location and the area directory `200`. The
  backstop refuses a direct assignment write. The environment table covers `Development`/`Testing` open and `Production`,
  `Staging`, lower-case variants, empty and `Demo` closed. With the gate forced open, **8 of 10 fail**.
- Enabling real orders needs D-P65 decided and the owner's approval, then a reviewed change to `RealOrderGate`.

## F2 — Readiness checks the exact permission matrix (High)

- `RuntimePermissionMatrix`: **105** required privileges — 78 table operations, 9 schema usages, 8 audit columns,
  3 sequences, 7 functions (`st_makepoint`, `st_setsrid`, `st_x`, `st_y`, `reference.normalize_area_name`,
  `pg_advisory_xact_lock`, `hashtextextended`). A test keeps the non-function part **equal** to `runtime-grants.sql`
  (nothing demanded that is not granted, nothing granted that is not checked) and checks every mapped table and sequence is
  covered. No grant was added.
- `SchemaReadinessHealthCheck` checks each entry with catalog functions only; an object in a schema the login cannot use is
  reported through the schema entry. A pass is reused for **5 minutes** (`RecheckAfter`) instead of the process lifetime; a
  failure is never cached.
- **Tests (`ReadinessTests`, 7):** Codex's case (only `UPDATE` on `tracking.captain_availability` missing) is `503` with the
  exact log line, liveness `200`, `200` once granted; **every one of the 105 privileges revoked alone is reported alone**,
  and restored, nothing is missing; recheck after 5 minutes (a revoke at 4:59 is not yet seen, at 5:00 it is); public body
  one word.

## F3 — Backup check fails reliably (Medium)

`backend/scripts/backup-restore-check.sh` now compares a normalized snapshot (schemas, relations, columns, constraints and
indexes by full definition, sequences, views, functions, triggers, extensions, spatial types/SRIDs, owners, effective ACLs,
default privileges, large objects, every table's rows by content) with `diff`, uses `set -Eeuo pipefail` with an `ERR` trap,
and keeps the exit status through cleanup: `0` identical, `1` difference, `3` command failure. Two normalizations are
equivalences: effective ACL (NULL = owner default) and CHECK text without casts/parentheses/spaces (PostgreSQL reprints
restored expressions). `backup-restore-check.test.sh` fault injection: clean `0`; changed row (same count) `1`; same-name
index on another column `1`; altered CHECK `1`; missing table grant `1`; missing sequence permission `1` (catalog) and `3`
(runtime read); dump failure `3`; restore failure `3`; comparison command failure `3`; source plain dump identical before
and after. [Runbook](../database/BACKUP_AND_RESTORE.md#3-verification).

## F4 — Operator and runtime identities separated in the tests (Medium)

In runtime-role mode (`SHAHM_TEST_RUNTIME_ROLE=1`) the test factory gives code **outside a request** (fixtures,
assertions, DDL) the operator connection (PostGIS mapping kept) and every **request** the runtime login; the second
rate-limit host now uses the first host's application connection. A test-only observer reads `current_user` after each
`/api` request (role names only) and fails the host if any request ran as another login or as the operator; it was shown to
catch the old second-host bug. After migration tests recreate tables, the operator re-applies only the shipped `GRANT` lines
for objects that exist (`ReapplyRuntimeGrantsAsync`, 49 call sites). `RestrictedApiFactory` tests keep using the runtime
login for their own checks on purpose. No grant was widened.

**Result:** full suite in restricted mode **382 passed, 0 failed**; **3,760 API requests on 127 hosts all ran as the runtime
login**, 0 as another identity, 4 unreadable (database deliberately unreachable).

## F5 — Lazy demo tests made deterministic (Medium)

Codex's default-parallel failures did not reproduce on this machine (three runs before any change: 1,320 passed). Fixed at
the cause anyway: the immediate `getByRole('searchbox')` after mounting a lazy page now waits (`findByRole`); a test that
mounted twice unmounts the first view; and every test file that opens demo routes loads the demo chunk once in `beforeAll`
with an explicit 60 s budget (`tests/unit/features/demoChunk.ts`), so each test waits only for its own screen. No timeout
raised globally, no worker limit, no skipped test, lazy loading unchanged.

## F6 — No resource ids in exception logs (Medium)

`ShahmExceptionHandler` logs the **route template** (read from `IExceptionHandlerFeature`, because the middleware clears
the endpoint), the trace id, the exception types, SQLSTATE and constraint name, and the stack frames — never the path,
query, exception message or body. EF Core's own failure events (`SaveChangesFailed`, `QueryIterationFailed`,
`CommandError`), which print the message, are switched off; the handler's line replaces them. `ExceptionLogRedactionTests`
raises database errors carrying synthetic order, Captain and Merchant ids on three resource routes: no id, order number,
token or password appears in any warning/error's text, structured properties or exception; the route template and the
trace id (matching the response's `traceId`) are there; the response is still `500 internal_error`. With the old logging
the test fails on the first id.

## Checks run

| Check | Command | Result |
|---|---|---|
| Backend plain build / audit | `dotnet build tests/Integration`; `dotnet list … --vulnerable --include-transitive` | 0 warnings, 0 errors; no vulnerable packages |
| Backend | `dotnet test tests/Integration --no-build` (disposable PostGIS, :55495) | **382 passed**, 0 failed, 0 skipped |
| Backend, restricted | same with `SHAHM_TEST_RUNTIME_ROLE=1` | **382 passed**, 0 failed; identities above |
| Backup faults | `backup-restore-check.test.sh` | 10 cases as expected; source unchanged |
| Web | `npm run coverage` ×2 (default parallel), plus once under full CPU load; focused file ×10; `npm run build` | **1320 passed, 6 skipped** each time; 95.26 / 91.93 / 95.73 / 97.55 %; focused 10/10; build passes. Node v24.14.1 |
| Flutter (regression; no Flutter change) | `flutter analyze`; `flutter test` | No issues; **1241 passed, 2 skipped** |

Not run: a real browser, devices, hosted anything. The six skipped Web and two skipped Flutter tests are the opt-in live-API
tests.

## Client impact

`orders_not_enabled` can reach the Flutter app (accept, arrival) and the web (order creation, private offer) only on a
non-local deployment; both show their generic failure today. Mapping it to a specific message is a later client task.

## Decisions

D-P59, D-P65, D-P66, D-P67 and D-P68 stay **open**. The D-P65 guard implements the existing prohibition; it decides nothing
about Google-derived data. OTP stays out of scope.
