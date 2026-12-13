# 2026-12-11 — Slice C (C1, C2) and R7 implementation (D-A116, D-A117)

> **Review fixes 2026-12-12:** seven Codex findings fixed in [2026-12-12-slice-c-r7-review-fixes.md](2026-12-12-slice-c-r7-review-fixes.md) (live web dispatch, lock-time checks, queue limit, effective status on Merchant reads, replay redaction, one Flutter acceptance rule).

**Source:** owner handoff `SHAHM_Claude_Implementation_Handoff.md`, which follows the [approved decisions](2026-12-11-r7-slice-c-decisions.md) D-A116 and D-A117. The work order was C1 → C2 → R7. **D-P59 stays open:** who pays the external delivery fee, and who receives it. Rollout is local only, with test orders. Migrations ran only against disposable databases in the isolated PostGIS container (127.0.0.1:55433). The application database and hosted instances were never touched. Nothing is committed.

## What changed

### C1 — private dispatch (D-A117)

Migration `20261211224107_DispatchPrivateOfferC1`:

- **New tables:**
  - `dispatch.order_offers`: 10 columns. The `uq_order_offers_open_order` partial unique index allows one open offer per order. Five checks: mode, status, expiry, responded and withdrawn.
  - `orders.order_events`: 7 columns, append-only. The event type has a check.
  - `tracking.captain_latest_locations`: 6 columns. Stores one current-session fix per Captain; accuracy must be greater than 0.
- **`orders.order_assignments`:**
  - New columns `offer_id` (unique), `start_reason` (with a check) and `actor_user_id`.
  - New partial unique index `uq_order_assignments_active_captain`, so a Captain has at most one live assignment.

Routes, all under `/api/v1`:

- **Admin:**
  - `GET /admin/orders`, the shared queue. It shows effective status, so an expired offer reads as `pending_dispatch` before it is written.
  - `GET /admin/orders/{orderRef}/offer-candidates`.
  - `POST /admin/orders/{orderRef}/private-offer`. Command `admin.order.private_offer`; the offer lasts 120 s of server time.
- **Captain:**
  - `GET` and `PUT /captain/availability`, `PUT /captain/location` and `GET /captain/offers`.
  - `POST /captain/offers/{offerId}/accept`, `GET /captain/orders/active` (204 when the Captain has no active order).

Eligibility is checked when the offer is made and again on acceptance, using one shared rule set (`CaptainDispatchEligibility`). The Captain must have:

- an active account;
- Available status;
- a fix received in this session within 90 s, accurate to 100 m or better;
- no live assignment;
- a wallet balance above −1,000 fils.

The refusal reasons are `account_inactive`, `not_available`, `location_missing`, `location_stale`, `location_inaccurate`, `active_assignment`, `wallet_blocked` and `wallet_missing`.

Locks are always taken in the same order: the order (`OrderDispatchLock.LockOrderAsync`, `FOR UPDATE`), then the Captain's account (`SessionStore.LockUserForWorkAsync`), then the wallet. A due expiry is written under the order lock.

New problem codes: `offer_unavailable`, `captain_not_eligible` and `order_not_dispatchable`, all 409. New audit types: `captain.availability_changed`, `order.offered_privately` and `order.offer_accepted`.

**Flutter:**

- **Real adapters:** availability, offers, the active order and arrival now call the server.
- **Shared key helper:** `lib/data/api/idempotency_key.dart`.
- **Location:**
  - The app reads the foreground location only.
  - `CaptainLocationReporterApi` reports right away, then every 30 s while the app is in the foreground. It never prompts for permission and stops when the session expires.
- **Prerequisites:** `AvailabilityPrerequisites.foregroundLocationOnly` checks foreground location only. Background location and notifications are reported as not configured.
- **Order details:** now show the order number and goods total.
- **iOS:** `Info.plist` now has `NSLocationWhenInUseUsageDescription`.
- **Wiring:** all of this is connected in `ConfiguredBackend` in `main.dart`. The remaining stages, from pickup to delivery, stay `NotConfigured`.

### C2 — first arrival and Merchant cancellation

Migration `20261211230538_OrderArrivalCancellationC2`:

- **New `orders.orders` columns:** `pickup_arrived_at` and `cancelled_at`.
- **New checks:** `ck_orders_cancelled_at`, `ck_orders_cancel_before_arrival`, `ck_orders_arrival_after_created` and `ck_orders_cancelled_after_created`.
- **Backfill:** `cancelled_at` takes `updated_at` for any row already stored as cancelled.
- **Down:** refuses while C2 history exists.

