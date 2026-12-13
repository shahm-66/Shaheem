# Admin external captain request «طلب كابتن خارجي» — design (D-A114)

The questions and proposal below capture the 2026-12-09 design. Follow the [2026-12-11 approval](2026-12-11-r7-slice-c-decisions.md) for the current contract and the remaining part of D-P59.

- **Date:** 2026-12-09 (Asia/Amman)
- **Branch:** `merge/yousef-omar` (local, uncommitted; nothing committed or pushed)
- **Owner:** Yousef. He described «طلب كابتن خارجي» as a new client request that was not in the original scope, and asked for it in the feature folders and in the ERD and class diagram, editing them where needed. He then asked for it in the demo, with every addition going to the demo too (see [Demo version](#demo-version-2026-12-09)).
- **Decision:** [register §1.17 D-A114](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md). Open: D-P58–D-P62 ([open questions](../decisions/OPEN_QUESTIONS.md)).
- **Inputs (Omar, ≤ `ee52226`, reference only):**
  - `SHAHM-External-Delivery-Review.md`;
  - `docs/backend/proposals/2026-12-08-admin-external-order-contract.md`, now copied to [`../backend/proposals/`](../backend/proposals/2026-12-08-admin-external-order-contract.md) with a banner;
  - `AdminExternalOrderRules.cs` (500/1000);
  - his screen, already adapted in `features/admin/external-delivery/`.
- **Scope:** design and documentation. No backend endpoint, migration or model change.

## Reconciliation with approved rules

| Omar's proposal | Approved rule it meets | Design choice |
|---|---|---|
| Fee read from the live price; `price_changed` error | D-A104 honored quote | The Admin asks for a **quote for the chosen branch** (`POST /admin/merchants/{id}/delivery-quotes`). The order consumes it, so `orders.quote_id` stays NOT NULL and unique |
| New `orders.orders` columns on a table that did not exist | R4 `orders.orders` implemented | Add only `origin` + 4 destination columns + `zone_review_confirmed_at` (planned R7); everything else is reused |
| `origin smallint` | R4 uses text codes (`order_kind`, `status`) | `origin varchar(20)` ∈ `merchant_portal`, `admin_external`, default `merchant_portal` |
| `zone_reviewed_by_user_id` + `zone_reviewed_at` | `created_by_user_id` already names the Admin | Only `zone_review_confirmed_at` |
| Notes ≤ 1000, address + building ≤ 500 | R4 `delivery_notes varchar(500)` | Keep one notes column at 500; **D-P58** open |
| Exact destination point | D-A88 (no pin on Merchant orders) | Required only for `admin_external`. The Merchant form is unchanged. What the Captain sees is open (**D-P61**) |
| Commission/payout "pending" | D-A84 (moment D-P47), D-A109 eligibility | No special case; who pays and collects is **D-P59** |
| Dispatch handoff by outbox | D-A93 | Same pipeline, no separate loop; `dispatch.state = not_available` until Dispatch exists |
| Customer phone optional | Phone rule (`07` + 8 digits) | Same rule; blank = absent |
| Order numbers | D-A106 | Same `SH-n` sequence |
| Privacy | D-A96 | Unchanged. Merchant visibility of these orders is **D-P60** |

## Design summary

- **API (planned):**
  - `POST /api/v1/admin/merchants/{merchantId}/delivery-quotes`;
  - `POST /api/v1/admin/orders/external`, with `Idempotency-Key` and command `admin.order.external.create`;
  - the full request, response and errors are in [`API_CONTRACTS.md`](../backend/API_CONTRACTS.md#admin-external-captain-request-d-a114-implemented-locally-2026-12-11).
- **Database (planned R7 `OrdersAdminExternalR7`, `orders.orders`):**
  - new columns `origin`, `destination_point`, `destination_address_text`, `destination_building_details`, `destination_place_id`, `zone_review_confirmed_at`;
  - checks `ck_orders_origin` and `ck_orders_admin_external_shape`;
  - index `ix_orders_origin_created_at`;
  - no new table or FK; 29 tables, 208 columns, 53 FKs after R7.
- **Classes (planned):**
  - `AdminExternalOrderEndpoints`, `CreateAdminExternalOrderRequest`, `AdminExternalDestinationDto`, `AdminExternalOrderDto`;
  - `AdminExternalOrderRules` and `OrderOrigins`;
  - new `Order` members;
  - a shared `DeliveryQuoteIssuer` extracted from `MerchantOrderEndpoints.QuoteAsync`;
  - a `merchant_login_inactive` blocker in `EvaluateOrderingAsync` for Admin calls;
  - on the web: `AdminExternalOrdersPort` + `adminOrders` API module + repository.

## Files changed (design)

- Register §1.17 (D-A114, D-P58–D-P62), [`../decisions/OPEN_QUESTIONS.md`](../decisions/OPEN_QUESTIONS.md), [`../decisions/INDEX.md`](../decisions/INDEX.md).
- Feature spec (new): [`../project/features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md`](../project/features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md), linked from [`../project/OVERVIEW.md`](../project/OVERVIEW.md) and the mobile `PRODUCT_OVERVIEW.md` §3.9a.
- [`../backend/API_CONTRACTS.md`](../backend/API_CONTRACTS.md) (planned section) and [`../backend/proposals/2026-12-08-admin-external-order-contract.md`](../backend/proposals/2026-12-08-admin-external-order-contract.md) (reference copy).
- Database: [`SCHEMA.md`](../database/SCHEMA.md), [`DATA_DICTIONARY.md`](../database/DATA_DICTIONARY.md), [`RELATIONSHIPS_AND_CONSTRAINTS.md`](../database/RELATIONSHIPS_AND_CONSTRAINTS.md), [`BUSINESS_TRANSACTIONS.md`](../database/BUSINESS_TRANSACTIONS.md), [`EVOLUTION.md`](../database/EVOLUTION.md), [`diagrams/ERD.md`](../database/diagrams/ERD.md) (planned R7 mermaid).
- Editable diagrams, each with a new linked page from 00 START, written by script:
  - [ERD](../backend/diagrams/SHAHM_DATABASE_ERD_2026-12-05_R4_1_AUTH_R1.drawio): «External captain request · planned storage (D-A114)», 17 pages now;
  - [Class Diagram](../backend/diagrams/SHAHM_BACKEND_CLASS_DIAGRAM_2026-12-05_R4_1_AUTH_R1.drawio): «External captain request · planned design (D-A114)», 136 pages now;
  - XML parsed as well-formed; not opened in draw.io. [`diagrams/README.md`](../backend/diagrams/README.md) updated.
  - The generated `erd/SHAHM_DATABASE_IMPLEMENTED_*` files are generated from a migrated database. They are not touched, because R7 does not exist yet.
- Mobile impact: [`PROJECT_STATUS.md`](../../mobile_frontend/docs/project/PROJECT_STATUS.md) §0.8 (no Flutter change until D-P61).

## Open questions for the owner

D-P58 field limits · D-P59 money (commission, who pays and collects, goods amount) · D-P60 Merchant visibility and cancel · D-P61 Captain view of the exact destination · D-P62 origin label outside Admin.

<a id="demo-version-2026-12-09"></a>
## Demo version (2026-12-09)

Yousef: «خليها تظهر بال Demo وأي إضافة بتنضاف تضاف في ال Demo». This became the standing rule **D-A115** (register §1.18). In the same request he asked for Omar's «طلبات تسجيل الكباتن» shortcut.

**Where to see it.** Branch `merge/yousef-omar`, local and uncommitted. Open `/demo/login` and sign in as Admin. The dashboard header shows «طلب كابتن خارجي», «إضافة تاجر» and «طلبات تسجيل الكباتن». The Orders page shows «إنشاء توصيل خارجي». The «الكباتن» group in the sidebar adds «طلبات تسجيل الكباتن».

**Demo «طلب كابتن خارجي»** (`/demo/admin/orders/external/new`):
- The Admin picks an active Merchant. The pickup is that branch's stored point.
- The Admin picks the customer point from a search result or a map tap. This uses Google when a key is set and OSM/Photon otherwise, through the same `PickupPointPicker` with customer labels.
- The Admin enters building details, picks a covered and priced area (the fee shows from the Merchant's price for it), confirms the zone review, and may add a phone and notes (≤ 500).
- The Admin then reviews and confirms.
- Store `createExternalOrder` re-checks everything (codes `destination_point_invalid`, `destination_address_invalid`, `no_area`, `zone_review_required`, `customer_phone_invalid`, `delivery_notes_too_long`, `fee_changed`, `merchant_inactive`). It creates one immediate `SH-n` order with `origin: 'admin_external'` and `externalDestination`, and sends it to normal demo dispatch: public rounds when broadcast is on, the Admin queue otherwise.
- A Captain accepts it in the simulator like any order. The D-A84 commission is snapshotted at acceptance.
- The order details drawer shows «مصدر الطلب» and the exact point (Admin only).
- Open points stay as the conservative defaults, labelled on the page with `OpenDecision`. D-P59: no goods amount, normal commission. D-P61: the Captain is not shown the point.

**Live.** `/admin/orders/external/new` stays review only, because the server has no endpoint. The notes limit is now 500 in both versions (D-P58 handling).

**Registration shortcut and demo queue.**
- From Omar's `ee52226` dashboard (`UserCheck`, outline, after «إضافة تاجر»). Live dashboard header: «طلبات تسجيل الكباتن» → `/admin/captain-registrations`.
- Demo: new `/demo/admin/captain-registrations` over `registrationRequests` in the demo store (migrated to `[]` for older saves). New requests come from the presenter tool «أدوات العرض» → «طلب تسجيل كابتن», which stands in for the Captain app.
- Approve creates the offline demo Captain. Reject creates nothing. A repeat changes nothing.

**Demo-parity audit of today's work.** All of these were already in the demo:
- D-A110 wallet recharge and debit.
- D-A111 three-column dispatch.
- D-A112 «الكباتن» group.
- D-A113 Google pickup map and simulator link.

No other gaps found.

**Superseded tests.** Three tests asserted that the demo had no «طلبات تسجيل الكباتن» link (2026-12-07 boundary). They now assert that the link exists and points to the demo route only. The real/demo boundary checks are unchanged.

**Files.**
- Domain and application:
  - `domain/types.ts`: `origin`, `ExternalDestination`, `DemoCaptainRegistration`.
  - `application/data.ts`.
  - `application/store.ts`: `createExternalOrder`, `submitCaptainRegistration`, `decideCaptainRegistration`.
  - `application/externalDelivery.ts`: `externalDestinationError`, notes 500.
  - `infrastructure/seed.ts` and `infrastructure/browserState.ts`.
- Screens and components:
  - `features/admin/external-delivery/DemoExternalDeliveryPage.tsx`.
  - `features/admin/captain-registrations/DemoCaptainRegistrationsPage.tsx`.
  - `features/demo/DemoRegistrationSection.tsx` and `DemoControlsDrawer.tsx`.
  - `features/admin/merchants/PickupPointPicker.tsx` (labels, `onAddress`) and `LocationPicker.tsx` (labels).
  - `OrderDetailDrawer.tsx`, `OrdersPage.tsx`, `dashboard/DashboardPage.tsx`, `AdminLayout.tsx`, `live/LiveAdminDashboard.tsx`, `app/App.tsx`.
- Tests:
  - `external-order-demo-2026-12-09.test.ts` (5).
  - `captain-registration-demo-2026-12-09.test.ts` (4).
  - `demo-external-request-2026-12-09.test.tsx` (3).
  - `demo-captain-registrations-2026-12-09.test.tsx` (1).
  - One live quick-action test in `admin-external-delivery.test.tsx`.
  - Migration assertion.
