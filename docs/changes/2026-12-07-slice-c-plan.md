# 2026-12-07 — Slice C plan: first real Merchant → Admin private offer → Captain path

**Status:** Local C1 and C2 design approved on 2026-12-11 (D-A117). Implementation pending. The original input is owner brief `SHAHM_SLICE_B_RETRY_FIX_AND_SLICE_C_HANDOFF.md` §2. See the [approval record](2026-12-11-r7-slice-c-decisions.md).

## 1. Target path

1. A Merchant submits an **immediate** order (exists: R4, `POST /merchant/orders`).
2. An Admin sees it in a real queue and sends an authorized **private offer** to one Captain.
3. That Captain sees and **accepts** the offer through the real API. The server creates the one live assignment.
4. Flutter opens the **active order**, showing the stored goods amount and the delivery fee separately, and recovers it after a restart.

C1 starts with a test Merchant order. The Admin queue serves both origins when R7 exists. C2 follows with first arrival and own-branch cancellation. Public batches (D-P46), scheduled work (D-P49), pickup completion, delivery, commission and financial corrections (D-P47/D-P48), operational push/SignalR, background location and live tracking are later work.

## 2. What exists on the server today (R6 baseline)

| Rule | Approved source | Server today |
|---|---|---|
| Availability separate from account (D-A87) | Register §1.6 | **Stored only.** `tracking.captain_availability` is created `is_available = false` at Captain approval and read by `GET /captain/profile` / Admin lists. **No route changes it** |
| Location for offers: server-received fix ≤ 90 s, accuracy ≤ 100 m (D-A57) | Register §1.1 | **None.** No location route and no `tracking.captain_latest_locations` table |
| Offer eligibility: account, availability, live trip, fresh location and signed wallet balance > −1,000 fils | D-A57, D-A87, D-A93, D-A109 | Finance exposes `ICaptainWorkEligibility`. Offer and assignment callers and the candidate list are planned. |
| Offers, private offer, acceptance | D-A60 (private), D-A93 (first valid atomic acceptance) | **None.** No `dispatch.*` table, route or worker |
| Order + assignment | D-A104–D-A106 | **R4:** `orders.orders`, `orders.order_assignments` (one active per order), `GET /captain/orders/{orderRef}` gated by the active assignment, `AssignmentActiveDeliveryReader` for the suspension guard (D-P54). **No route writes an assignment** |
| Arrival / Merchant cancel on one order lock (D-A90, D-A91) | Register §1.6; [`BUSINESS_TRANSACTIONS.md`](../database/BUSINESS_TRANSACTIONS.md) | **None** (no `pickup_arrived_at`, no cancel route) |
| Realtime / jobs | [`REALTIME_AND_BACKGROUND_JOBS.md`](../backend/REALTIME_AND_BACKGROUND_JOBS.md) | **None** (no hub, push, outbox or worker) |

### Private-offer lifetime and contradictions in the records

- **Approved:** D-A60 (retained text, register §1.1, line "Private one-Captain offers last two minutes"). Repeated in `mobile_frontend/docs/project/PRODUCT_OVERVIEW.md` ("valid two minutes") and in the R2 dictionary note on `dispatch.order_offers` ("مدته السابقة دقيقتان" — "its previous duration two minutes", worded as a prior value).
- **Contradiction 1:** the web prototype uses `demo.offerTimeoutSec` = **60 s** (`web_frontend/src/infrastructure/seed.ts:26`) for private offers (`store.ts` `assignPrivate`) and shows it in Admin Settings as «مهلة العرض الخاص — 60 ثانية» without a simulation label. `REALTIME_AND_BACKGROUND_JOBS.md` and the 2026-12-05 docs-alignment record already flag "possible conflicting durations".
- **Contradiction 2:** D-A57 gates offers on a fresh (≤ 90 s) server-received location. The prototype's `evaluateEligibility` (`web_frontend/src/domain/eligibility.ts`) only checks that a location **exists**, not its age.
- **Stale record:** `mobile_frontend/docs/project/PROJECT_STATUS.md` §3 row 3 still says "Public broadcast 5 km/10 km/all city", superseded by D-A93.

The approved server duration is **2 minutes**, using server time and the planned setting `Dispatch:PrivateOfferLifetimeSeconds`. The 60-second value belongs to the demo.

## 3. Planned backend (Dispatch and Tracking)

### Tables and constraints

