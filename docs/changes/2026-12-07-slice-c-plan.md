# 2026-12-07 — Slice C plan: first real Merchant → Admin private offer → Captain path

**Status: plan for approval. Nothing here is implemented.** Source: owner brief `SHAHM_SLICE_B_RETRY_FIX_AND_SLICE_C_HANDOFF.md` §2. It is written so the multi-file Slice C change can be approved in one decision. D-P41, D-P46–D-P49 and D-P55–D-P57 stay in their recorded states.

## 1. Target path

1. A Merchant submits an **immediate** order (exists: R4, `POST /merchant/orders`).
2. An Admin sees it in a real queue and sends an authorized **private offer** to one Captain.
3. That Captain sees and **accepts** the offer through the real API. The server creates the one live assignment.
4. Flutter opens the **active order**, showing the stored goods amount and the delivery fee separately, and recovers it after a restart.

Out of scope: public dispatch batches (D-A93/D-P46), scheduled work (D-A92/D-P49), pickup → delivery → completion, commission snapshot and debit (D-P47), wallet floor (D-P41), push/SignalR, Merchant tracking map.

## 2. What exists on the server today (checked in code, 2026-12-07)

| Rule | Approved source | Server today |
|---|---|---|
| Availability separate from account (D-A87) | Register §1.6 | **Stored only.** `tracking.captain_availability` is created `is_available = false` at Captain approval and read by `GET /captain/profile` / Admin lists. **No route changes it** |
| Location for offers: server-received fix ≤ 90 s, accuracy ≤ 100 m (D-A57) | Register §1.1 | **None.** No location route and no `tracking.captain_latest_locations` table |
| Offer eligibility (account, availability, no live trip, fresh location; no wallet gate D-A85) | D-A57, D-A85, D-A87, D-A93 | **None.** No eligibility function or candidate list |
| Offers, private offer, acceptance | D-A60 (private), D-A93 (first valid atomic acceptance) | **None.** No `dispatch.*` table, route or worker |
| Order + assignment | D-A104–D-A106 | **R4:** `orders.orders`, `orders.order_assignments` (one active per order), `GET /captain/orders/{orderRef}` gated by the active assignment, `AssignmentActiveDeliveryReader` for the suspension guard (D-P54). **No route writes an assignment** |
| Arrival / Merchant cancel on one order lock (D-A90, D-A91) | Register §1.6; [`BUSINESS_TRANSACTIONS.md`](../database/BUSINESS_TRANSACTIONS.md) | **None** (no `pickup_arrived_at`, no cancel route) |
| Realtime / jobs | [`REALTIME_AND_BACKGROUND_JOBS.md`](../backend/REALTIME_AND_BACKGROUND_JOBS.md) | **None** (no hub, push, outbox or worker) |

### Private-offer lifetime and contradictions in the records

- **Approved:** D-A60 (retained text, register §1.1, line "Private one-Captain offers last two minutes"). Repeated in `mobile_frontend/docs/project/PRODUCT_OVERVIEW.md` ("valid two minutes") and in the R2 dictionary note on `dispatch.order_offers` ("مدته السابقة دقيقتان" — "its previous duration two minutes", worded as a prior value).
- **Contradiction 1:** the web prototype uses `demo.offerTimeoutSec` = **60 s** (`web_frontend/src/infrastructure/seed.ts:26`) for private offers (`store.ts` `assignPrivate`) and shows it in Admin Settings as «مهلة العرض الخاص — 60 ثانية» without a simulation label. `REALTIME_AND_BACKGROUND_JOBS.md` and the 2026-12-05 docs-alignment record already flag "possible conflicting durations".
- **Contradiction 2:** D-A57 gates offers on a fresh (≤ 90 s) server-received location. The prototype's `evaluateEligibility` (`web_frontend/src/domain/eligibility.ts`) only checks that a location **exists**, not its age.
- **Stale record:** `mobile_frontend/docs/project/PROJECT_STATUS.md` §3 row 3 still says "Public broadcast 5 km/10 km/all city", superseded by D-A93.

Plan default: **2 minutes**, server time, configurable (`Dispatch:PrivateOfferLifetimeSeconds`), following D-A60. The prototype value is not production policy.

## 3. Proposed backend (migration R5, module `Dispatch` + `Tracking` additions)

### Tables and constraints

