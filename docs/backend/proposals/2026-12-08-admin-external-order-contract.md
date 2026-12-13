> **Reference input from Omar, not approved as written (copied 2026-12-09 from his commit `ee52226`).**
> The approved design is **D-A114** ([feature spec](../../project/features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md), [planned contract](../API_CONTRACTS.md#admin-external-captain-request-d-a114-implemented-locally-2026-12-11)). Differences:
> - The fee comes from a **server quote** (D-A104), not a live price with `price_changed`.
> - `origin` is text (`merchant_portal` / `admin_external`), not a smallint.
> - Zone review stores a time; the reviewer is `created_by_user_id`.
> - The field limits are open (D-P58).
> - His D-A107/D-A108 numbers are not this register's. Its references to `orders.orders` as "not created" predate R4.

---

# Proposal — Admin external order: API, persistence, Dispatch handoff and Captain payload (2026-12-08)

**Status:** proposal for the backend owner (Yousef). Not implemented: no backend file was changed in this task.
**Decisions:** D-A107 (Admin external delivery) and D-A108 (exact Google Maps destination for these orders); D-A94 stays (a Merchant is one branch with one pickup point; owner 2026-12-08).
**Source:** owner spec "SHAHM_External_Delivery_Branches_Google_Maps_EN" (2026-12-08). Web side: `web_frontend/src/features/admin/external-delivery/` (creation button disabled until this exists).

## 1. What exists today

| Piece | State |
|---|---|
| `Orders/Domain/Order.cs`, `AdminExternalOrderRules.cs` (D-A107) | Domain classes only; no EF configuration, table, migration or endpoint |
| `orders.orders` | Proposed (R2) in `docs/database/DATA_DICTIONARY.md`; not created |
| Dispatch module | Empty (`Modules/Dispatch/.gitkeep`) |
| Commission / Captain payout | No server calculation (D-A84 rule exists; Finance slice not built) |
| Merchant + pickup | `accounts.merchants` + `accounts.merchant_pickup_locations` with a **unique** `merchant_id` (one pickup per Merchant) |
| Reads used by the web | `GET /admin/merchants`, `GET /admin/merchants/{id}/pricing` |
| Flutter | `ActiveOrder.pickupLocation` (coordinates) and a Google pickup map; **no destination coordinates** (removed under D-A88) |

## 2. Proposed route

`POST /api/v1/admin/orders/external`, Admin policy, `Idempotency-Key` required (same runner as other Admin writes).

**Request: Admin-editable inputs only**

```json
{
  "merchantId": "uuid",
  "destinationAreaId": "uuid",
  "destination": { "latitude": 31.98, "longitude": 35.87, "addressText": "شارع وصفي التل، خلدا", "placeId": "ChIJ…" },
  "buildingDetails": "عمارة 12، الطابق 3",
  "customerPhone": "0791234567",
  "deliveryNotes": "…",
  "zoneReviewConfirmed": true
}
```

Nothing trusted comes from the browser:
- the Admin id and the review time come from the principal and the server clock;
- the fee comes from `MerchantAreaPrice`;
- the origin is fixed to `AdminExternal`;
- the status comes from the lifecycle;
- pickup coordinates are loaded from `merchant_pickup_locations`.

A `branchId` is **not** part of the request while D-A94 holds.

**Validation, all on the server:**
- The Merchant exists, is commercially active and its login is active.
- The pickup point exists, is active and is not (0,0).
- `destinationAreaId` is active along its chain, covered by this Merchant, and has an active positive price; this is the same `orderable` rule as `/pricing`.
- Destination coordinates are finite, in range and not (0,0).
- `addressText` or `buildingDetails` is non-blank, ≤ 500 characters in total (`AdminExternalOrderRules`).
- `customerPhone` is optional; if given, it is normalized and must have 10 digits starting with 07.
- `deliveryNotes` ≤ 1000 characters.
- `zoneReviewConfirmed` must be `true`.
- **No geographic containment check:** areas have no boundaries (D-A94). The server must not claim one.

**Response `201`**

```json
{ "orderId": "uuid", "status": "pending_dispatch", "deliveryFeeFils": 1500,
  "dispatch": { "state": "queued" | "not_available" }, "createdAt": "…" }
```

Order creation and dispatch acceptance are reported separately. Until Dispatch exists, `dispatch.state = "not_available"` and the order waits in the Admin queue. The web must not say a Captain was requested.

**Errors** (problem details): `validation_failed` (field codes), `merchant_not_eligible`, `pickup_not_set`, `destination_not_orderable`, `price_changed` (with the current fee, so the Admin reviews again), `idempotency_conflict`, `forbidden`.

## 3. Persistence (Orders slice migration; review before any shared database)

Add to the designed `orders.orders`:

| Column | Type | Rule |
|---|---|---|
| `origin` | `smallint` NOT NULL DEFAULT 0 | 0 = MerchantPortal, 1 = AdminExternal; existing rows keep 0 |
| `destination_point` | `geography(Point,4326)` NULL | Required when `origin = 1` (CHECK) |
| `destination_address_text` | `text` NULL | Required when `origin = 1`; ≤ 500 |
| `destination_place_id` | `text` NULL | Optional Google Place ID; no raw Google payload |
| `zone_reviewed_by_user_id` | `uuid` NULL, FK `auth.users` | Required when `origin = 1` |
| `zone_reviewed_at` | `timestamptz` NULL | Required when `origin = 1` |

Existing designed columns are reused:
- `merchant_id`, `pickup_location_id`, `pickup_point_snapshot` and `merchant_name_snapshot`;
- `destination_area_id` and `destination_area_name_snapshot`;
- `customer_phone` and `delivery_notes`;
- `delivery_fee_fils` and `created_by_user_id`.

Sync `SCHEMA.md`, `DATA_DICTIONARY.md`, the ERD and `EVOLUTION.md` in the same task (D-A102).

## 4. Dispatch handoff

- Commit the order and an outbox event (`order.created`, origin = AdminExternal) in one transaction. Dispatch consumes the event and starts the existing D-A93 rounds from the **pickup point**.
- There is no separate loop for external orders, no change to radius or timing, and duplicate offers are suppressed by order id.
- If the handoff fails, the order stays `pending_dispatch` and is visible in the Admin queue. Nothing reports a notified Captain.

## 5. Captain payload (Flutter)

Offer and active-order DTOs need these fields for every order that has them:

| Group | Fields |
|---|---|
| Pickup | `merchantName`, `pickupLabel`, `pickupLatitude`, `pickupLongitude` (already in use) |
| Destination (new) | `destinationLatitude`, `destinationLongitude`, `destinationAddressText`, `buildingDetails`, `deliveryNotes` |
| Money | `deliveryFeeFils`, plus the Captain payout **only** from the server's commission snapshot (D-A84/D-A104). No internal commission fields beyond what the app already shows |

Flutter work once the contract exists:
- add destination coordinates to `ActiveOrder` / `CaptainOrderOffer`;
- show pickup and drop-off distinctly on the existing Google map;
- navigate to pickup first, and to the destination after «تم الاستلام».

## 6. Open product decisions (not decided here)

- **Captain payout display:** the rate is server-side and not built. The web shows «بانتظار ربط خدمة العمولة».
- **Several branches per Merchant:** not approved (D-A94 kept 2026-12-08). It would need a new decision, a `merchant_branches` model with a migration/backfill of the current pickup points, and a `branchId` in the request.
