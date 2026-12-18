# Relationships and constraints (proposed)

Status: design only. Generated FK list from the R2 baseline (63 FKs) plus the constraints the 2026-12-02 decisions require. Wherever a constraint protects money or concurrency, a UI `disabled` button is never the only guard.

## Delete / update policy

- **Default for every FK: `ON DELETE RESTRICT` (or `NO ACTION`), `ON UPDATE NO ACTION`.** Keys are immutable UUIDs, so cascading updates are never needed.
- **No `ON DELETE CASCADE` into money or history:** `finance.*`, `orders.*`, `dispatch.order_offers`, `system.audit_events` and `system.idempotency_records` are never deleted by deleting a parent. Accounts are deactivated (`is_active = false`), not deleted, until the retention policy (D-P50) is decided.
- Audit-actor FKs (`*_by_user_id`, `actor_user_id`) are `RESTRICT`: an actor row cannot disappear while history points to it.
- The only candidate for cascade is purely technical child data with no business meaning, e.g. `auth.refresh_tokens` → `auth.user_sessions` when a revoked session is purged by a retention job — and only once the retention policy exists.

## Uniqueness and checks required by the decisions

| Rule (decision) | Constraint |
|---|---|
| One live assignment per order (D-A91) | `UNIQUE (order_id) WHERE ended_at IS NULL` on `orders.order_assignments` |
| One active trip per Captain; commitments excluded (D-A91, D-A92) | `UNIQUE (captain_user_id) WHERE ended_at IS NULL` on `orders.order_assignments` (commitments live in `scheduled_commitments`, so they never count) |
| One active commitment per scheduled order; activated once (D-A92) | `UNIQUE (order_id) WHERE ended_at IS NULL AND activated_assignment_id IS NULL`; `UNIQUE (activated_assignment_id) WHERE activated_assignment_id IS NOT NULL` |
| One commission debit per order (D-A84) | `UNIQUE (order_id) WHERE entry_type = 'commission_debit'` on `finance.wallet_entries`, plus `UNIQUE (financial_effect_id)` |
| One credit per recharge (D-A84) | `UNIQUE (recharge_id) WHERE entry_type = 'recharge_credit'` |
| Ledger sign rules | `CHECK` per `entry_type`: recharge > 0, commission ≤ 0, manual ≠ 0 |
| Admin manual debit and eligibility (D-A109) | The debit is `manual_adjustment` with a negative delta, actor and reason. `balance_fils` can cross −1,000 fils. Eligibility uses `balance_fils > -1000`; keep it out of balance CHECK constraints |
| Recharge amount positive (D-A109) | `CHECK (amount_fils > 0)` plus checked signed arithmetic inside the wallet transaction. Recharge amount and resulting balance may exceed 5,000 fils |
| Arrival set once (D-A90) | Application rule under the order row lock (`UPDATE … SET pickup_arrived_at = now() WHERE id = $1 AND pickup_arrived_at IS NULL`); never cleared by reassignment |
| Commission snapshot pair | `CHECK ((commission_rate_bps_snapshot IS NULL) = (commission_amount_fils_snapshot IS NULL))`, amount ≤ `delivery_fee_fils` |
| Delivery fee steps | `CHECK (delivery_fee_fils > 0 AND delivery_fee_fils % 500 = 0)` on prices; orders keep their snapshot |
| Valid pickup point (D-A94) | `CHECK (NOT (ST_X(pickup_point::geometry) = 0 AND ST_Y(pickup_point::geometry) = 0))`; no containment check against any polygon |
| Area hierarchy in one governorate | `UNIQUE (id, governorate_id)` + FK `(parent_area_id, governorate_id)` → `(id, governorate_id)`; `CHECK (parent_area_id <> id)`; depth limited to area → subdivision by the application |
| Area name uniqueness (D-A95) | `UNIQUE (governorate_id, COALESCE(parent_area_id, '00000000-0000-0000-0000-000000000000'), normalized_name)` using a normalized generated column; aliases checked by the application against siblings |
| Username unique across roles, case-insensitive (D-A97) | `UNIQUE (normalized_username)`; **permanent reservation after rename/delete is not achieved by this alone** (D-P45) |
| One account per branch (D-A94) | `UNIQUE (user_id)` on `accounts.merchants`; `UNIQUE (merchant_id)` on `merchant_pickup_locations` |
| Admin rating range (D-A86) | `CHECK (admin_rating IS NULL OR admin_rating BETWEEN 0 AND 5)`; `admin_rating`, `rated_by_user_id`, `rated_at` all NULL or all set |
| Idempotency | `UNIQUE (actor_user_id, command_type, operation_key)` on `system.idempotency_records` |

