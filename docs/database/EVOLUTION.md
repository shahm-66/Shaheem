# Evolution of the database design

Entries up to 2026-12-02 change the **proposal** only. From 2026-12-04 the first EF Core migration (`AuthIdentityR1`) exists and has been applied **only to disposable local/test databases**. No production database exists.

## 2026-12-02 — alignment with the owner decisions (this repository's first database docs)

Baseline: R2 of 2026-12-01 ([`baseline-R2-2026-12-01/`](baseline-R2-2026-12-01/README.md)): 32 storage tables, 6 read models, 299 columns, 63 FKs.

| Change | Reason |
|---|---|
| **Added** `accounts.captains.admin_notes text NULL` | The Admin UI already stores internal notes; they must stay internal (D-A86) and never enter Captain/Merchant DTOs or audit `changes` |
| **Added** `reference.areas.aliases text[] NOT NULL DEFAULT '{}'` | The Admin areas UI keeps aliases/spellings for search and duplicate checks (D-A95). `text[]` is the simple option; a separate table is only justified if indexed alias search or per-alias constraints are proven necessary |
| **Added** `reference.areas.admin_notes text NULL` | Internal notes shown in the areas UI |
| **Clarified** `finance.wallet_recharges`: ceiling = resulting balance ≤ 5,000 fils, checked under the wallet lock; no table CHECK | D-A84 binding examples; existing over-cap balances stay valid |
| **Clarified** partial unique indexes for live assignments, commitments, commission debits and recharge credits | Concurrency guarantees cannot rely on the UI ([`RELATIONSHIPS_AND_CONSTRAINTS.md`](RELATIONSHIPS_AND_CONSTRAINTS.md)) |
| **Clarified** `orders.pickup_arrived_at` is set once under the order lock and never cleared | D-A90/D-A91 race rule |
| **Clarified** `readmodels.captain_delivery_statistics.earnings_fils` is net and NULL when a snapshot is missing | D-A84 (resolves D-P36) |
| **Unchanged, flagged** `auth.users.normalized_username UNIQUE` does not reserve names forever | D-P45 |
| **Unchanged, flagged** commission snapshot write point | D-P47 |
| **No table added or removed.** Count stays 32 + 6 | No proven need |

R2 → this version, net: +3 columns, 0 tables.

### How the generated docs were produced

`DATA_DICTIONARY.md` and `diagrams/ERD.md` were generated from `baseline-R2-2026-12-01/schema_R2_REFERENCE.json` with the additions listed above (a small Python script run once in this task; the additions table lives in the script's `ADDITIONS` map). When the design changes, update the additions/JSON-derived content and the ERD together, then record the change here.

## 2026-12-02 (later) — R3 editable ERD adopted; area bundles

Source: owner handoff `SHAHM_AREAS_CAPTAINS_2026-12-02` (R3). Stored at [`erd/`](erd/README.md) (owner-designated location; checksums verified).

| Change | Reason |
|---|---|
| **Adopted** `erd/SHAHM_DATABASE_ERD_2026-12-02_R3.drawio` as the current editable ERD | Owner designation; R2 stays as history |
| **Reconciled, no change** — R3's three additions (`areas.aliases`, `areas.admin_notes`, `captains.admin_notes`) were already in this design | Not new business decisions; counts unchanged (32 + 6, 63 FKs, 302 fields) |
| **Documented** «إضافة حزمة مناطق» (D-A100): ordinary `reference.areas` rows + one audit event; command idempotency via `idempotency_records` (`target_order_id = NULL`) and a plan fingerprint | No bundle table needed ([`BUSINESS_TRANSACTIONS.md`](BUSINESS_TRANSACTIONS.md)) |
| **Clarified** `captains.rated_by_user_id` / `rated_at` change only when the rating value changes; a notes-only edit may write an audit event "notes changed" without the text | D-A101 |

Net: +0 columns, 0 tables.

## 2026-12-04 — first migration `AuthIdentityR1` (authentication slice)

Task record: [`../changes/2026-12-04-auth-identity.md`](../changes/2026-12-04-auth-identity.md). Migration `20261204204606_AuthIdentityR1` (EF Core 10.0.15, Npgsql 10.0.4, snake_case naming). Reviewed idempotent SQL: `backend/shahm/Platform/Persistence/Migrations/sql/AuthIdentityR1.idempotent.sql`. Editable diagram of what was created: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-04_R1-auth.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-04_R1-auth.drawio).