| Object | Shape (subset of the R2 design) | Uniqueness / checks |
|---|---|---|
| `dispatch.order_offers` | id, order_id, captain_user_id, `offer_mode` (`admin_private` only for now), status (`open`, `accepted`, `expired`, `withdrawn`), created_by_user_id, created_at, expires_at, responded_at, withdrawn_at | Partial unique **`uq_order_offers_open_order (order_id) WHERE status = 'open'`** (one open offer per order); `expires_at > created_at`; index (captain_user_id, status); FKs RESTRICT |
| `orders.order_assignments` (add) | `offer_id` (FK, unique), `start_reason` (`private_offer`), `actor_user_id` | New partial unique **`uq_order_assignments_active_captain (captain_user_id) WHERE ended_at IS NULL`** (one live trip per Captain), next to the existing one-per-order index |
| `orders.order_events` (subset) | id, order_id, type, actor_user_id, assignment_id, occurred_at | Append-only history for offered / accepted / expired (needed by arrival in C2) |
| `tracking.captain_latest_locations` (if decision A = enforce) | captain_user_id PK, point `geography(Point,4326)`, accuracy_m, received_at | One row per Captain (no archive, D-A98) |

Order statuses used: `pending_dispatch` → `offered_privately` → `accepted`; an expired or withdrawn private offer returns the order to `pending_dispatch` (R2 note and prototype `afterOfferResolved`).

### Routes (names from the R4.1 [API catalog](../../backend/shahm/docs/reference/API_CATALOG.md))

| Route | Actor | Notes |
|---|---|---|
| `GET/PUT /captain/availability` | Captain | D-A87; PUT idempotent. Going Available never touches the account; going unavailable never ends a live trip |
| `PUT /captain/location` | Captain | Only if decision A = enforce. No idempotency key; older samples ignored |
| `GET /admin/orders?status=` | Admin | Queue: `pending_dispatch`, `offered_privately`, `dispatch_expired`; `AdminOrderDto` incl. order number, branch, area, fee, open offer (Captain, expiry) |
| `GET /admin/orders/{orderRef}/offer-candidates` | Admin | Captains with computed eligibility reasons (D-A87: computed, never stored) |
| `POST /admin/orders/{orderRef}/private-offer` `{captainUserId}` | Admin, `Idempotency-Key` | Lock order `FOR UPDATE`; instant + `pending_dispatch`; no open offer; Captain eligible now; insert offer (`expires_at = now + lifetime`); order → `offered_privately`; event + audit |
| `GET /captain/offers` | Captain | Own open, unexpired offers only. `OfferDto` = offer id, order number, store name, delivery area, fee, expiry — **no customer data, no goods amount** (D-A105: assigned Captain only) |
| `POST /captain/offers/{offerId}/accept` | Captain, `Idempotency-Key` | See locking below; returns the active order (the R4 `CaptainOrderDto`) |
| `GET /captain/orders/active` | Captain | The caller's live assignment, same DTO as `GET /captain/orders/{orderRef}`; none → `204` |

Expiry without a worker: an open offer with `expires_at ≤ now` is treated as expired by every read and command, and is flipped to `expired` (with the order back to `pending_dispatch`) under the order lock by the next queue read, offer creation or acceptance. A worker can replace this later without changing the contract.

### Acceptance transaction (one commit, inside `IdempotentCommandRunner`)

1. `SELECT … FROM orders.orders WHERE id = (offer's order) FOR UPDATE` — the **shared order lock** (same lock arrival and Merchant cancel will take).
2. Lock the offer row; require `status = open`, addressed to the caller, `expires_at > now` (server time), order still `offered_privately`.
3. Lock the caller's `tracking.captain_availability` row `FOR UPDATE` (serializes one Captain accepting two orders); re-check account active, Captain role, available, no live assignment, location fresh (if A = enforce).
4. Offer → `accepted`; insert assignment (`offer_id`, `start_reason`); order → `accepted`; event; audit.
5. The two partial unique indexes are the backstop; a violation maps to `409 offer_unavailable`, never 500.