## Indexes worth creating with the tables

`orders.orders (merchant_id, created_at DESC, id)` for keyset history; `orders.order_assignments (captain_user_id, ended_at)`; `orders.orders (delivered_at)` for Amman-day statistics; `finance.wallet_entries (wallet_id, created_at DESC)` for the 7-day debit window; GiST on `tracking.captain_latest_locations.position` and `merchant_pickup_locations.pickup_point`; `dispatch.order_offers (captain_user_id, status, expires_at)`; `system.outbox_messages (processed_at, next_attempt_at)`.

## Foreign keys (R2, 63)

| Child.column | → Parent | Optional | Unique | Audit actor |
|---|---|---|---|---|
| `auth.users.created_by_user_id` | `auth.users.id` | yes | no | yes |
| `auth.user_roles.user_id` | `auth.users.id` | no | no | no |
| `auth.user_roles.role_id` | `auth.roles.id` | no | no | no |
| `auth.user_sessions.user_id` | `auth.users.id` | no | no | no |
| `auth.refresh_tokens.session_id` | `auth.user_sessions.id` | no | no | no |
| `auth.refresh_tokens.replaced_by_token_id` | `auth.refresh_tokens.id` | yes | no | no |
| `accounts.user_profiles.user_id` | `auth.users.id` | no | yes | no |
| `reference.areas.governorate_id` | `reference.governorates.id` | no | no | no |
| `reference.areas.parent_area_id` | `reference.areas.id` | yes | no | no |
| `pricing.merchant_area_prices.merchant_id` | `accounts.merchants.id` | no | no | no |
| `pricing.merchant_area_prices.area_id` | `reference.areas.id` | no | no | no |
| `pricing.merchant_area_prices.updated_by_user_id` | `auth.users.id` | no | no | yes |
| `pricing.merchant_area_coverage.merchant_id` | `accounts.merchants.id` | no | no | no |
| `pricing.merchant_area_coverage.area_id` | `reference.areas.id` | no | no | no |
| `pricing.merchant_area_coverage.enabled_by_user_id` | `auth.users.id` | no | no | yes |
| `accounts.merchants.user_id` | `auth.users.id` | no | yes | no |
| `accounts.merchants.category_code` (R2 as implemented; the design used `category_id → id`) | `reference.merchant_categories.code` | no | no | yes |
| `accounts.merchants.created_by_user_id` | `auth.users.id` | no | no | yes |
| `accounts.merchant_pickup_locations.merchant_id` | `accounts.merchants.id` | no | yes | no |
| `accounts.merchant_pickup_locations.area_id` | `reference.areas.id` | no | no | no |
| `accounts.merchant_pickup_locations.updated_by_user_id` | `auth.users.id` | no | no | yes |
| `accounts.captains.user_id` | `accounts.user_profiles.user_id` | no | yes | no |
| `accounts.captains.work_governorate_id` | `reference.governorates.id` | yes | no | no |
| `accounts.captains.rated_by_user_id` | `auth.users.id` | yes | no | yes |
| `tracking.captain_availability.captain_user_id` | `accounts.captains.user_id` | no | yes | no |
| `tracking.captain_availability.changed_by_user_id` | `auth.users.id` | yes | no | no |
| `tracking.captain_latest_locations.captain_user_id` | `accounts.captains.user_id` | no | yes | no |
| `tracking.captain_latest_locations.session_id` | `auth.user_sessions.id` | no | no | no |
| `auth.push_registrations.session_id` | `auth.user_sessions.id` | no | no | no |
| `finance.commission_settings.updated_by_user_id` | `auth.users.id` | no | no | yes |
| `orders.orders.merchant_id` | `accounts.merchants.id` | no | no | no |
| `orders.orders.created_by_user_id` | `auth.users.id` | no | no | yes |
| `orders.orders.pickup_location_id` | `accounts.merchant_pickup_locations.id` | no | no | no |
| `orders.orders.destination_area_id` | `reference.areas.id` | no | no | no |
| `orders.order_assignments.order_id` | `orders.orders.id` | no | no | no |
| `orders.order_assignments.captain_user_id` | `accounts.captains.user_id` | no | no | no |
| `orders.order_assignments.actor_user_id` | `auth.users.id` | yes | no | yes |
| `orders.order_events.order_id` | `orders.orders.id` | no | no | no |
| `orders.order_events.assignment_id` | `orders.order_assignments.id` | yes | no | no |
| `orders.order_events.actor_user_id` | `auth.users.id` | yes | no | yes |
| `orders.order_events.operation_id` | `system.idempotency_records.id` | yes | no | no |
| `orders.scheduled_commitments.order_id` | `orders.orders.id` | no | no | no |
| `orders.scheduled_commitments.captain_user_id` | `accounts.captains.user_id` | no | no | no |
| `orders.scheduled_commitments.confirmed_by_user_id` | `auth.users.id` | no | no | yes |
| `orders.scheduled_commitments.activated_assignment_id` | `orders.order_assignments.id` | yes | no | no |
| `dispatch.settings.updated_by_user_id` | `auth.users.id` | no | no | yes |
| `dispatch.attempts.order_id` | `orders.orders.id` | no | no | no |
| `dispatch.batches.attempt_id` | `dispatch.attempts.id` | no | no | no |
| `dispatch.order_offers.order_id` | `orders.orders.id` | no | no | no |
| `dispatch.order_offers.captain_user_id` | `accounts.captains.user_id` | no | no | no |
| `dispatch.order_offers.batch_id` | `dispatch.batches.id` | yes | no | no |
| `finance.wallets.captain_user_id` | `accounts.captains.user_id` | no | yes | no |
| `finance.wallet_recharges.wallet_id` | `finance.wallets.id` | no | no | no |
| `finance.wallet_recharges.confirmed_by_user_id` | `auth.users.id` | no | no | yes |
| `finance.wallet_entries.wallet_id` | `finance.wallets.id` | no | no | no |
| `finance.wallet_entries.order_id` | `orders.orders.id` | yes | no | no |
| `finance.wallet_entries.recharge_id` | `finance.wallet_recharges.id` | yes | no | no |
| `finance.wallet_entries.actor_user_id` | `auth.users.id` | yes | no | yes |
| `system.idempotency_records.actor_user_id` | `auth.users.id` | no | no | yes |
| `system.idempotency_records.target_order_id` | `orders.orders.id` | yes | no | no |
| `system.audit_events.actor_user_id` | `auth.users.id` | yes | no | yes |
| `system.audit_events.subject_user_id` | `auth.users.id` | yes | no | yes |
| `system.audit_events.session_id` | `auth.user_sessions.id` | yes | no | no |
## Implemented R1 (`AuthIdentityR1`)

