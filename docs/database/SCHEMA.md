# Schema overview (design; R1–R9 subsets implemented, 32 tables)

**D-A109 (2026-12-09) — Finance design.** The signed `finance.wallets.balance_fils` represents zero, positive and negative balances. Finance implements the approved threshold, and since Slice C private offers and acceptance apply it. The target recharge and ledger tables were implemented in migration `FinanceWalletR5` (2026-12-09, local/test; section below). [Wallet task record](../changes/2026-12-09-captain-wallet-policy.md).

**32 storage tables + 6 read models** — the R2 starting point, unchanged in count by the 2026-12-02 alignment (three columns were added, no table). The editable ERD R3 in [`erd/`](erd/README.md) shows the same 32 + 6 and 63 FKs. The number is not a target: add a table only for a proven need.

Schemas group responsibilities: `auth` (Identity, sessions, push channels), `accounts` (profiles, merchants, captains, pickup points), `reference` (governorates, areas, categories), `pricing` (coverage, prices), `tracking` (availability, latest location), `finance` (commission setting, wallets, recharges, ledger), `orders` (orders, assignments, events, scheduled commitments), `dispatch` (settings, attempts, batches, offers), `system` (idempotency, outbox, audit), `readmodels` (derived reads only — not tables, not materialized views by default).

## Implemented subset — migration `AuthIdentityR1` (2026-12-04, local/test)

The first EF Core migration creates **16 tables** in PostgreSQL. It has been applied only to disposable local databases; no production database exists. Editable diagram: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-04_R1-auth.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-04_R1-auth.drawio). Reviewed SQL: `backend/shahm/Platform/Persistence/Migrations/sql/AuthIdentityR1.idempotent.sql`. Migration history table: `system.__ef_migrations_history`.

| Group | Tables | Relation to the design above |
|---|---|---|
| Designed tables, as designed | `auth.users`, `auth.roles`, `auth.user_roles`, `auth.user_sessions`, `auth.refresh_tokens`, `accounts.user_profiles`, `finance.wallets`, `tracking.captain_availability`, `system.audit_events` | Same columns as the dictionary |
| Designed tables, one column deferred | `accounts.captains` (no `work_governorate_id`), `system.idempotency_records` (no `target_order_id`) | The referenced tables (`reference.governorates`, `orders.orders`) do not exist yet. Each column is added by the migration that creates its parent table |
| **New, proposed (D-P45)** | `auth.username_reservations` | Permanent record of every provisioned normalized username, so names are never reused. Pending owner decision |
| Framework (ASP.NET Identity, schema version 1) | `auth.user_claims`, `auth.user_logins`, `auth.user_tokens`, `auth.role_claims` | Required by Identity's store. No R1 feature writes them. Not counted in the 32 business tables |

Details: [`DATA_DICTIONARY.md` → Implemented R1](DATA_DICTIONARY.md#implemented-r1-authidentityr1--differences-from-the-design) and [`RELATIONSHIPS_AND_CONSTRAINTS.md` → Implemented R1](RELATIONSHIPS_AND_CONSTRAINTS.md#implemented-r1-authidentityr1).

## Implemented subset — migration `CatalogueMerchantsPricingR2` (2026-12-05, local/test)

The second migration, `20261205130632_CatalogueMerchantsPricingR2`, is additive: R1 and its reviewed SQL are unchanged. It adds **7 tables** (23 in total), the PostGIS extension, two SQL functions and one trigger. It has been applied only to disposable local databases (PostgreSQL 18.6 + PostGIS 3.6.4 in Docker); no hosted or production database has it. Editable diagram: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-05_R2-catalogue.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-05_R2-catalogue.drawio). Reviewed SQL: `backend/shahm/Platform/Persistence/Migrations/sql/CatalogueMerchantsPricingR2.idempotent.sql` (apply after the R1 file).

