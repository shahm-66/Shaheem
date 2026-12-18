# 2026-12-15 — R11 database write guard hardening (migration R12)

Branch `fix/r11-database-write-guard`, base `149f6981b4573b8f223c6394e8aecb60cc568710`. D-P65 stays **open**; no real-order
bypass, no product rule change, no table or column change. Decisions: D-A91, D-A117, D-A129 (unchanged; the register is not
edited because no owner rule changed).

## 1. Weaknesses confirmed in the R11 source

| # | Weakness in R11 (`shahm_refuse_order_work_unless_synthetic`) | Consequence on an unmarked database |
|---|---|---|
| A1 | Orders: only `status` and setting `pickup_arrived_at` were checked | Raw SQL could change `merchant_id`, `destination_area_id`, `delivery_fee_fils`, customer data, snapshots, `order_number`, `created_at`, and **clear** `pickup_arrived_at` |
| A2 | Any status could move to `cancelled` | Cancelling after the first arrival, or from `delivered`, was allowed (bypassing D-A91) |
| B1 | Offers: only "status not to `expired`/`withdrawn`" was checked | `order_id`, `captain_user_id`, `offer_mode`, `created_by_user_id`, `created_at`, `expires_at` could be rewritten; an **accepted** offer could become expired or withdrawn; timestamps were not tied to the transition |
| C1 | Assignments: `ended_at` was refused only when cleared | An existing non-null `ended_at` could be rewritten |
| D1 | Events: the trigger fired on INSERT only | The owner could update or delete history (the runtime login has no UPDATE/DELETE grant) |
| E1 | EF backstop mirrored the same gaps (`Modified` checked status/arrival only; `Deleted` not checked) | — |

## 2. Migration safety

R11 **is applied to a persistent database**: the owner's run of `backend/scripts/debug-web.sh` on 2026-12-15 applied R10 and
R11 to `shahm_debug_r7` (read-only check of `system.__ef_migrations_history`). R11 is therefore left unchanged and an
additive migration **`20261215163429_OrderWriteGuardHardeningR12`** replaces the trigger function and re-creates the events
trigger. R12 was applied only to disposable databases; **not** to `shahm_debug_r7` (a later `debug-web.sh` run would apply it).

## 3. Rules after R12 (one source of truth)

`OrderWriteRules` (`backend/shahm/Platform/Hosting/RealOrderGate.cs`) and the R12 trigger function hold the same rules; the EF
interceptor calls `OrderWriteRules`, the reviewed SQL equals the generated script, and `OrderWriteDatabaseGuardTests` runs both.
On a database not marked synthetic, an UPDATE may change only the listed columns. The trigger compares the whole row
(`to_jsonb(NEW)` against `to_jsonb(OLD)`), so every other column, including columns added later, is immutable.

| Table | May change | Allowed transitions | Everything else |
|---|---|---|---|
| `orders.orders` | `status`, `updated_at`, `cancelled_at` | to `cancelled` from `OrderStatuses.MerchantCancellable` with `pickup_arrived_at` null, `cancelled_at` null → set (D-A91); to `pending_dispatch` from `offered_privately`/`awaiting_captain` (expiry); to `dispatch_expired` from any status (R11 behaviour kept, see §6) | refused, including `updated_at` or `cancelled_at` without an allowed status change and setting or clearing `pickup_arrived_at` |
| `dispatch.order_offers` | `status`, `responded_at`, `withdrawn_at` | `open → expired` setting `responded_at` (not `withdrawn_at`); `open → withdrawn` setting `withdrawn_at` (not `responded_at`) | refused, including any change to an accepted, expired or withdrawn offer |
| `orders.order_assignments` | `ended_at` | `NULL → time`, once | refused: reopening, re-ending, retargeting, metadata |
| `orders.order_events` | — | INSERT of `offer_expired`, `order_cancelled` | INSERT of `offered_privately`, `offer_accepted`, `pickup_arrived`; any UPDATE or DELETE |