Read from the migrated database's catalog on 2026-12-04. **All 21 FKs are `ON DELETE RESTRICT`** and carry explicit names; none cascades. The framework FKs from ASP.NET Identity, which default to CASCADE, were re-declared RESTRICT. 16 of the FKs are the designed FKs among the implemented tables (including `fk_user_roles_user` and `fk_user_roles_role`). The other 5 are `fk_username_reservations_user` (new, D-P45) and the four FKs of the unused Identity framework tables: `fk_user_claims_user`, `fk_user_logins_user`, `fk_user_tokens_user` and `fk_role_claims_role`. Designed FKs that point to tables not yet created (`captains.work_governorate_id`, `idempotency_records.target_order_id`) are deferred with their columns.

| Rule | Implemented constraint |
|---|---|
| Username unique across roles, case-insensitive (D-A97) | `uq_users_normalized_username`; `ck_users_normalized_username` (`normalized_username = lower(username)`); `ck_users_username_length` (4–30) |
| Username never reused (**proposal D-P45**) | `pk_username_reservations` on `normalized_username`; `ck_username_reservations_normalized`; written with the account, never deleted by the API; no hard delete of users |
| Exactly one role per account | `uq_user_roles_single_role` (`UNIQUE (user_id)`) on `auth.user_roles` |
| Role names unique | `uq_roles_normalized_name` |
| Lockout counter sane | `ck_users_access_failed_count` (≥ 0) |
| One live Captain device session (D-A97) | `uq_captain_unrevoked_mobile_session`: `UNIQUE (user_id) WHERE client_type = 'captain_mobile' AND revoked_at IS NULL` |
| Session shape | `ck_user_sessions_client_type`, `ck_user_sessions_expiry` (`expires_at > created_at`), `ck_user_sessions_revocation_pair` (`revoked_at` and `revocation_reason` both set or both NULL); index `ix_user_sessions_user_revoked` |
| Refresh tokens | `uq_refresh_tokens_token_hash`; `ck_refresh_tokens_expiry`; `ck_refresh_tokens_replacement` (a replaced token must be used); index `ix_refresh_tokens_session` |
| Captain data | `ck_captains_phone` (`^[0-9]{10}$`); `ck_captains_rating_range` (0–5); `ck_captains_rating_metadata` (value, `rated_at` and `rated_by_user_id` all set or all NULL) |
| One wallet per Captain | `uq_wallets_captain` |
| Idempotency | `uq_idempotency_actor_command_key` (`actor_user_id, command_type, operation_key`); `ck_idempotency_state` (`processing`/`completed`); `ck_idempotency_completion` (completed ⇔ `completed_at` and `response_code` set) |
| Audit lookups | `ix_audit_events_subject`, `ix_audit_events_occurred_at`, plus FK indexes |