| Group | Tables | Relation to the design |
|---|---|---|
| Catalogue (`reference`) | `reference.governorates`, `reference.areas` | As designed (D-A94, D-A100), plus a stored generated `normalized_name` for sibling-scoped uniqueness and limits on text lengths |
| Catalogue (`reference`), changed shape | `reference.merchant_categories` | `code` is the primary key (no uuid), plus `sort_order` and `is_selectable`; no `name_en`. Seeded with the 4 selectable owner codes and 6 legacy codes |
| Merchants (`accounts`) | `accounts.merchants`, `accounts.merchant_pickup_locations` | As designed (D-A95). `category_code` is nullable so legacy or missing categories survive. One pickup point per merchant, `geography(Point,4326)` |
| Pricing (`pricing`) | `pricing.merchant_area_prices`, `pricing.merchant_area_coverage` | As designed. Coverage and price are independent rows; orderable = coverage ∧ active price ∧ active area chain |

Still deferred: `accounts.captains.work_governorate_id` (guarded: no approved rule for who sets it or what it restricts), `system.idempotency_records.target_order_id` (needs `orders.orders`). No orders, dispatch, tracking-location, commission or ledger table exists yet.

Details: [`DATA_DICTIONARY.md` → Implemented R2](DATA_DICTIONARY.md#implemented-r2-cataloguemerchantspricingr2--differences-from-the-design) and [`RELATIONSHIPS_AND_CONSTRAINTS.md` → Implemented R2](RELATIONSHIPS_AND_CONSTRAINTS.md#implemented-r2-cataloguemerchantspricingr2).

## Implemented subset — migration `CaptainRegistrationR3` (2026-12-06, local/test)

The third migration, `20261206092118_CaptainRegistrationR3`, is purely additive (R1, R2 and their reviewed SQL are unchanged). It adds **1 table** (24 in total, 153 columns, 37 FKs — all RESTRICT) for Captain self-registration and Admin review (D-A103). It has been applied only to disposable local databases (PostgreSQL + PostGIS in Docker); no hosted or production database has it. Editable diagram: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R3-captain-registration.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R3-captain-registration.drawio). Reviewed SQL: `backend/shahm/Platform/Persistence/Migrations/sql/CaptainRegistrationR3.idempotent.sql` (apply after the R2 file).

| Group | Table | Relation to the design |
|---|---|---|
| **New (D-A103)** | `accounts.captain_registration_requests` | Not in the R2/R3 design drawings (self-registration was out of scope then). One row per applicant: the review data (full name, phone), the status `pending` → `approved` \| `rejected` (terminal), the reviewer and decision time, and the submission's idempotency data (operation id, HMAC fingerprint, SHA-256 digest of the applicant's proof). The applicant's credentials live only in `auth.users` (Identity hash); a pending applicant is an inactive user with no role, no profile, no Captain row, wallet or availability |

Approval writes, in one transaction, the existing designed rows: `auth.user_roles` (Captain), `accounts.user_profiles`, `accounts.captains`, `finance.wallets` (0 fils), `tracking.captain_availability` (unavailable), the user's activation and two `system.audit_events`. Details: [`DATA_DICTIONARY.md` → Implemented R3](DATA_DICTIONARY.md#implemented-r3-captainregistrationr3--new-table) and [`RELATIONSHIPS_AND_CONSTRAINTS.md` → Implemented R3](RELATIONSHIPS_AND_CONSTRAINTS.md#implemented-r3-captainregistrationr3).

## Implemented subset — migration `OrdersR4` (2026-12-06, local/test)

The fourth migration, `20261206170449_OrdersR4`, adds **3 tables** in schema `orders` and one column (27 tables in total, 185 columns, 47 FKs — all RESTRICT) for Merchant Slice B (owner decisions D-A104–D-A106). R1–R3 and their reviewed SQL are unchanged. Applied only to disposable local databases. Editable diagram: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R4-orders.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R4-orders.drawio). Reviewed SQL: `backend/shahm/Platform/Persistence/Migrations/sql/OrdersR4.idempotent.sql` (apply after the R3 file).

