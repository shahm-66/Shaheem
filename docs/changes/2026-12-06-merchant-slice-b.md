# 2026-12-06 — Merchant Slice B: honored quote, order creation, goods amount, display numbers

Source: owner brief `SHAHM_MERCHANT_SLICE_B_OWNER_DECISIONS.md` (2026-12-06), recorded as **D-A104–D-A106** in the register [§1.9](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md). Branch `merge/yousef-omar`. Backend, database (migration `OrdersR4`) and live Merchant web. Not committed, not pushed and not deployed. Verified only on local scratch databases.

## Scope

- The server issues a delivery quote; a Merchant creates an **immediate** order with it; the quoted fee is honored (D-A104).
- The goods amount is stored exactly and readable by the assigned Captain (D-A105).
- Server-generated order and user numbers (D-A106).
- The live Merchant portal (`/merchant/live/*`) submits real orders and lists its own orders.

Totals after R4 (catalog of a throwaway database migrated from empty): 27 tables, 185 columns, 47 FKs, all RESTRICT. ERD: [`../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R4-orders.drawio`](../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R4-orders.drawio) (generator extended for schema `orders`).

Not in scope: dispatch, offers, the assignment route, order transitions, scheduled orders, the Flutter Captain screen, Admin order lists. Orders stay in `pending_dispatch`.

## Owner choices for this slice (chat, 2026-12-06)

The owner picked the recommended option on each question. These are implementation choices, **not** part of the written approval, and stay revisable:

| Question | Choice |
|---|---|
| Quote lifetime and post-expiry behaviour (open in the brief) | 15 minutes, configurable as `Orders:QuoteLifetimeMinutes` (1–1440); after expiry the Merchant gets a new quote and reviews again |
| How the Captain sees the goods amount before dispatch exists | Backend rule now: `orders.order_assignments` table, Captain read authorized only by an active assignment held by the caller. No assignment route; tests insert assignments. Flutter UI comes with dispatch |
| Reference format (open in the brief) | `SH-10001` for orders, `U-1001` for users: plain numbers from sequences, formatted only in `OrderReferences`. Existing users backfilled in creation order from 1001 |
| Where to work | `merge/yousef-omar`, uncommitted, verified on a scratch database |

The brief's "decided at the time" note is unclear and is **not** treated as resolving D-P47, D-P49 or pickup-area deactivation.

## What changed

### Database (migration `20261206170449_OrdersR4`)

