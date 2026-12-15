# Feature: Admin external captain request «طلب كابتن خارجي» (D-A114)

| | |
|---|---|
| **Decision** | [D-A114, register §1.17](../../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md). Yousef approved it on 2026-12-09 as a new client request |
| **Status** | Approved; design documented; **server not implemented**. The web screen is review-only (sending disabled) |
| **Open points** | D-P58–D-P62 ([open questions](../../decisions/OPEN_QUESTIONS.md)) |
| **Design input** | Omar's proposal (reference only): [`../../backend/proposals/2026-12-08-admin-external-order-contract.md`](../../backend/proposals/2026-12-08-admin-external-order-contract.md). Reconciled with R4 Orders, D-A84, D-A93–D-A96, D-A104–D-A106 and D-A109 |
| **Task record** | [`../../changes/2026-12-09-external-captain-request-design.md`](../../changes/2026-12-09-external-captain-request-design.md) |

## 1. Purpose

A registered Merchant branch sometimes asks SHAHM for a Captain by WhatsApp or phone instead of using the portal. The Admin then creates the order **on that branch's behalf**. From that point it is an ordinary immediate order: it gets the branch's pickup point, the branch's price for the destination area and the normal dispatch.

## 2. Actors and surfaces

| Actor | Surface | Role in this feature |
|---|---|---|
| Admin | Web `/admin/orders/external/new` («طلب كابتن خارجي», live sidebar and dashboard) | Chooses the branch, the customer point, the area and optional details, reviews, then creates |
| Server (Orders, Pricing, Accounts) | `POST /admin/merchants/{merchantId}/delivery-quotes`, `POST /admin/orders/external` (planned) | Checks eligibility, issues the quote, creates the order, audits it and hands it to dispatch |
| Dispatch (not built) | Outbox `order.created` | Same D-A93 rounds from the pickup as Merchant orders |
| Captain | Flutter app | Receives it as a normal offer. What it sees of the exact destination is open (D-P61) |
| Merchant | Web `/merchant/orders` | Visibility and cancellation are open (D-P60); the design keeps the order visible |

## 3. User flow (Admin)

1. Open «طلب كابتن خارجي» from the live sidebar or the dashboard.
2. **Branch:** search the Merchant directory (server search, active branches) and pick one explicitly. A blocked branch shows its reason: «استقبال الطلبات موقوف», «حساب الدخول موقوف», or the pickup point is unavailable or invalid. The pickup comes from the server.
3. **Customer point:** pick a Google Places result or tap the Google map. Without Google there is no other map for this flow, and the screen says so. Then add the address or building details.
4. **Area:** choose a destination area from the branch's orderable areas (covered, active, priced). Choosing it asks the server for a **quote**. The quoted fee is the only fee shown.
5. Confirm «راجعتُ المنطقة» (zone review). Changing the point or the area clears the confirmation.
6. Optional: customer phone, delivery notes.
7. **Review**, then «إنشاء الطلب وإرساله للتوزيع». The first confirm creates one attempt (key + exact body). Every retry replays it until the outcome is known.
8. **Success:** «تم إنشاء الطلب SH-n — بانتظار التوزيع» (never «تم إرسال كابتن»).
   - **Lost answer:** «تعذّر التأكد من حفظ الطلب», then retry the same attempt.
   - **Expired or used quote:** get a new quote, show the review again and use a new key.

Today steps 1–6 work as a review-only preview, and step 7 is disabled.

## 4. Business rules

| # | Rule | Source |
|---|---|---|
| R1 | Only an Admin creates it; the Admin id and time come from the session and the server clock | D-A114, D-A56 |
| R2 | One registered branch = one pickup. The pickup is loaded and snapshotted by the server, never sent by the browser | D-A94 |
| R3 | The branch must be commercially active, its login must be active, and its pickup must be active, valid and not (0,0) | D-A114, D-A94 |
| R4 | The destination area is required and must be orderable for the branch: active along its chain, covered, active positive price | D-A95, `EvaluateOrderingAsync` |
| R5 | The fee is the server quote for (branch, area). It is honored while valid even if the price changes; the browser never sends a fee | D-A104 |
| R6 | The exact customer point is required. It comes from a search result or a map tap, is finite, in range and not (0,0), and is never guessed from text. Address text or building details are required | D-A114 (the Merchant form keeps D-A88) |
| R7 | The Admin confirms the zone review. The server stores the time; there is no geographic containment check | D-A114, D-A94 |
| R8 | The customer phone is optional; when given it is normalized to `07` + 8 digits. Notes are optional, blank = absent | D-A88 phone rule |
| R9 | The order is `instant`, `pending_dispatch`, has origin `admin_external` and a normal `SH-n` number | D-A106 |
| R10 | Creation is idempotent: the same key + same body gives the same order. The same key with another body gives `idempotency_conflict` | D-A56 |
| R11 | Dispatch is the normal pipeline (D-A93 rounds from the pickup, broadcast setting, Admin queue), with no separate loop. Until dispatch exists, the order waits in the Admin queue | D-A93 |
| R12 | Commission, wallet eligibility and privacy are unchanged (D-A84, D-A109, D-A96). The commission snapshot is saved with the order; nothing moves money at creation | D-A114, D-A116; open D-P59 |
| R13 | An audit `order.created` records actor, order, branch and origin, with **no customer data** | D-A114 |
| — | Out of scope: scheduled external orders, several branches per Merchant, customer accounts, payment | D-A114 |