| Change | Reason |
|---|---|
| **Implemented** 11 designed tables: `auth.users`, `roles`, `user_roles`, `user_sessions`, `refresh_tokens`; `accounts.user_profiles`, `captains`; `finance.wallets`; `tracking.captain_availability`; `system.idempotency_records`, `audit_events` | Needed for sign-in, sessions and Admin account commands (create Captain, reset, suspend), with their wallet, availability, audit and idempotency rows |
| **Deferred** `accounts.captains.work_governorate_id` and `system.idempotency_records.target_order_id` | Their parent tables (`reference.governorates`, `orders.orders`) do not exist yet. Each column is added by the migration that creates its parent |
| **Added, proposed (D-P45)** `auth.username_reservations` (3 columns) | `UNIQUE(normalized_username)` protects only live rows. A permanent reservation table is the mechanism proposed for "never reuse". It is enabled only under the local/test policy profile until the owner decides |
| **Added, framework** `auth.user_claims`, `user_logins`, `user_tokens`, `role_claims` | Required by the ASP.NET Identity store (schema version 1). Unused by R1 features; FKs re-declared RESTRICT |
| **Seeded** `auth.roles`: Admin, Merchant, Captain (fixed IDs) | Roles are reference data |
| **Constraints** as listed in [`RELATIONSHIPS_AND_CONSTRAINTS.md` → Implemented R1](RELATIONSHIPS_AND_CONSTRAINTS.md#implemented-r1-authidentityr1) | All FKs RESTRICT; one role per user; one live Captain device session; idempotency key uniqueness |

The design counts (32 + 6) are unchanged except for the proposed `auth.username_reservations`, which awaits D-P45. R3 in `erd/` remains the full design. The R1 diagram shows only what the migration created.

### Verification

Applied to a fresh database and re-applied as a no-op (the migration history is checked). `dotnet ef migrations has-pending-model-changes` reports no drift. 53 integration tests ran against PostgreSQL 18.4, each test class on a newly migrated database. See [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

## 2026-12-05 — second migration `CatalogueMerchantsPricingR2` (Catalogue, Merchants, pricing)

Task record: [`../changes/2026-12-05-backend-implementation-r2.md`](../changes/2026-12-05-backend-implementation-r2.md). Migration `20261205130632_CatalogueMerchantsPricingR2`, additive on R1 (R1 and its reviewed SQL unchanged). Reviewed idempotent SQL: `backend/shahm/Platform/Persistence/Migrations/sql/CatalogueMerchantsPricingR2.idempotent.sql`. Editable diagram: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-05_R2-catalogue.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-05_R2-catalogue.drawio).

| Change | Reason |
|---|---|
| **Implemented** 7 designed tables: `reference.governorates`, `areas`, `merchant_categories`; `accounts.merchants`, `merchant_pickup_locations`; `pricing.merchant_area_prices`, `merchant_area_coverage` | Catalogue, Merchant provisioning, coverage and prices (D-A94, D-A95, D-A100) |
| **Extension** `postgis` (3.6); `pickup_point geography(Point,4326)` | Exact pickup coordinates (D-A94). The hosting database needs PostGIS before this migration |
| **Added** `reference.areas.normalized_name` (stored generated) + function `reference.normalize_area_name` | Sibling-scoped uniqueness after the R4.1 normalization, enforced in the database |
| **Added** trigger `trg_areas_single_level` + function `reference.areas_enforce_single_level` | One child level only (area → subdivision) |
| **Changed** `merchant_categories`: `code` PK, `sort_order`, `is_selectable`; no `name_en`. `merchants.category_code` nullable | Stable codes; legacy codes and missing values from existing data are preserved but not selectable |
| **Seeded** 4 selectable + 6 legacy categories, idempotently | Owner list, 2026-11-27 (`web_frontend/src/domain/types.ts`); no decision ID in the register (discrepancy recorded in `OPEN_QUESTIONS.md`) |
| **Added** `created_at`/`updated_at` on catalogue tables; length limits (names 100, notes 1000) | Audit-friendly rows and bounded inputs |
| **Still deferred** `captains.work_governorate_id` | Guarded: no approved rule for who sets it or what it restricts |
| **Constraints** as listed in [`RELATIONSHIPS_AND_CONSTRAINTS.md` → Implemented R2](RELATIONSHIPS_AND_CONSTRAINTS.md#implemented-r2-cataloguemerchantspricingr2) | 14 new FKs, all RESTRICT (35 in total); composite parent FK; E4 alternate key on pickup points |

The ERD generator now reads types with `format_type`, so `numeric(3,2)`, `varchar(n)`, `text[]` and `geography(Point,4326)` render exactly; the R1 diagram was regenerated and changed in one cell (`admin_rating numeric` → `numeric(3,2)`).

### Verification

Clean migrate to R2, upgrade R1 → R2 with R1 fixture rows (preserved), down to R1 and up again, and the reviewed SQL applied twice (idempotent) all ran on PostgreSQL 18.6 + PostGIS 3.6.4 (`postgis/postgis:18-3.6`, linux/amd64, disposable Docker container on 127.0.0.1:55433). The SQL-upgraded and EF-migrated schemas match in `pg_dump --schema-only` (apart from whitespace inside the two function bodies and the random `\restrict` tokens pg_dump writes). `dotnet ef migrations has-pending-model-changes` reports no drift. See [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

## 2026-12-06 — third migration `CaptainRegistrationR3` (Captain self-registration, D-A103)

Task record: [`../changes/2026-12-06-captain-registration-review.md`](../changes/2026-12-06-captain-registration-review.md). Migration `20261206092118_CaptainRegistrationR3`, purely additive on R2 (R1, R2 and their reviewed SQL unchanged). Reviewed idempotent SQL: `backend/shahm/Platform/Persistence/Migrations/sql/CaptainRegistrationR3.idempotent.sql`, generated with `dotnet ef migrations script 20261205130632_CatalogueMerchantsPricingR2 CaptainRegistrationR3 --idempotent`. Editable diagram: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R3-captain-registration.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R3-captain-registration.drawio) (generator updated to lay out the new table).

| Change | Reason |
|---|---|
| **New table** `accounts.captain_registration_requests` (11 columns, 2 FKs RESTRICT, 5 checks, 2 uniques, partial pending-queue index) | Owner decision D-A103 (2026-12-06): Captains register from the app and get no access until an Admin approves |
| No column changed in any existing table | A pending applicant is an inactive `auth.users` row with no role/profile; approval writes the existing designed rows (role, profile, captain, wallet, availability) |
| No cascade, no hard delete | Requests are history; rejection is terminal and keeps the username reserved (D-P45 mechanism) |

### Verification

Clean migrate to R3 (EF), upgrade R2 → R3 with R2 fixture rows (Captain with a 1,500-fils wallet and rating 0, Admin, Merchant — all sign in after the upgrade), down to R2 keeping rows, constraint names and RESTRICT rules read from the catalog, and the reviewed SQL compared with the EF script — all in `MigrationTests` on PostgreSQL + PostGIS (Docker, 127.0.0.1:55433). A throwaway database migrated from empty to R3 gave 24 tables, 153 columns, 37 FKs, 0 non-RESTRICT FKs. See [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

## 2026-12-06 — fourth migration `OrdersR4` (Merchant Slice B, D-A104–D-A106)

Task record: [`../changes/2026-12-06-merchant-slice-b.md`](../changes/2026-12-06-merchant-slice-b.md). Migration `20261206170449_OrdersR4`, additive on R3 (R1–R3 and their reviewed SQL unchanged). Reviewed idempotent SQL: `backend/shahm/Platform/Persistence/Migrations/sql/OrdersR4.idempotent.sql`, generated with `dotnet ef migrations script 20261206092118_CaptainRegistrationR3 20261206170449_OrdersR4 --idempotent`. Editable diagram: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R4-orders.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R4-orders.drawio) (generator extended for schema `orders`).

| Change | Reason |
|---|---|
| **New table** `orders.delivery_quotes` (7 columns, 3 FKs, 3 checks) | D-A104: the fee shown to the Merchant is a server quote bound to branch + destination, honored on the order while it applies |
| **New table** `orders.orders` (19 columns, 5 FKs, 10 checks, 2 uniques) — subset of the design | First real orders: immediate creation by a Merchant; `order_number` (D-A106), `quote_id` (D-A104), `goods_amount_fils` exact and nullable (D-A105) |
| **New table** `orders.order_assignments` (5 columns, 2 FKs, 1 check, partial unique) — subset of the design | D-A105: only the assigned Captain reads the goods amount; also replaces the interim "orders not stored" active-delivery reader |
| **New column** `auth.users.user_number` + sequences `auth.user_number_seq`, `orders.order_number_seq` | D-A106. Added nullable, backfilled by (`created_at`, `id`) from 1001, sequence advanced past the maximum, then default + NOT NULL + unique. The generated `AddColumn … DEFAULT nextval` was replaced because it would number existing users in physical order |
| No cascade, no hard delete | Orders, quotes and assignments are history |

### Verification

`MigrationTests` on PostgreSQL + PostGIS (Docker, 127.0.0.1:55433): applied list R1–R4, R4 reviewed SQL equal to the EF script, and upgrade R3 → R4 with existing users (numbered in creation order from 1001; a user created afterwards gets the next number). A throwaway database migrated from empty to R4 gave 27 tables, 185 columns, 47 FKs, 0 non-RESTRICT FKs. See [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

## 2026-12-09 — sixth migration `FinanceRechargeMethodOptionalR6` (recharge without transfer method, D-A110)

Task record: [`../changes/2026-12-09-admin-wallet-write-controls.md`](../changes/2026-12-09-admin-wallet-write-controls.md). Changes on R5 only: `finance.wallet_recharges.transfer_method` becomes nullable and `ck_wallet_recharges_transfer_method` becomes `transfer_method IS NULL OR transfer_method IN ('cliq','bank_transfer','e_wallet')`. Existing R5 rows keep their values. Down restores the R5 check and NOT NULL (it fails while any NULL row exists, by design). Reviewed idempotent SQL: `backend/shahm/Platform/Persistence/Migrations/sql/FinanceRechargeMethodOptionalR6.idempotent.sql` (R5 → R6). Local/test only; no hosted rollout.

## 2026-12-09 — fifth migration `FinanceWalletR5` (Captain wallet, D-A109)

Task record: [`../changes/2026-12-09-captain-wallet-policy.md`](../changes/2026-12-09-captain-wallet-policy.md). Migration `20261209122231_FinanceWalletR5`, additive on R4 (R1–R4 and their reviewed SQL unchanged). Reviewed idempotent SQL: `backend/shahm/Platform/Persistence/Migrations/sql/FinanceWalletR5.idempotent.sql`, generated with `dotnet ef migrations script 20261206170449_OrdersR4 20261209122231_FinanceWalletR5 --idempotent`. Editable diagram: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-09_R5-finance-wallet.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-09_R5-finance-wallet.drawio) (generator extended for the two tables).

| Change | Reason |
|---|---|
| **New table** `finance.wallet_recharges` (7 columns, 2 FKs, 3 checks) — the designed table | D-A109: Admin records a verified external recharge with no 5,000-fils ceiling on the amount or the result |
| **New table** `finance.wallet_entries` (10 columns, 4 FKs, 5 checks, 3 uniques) — the designed ledger | Every balance change has exactly one append-only entry; Admin debits are negative `manual_adjustment` rows, never commission |
| **Superseded** the 2026-12-02 clarification "ceiling = resulting balance ≤ 5,000 fils, checked under the wallet lock" | D-A109 removed both 5,000-fils limits. The lock now guards exact arithmetic and the ±(2^53 − 1) technical range only |
| **Unchanged** `finance.wallets` (signed `balance_fils`, no CHECK) | Negative balances are valid (D-A109). No backfill: existing balances stay exactly as stored |
| No before/after balance columns | Returned in the receipt and kept in the audit event; adding columns would duplicate the ledger sum |
| Staging runtime grants | `UPDATE` on `finance.wallets` (needed for `FOR UPDATE`), `SELECT, INSERT` only on the two new tables |

### Verification

`MigrationTests` on PostgreSQL + PostGIS (Docker, 127.0.0.1:55433): applied list R1–R5, R5 reviewed SQL equal to the EF script, and upgrade R4 → R5 with wallets at +4,000, 0 and −1,001 fils kept exactly, an empty ledger, all named constraints present, no wallet CHECK, no cascade, and down to R4 dropping only the two tables. A throwaway database migrated from empty to R5 gave 29 tables, 202 columns, 53 FKs, 0 non-RESTRICT FKs. See [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

## 2026-12-09 — planned R7 `OrdersAdminExternalR7` (Admin external captain request, D-A114) — design only

**Implemented on 2026-12-11; see that entry below.** Design approved; nothing created at that time. It extends `orders.orders` with `origin` and the exact-destination and zone-review columns for Admin-created orders, reusing quotes, numbering, idempotency and audit. Editable views: the design snapshot and the implemented pages in [`../backend/diagrams/`](../backend/diagrams/README.md). The initial D-P58–D-P62 design was refined by D-A116 below.

## 2026-12-11 — R7 and Slice C design approvals (D-A116 and D-A117)

R7 retains six planned columns and the existing quote and order references. The approval fixes limits, quote ownership, visibility, origin labels and post-pickup access. D-P59 remains open for the fee payer and recipient. Slice C1 plans private offers, latest valid fixes, order history and assignment constraints. C2 adds arrival and cancellation timestamps. See the [decision and diagram update](../changes/2026-12-11-r7-slice-c-decisions.md).

## 2026-12-11 — migrations `DispatchPrivateOfferC1`, `OrderArrivalCancellationC2` and `OrdersAdminExternalR7` (local/test)

These migrations implement D-A117 C1/C2 and D-A116 R7. They were applied only to disposable local databases; nothing was migrated on a hosted instance.
- **C1:** new schema `dispatch` with table `order_offers`, plus new tables `orders.order_events` and `tracking.captain_latest_locations`. `order_assignments` gains `offer_id`, `start_reason` and `actor_user_id`, and the unique index for one active delivery per Captain.
- **C2:** `orders.pickup_arrived_at` and `cancelled_at`, with four checks, a backfill of `cancelled_at`, and two new event types.
- **R7:** the six planned `orders.orders` columns, four checks and the index on `origin`.

Each Down refuses while data that depends on it exists. Catalogue: 29 → **32 tables**, 202 → **236 columns** and 53 → **64 FKs** (all RESTRICT). There are 25 UNIQUE constraints and indexes and 67 CHECK constraints. Schema drift from the plan:
- The planned "after R7: 29 tables, 208 columns" left out Slice C.
- `order_assignments.end_reason` is not yet created.

New ERD: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-11_R7-dispatch-external.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-11_R7-dispatch-external.drawio). [Task record](../changes/2026-12-11-slice-c-r7-implementation.md).

## 2026-12-15 — fourteenth migration `OrderWriteGuardHardeningR12` (write guard hardening, D-A129, local/test)

- **Replaces** the R11 trigger function and re-creates the events trigger for INSERT, UPDATE and DELETE. **No table, column, FK, CHECK, index or grant change**; 32 tables, 239 columns; R10 ERD unchanged.
- **Effect:** on an unmarked database only the de-escalation columns may change; snapshots, ownership, customer data and arrival are immutable; cancellation follows D-A91; offers close only from `open` with their timestamp; an assignment ends once; history refuses update and delete.
- **Why additive:** R11 was already applied to the persistent Debug database (`shahm_debug_r7`, by the owner's `debug-web.sh` run on 2026-12-15), so R11 is not rewritten.
- **Down** restores the R11 function and the INSERT-only events trigger (checked: Down to R11 and Up again on a disposable database).
- Applied to disposable databases only; **not** to `shahm_debug_r7`. [Task record](../changes/2026-12-15-r11-database-write-guard-hardening.md).

## 2026-12-15 — thirteenth migration `OrderWriteGuardR11` (database-side real-order guard, D-A129, local/test)

- **Adds** two functions in `system` and four BEFORE row triggers on the order tables (see RELATIONSHIPS_AND_CONSTRAINTS). No table, column, FK or constraint; ERD unchanged (R10 diagram current).
- **Effect:** on a database not marked synthetic in its own cluster, no writer (EF, bulk update, raw SQL, owner) can create or advance orders; cancelling and expiry still work.
- **Down** drops the triggers and functions.
- Checked on disposable databases (trigger and API rules over every transition, raw SQL, `ExecuteUpdate`, owner and runtime login). **Correction (2026-12-15):** the owner's later `debug-web.sh` run applied R10 and R11 to `shahm_debug_r7`; the database stays unmarked.

## 2026-12-15 — twelfth migration `PickupSourceR10` (pickup-point provenance, D-A128, local/test)

- **Adds** `accounts.merchant_pickup_locations.source` (`text`, not null) with the CHECK `ck_merchant_pickups_source`. No new table or FK. 238 → **239 columns**, 69 → **70** CHECK.
- **Existing points** become `legacy_unknown` (their source was never recorded; nothing is guessed). The default is then dropped, so every later write states a source.
- **Down** drops the constraint and the column.
- Checked on an R9 database with an existing pickup point (`MigrationTests`); the reviewed SQL equals the generated script. Grants are table-level and unchanged.

Applied to disposable local databases only. **Not applied to the Debug database** (`backend/scripts/debug-web.sh` would apply it on its next run; see the task record). ERD: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-15_R10-pickup-source.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-15_R10-pickup-source.drawio). [Task record](../changes/2026-12-15-deployment-threat-model-and-pickup-provenance.md).

## 2026-12-14 — eleventh migration `GovernorateCatalogueR9` (the twelve governorates, D-A125, local/test)

- **Adds** `reference.governorates.sort_order` (`integer`, optional, positive, unique). No new table or FK. 237 → **238 columns**, 26 → **27** UNIQUE, 68 → **69** CHECK.
- **Seeds** the twelve Jordanian governorates in the product's order, active, with fixed IDs. A governorate already entered with the same name keeps its ID, spelling, status and areas, and only gets its position. Two matches stop the migration; nothing is merged or deleted.
- **Down** drops the column and keeps every row.
- Checked on a fresh database and on an R8 database with an existing «عمان» and its area, running the reviewed SQL twice.

Applied to disposable local databases only. ERD: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-14_R9-governorates.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-14_R9-governorates.drawio). [Task record](../changes/2026-12-14-delivery-areas-governorates-live-integration.md).

## 2026-12-13 — tenth migration `CaptainNumberR8` (Captain registration number, D-A120, local/test)

- **Adds** `accounts.captain_number_seq` and `accounts.captains.captain_number` (`bigint`, not null, unique, positive). No new table or FK. 236 → **237 columns**, 25 → **26** UNIQUE, 67 → **68** CHECK.
- **Backfill:** existing Captains by approval time, else roster creation time, then user ID. The sequence continues after the highest number.
- **Down** drops the column and the sequence, and with them the issued numbers. Do not run it once codes are in use.
- **Also corrected:** the overview and text ERD now show `accounts.merchants.category_code → reference.merchant_categories.code`, as implemented since R2.

Applied to disposable local databases only. ERD: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-13_R8-captain-number.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-13_R8-captain-number.drawio). [Task record](../changes/2026-12-13-admin-merchant-captain-number-password-ui.md).