Concurrency guards that are application rules (under row locks, not constraints): sign-in, refresh, reset and suspension lock `auth.users` → `auth.user_sessions` → `auth.refresh_tokens` with `SELECT … FOR UPDATE`, always in that order. The first Admin bootstrap is serialized with `pg_advisory_xact_lock`; its read-only pre-check reads Admins and the username in one Repeatable Read snapshot, and the decision is repeated under the lock (2026-12-18). Constraint violations that can still happen in a race map to stable codes (`username_unavailable`, `concurrent_update`).

## Implemented R2 (`CatalogueMerchantsPricingR2`)

Read from the migrated database's catalog on 2026-12-05. The migration adds **14 FKs** (35 in total), all `ON DELETE RESTRICT` with explicit names; none cascades. No API deletes a governorate, area, category, merchant, pickup point or price. The only hard delete is a coverage row removed by an Admin coverage command (audited); the Staging runtime grant allows `DELETE` on `pricing.merchant_area_coverage` and nowhere else in R2.

| Rule | Implemented constraint |
|---|---|
| Area belongs to one governorate | `fk_areas_governorate` |
| Subdivision's parent is in the same governorate (D-A94) | `uq_areas_id_governorate` (`UNIQUE (id, governorate_id)`) + composite `fk_areas_parent_within_governorate` (`(parent_area_id, governorate_id)` → `areas(id, governorate_id)`) |
| No self-parent; one child level only | `ck_areas_not_own_parent`; trigger `trg_areas_single_level` (`BEFORE INSERT OR UPDATE OF parent_area_id`) raising `check_violation` with constraint name `ck_areas_single_level` |
| Name unique among siblings, after normalization (D-A100) | `uq_areas_scoped_normalized_name`: `UNIQUE (governorate_id, parent_area_id, normalized_name) NULLS NOT DISTINCT` (top-level areas compare with each other). Alias collisions are checked by the application under the governorate advisory lock |
| Names not blank | `ck_governorates_name_not_blank`, `ck_areas_name_not_blank`, `ck_merchants_store_name_not_blank` |
| Category codes | `pk_merchant_categories` (code), `ck_merchant_categories_code`, `uq_merchant_categories_sort_order`; `fk_merchants_category` (nullable) |
| One merchant per Merchant user | `uq_merchants_user`; `fk_merchants_user`, `fk_merchants_created_by` |
| Store phone | `ck_merchants_store_phone` (`^[0-9]{10}$`) |
| One pickup point per merchant (D-A95) | `uq_merchant_pickups_merchant`; `fk_merchant_pickups_merchant`, `fk_merchant_pickups_area`, `fk_merchant_pickups_updated_by` |
| Pickup point usable by an order of the same merchant only (E4, for the Orders migration) | Alternate key `uq_merchant_pickups_id_merchant` (`UNIQUE (id, merchant_id)`), ready for a composite FK from `orders.orders` |
| Valid coordinates | `ck_merchant_pickups_coordinates` (longitude −180…180, latitude −90…90), `ck_merchant_pickups_not_null_island` (not (0,0)) |
| Price per merchant × area | `pk_merchant_area_prices` (`merchant_id, area_id`); `ck_merchant_area_prices_fee_positive` (> 0), `ck_merchant_area_prices_fee_step` (multiple of 500); `fk_merchant_area_prices_merchant/area/updated_by` |
| Coverage per merchant × area, independent of price | `pk_merchant_area_coverage`; `fk_merchant_area_coverage_merchant/area/enabled_by`. No FK between price and coverage (by design) |
| Lookups | `ix_areas_parent_area_id`, `ix_merchant_pickups_area_id`, `ix_merchant_area_prices_area_id`, `ix_merchant_area_coverage_area_id`, plus FK indexes |