| Group | Table / column | Relation to the design |
|---|---|---|
| **New (D-A104)** | `orders.delivery_quotes` | Not in the design. A server quote bound to one branch and one destination with an expiry; a quote serves one order and its fee becomes the order's fee snapshot |
| **Subset** | `orders.orders` | The designed order record without commission, schedule, arrival, delivery and cancellation columns (they come with dispatch and the open decisions D-P47/D-P49). Adds `order_number` (D-A106), `quote_id` (D-A104) and `goods_amount_fils` (D-A105) |
| **Subset** | `orders.order_assignments` | Order, Captain, `assigned_at`, `ended_at`; one active assignment per order. Authorizes the Captain order read; no API writes it yet |
| **New column (D-A106)** | `auth.users.user_number` | Stable display number, backfilled for existing users by creation order from 1001 |

Sequences `orders.order_number_seq` (10001) and `auth.user_number_seq` (1001). Details: [`DATA_DICTIONARY.md` → Implemented R4](DATA_DICTIONARY.md#implemented-r4-ordersr4--orders-subset-quotes-assignments-display-numbers) and [`RELATIONSHIPS_AND_CONSTRAINTS.md` → Implemented R4](RELATIONSHIPS_AND_CONSTRAINTS.md#implemented-r4-ordersr4).

## Implemented subset — migration `FinanceWalletR5` (2026-12-09, local/test)

The fifth migration, `20261209122231_FinanceWalletR5`, adds **2 tables** in schema `finance` (29 tables in total, 202 columns, 53 FKs — all RESTRICT) for D-A109 Admin recharges and debits. R1–R4 and their reviewed SQL are unchanged; no existing column changed. Applied only to disposable local databases. Editable diagram: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-09_R5-finance-wallet.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-09_R5-finance-wallet.drawio). Reviewed SQL: `backend/shahm/Platform/Persistence/Migrations/sql/FinanceWalletR5.idempotent.sql` (apply after the R4 file).

| Group | Table | Relation to the design |
|---|---|---|
| **Designed** | `finance.wallet_recharges` | As designed; `transfer_method` limited to `cliq`, `bank_transfer`, `e_wallet`; reference ≤ 100 and not unique |
| **Designed** | `finance.wallet_entries` | As designed (append-only ledger, three kinds, shape checks, one commission per order); `reason` ≤ 500. Before/after balances live in the receipt and audit, not in columns. Only recharges and Admin debits write it; commission posting comes with delivery completion |

**R6 (`FinanceRechargeMethodOptionalR6`, 2026-12-09, local/test, D-A110):** `finance.wallet_recharges.transfer_method` becomes nullable and `ck_wallet_recharges_transfer_method` accepts NULL or a known value. No table, column count or FK changes (29 tables, 202 columns, 53 FKs). Reviewed SQL: `backend/shahm/Platform/Persistence/Migrations/sql/FinanceRechargeMethodOptionalR6.idempotent.sql` (apply after the R5 file).

Details: [`DATA_DICTIONARY.md` → Implemented R5](DATA_DICTIONARY.md#implemented-r5-financewalletr5--wallet-recharges-and-ledger) and [`RELATIONSHIPS_AND_CONSTRAINTS.md` → Implemented R5](RELATIONSHIPS_AND_CONSTRAINTS.md#implemented-r5-financewalletr5).

## Implemented subset — migrations `DispatchPrivateOfferC1`, `OrderArrivalCancellationC2`, `OrdersAdminExternalR7` (2026-12-11, local/test)

These three migrations were applied only to disposable local databases. A database migrated from empty to R7 has **32 tables, 236 columns and 64 FKs**, all RESTRICT, plus 25 UNIQUE constraints and indexes and 67 CHECK constraints. Reviewed SQL: `backend/shahm/Platform/Persistence/Migrations/sql/DispatchPrivateOfferC1.idempotent.sql`, `OrderArrivalCancellationC2.idempotent.sql` and `OrdersAdminExternalR7.idempotent.sql`. [Task record](../changes/2026-12-11-slice-c-r7-implementation.md).

| Migration | Change |
|---|---|
| `20261211224107_DispatchPrivateOfferC1` (D-A117) | **New schema `dispatch`.** **New tables** `dispatch.order_offers` (10 columns, 3 FKs, 5 checks, partial unique `uq_order_offers_open_order`), `orders.order_events` (7 columns, 4 FKs, type check; append-only by application code, no database trigger) and `tracking.captain_latest_locations` (6 columns, 2 FKs, accuracy check). **`orders.order_assignments`** + `offer_id` (unique), `start_reason` (check), `actor_user_id`, plus the partial unique index `uq_order_assignments_active_captain` |
| `20261211230538_OrderArrivalCancellationC2` | `orders.orders` + `pickup_arrived_at`, `cancelled_at` and four checks: cancellation time if and only if cancelled, never both arrival and cancellation, and both times at or after creation. Backfill of `cancelled_at` for rows already cancelled. Down refuses while C2 history exists |
| `20261211232742_OrdersAdminExternalR7` (D-A114/D-A116) | `orders.orders` + the six planned columns, `ck_orders_origin`, `ck_orders_admin_external_shape` (external: instant, point and review time, goods NULL, address and/or building ≤ 500 code points together), the two not-blank checks and `ix_orders_origin_created_at`. Existing rows get `merchant_portal`. Down refuses while an external order exists |

ERD generated from the R7 catalog: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-11_R7-dispatch-external.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-11_R7-dispatch-external.drawio).