A marked synthetic database allows all of it (the database knows only the marker layer; the API's other layers apply).
`OrderStatuses.MerchantCancellable` is now the one list the cancel route (`OrderLifecycleEndpoints.CancellableStatuses`) and
the rules read; its values are unchanged.

## 4. Files

- `backend/shahm/Platform/Hosting/RealOrderGate.cs`: `OrderWriteRules` column allow-lists, `OrderUpdateAllowed`,
  `OfferUpdateAllowed`, `AssignmentUpdateAllowed`, `OrderStatusChangeAllowed(from, to, arrived)`; `Advances` compares changed
  columns and refuses deleting events.
- `backend/shahm/Modules/Orders/Domain/OrderEntities.cs`: `OrderStatuses.MerchantCancellable` (same six statuses).
- `backend/shahm/Modules/Dispatch/Features/OrderLifecycleEndpoints.cs`: `CancellableStatuses` reads that list.
- New `backend/shahm/Platform/Persistence/Migrations/20261215163429_OrderWriteGuardHardeningR12.cs` (+ `.Designer.cs`) and
  `sql/OrderWriteGuardHardeningR12.idempotent.sql` (generated with `dotnet ef migrations script R11 R12 --idempotent`). The
  model snapshot is unchanged.
- `backend/tests/Integration/OrderWriteProtectionTests.cs`, `backend/tests/Integration/MigrationTests.cs`.
- Docs: this record, CHANGELOG, `docs/README.md`, `backend/CLAUDE.md`, backend `IMPLEMENTATION_STATUS.md`, `OPERATIONS.md`,
  database `README.md`, `SCHEMA.md`, `DATA_DICTIONARY.md`, `RELATIONSHIPS_AND_CONSTRAINTS.md`, `EVOLUTION.md`, `erd/README.md`,
  `docs/quality/VERIFICATION.md`.

No table, column, FK, CHECK, index or grant changed: 32 tables, 239 columns; the R10 ERD stays current.

## 5. Tests and checks (actual runs, 2026-12-15, disposable PostGIS `postgis/postgis:18-3.6` only)

- New `On_an_unmarked_database_direct_SQL_cannot_rewrite_orders_offers_assignments_or_history`:
  - Builds real rows through the API on a marked database: an open offer, an accepted offer with an active assignment, an
    arrival.
  - Unmarks the database and runs 45 direct-SQL rewrites as the runtime login and the same 45 as the owner, plus event update and
    delete as the owner.
  - Each answers `SH065` and leaves the whole row (`to_jsonb`) unchanged.
  - Still allowed and checked: Merchant cancellation through the API, which ends the assignment and leaves the accepted offer
    unchanged; expiry by raw SQL; `dispatch_expired`, then cancelling from it.
  - An EF save of a snapshot change is refused.
- Rewritten `The_database_trigger_and_the_API_rules_agree_on_every_transition`:
  - More than 300 cases on temporary tables: every order transition with and without arrival and with its timestamps, column
    rewrites, every offer transition × 4 timestamp combinations, assignment cases and events.
  - The trigger and `OrderWriteRules` agree on every case.
- New `The_rule_columns_exist_in_the_model`.
- Mutation checks, each restored by file copy (`cmp` identical):
  - SQL allowing an ended assignment to be re-ended: 2 tests fail.
  - C# ignoring the arrival on cancellation: the parity test fails.
- `dotnet build tests/Integration` and Release build of `shahm`: 0 warnings, 0 errors.
- `dotnet test tests/Integration`: **494 / 494 passed**.
- Restricted runtime login (`SHAHM_TEST_RUNTIME_ROLE=1`): **494 / 494 passed**. 224 hosts, 4,006 requests as the runtime login,
  0 as another login, 4 whose identity could not be read.
- Migration tests: the R12 reviewed SQL equals the generated script. Fresh and upgraded databases end at R12.
- All reviewed SQL applied twice to a fresh database: 0 failures. R12 Down to R11 and Up again: trigger and function as
  expected.
- Scripts:
  - `real-order-gate-release.test.sh`: PASS.
  - `real-order-gate-proxy-and-copy.test.sh`: PASS (stripping proxy is the documented residual).
  - `backup-restore-check.test.sh`: ALL CASES OK.
  - `deploy-artifact-policy.test.sh`: PASS with the committed `debug-web.sh`. The uncommitted local launcher edit from the
    earlier follow-up fails two of its checks; it is not part of this change.
    *Historical, corrected 2026-12-18:* that launcher edit was committed in `29b7287`, so the policy as committed failed those
    two checks (Codex's review, 2026-12-18). The checks were replaced, not skipped; see
    [2026-12-18-deployment-policy-ci-and-bootstrap-race.md](2026-12-18-deployment-policy-ci-and-bootstrap-race.md).

## 6. Open points (not decided here)

- **`dispatch_expired` source states:** no approved rule names them and no code writes the status. R12 keeps the R11 behaviour
  (from any status). The same rules still refuse leaving `cancelled`, because `cancelled_at` is immutable. Owner question.
- **Admin cancellation "across stages" (D-A91):** not implemented. The database cannot tell an Admin from a Merchant, so R12
  refuses cancellation after the first arrival for every writer, which matches the only cancel route. An Admin cancel route
  will need a reviewed change to these rules; D-P48 also remains open.
- **DELETE** of orders, offers and assignments is not guarded by the trigger. The runtime login has no DELETE grant there
  (`42501`); the owner can delete.
- The database still knows only the marker layer (unchanged from R11).