| Object | Shape (subset of the R2 design) | Uniqueness / checks |
|---|---|---|
| `dispatch.order_offers` | id, order_id, captain_user_id, `offer_mode` (`admin_private` only for now), status (`open`, `accepted`, `expired`, `withdrawn`), created_by_user_id, created_at, expires_at, responded_at, withdrawn_at | Partial unique **`uq_order_offers_open_order (order_id) WHERE status = 'open'`** (one open offer per order); `expires_at > created_at`; index (captain_user_id, status); FKs RESTRICT |
| `orders.order_assignments` (add) | `offer_id` (FK, unique), `start_reason` (`private_offer`), `actor_user_id` | New partial unique **`uq_order_assignments_active_captain (captain_user_id) WHERE ended_at IS NULL`** (one live trip per Captain), next to the existing one-per-order index |
| `orders.order_events` (subset) | id, order_id, type, actor_user_id, assignment_id, occurred_at | Append-only history for offered / accepted / expired (needed by arrival in C2) |
| `tracking.captain_latest_locations` | captain_user_id PK, point `geography(Point,4326)`, accuracy_m, received_at, current-session association | One latest valid fix per Captain (D-A98). A late or duplicate fix cannot reset eligibility freshness. |
| C2 `orders.orders` | `pickup_arrived_at` and `cancelled_at` | Nullable server timestamps. Keep the first arrival and record the cancellation time atomically with its event. |

Assign the Slice C migration revision when its implementation is prepared. R5 and R6 are already Finance migrations.

Order statuses used: `pending_dispatch` → `offered_privately` → `accepted`; an expired or withdrawn private offer returns the order to `pending_dispatch` (R2 note and prototype `afterOfferResolved`).

### Routes (names from the R4.1 [API catalog](../../backend/shahm/docs/reference/API_CATALOG.md))

| Route | Actor | Notes |
|---|---|---|
| `GET/PUT /captain/availability` | Captain | D-A87; PUT idempotent. Going Available never touches the account; going unavailable never ends a live trip |
| `PUT /captain/location` | Captain | C1. Report the current session’s latest valid fix. No idempotency key. Older samples are ignored. |
| `GET /admin/orders?status=` | Admin | Queue: `pending_dispatch`, `offered_privately`, `dispatch_expired`; `AdminOrderDto` incl. order number, branch, area, fee, open offer (Captain, expiry) |
| `GET /admin/orders/{orderRef}/offer-candidates` | Admin | Captains with computed eligibility reasons (D-A87: computed, never stored) |
| `POST /admin/orders/{orderRef}/private-offer` `{captainUserId}` | Admin, `Idempotency-Key` | Lock order and relevant rows. Persist any expired offer first, recheck current eligibility, then create a two-minute offer, move to `offered_privately` and append event/audit in one commit. |
| `GET /captain/offers` | Captain | Own open, unexpired offers only. `OfferDto` = offer id, order number, store name, delivery area, fee, expiry — **no customer data, no goods amount** (D-A105: assigned Captain only) |
| `POST /captain/offers/{offerId}/accept` | Captain, `Idempotency-Key` | See locking below; returns the active order (the R4 `CaptainOrderDto`) |
| `GET /captain/orders/active` | Captain | The caller's live assignment, same DTO as `GET /captain/orders/{orderRef}`; none → `204` |

When `expires_at ≤ now`, GETs omit the expired offer and the queue reports the order effectively pending. Persist expiry and its history under the order lock on a successful write, such as a replacement offer, or with a later worker. A rejected accept rolls its transaction back.

### Acceptance transaction (one commit, inside `IdempotentCommandRunner`)

1. `SELECT … FROM orders.orders WHERE id = (offer's order) FOR UPDATE` — the **shared order lock** (same lock arrival and Merchant cancel will take).
2. Lock the offer row; require `status = open`, addressed to the caller, `expires_at > now` (server time), order still `offered_privately`.
3. Lock the Captain account with the same row lock as suspension, then availability and the wallet using `ICaptainWorkEligibility.CheckWalletAsync(lockWallet: true)`. Verify account and role, Available, no live assignment, a valid current-session fix received within 90 seconds with accuracy ≤100 m, and wallet balance > −1,000 fils. Apply the same eligibility recheck to offer creation.
4. Offer → `accepted`; insert assignment (`offer_id`, `start_reason`); order → `accepted`; event; audit.
5. The two partial unique indexes are the backstop; a violation maps to `409 offer_unavailable`, never 500.