Concurrency guards that are application rules: every area write (single area or bundle) takes `pg_advisory_xact_lock` keyed on the governorate, then re-plans under the lock; merchant, pickup, price, coverage and copy commands lock the merchant row with `SELECT … FOR UPDATE` (copy locks source and target in id order). Races that still reach a constraint map to stable codes: `uq_areas_scoped_normalized_name` → `409 area_name_conflict`; `uq_merchants_user`, `uq_merchant_pickups_merchant`, `pk_merchant_area_prices`, `pk_merchant_area_coverage` and `ck_areas_single_level` → `409 concurrent_update`.

## Implemented R3 (`CaptainRegistrationR3`)

Read from the migrated database's catalog on 2026-12-06. The migration adds **2 FKs** (37 in total), both `ON DELETE RESTRICT` with explicit names; none cascades, and no API deletes a registration request.

| Rule | Implemented constraint |
|---|---|
| One request per applicant identity | `uq_captain_registration_user`; `fk_captain_registration_user` → `auth.users` |
| Reviewer is a user (Admin enforced by the endpoint's policy) | `fk_captain_registration_reviewer` → `auth.users`; `ix_captain_registration_requests_reviewed_by_user_id` |
| Submission idempotency | `uq_captain_registration_operation` (`submission_operation_id`) |
| Status set | `ck_captain_registration_status` (`pending`, `approved`, `rejected`) |
| Pending ⇔ no decision; decided ⇔ reviewer + time, not before submission | `ck_captain_registration_decision` |
| Phone and name | `ck_captain_registration_phone` (`^[0-9]{10}$`), `ck_captain_registration_full_name` (not blank) |
| Stored digests only | `ck_captain_registration_digests` (both 64 lowercase hex) |
| Pending queue | Partial index `ix_captain_registration_pending_queue` on (`submitted_at`, `id`) `WHERE status = 'pending'` — the Admin list order |

Concurrency guards that are application rules: a submission takes `pg_advisory_xact_lock` on `captain-registration-operation:{id}` and then on `account-username:{normalized}` (always in that order), re-checks the operation and the reservation, and inserts user + reservation + request + audit in one transaction. A decision locks the request row (`SELECT … FOR UPDATE`) and then the user row (same order as sign-in/reset), so the first decision wins and a sign-in cannot race an activation. Races that still reach a constraint map to stable codes: `uq_captain_registration_operation` and `uq_captain_registration_user` → `409 concurrent_update`.

## Implemented R4 (`OrdersR4`)

Read from the migrated database's catalog on 2026-12-06. The migration adds **10 FKs** (47 in total), all `ON DELETE RESTRICT` with explicit names; nothing cascades and no API deletes an order, quote or assignment.

| Rule | Implemented constraint |
|---|---|
| A quote belongs to one branch and one destination | `fk_delivery_quotes_merchant`, `fk_delivery_quotes_destination_area`, `fk_delivery_quotes_created_by` |
| Quote fee is a valid price; expiry after creation | `ck_delivery_quotes_fee_positive`, `ck_delivery_quotes_fee_step`, `ck_delivery_quotes_expiry` |
| One order per quote (single use) | `uq_orders_quote_id`; `fk_orders_quote` |
| Order references | `fk_orders_merchant`, `fk_orders_created_by`, `fk_orders_pickup_location`, `fk_orders_destination_area` |
| Stable, unique order number | `uq_orders_order_number`, `ck_orders_order_number_positive`, default `nextval('orders.order_number_seq')` |
| Stable, unique user number | `uq_users_user_number`, NOT NULL, default `nextval('auth.user_number_seq')` |
| Fee snapshot is a valid price | `ck_orders_fee_positive`, `ck_orders_fee_step` |
| Goods amount exact and bounded; NULL ≠ 0 | `ck_orders_goods_amount_range` (NULL or 0–99,999,999) |
| Kind and status sets | `ck_orders_kind` (`instant`, `scheduled`), `ck_orders_status` (10 designed statuses) |
| Customer fields | `ck_orders_customer_phone` (`^07[0-9]{8}$`), `ck_orders_customer_name_not_blank`, `ck_orders_delivery_notes_not_blank`, `ck_orders_merchant_name_not_blank` |
| One active assignment per order | Partial unique index `uq_order_assignments_active_order` (`order_id`) `WHERE ended_at IS NULL` |
| Assignment references and period | `fk_order_assignments_order`, `fk_order_assignments_captain` (→ `accounts.captains.user_id`), `ck_order_assignments_ended_after_assigned` |
| Merchant order list | Index `ix_orders_merchant_created` (`merchant_id`, `created_at`) |

Application rules (transactional, not constraints): order creation runs inside the idempotency runner's transaction, locks the quote row `FOR UPDATE`, checks branch, destination, single use and expiry, then re-evaluates current eligibility. The row lock serializes concurrent submissions on one quote, so the second sees the first order and gets `409 quote_already_used`; `uq_orders_quote_id` is the database backstop. Reads by `SH-n`, `n` or UUID always add the owner filter (Merchant: own branch; Captain: own active assignment).

## Implemented C1/C2/R7 (2026-12-11, local/test)

Read from the R7 catalogue: **64 FKs**, all `ON DELETE RESTRICT` with explicit names. C1 adds 11 FKs; C2 and R7 add none.

| FK | From → to |
|---|---|
| `fk_order_offers_order` / `_captain` / `_created_by` | `dispatch.order_offers` → `orders.orders` / `accounts.captains` / `auth.users` |
| `fk_order_events_order` / `_actor` / `_offer` / `_assignment` | `orders.order_events` → `orders.orders` / `auth.users` / `dispatch.order_offers` / `orders.order_assignments` |
| `fk_captain_latest_locations_captain` / `_session` | `tracking.captain_latest_locations` → `accounts.captains` / `auth.user_sessions` |
| `fk_order_assignments_offer` / `_actor` | `orders.order_assignments` → `dispatch.order_offers` / `auth.users` |

Uniqueness: `uq_order_offers_open_order` (one open offer per order), `uq_order_assignments_active_captain` (one active delivery per Captain) and `uq_order_assignments_offer` (an offer starts at most one assignment).

Transactions:
- Offer, accept, arrival and Merchant cancellation lock the order row (`FOR UPDATE`) inside the idempotency runner's transaction, then write the state change, the `order_events` row and the audit row together.
- A late or second action sees the committed state and gets the conflict response.
- Both order-create paths, Merchant and Admin external, lock the quote with `FOR UPDATE` and require the quote's issuer (`created_by_user_id`) to be the caller, along with the branch, area, expiry and single use.

R7 checks: `ck_orders_origin`, `ck_orders_admin_external_shape`, `ck_orders_destination_address_not_blank`, `ck_orders_destination_building_not_blank`. C2 checks: `ck_orders_cancelled_at`, `ck_orders_cancel_before_arrival`, `ck_orders_arrival_after_created`, `ck_orders_cancelled_after_created`. [Dictionary](DATA_DICTIONARY.md#implemented-c1c2r7-dispatchprivateofferc1-orderarrivalcancellationc2-ordersadminexternalr7--2026-12-11-localtest).

## Implemented R12 (`OrderWriteGuardHardeningR12`, 2026-12-15, local/test)

R12 replaces the R11 trigger function (same triggers; the events trigger now also fires on UPDATE and DELETE). On a database
not marked synthetic, the trigger compares the whole row (`to_jsonb(NEW)` against `to_jsonb(OLD)`) and refuses with `SH065`:

| Trigger | Table | Allowed on an unmarked database | Refused |
|---|---|---|---|
| `trg_orders_real_order_guard` | `orders.orders` | changing only `status`, `updated_at`, `cancelled_at`: to `cancelled` from `pending_dispatch`, `awaiting_captain`, `offered_privately`, `accepted`, `heading_to_pickup`, `dispatch_expired` with no `pickup_arrived_at` (D-A91); to `pending_dispatch` from `offered_privately`/`awaiting_captain`; to `dispatch_expired` from any status (R11 rule kept; source states not approved) | insert; any other column (ownership, area, fee, customer data, snapshots, number, `created_at`, `pickup_arrived_at` set or cleared); `updated_at`/`cancelled_at` without an allowed status change |
| `trg_order_offers_real_order_guard` | `dispatch.order_offers` | `open → expired` setting `responded_at`; `open → withdrawn` setting `withdrawn_at` | insert; any other column or transition, including changes to an accepted, expired or withdrawn offer |
| `trg_order_assignments_real_order_guard` | `orders.order_assignments` | `ended_at` from null to a time | insert; reopening, re-ending, any other column |
| `trg_order_events_real_order_guard` | `orders.order_events` | inserting `offer_expired`, `order_cancelled` | inserting `offered_privately`, `offer_accepted`, `pickup_arrived`; UPDATE; DELETE |

`OrderWriteRules` in the API holds the same rules (`OrderWriteDatabaseGuardTests` runs both). DELETE of orders, offers and
assignments is not guarded by the trigger (the runtime login has no DELETE grant). [Task record](../changes/2026-12-15-r11-database-write-guard-hardening.md).

## Implemented R11 (`OrderWriteGuardR11`, 2026-12-15, local/test)

R11's rules below are superseded by R12 above.


Database-side part of the real-order restriction (D-P65 open; D-A129). Triggers, not constraints: they fire for every login,
including the owner, and only a table owner or superuser can disable them (the runtime login cannot).

| Trigger | Table | Refuses on an unmarked database |
|---|---|---|
| `trg_orders_real_order_guard` | `orders.orders` | insert; a status change other than to `cancelled`, `dispatch_expired`, or back to `pending_dispatch` from `offered_privately`/`awaiting_captain`; setting `pickup_arrived_at` |
| `trg_order_offers_real_order_guard` | `dispatch.order_offers` | insert; a status change other than to `expired` or `withdrawn` |
| `trg_order_assignments_real_order_guard` | `orders.order_assignments` | insert; any change except setting `ended_at` |
| `trg_order_events_real_order_guard` | `orders.order_events` | inserting `offered_privately`, `offer_accepted`, `pickup_arrived` |

The database only knows the marker layer; build, environment, listener and request layers stay in the API. A dump restored
into a new database loads its data before the triggers exist (pg_dump post-data), so restores still work. [Task record](../changes/2026-12-15-local-safety-order-write-guard-and-pickup-source-fix.md).

## Implemented R10 (`PickupSourceR10`, 2026-12-15, local/test)

No foreign key added: still 64, all `ON DELETE RESTRICT`. The column has no default after the migration, so a write that names no source fails (`23502`); the API answers before that with `400 pickup_source_required`.

| Rule | Definition |
|---|---|
| `ck_merchant_pickups_source` | `source IN ('google_places', 'google_map_tap', 'openstreetmap', 'photon', 'manual', 'legacy_unknown')` |

## Implemented R9 (`GovernorateCatalogueR9`, 2026-12-14, local/test)

No foreign key added: still 64, all `ON DELETE RESTRICT`. Down drops the column and keeps the seeded rows, because areas may reference them.

| Rule | Definition |
|---|---|
| `uq_governorates_sort_order` | Unique index on `reference.governorates.sort_order`; NULLs are distinct, so any number of unordered governorates is allowed |
| `ck_governorates_sort_order_positive` | `sort_order IS NULL OR sort_order > 0` |

## Implemented R8 (`CaptainNumberR8`, 2026-12-13, local/test)

No foreign key added: still 64, all `ON DELETE RESTRICT`.

| Rule | Definition |
|---|---|
| `uq_captains_captain_number` | Unique index on `accounts.captains.captain_number`; also serves the exact code search |
| `ck_captains_captain_number_positive` | `captain_number > 0` |
| Default | `nextval('accounts.captain_number_seq')`; gaps are possible after a rollback |

## Planned R7 (`OrdersAdminExternalR7`, D-A114)

Implemented locally on 2026-12-11 (above); the plan follows. No new FK. `orders.orders.created_by_user_id` → `auth.users` (existing, RESTRICT) records the Admin for `origin = 'admin_external'`. The authorized issuer is stored in `orders.delivery_quotes.created_by_user_id`. Both create paths require the issuing account, branch, area, valid expiry and single use (D-A116). New checks: `ck_orders_origin` and `ck_orders_admin_external_shape` ([dictionary](DATA_DICTIONARY.md#planned-r7-ordersadminexternalr7--admin-external-captain-request-d-a114)). Transaction: quote use + order insert + audit (+ outbox once the automatic Dispatch consumer is wired) in one unit, as for `POST /merchant/orders`.

## Slice C private dispatch (D-A117) — original plan

Implemented locally on 2026-12-11 as C1 and C2 (above). The plan text follows.

C1 retains the existing partial unique active assignment per order. Add partial UNIQUE `(captain_user_id) WHERE ended_at IS NULL`, a unique offer reference on assignments, and the partial unique open offer per order. An open row becomes effectively expired at `expires_at ≤ now`. GETs calculate that expiry. A successful replacement write or a later worker records expiry and the event under the order lock. C2 locks that same order for arrival and Merchant cancellation. [Slice C plan](../changes/2026-12-07-slice-c-plan.md).

## Implemented R5 (`FinanceWalletR5`)

Read from the migrated database's catalog on 2026-12-09. The migration adds **6 FKs** (53 in total), all `ON DELETE RESTRICT` with explicit names; nothing cascades and no API updates or deletes a ledger row.

| Rule | Implemented constraint |
|---|---|
| Recharge references | `fk_wallet_recharges_wallet`, `fk_wallet_recharges_confirmed_by` |
| Positive recharge, method NULL or known (R6, D-A110), bounded reference | `ck_wallet_recharges_amount_positive`, `ck_wallet_recharges_transfer_method`, `ck_wallet_recharges_reference_length` |
| Entry references | `fk_wallet_entries_wallet`, `fk_wallet_entries_recharge`, `fk_wallet_entries_order`, `fk_wallet_entries_actor` |
| Entry kinds and shapes | `ck_wallet_entries_type`, `ck_wallet_entries_recharge_shape`, `ck_wallet_entries_commission_shape`, `ck_wallet_entries_adjustment_shape`, `ck_wallet_entries_reason_length` |
| One effect per financial identity | `uq_wallet_entries_financial_effect` |
| One credit per recharge | Partial unique `uq_wallet_entries_recharge` (`recharge_id`) `WHERE recharge_id IS NOT NULL` |
| One commission debit per order (D-A84) | Partial unique `uq_wallet_entries_commission_order` (`order_id`) `WHERE entry_type = 'commission_debit'` |
| Ledger history read | Index `ix_wallet_entries_wallet_created` (`wallet_id`, `created_at DESC`) |
| Signed balance | **No** CHECK on `finance.wallets.balance_fils` (D-A109: negative balances are valid) |

Application rules (transactional, not constraints): each Admin recharge or debit runs inside the idempotency runner's transaction, locks the wallet row `FOR UPDATE`, applies the exact change with an overflow and ±(2^53 − 1) check, inserts the entry (and the recharge), updates `balance_fils` and `updated_at`, and adds one audit event; any failure rolls back everything, including the idempotency record. Different keys on one wallet serialize on the row lock. The work rule `balance_fils > -1000` is application logic in one function (`CaptainWalletRules.AllowsNewWork`); future assignment flows take the order lock, then the wallet lock (`ICaptainWorkEligibility` with `lockWallet: true`).