Routes:

- **`POST /captain/orders/{orderRef}/arrival`** (`captain.order.arrival`):
  - Only the assigned Captain can record it.
  - It records the first arrival once; a repeat returns the first time.
- **`POST /merchant/orders/{orderRef}/cancel`** (`merchant.order.cancel`):
  - Only the owning branch can cancel, and only before the Captain's first arrival.
  - Under the same order lock it runs expiry, withdraws an open offer and ends a live assignment.
  - It writes the event and the audit together.
  - Whichever command commits first decides the outcome, and a race test covers this.

New problem codes: `captain_arrived`, `order_cancelled` and `order_not_cancellable`. New audit types: `order.pickup_arrived` and `order.cancelled`.

The Merchant DTO now carries `captainFirstName` (first word of the profile name, while the assignment is live; D-A96), `pickupArrivedAt` and `cancelledAt`. The Captain DTO now carries `pickupArrivedAt`.

On the web, the live Merchant portal has «إلغاء الطلب». The button is shown only while the Merchant can cancel. The cancel dialog keeps the key while the outcome is unknown. The list shows «الكابتن: …» and the arrival time.

### R7 — Admin external order (D-A114 refined by D-A116)

Migration `20261211232742_OrdersAdminExternalR7` adds six columns to `orders.orders` and no new table:

- `origin`: varchar(20), defaulting to `merchant_portal`;
- `destination_point`: `geography(Point,4326)`;
- `destination_address_text` and `destination_building_details`: varchar(500) each;
- `destination_place_id`: varchar(300);
- `zone_review_confirmed_at`.

It also adds:

- the checks `ck_orders_origin`, `ck_orders_destination_address_not_blank`, `ck_orders_destination_building_not_blank` and `ck_orders_admin_external_shape`;
- the index `ix_orders_origin_created_at` on (`origin`, `created_at` DESC).

Existing orders become `merchant_portal`, with every external column NULL. Down refuses while an `admin_external` order exists.

**Shape check.** A Merchant order has all five external columns NULL. An external order must:

- be `instant`;
- have a point and a review time;
- have no goods amount;
- have an address or building details (or both);
- keep `char_length(address) + char_length(building)` at 500 or less.

**Routes:**

- **`POST /admin/merchants/{merchantId}/delivery-quotes`:**
  - No `Idempotency-Key`.
  - It applies the same rules and lifetime as the Merchant quote, plus the blocker `merchant_login_inactive`.
  - `created_by_user_id` records the Admin who asked for the quote.
- **`POST /admin/orders/external`** (`admin.order.external.create`):
  - Returns 201 `AdminExternalOrderDto` with `dispatch.state = "queued"`, because the C1 queue lists both origins.
  - The response has no `Location` header, because there is no single-order Admin read yet.
  - The audit entry `order.created` records the origin, branch, quote and fee, and no customer data.

**Quote ownership (both channels).** `DeliveryQuoteIssuer.ConsumeAsync` locks the quote with this predicate:

```
id = quoteId AND merchant_id = branch AND created_by_user_id = actor
```

- A Merchant cannot use an Admin's quote, and an Admin cannot use a Merchant's. Either attempt returns `quote_invalid`.
- Because the two channels use different accounts and roles, the issuer also identifies the channel.
- Eligibility is checked again when the order is created; the fee comes from the quote.

**Text limits (D-A116).** Text is trimmed, and blank values are stored as absent. Characters are counted as Unicode code points everywhere:

- server: `OrderRules.TextLength`;
- web: `domain/textLength.ts`;
- PostgreSQL: `char_length`.

The «، » separator shown between the address and the building details is display text and is not counted. The Merchant path now counts the customer name and notes the same way.

**Visibility:**

- **Admin:** reads show `origin`, with the label «طلب خارجي».
- **Merchant:** the Merchant DTO shows `origin`, with the label «أنشأه فريق شهم», and never the exact destination. C2 cancellation also applies to external orders.
- **Captain:** the DTO carries `origin` and `externalDestination` (latitude, longitude, address, building details), only for the currently assigned Captain and only in `picked_up` or `on_the_way`. Offers carry the area and fee only.

**Web:**

- The real `/admin/orders/external/new` now creates orders:
  - Choosing an area requests a quote, and the quoted fee is the one shown.
  - The review shows the exact payload before anything is sent.
  - The first confirm creates one attempt (key plus body). A lost answer locks the form, and the retry replays the same key. An expired or used quote is replaced, the new fee is shown, and the Admin confirms it under a new key.