## Implemented subset — migration `OrderWriteGuardHardeningR12` (2026-12-15, local/test)

`20261215163429_OrderWriteGuardHardeningR12` adds **no table or column** (32 tables, 239 columns; the R10 ERD stays current).
It replaces `system.shahm_refuse_order_work_unless_synthetic()` and re-creates `trg_order_events_real_order_guard` for
INSERT, UPDATE and DELETE. On an unmarked database an UPDATE may change only the de-escalation columns; every other column is
immutable (see [constraints](RELATIONSHIPS_AND_CONSTRAINTS.md#implemented-r12-orderwriteguardhardeningr12-2026-12-15-localtest)).
Reviewed SQL: `backend/shahm/Platform/Persistence/Migrations/sql/OrderWriteGuardHardeningR12.idempotent.sql`. [Task record](../changes/2026-12-15-r11-database-write-guard-hardening.md).

## Implemented subset — migration `OrderWriteGuardR11` (2026-12-15, local/test)

`20261215144258_OrderWriteGuardR11` (D-A129) adds no table or column: two functions in schema `system`
(`shahm_database_is_synthetic()`, `shahm_refuse_order_work_unless_synthetic()`) and BEFORE row triggers on `orders.orders`,
`dispatch.order_offers`, `orders.order_assignments` (insert, update) and `orders.order_events` (insert). On a database not
marked synthetic in its own cluster they refuse creating or advancing order work with SQLSTATE `SH065`; cancellation and
expiry stay allowed. The table catalogue is unchanged (32 tables, 239 columns), so the R10 ERD stays current. Reviewed SQL:
`backend/shahm/Platform/Persistence/Migrations/sql/OrderWriteGuardR11.idempotent.sql`. [Task record](../changes/2026-12-15-local-safety-order-write-guard-and-pickup-source-fix.md).

## Implemented subset — migration `PickupSourceR10` (2026-12-15, local/test)

`20261215123811_PickupSourceR10` (D-A128, owner decision A) adds `accounts.merchant_pickup_locations.source` (`text`, not null, no default) and the CHECK `ck_merchant_pickups_source`. Existing pickup points become `legacy_unknown`. No new table or FK. A database migrated from empty to R10 has **32 tables, 239 columns and 64 FKs**, with 27 UNIQUE constraints and indexes and 70 CHECK constraints. Reviewed SQL: `backend/shahm/Platform/Persistence/Migrations/sql/PickupSourceR10.idempotent.sql`. Current ERD: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-15_R10-pickup-source.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-15_R10-pickup-source.drawio). [Task record](../changes/2026-12-15-deployment-threat-model-and-pickup-provenance.md).

## Implemented subset — migration `GovernorateCatalogueR9` (2026-12-14, local/test)

`20261214145315_GovernorateCatalogueR9` (D-A125) adds `reference.governorates.sort_order` (integer, optional, positive, unique) and seeds the twelve Jordanian governorates in the product's order with fixed IDs. An existing governorate with the same name keeps its ID and only gets the position. No new table or FK. A database migrated from empty to R9 has **32 tables, 238 columns and 64 FKs**, with 27 UNIQUE constraints and indexes and 69 CHECK constraints. Reviewed SQL: `backend/shahm/Platform/Persistence/Migrations/sql/GovernorateCatalogueR9.idempotent.sql`. Current ERD: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-14_R9-governorates.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-14_R9-governorates.drawio). [Task record](../changes/2026-12-14-delivery-areas-governorates-live-integration.md).

## Implemented subset — migration `CaptainNumberR8` (2026-12-13, local/test)

`20261213111421_CaptainNumberR8` (D-A120) adds the sequence `accounts.captain_number_seq` and the column `accounts.captains.captain_number`. A database migrated from empty to R8 has **32 tables, 237 columns and 64 FKs**, with 26 UNIQUE constraints and indexes and 68 CHECK constraints. Reviewed SQL: `backend/shahm/Platform/Persistence/Migrations/sql/CaptainNumberR8.idempotent.sql`. Current ERD: [`erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-13_R8-captain-number.drawio`](erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-13_R8-captain-number.drawio). [Task record](../changes/2026-12-13-admin-merchant-captain-number-password-ui.md#5-captain-registration-number-d-a120).

## Planned R7 (`OrdersAdminExternalR7`) — Admin external captain request (D-A114)

**Implemented locally on 2026-12-11** (see above). The planned text below is kept as history. **Planned** (D-A114, refined by D-A116 on 2026-12-11). [Feature spec](../project/features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md) · [Task record](../changes/2026-12-09-external-captain-request-design.md).

| Group | Table | Planned change |
|---|---|---|
| **Changed (planned)** | `orders.orders` | + `origin` (`merchant_portal` default / `admin_external`), + `destination_point`, `destination_address_text`, `destination_building_details`, `destination_place_id`, `zone_review_confirmed_at` (all NULL for Merchant orders), + checks `ck_orders_origin` and `ck_orders_admin_external_shape`, + index `ix_orders_origin_created_at` |
| **Reused unchanged** | `orders.delivery_quotes` | The issuer is stored in `created_by_user_id`. Both create paths enforce that issuer along with channel, branch and area. |
| **Reused unchanged** | `system.idempotency_records`, `system.audit_events` | Command scope `admin.order.external.create`; audit `order.created` with origin, no customer data |

No new table and no new FK: the Admin is the existing `created_by_user_id` → `auth.users`. The planned "after R7" counts (29 tables, 208 columns, 53 FKs) left out Slice C. The implemented catalogue after C1, C2 and R7 has 32 tables, 236 columns and 64 FKs. Details: [`DATA_DICTIONARY.md` → Planned R7](DATA_DICTIONARY.md#planned-r7-ordersadminexternalr7--admin-external-captain-request-d-a114). D-A116 fixes field limits. D-P59 remains open for the delivery-fee payer and recipient.

## Approved local Slice C design (D-A117)

**Implemented locally on 2026-12-11** as `DispatchPrivateOfferC1` and `OrderArrivalCancellationC2` (see above).

C1 plans `dispatch.order_offers`, `orders.order_events` and `tracking.captain_latest_locations`, plus an offer link, assignment metadata and the one-active-per-Captain partial unique index on `orders.order_assignments`. C2 adds the first-arrival and cancellation timestamps to `orders.orders` and reuses the history. The [Slice C plan](../changes/2026-12-07-slice-c-plan.md) describes the locks and constraints. This paragraph is the original plan.

## Storage tables (design)

| # | Table | Purpose | Columns |
|---|---|---|---|
| 1 | `auth.users` | حسابات الدخول المشتركة بين الأدوار | 13 |
| 2 | `auth.roles` | أدوار التطبيق | 4 |
| 3 | `auth.user_roles` | ربط الحسابات بالأدوار | 2 |
| 4 | `auth.user_sessions` | جلسات الدخول | 7 |
| 5 | `auth.refresh_tokens` | توكنات التجديد | 8 |
| 6 | `accounts.user_profiles` | الاسم الشخصي للحساب | 3 |
| 7 | `reference.governorates` | المحافظات: الاثنتا عشرة مزروعة في R9 (D-A125)، ويمكن للأدمن إضافة غيرها | 5 |
| 8 | `reference.areas` | المناطق وتقسيماتها التفصيلية داخل المحافظة | 8 |
| 9 | `reference.merchant_categories` | تصنيفات المتاجر | 4 |
| 10 | `pricing.merchant_area_prices` | أجرة توصيل مستقلة لكل تاجر ومنطقة | 6 |
| 11 | `pricing.merchant_area_coverage` | مناطق التسليم التي يغطيها التاجر | 4 |
| 12 | `accounts.merchants` | البيانات الأساسية للمتجر | 9 |
| 13 | `accounts.merchant_pickup_locations` | موقع استلام الطلبات من المتجر | 8 |
| 14 | `accounts.captains` | بيانات الكابتن | 9 |
| 15 | `tracking.captain_availability` | إتاحة الكابتن للعمل | 4 |
| 16 | `tracking.captain_latest_locations` | آخر موقع صالح معروف للكابتن | 7 |
| 17 | `auth.push_registrations` | تسجيل قناة تنبيهات تطبيق الكابتن | 7 |
| 18 | `finance.commission_settings` | إعداد العمولة العام | 4 |
| 19 | `orders.orders` | السجل الأصلي للطلب | 24 |
| 20 | `orders.order_assignments` | تاريخ مسؤولية الكابتن عن الطلب | 8 |
| 21 | `orders.order_events` | سجل مراحل وأحداث الطلب | 10 |
| 22 | `orders.scheduled_commitments` | الالتزامات المستقبلية المؤكدة | 9 |
| 23 | `dispatch.settings` | التحكم العام بالتوزيع | 9 |
| 24 | `dispatch.attempts` | محاولة توزيع تلقائي لطلب | 8 |
| 25 | `dispatch.batches` | الدفعات والنطاقات الفعلية | 7 |
| 26 | `dispatch.order_offers` | العرض الموجه لكابتن مؤهل | 10 |
| 27 | `finance.wallets` | محفظة الكابتن | 5 |
| 28 | `finance.wallet_recharges` | شحن خارجي تحقّق منه الأدمن | 7 |
| 29 | `finance.wallet_entries` | سجل الحركات المالية غير القابل لإعادة الكتابة | 10 |
| 30 | `system.idempotency_records` | منع تكرار الأوامر عند إعادة المحاولة | 11 |
| 31 | `system.outbox_messages` | إرسال أحداث الأعمال بعد حفظ العملية | 10 |
| 32 | `system.audit_events` | تدقيق إجراءات الإدارة والأمان | 11 |

## Read models (derived)

| Read model | Source |
|---|---|
| `readmodels.captain_rating_summary` | `accounts.captains.admin_rating`, `rated_at` |
| `readmodels.captain_delivery_statistics` | delivered `orders.orders` × completing `order_assignments` |
| `readmodels.captain_completed_deliveries` | same, with order snapshots |
| `readmodels.merchant_account_status` | `accounts.merchants` × `auth.users` |
| `readmodels.merchant_order_history` | `orders.orders` × current assignment × `user_profiles` (first name) |
| `readmodels.merchant_current_order_tracking` | order × current assignment × `tracking.captain_latest_locations`, filtered by D-A96 |

Details: [`READ_MODELS.md`](READ_MODELS.md).

## What is deliberately absent

No PIN/OTP columns; no hold/reserved/available-after-hold wallet fields; no Payments/Collections/MerchantWallet; no notifications feed table; no per-trip ratings table; no `merchant_users` or parent merchant; no `cities` layer and no service-boundary polygons in V1; no GPS track archive; no table per imported file or per admin button (audits go to `system.audit_events.changes`).

## Order status set

`pending_dispatch`, `awaiting_captain`, `offered_privately`, `accepted`, `heading_to_pickup`, `picked_up`, `on_the_way`, `delivered`, `cancelled`, `dispatch_expired`. Arrival at the shop is the field `orders.pickup_arrived_at` plus an `order_events` row (`pickup_arrived`), not a status. A confirmed scheduled commitment does not change the status until the Captain starts it (`heading_to_pickup`).