Refusals: `offer_unavailable` (expired, withdrawn, taken, not yours — 404 for another Captain's offer id), `captain_not_eligible` with computed reasons, `concurrent_update`.

### C2 (recommended in the same slice; same lock)

- `POST /captain/orders/{orderRef}/arrival` — order lock; caller holds the live assignment; status `accepted`/`heading_to_pickup`; set `pickup_arrived_at` once from server time + event; a repeat returns the same time (D-A90).
- `POST /merchant/orders/{orderRef}/cancel` — order lock; own branch; not final, not picked up, `pickup_arrived_at IS NULL`; cancel, end assignment, withdraw open offer, event; no money (D-A91).
- Race test: arrival and Merchant cancel in parallel on one order → exactly one commits; the other gets `captain_arrived` / `order_cancelled`. Pickup, start delivery and completion stay for the next slice (completion needs D-P47).

## 4. Client integration points

| Client | Reuse | New |
|---|---|---|
| **React Admin** | Real Admin session and sign-in at `/login` with the guarded `/admin` area (`RequireBackendAdmin`, `features/admin/live/`, 2026-12-07), shared API layer, `BackendWiring` | Module `data/api/modules/adminDispatch/`, port + repository, wiring in `app/backend.ts`; a live page `features/admin/live-dispatch/` (queue → candidate list with reasons → confirm private offer → per-row lock, same key on retry, re-read after each action). The demo `DispatchPage` / `PrivateAssignDialog` stay as they are |
| **React Merchant** | `LiveOrderList`, `orderStatusLabel(audience="merchant")` | Statuses `offered_privately` / `accepted` appear; `MerchantOrderDto` gains the Captain's **first name only** after acceptance (D-A96); C2 adds «إلغاء الطلب» via the existing `CancelOrderDialog` |
| **Flutter** | `OrderOfferRepository`, `ActiveOrderRepository`, `CaptainAvailabilityRepository` interfaces; `PendingOffersCubit`, `NewOfferSheetHost`, `CurrentOrderCubit` + D-A73 recovery (startup, foreground, confirmed acceptance); `OrderDeliveryDetails` | API modules `captain_orders`, `captain_availability` (+ `captain_location` if A = enforce) over `ShahmApiTransport`; adapters wired in `main.dart` when `SHAHM_API_BASE_URL` is set (placeholders otherwise); `ActiveOrder` gains `orderNumber` and `goodsAmountFils`; `OrderDeliveryDetails` shows «مجموع الطلب» as the amount to collect, separate from «أجرة التوصيل» (`null` = «غير مضاف», 0 shown as 0). English doc comments on all new/changed Dart. C2: `OrderWorkflowRepository.arriveAtPickup` API adapter |

## 5. Acceptance tests

**Backend integration (`DispatchTests`, PostgreSQL + PostGIS, FakeTimeProvider)** — the assignment is obtained only through the API:
1. Merchant quote + order → Admin queue lists it → private offer to Captain A → A's `GET /captain/offers` lists it; **Captain B's does not**.
2. B: `POST …/accept` with A's offer id → 404; `GET /captain/orders/{ref}` → 404 (no goods amount leak); `GET /captain/offers` empty.
3. A and B (and A twice with different keys) accept in parallel → **exactly one** live assignment; the other answers `offer_unavailable`; DB check of both partial unique indexes.
4. A accepts with key K, retry with K → same body, `Idempotent-Replayed`; no second assignment.
5. `GET /captain/orders/active` returns goods amount and fee separately; after a new sign-in (reload) it returns the same order.
6. Clock + 2 min → acceptance refused, order back in `pending_dispatch`, a new offer to another Captain works.
7. Eligibility: unavailable, suspended, busy (live trip) and (if A) stale-location Captains are refused at offer creation **and** at acceptance; suspension of A while assigned stays refused (D-P54).
8. C2: arrival vs Merchant cancel race; repeat arrival keeps the first time.

**Cross-client live run (isolated DB, local API on 5149):** web live test (Merchant order + Admin private offer through the real API) followed by the Flutter live test (`test/live/api_live_test.dart` extension: Captain goes Available, lists and accepts the offer, reads the active order with goods/fee, re-reads after a fresh session). Flutter widget tests for the current order with goods amount absent / 0 / 12.350.

## 6. Prerequisites

1. Approval of this plan (multi-file: backend module + migration R5, React Admin live page, Flutter adapters and entity change).
2. Decisions A–C below.
3. `PUT /captain/availability` (D-A87) and, depending on A, location reporting — both are part of this slice, not separate projects.
4. Local-only rollout as before; hosted migration separate.

## 7. Product choices that actually need a decision

| ID | Question | Why it matters | Recommendation |
|---|---|---|---|
| A | Does D-A57's "fresh server-received location ≤ 90 s" gate apply to **Admin private offers** in this first path? | Enforcing it needs Captain location reporting (foreground at least; background needs device validation per D-A57). Skipping it would contradict the approved rule | Enforce it with **foreground-only** reporting while the app is open and Available; background reporting in a later slice |
| B | With no push/SignalR yet, the Captain sees a private offer only when Home loads, the app returns to the foreground or the list is refreshed (no polling, D-A68/D-P30). Acceptable for the first path with a 2-minute offer? | A Captain who is not looking at the app will miss the offer; the Admin would coordinate by phone/WhatsApp | Accept pull-only for the first local path; FCM is the next prerequisite before hosted use |
| C | Private-offer lifetime: confirm **2 minutes** (D-A60) over the prototype's 60 s | Sets the server default and the Admin/Captain countdown copy | 2 minutes, configurable |

Not a decision for this slice (recorded so it is not forgotten): orders accepted in Slice C carry **no commission snapshot** (D-P47 open; columns not created). The completion slice must decide how those orders are treated before any debit.