- The browser `maxLength` limits on these fields are removed, because browsers count UTF-16 units. The shared validation shows the limit instead.
- The Admin branch order list and drawer show «طلب خارجي».
- The live Merchant list shows «أنشأه فريق شهم».
- **Demo parity (D-A115):** the demo Admin orders list shows «طلب خارجي», and the demo Merchant lists show «أنشأه فريق شهم». The demo uses the same character count.

**Not done in R7:**

- The Flutter screen for the external destination after pickup. Flutter has no real pickup stage yet, and the new DTO fields are additive.
- Documentation of the provider data source and retention policy, which is required before real order locations are stored.
- A single-order Admin read, so there is no `Location` header.
- Any rule for who pays the external delivery fee or who receives it (D-P59).

## Verification (actual runs)

| Suite | Command | Result |
|---|---|---|
| Backend integration (PostgreSQL + PostGIS, isolated container) | `SHAHM_TEST_POSTGRES=… dotnet test tests/Integration` | **202 passed, 0 failed** |
| R7 tests | `AdminExternalOrderTests` (5) and the C2 → R7 migration test | All passed |
| Web | `npm test` / `npm run build` / `npm run coverage` | **1004 total: 999 passed, 0 failed, 5 skipped**. Build OK. Coverage 94.77 / 92.99 / 95.92 / 96.71 (floors met) |
| Flutter | `flutter analyze` / `flutter test` | No issues. **1164 passed, 2 skipped** |

- **Catalogue check:** a disposable database migrated from empty to R7 has 32 tables, 236 columns, 64 FKs (all RESTRICT), 25 UNIQUE constraints or indexes and 67 CHECK constraints. The ERD was regenerated from it (see below), and both scratch databases were dropped.
- **Flaky test fixed:** `AdminMerchantManagementTests.Copy_modes_are_bound_to_the_preview_never_touch_coverage_and_appear_in_history` failed about half the time.
  - **Cause:** both copies are audited at the same fake-clock instant, so the "newest first" history order fell back to a random UUID.
  - **Fix:** the test now advances the clock one second between the copies. The assertion is unchanged.
  - **Result:** six consecutive passes after the fix.

## Documents updated

[`API_CONTRACTS.md`](../backend/API_CONTRACTS.md), [`IMPLEMENTATION_STATUS.md`](../backend/IMPLEMENTATION_STATUS.md), [`VERIFICATION.md`](../quality/VERIFICATION.md), [`SCHEMA.md`](../database/SCHEMA.md), [`DATA_DICTIONARY.md`](../database/DATA_DICTIONARY.md), [`RELATIONSHIPS_AND_CONSTRAINTS.md`](../database/RELATIONSHIPS_AND_CONSTRAINTS.md), [`EVOLUTION.md`](../database/EVOLUTION.md), [ERD README](../database/erd/README.md) with the new generated `SHAHM_DATABASE_IMPLEMENTED_2026-12-11_R7-dispatch-external.drawio`, the [feature spec](../project/features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md), [`IMPLEMENTATION_ALIGNMENT.md`](../decisions/IMPLEMENTATION_ALIGNMENT.md), the mobile [`PROJECT_STATUS.md`](../../mobile_frontend/docs/project/PROJECT_STATUS.md), and the web and mobile `CLAUDE.md` files.

No owner rule changed in this task, so the register and INDEX are unchanged. D-A116 and D-A117 were already recorded there.

## Drift to report to Codex

- **Schema:**
  - Three new tables in C1.
  - New columns: three on `order_assignments` (C1), two on `orders` (C2), six on `orders` (R7).
  - The new `dispatch` schema.
  - The editable [backend class and ERD bundle](../backend/diagrams/README.md) still shows R7 and Slice C as *planned* pages. The generated R7 catalogue diagram is the current physical truth.
- **Classes:**
  - `OrderDispatchLock`, `CaptainDispatchEligibility`, `SessionStore.LockUserForWorkAsync`.
  - `DeliveryQuoteIssuer`.
  - `OrderOrigins`, `OrderRules.TextLength`.
  - `AdminExternalOrderEndpoints`, `OrderLifecycleEndpoints`.
- **Problem codes:** `offer_unavailable`, `captain_not_eligible`, `order_not_dispatchable`, `captain_arrived`, `order_cancelled`, `order_not_cancellable`.
- **Migration names:** `DispatchPrivateOfferC1`, `OrderArrivalCancellationC2` and `OrdersAdminExternalR7`. The earlier "migration numbering pending" note is now resolved by these names.