## 5. Validation and error codes (server)

| Field / state | Rule | Code |
|---|---|---|
| `merchantId` | Exists | `not_found` |
| Branch eligibility | Active, login active, pickup valid | `ordering_unavailable` (409, `errors.ordering` = blockers) |
| `quoteId` | Required; belongs to this branch; same area; unused; not expired | `quote_required`, `quote_invalid`, `quote_destination_mismatch`, `quote_already_used` (409), `quote_expired` (409) |
| `destinationAreaId` | Required; orderable for the branch at submit time | `destination_required`, `ordering_unavailable` |
| `destination.latitude/longitude` | Finite, in range, not (0,0) | `destination_point_invalid` |
| `destination.addressText`, `buildingDetails` | At least one non-blank; together ≤ 500 (D-P58) | `destination_address_required`, `destination_address_too_long` |
| `destination.placeId` | Optional, ≤ 300 | `place_id_too_long` |
| `customerPhone` | Optional; `07` + 8 digits after normalization | `customer_phone_invalid` |
| `deliveryNotes` | Optional; ≤ 500 (R4 column; D-P58 open) | `delivery_notes_too_long` |
| `zoneReviewConfirmed` | Must be `true` | `zone_review_required` |
| Key | UUID; same body on replay | `invalid_idempotency_key`, `idempotency_conflict`, `concurrent_update` |

## 6. API contract (planned)

See [`API_CONTRACTS.md` → Admin external captain request (D-A114, planned)](../../backend/API_CONTRACTS.md#admin-external-captain-request-d-a114-planned).

## 7. Data (planned)

The planned migration `OrdersAdminExternalR7` adds **no new table**. It adds six nullable or defaulted columns and one shape check to `orders.orders`. The details are in [`SCHEMA.md` → Planned R7](../../database/SCHEMA.md#planned-r7-ordersadminexternalr7--admin-external-captain-request-d-a114) and [`DATA_DICTIONARY.md` → Planned R7](../../database/DATA_DICTIONARY.md#planned-r7-ordersadminexternalr7--admin-external-captain-request-d-a114).
- `orders.delivery_quotes` is reused unchanged; `created_by_user_id` may now be an Admin.
- `system.idempotency_records` gets the command scope `admin.order.external.create`.
- `system.audit_events` gets `order.created` with origin.

## 8. Acceptance cases

| # | Given | When | Then |
|---|---|---|---|
| A1 | Active branch, orderable area, valid point, confirmed review | Admin creates | `201`, one order `pending_dispatch`, origin `admin_external`, `created_by_user_id` = Admin, fee = quote fee, number `SH-n`, audit without customer data |
| A2 | Same key and body after a lost answer | Retry | Same order (`Idempotent-Replayed: true`), no second order |
| A3 | Same key, different body | Retry | `409 idempotency_conflict`, no order |
| A4 | The price changes after the quote, and the quote is still valid | Create | Order fee = quoted fee |
| A5 | Quote expired | Create | `409 quote_expired`; the web re-quotes, reviews and uses a new key |
| A6 | Quote of another branch, or another area | Create | `validation_failed` (`quote_invalid` / `quote_destination_mismatch`) |
| A7 | Branch commercially stopped, login stopped, or pickup missing/(0,0) | Quote or create | `409 ordering_unavailable` with the blocker; no order |
| A8 | Area not covered, inactive or unpriced | Quote or create | `409 ordering_unavailable` (`destination_not_orderable`) |
| A9 | Point (0,0) or out of range; no address and no building details | Create | `validation_failed` with the field codes |
| A10 | `zoneReviewConfirmed` missing or false | Create | `validation_failed` (`zone_review_required`) |
| A11 | A body with `deliveryFeeFils`, `pickup` or `createdBy` | Create | Unknown fields ignored or refused per R1 conventions; never used |
| A12 | Merchant, Captain or no session | Call either route | `403` / `401`; Admin-only |
| A13 | Dispatch not built | After create | Response `dispatch.state = not_available`. The Admin queue shows the order and nothing says a Captain was requested |
| A14 | Dispatch built | After create | The same D-A93 rounds start from the pickup. A Captain with balance ≤ −1,000 fils is not eligible (D-A109) |
| A15 | Existing Merchant orders | After migration | `origin = merchant_portal`, all external columns NULL, check passes |

## 9. Impact by client

| Client | Change |
|---|---|
| Web (Admin) | Enable step 7 through a new `adminOrders` API module, repository and port (`useWriteAttempt` pattern), plus the quote call on area choice. Keep it on live routes only, with no demo link |
| Web (Merchant) | Only if D-P60 decides visibility: origin label in the list |
| Flutter (Captain) | Only if D-P61 decides: destination point and address in the assigned-order DTO and on the map. Today no change; [`PROJECT_STATUS.md`](../../../mobile_frontend/docs/project/PROJECT_STATUS.md) records it as pending |
| Backend | `Order` columns, `AdminExternalOrderRules`, `AdminExternalOrderEndpoints`, a shared quote issuer, migration R7, integration tests (A1–A15) |