Refusals: `offer_unavailable` (expired, withdrawn, taken, not yours — 404 for another Captain's offer id), `captain_not_eligible` with computed reasons, `concurrent_update`.

### C2 after C1 — arrival and cancellation on the same order lock

- `POST /captain/orders/{orderRef}/arrival` — order lock; caller holds the live assignment; status `accepted`/`heading_to_pickup`; set `pickup_arrived_at` once from server time + event; a repeat returns the same time (D-A90).
- `POST /merchant/orders/{orderRef}/cancel` — order lock; own branch; not final, not picked up, `pickup_arrived_at IS NULL`; set `cancelled_at`, cancel, end assignment, withdraw open offer and append the cancellation event in one commit (D-A91).
- Race test: arrival and Merchant cancel in parallel on one order → exactly one commits; the other gets `captain_arrived` / `order_cancelled`. Pickup, start delivery and completion stay for the next slice (completion needs D-P47).

## 4. Client integration points

| Client | Reuse | New |
|---|---|---|
| **React Admin** | Real Admin session and sign-in at `/login` with the guarded `/admin` area (`RequireBackendAdmin`, `features/admin/live/`, 2026-12-07), shared API layer, `BackendWiring` | Module `data/api/modules/adminDispatch/`, port + repository, wiring in `app/backend.ts`; a live page `features/admin/live-dispatch/` (queue → candidate list with reasons → confirm private offer → per-row lock, same key on retry, re-read after each action). The demo `DispatchPage` / `PrivateAssignDialog` stay as they are |
| **React Merchant** | `LiveOrderList`, `orderStatusLabel(audience="merchant")` | Statuses `offered_privately` / `accepted` appear; `MerchantOrderDto` gains the Captain's **first name only** after acceptance (D-A96); C2 adds «إلغاء الطلب» via the existing `CancelOrderDialog` |
| **Flutter** | `OrderOfferRepository`, `ActiveOrderRepository`, `CaptainAvailabilityRepository` interfaces; `PendingOffersCubit`, `NewOfferSheetHost`, `CurrentOrderCubit` + D-A73 recovery (startup, foreground, confirmed acceptance); `OrderDeliveryDetails` | API modules `captain_orders`, `captain_availability` plus `captain_location` over `ShahmApiTransport`; adapters wired in `main.dart` when `SHAHM_API_BASE_URL` is set (placeholders otherwise); `ActiveOrder` gains `orderNumber` and `goodsAmountFils`; `OrderDeliveryDetails` shows «مجموع الطلب» as the amount to collect, separate from «أجرة التوصيل» (`null` = «غير مضاف», 0 shown as 0). English doc comments on all new/changed Dart. C2: `OrderWorkflowRepository.arriveAtPickup` API adapter |

## 5. Acceptance tests

**Backend integration (`DispatchTests`, PostgreSQL + PostGIS, FakeTimeProvider)** — the assignment is obtained only through the API:
1. Merchant quote + order → Admin queue lists it → private offer to Captain A → A's `GET /captain/offers` lists it; **Captain B's does not**.
2. B: `POST …/accept` with A's offer id → 404; `GET /captain/orders/{ref}` → 404 (no goods amount leak); `GET /captain/offers` empty.
3. A and B (and A twice with different keys) accept in parallel → **exactly one** live assignment; the other answers `offer_unavailable`; DB check of both partial unique indexes.
4. A accepts with key K, retry with K → same body, `Idempotent-Replayed`; no second assignment.
5. `GET /captain/orders/active` returns goods amount and fee separately; after a new sign-in (reload) it returns the same order.
6. Clock + 2 min → acceptance refused, reads report the order pending, and a successful new offer persists expiry and its event. Verify GETs and rejected accepts leave rows unchanged.
7. Refuse unavailable, suspended, busy, stale/imprecise-location and wallet-blocked Captains at offer and acceptance. Test −1,000 vs −999 fils, age at/beyond 90 seconds, accuracy at/beyond 100 m, and competing suspension and acceptance. Existing suspension refusal stays in effect on an active assignment (D-P54).
8. C2: arrival vs Merchant cancel race; repeat arrival keeps the first time.

**Cross-client live run (isolated DB, local API on 5149):** web live test (Merchant order + Admin private offer through the real API) followed by the Flutter live test (`test/live/api_live_test.dart` extension: Captain goes Available, lists and accepts the offer, reads the active order with goods/fee, re-reads after a fresh session). Flutter widget tests for the current order with goods amount absent / 0 / 12.350.

## 6. Pilot scope and later decisions

- Local C1 uses test orders and foreground location while Available. Flutter loads offers on entry, resume and explicit refresh. The two-minute timer is server-owned.
- Before a field pilot, add operational offer alerts and a way to close a real delivery. Keep D-A57/D-A58 device permission and background behavior in that rollout.
- D-P47 stays open. Settle commission snapshot timing before real acceptances if acceptance is the chosen snapshot point. Any accepted test orders are outside real settlement. D-P46 (public rounds), D-P48 (post-delivery correction) and D-P49 (scheduled exceptions) belong to their respective follow-on slices.