## Implementation status

| Item | Status |
|---|---|
| PostgreSQL schema / migrations | **R1–R12** (plus C1/C2): `AuthIdentityR1` (16 tables), `CatalogueMerchantsPricingR2` (+7 tables, PostGIS), `CaptainRegistrationR3` (+1 table), `OrdersR4` (+3 tables, +1 column), `FinanceWalletR5` (+2 tables), `FinanceRechargeMethodOptionalR6` (one column made nullable), and since 2026-12-11 `DispatchPrivateOfferC1` (+3 tables, schema `dispatch`), `OrderArrivalCancellationC2` (+2 columns) and `OrdersAdminExternalR7` (+6 columns), and since 2026-12-13 `CaptainNumberR8` (+1 column and a sequence), and since 2026-12-14 `GovernorateCatalogueR9` (+1 column and the governorate seed), and since 2026-12-15 `PickupSourceR10` (+1 column, D-A128) and `OrderWriteGuardR11` (triggers only, D-A129), applied to disposable local/test databases only. No hosted or production migration (the R3–R5 hosted rollouts are separate tasks) |
| Seed/reference data | Roles (R1), Merchant categories (R2, 4 selectable + 6 legacy) and, since R9 (2026-12-14, D-A125), the twelve Jordanian governorates. Areas and subdivisions: none; the official area list is still open, so Admins enter them |
| Legacy data migration (web prototype localStorage → DB) | Not applicable yet; the prototype's saved data is browser-only demo data |