- `orders.delivery_quotes` (7 columns): id, merchant, destination area, fee (positive, 500-fils steps), created by, created/expires (expiry after creation).
- `orders.orders` (19 columns, implemented subset of the R2 table): `order_number` (default `nextval('orders.order_number_seq')`, start 10001, unique), `order_kind` (`instant` \| `scheduled`; Slice B writes `instant` only), status (the 10 designed statuses; Slice B writes `pending_dispatch`), merchant, creator, pickup location, quote (unique — one order per quote), destination area, merchant-name / pickup-point (`geography(Point,4326)`) / destination-label snapshots, fee snapshot, goods amount (nullable, 0–99,999,999 fils), optional customer name (≤ 100), phone (`^07[0-9]{8}$`), notes (≤ 500), timestamps. RESTRICT FKs; indexes on (merchant, created) and destination.
- `orders.order_assignments` (5 columns): order, Captain, `assigned_at`, `ended_at` (≥ assigned); one active assignment per order (filtered unique index `ended_at IS NULL`).
- `auth.users.user_number`: added nullable, backfilled by (`created_at`, `id`) from 1001, the sequence advanced past the maximum, then default `nextval('auth.user_number_seq')`, NOT NULL and unique.
- Idempotent script: `backend/shahm/Platform/Persistence/Migrations/sql/OrdersR4.idempotent.sql` (the sequence advance is written as an `UPDATE … WHERE setval(...) IS NOT NULL` so it is valid inside the script's PL/pgSQL blocks).

### Backend (`Modules/Orders`)

- `POST /api/v1/merchant/delivery-quotes` `{destinationAreaId}` → 201 `{quoteId, destinationAreaId, destinationLabel, deliveryFeeFils, expiresAt}`. Uses the same eligibility function as `GET /merchant/destinations` (`PricingEndpoints.EvaluateOrderingAsync`, extracted). Refusals: `ordering_unavailable` with `errors.ordering` (blockers) or `errors.destinationAreaId = destination_not_orderable`.
- `POST /api/v1/merchant/orders` (requires `Idempotency-Key`, command `merchant.order.create`) `{quoteId, destinationAreaId, customerName?, customerPhone?, deliveryNotes?, goodsAmountFils?}` → 201 with `Location`. The quote row is locked `FOR UPDATE`. Order of checks: field validation → `400 validation_failed` with `errors.quoteId = quote_invalid` (unknown or another branch's quote) → `errors.destinationAreaId = quote_destination_mismatch` → `409 quote_already_used` → `409 quote_expired` (now ≥ `expires_at`) → current eligibility (`409 ordering_unavailable`). The fee snapshot is the quote's fee; the request has no fee field. Audit `order.created` carries the order number, quote id, honored fee, the current price at submission and whether a goods amount was entered — no customer data. Same key + same body replays the original response (`Idempotent-Replayed`).
- `GET /api/v1/merchant/orders` (newest 50) and `GET /api/v1/merchant/orders/{orderRef}`: own branch only; `orderRef` is a UUID, `SH-n` or `n`. Another branch's order is 404 by any identifier.
- `GET /api/v1/captain/orders/{orderRef}`: only while the caller holds the order's active assignment; returns the order number, pickup, destination, customer fields, delivery fee and goods amount as separate values. Otherwise 404.
- The active-delivery guard on Captain suspension now reads real assignments (`AssignmentActiveDeliveryReader`: an unended assignment on a non-terminal order). The interim `OrdersNotYetStoredActiveDeliveryReader` was removed.
- Own-account DTOs gained `userNumber` (`GET /merchant/account`, `GET /captain/profile`). `MeDto` and Admin DTOs are unchanged.
- New problem codes: `ordering_unavailable`, `quote_expired`, `quote_already_used` (409). New options `Orders:QuoteLifetimeMinutes` (validated at start).

### Web (`features/merchant/live/`)

- Request Captain: selecting an area asks for a quote; the area options no longer show a fee, the quoted fee is the only fee shown. Name, phone (07 + 8 digits), notes and «مجموع الطلب» fields. Review dialog (`OrderReviewDialog`, `requestType: 'immediate'`) → one `POST /merchant/orders` with one `Idempotency-Key` per review (`crypto.randomUUID`); a lost answer retries with the same key. `quote_expired` / `quote_already_used` → a new quote and the review again, showing the old fee when it changed. `ordering_unavailable` closes the review and re-reads destinations. Server field errors land on the fields. Success toast «تم إنشاء الطلب SH-…» with «الطلب بانتظار التوزيع. لم يُسند إلى كابتن بعد.»
- Home and Orders list real orders (distinct empty and failed states); Settings shows «رقم المستخدم».
- Nothing about the draft, phone or tokens is persisted or logged.

## Tests

| Suite | Result |
|---|---|
| Backend integration (`dotnet test`) | **127/127** passed (117 before). New `OrderTests` (10), R4 migration tests (applied list, idempotent SQL equality, R3→R4 user backfill), OpenAPI route/code list |
| Web unit (`npm test`) | **794 passed, 1 failed, 4 skipped**. The failure is the pre-existing «شهم درايف» brand test (unchanged) |
| Web coverage (brand test excluded) | 95.96 / 93.5 / 96.06 / 97.99 — floors met |
| `tsc` + `npm run build` | pass; backend build 0 warnings |
| Live API (`tests/live`, API on 5149, scratch DB `shahm_slice_b`) | **4/4** passed |

Acceptance mapping:

| Brief check | Evidence |
|---|---|
| Quoted fee survives an Admin price change; a new order gets the new fee | `OrderTests` + live test + browser run (quote 2.50, Admin set 3.50, order saved at 2.50, next quote 3.50) |
| Another branch cannot reuse the quote | `OrderTests` (`quote_invalid`) |
| 12.350, 0 and omitted stored correctly; assigned Captain sees them, unassigned cannot | `OrderTests` |
| Concurrent creations get distinct numbers; existing users one stable number each | `OrderTests` (parallel creations, race on one quote), `MigrationTests` backfill |
| Reads by any identifier enforce ownership | `OrderTests` (UUID, `SH-n`, `n`) |

Browser walk-through (Vite + headless Chrome against the 5149 API): quote and honored fee as above; Orders page lists the order; Settings shows `U-…`; no horizontal overflow at 375 px; no token in browser storage; no console errors; the toast never implies an acceptance. API log scan for passwords, tokens and the test phone: 0 matches. Scratch database dropped, password files deleted afterwards.

## Findings and open items (not decided here)

1. **Quote lifetime and post-expiry behaviour** remain open owner items (D-P55); 15 minutes and re-quote are provisional.
2. **Quote cleanup:** quote rows accumulate; no retention job (D-P50).
3. **No assignment route** until dispatch; the Flutter Captain order screen and the profile `userNumber` display are pending.
4. **"Decided at the time"** note unresolved (D-P56); D-P47 (commission snapshot moment) and D-P49 (scheduled timing) stay open. Scheduled orders cannot be created on the real API.
5. **Pickup-area deactivation** still does not block ordering (Slice A finding 1, now D-P57).
6. **Display precision:** `formatMoney` shows two decimals, so 12.350 displays as 12.35; the stored value is exact. A three-decimal display for goods amounts needs a decision.
7. Orders stay `pending_dispatch` — dispatch is not connected and the UI says so.
8. Pre-existing brand test failure (unchanged).
9. Hosted use stays local until hosted authorization and migration are arranged.

## Docs updated

Register [§1.9 and D-A98](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md), [`../decisions/INDEX.md`](../decisions/INDEX.md), [`../decisions/IMPLEMENTATION_ALIGNMENT.md`](../decisions/IMPLEMENTATION_ALIGNMENT.md), [`CHANGELOG.md`](CHANGELOG.md), [`../README.md`](../README.md), [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md), database docs ([`SCHEMA.md`](../database/SCHEMA.md), [`DATA_DICTIONARY.md`](../database/DATA_DICTIONARY.md), [`RELATIONSHIPS_AND_CONSTRAINTS.md`](../database/RELATIONSHIPS_AND_CONSTRAINTS.md), [`EVOLUTION.md`](../database/EVOLUTION.md), ERD R4), [`../backend/API_CONTRACTS.md`](../backend/API_CONTRACTS.md), [`../backend/IMPLEMENTATION_STATUS.md`](../backend/IMPLEMENTATION_STATUS.md), [`../backend/LOCAL_DEVELOPMENT.md`](../backend/LOCAL_DEVELOPMENT.md), `backend/shahm/docs/05_DECISIONS_AND_REVIEWS.md` (C6, E5), [`../frontend/web/MERCHANT_PORTAL.md`](../frontend/web/MERCHANT_PORTAL.md), [`../frontend/web/IMPLEMENTATION_STATUS.md`](../frontend/web/IMPLEMENTATION_STATUS.md), `web_frontend/CLAUDE.md`, `mobile_frontend/docs/project/PROJECT_STATUS.md`.
