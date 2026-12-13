# Google Maps audit: external navigation only, location contracts, data retention

> **Later status (2026-12-14):** this work is now committed and on GitHub in `723fcd3`. It is still not deployed. The text below describes 2026-12-13.

Date: 2026-12-13. State: implemented, local and test only, **uncommitted**. Source: the owner's "SHAHM Google Maps audit and implementation handoff". Decision: [D-A123](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md). New open question: [D-P65](../decisions/OPEN_QUESTIONS.md). OTP is out of scope. D-P59 stays open for both who pays and who receives the external delivery fee.

**Release blocker.** Points and addresses chosen through Google are stored with no recorded source and no deletion date. D-P65 must be decided before real orders ([details](#4-google-derived-data-we-store)).

## 1. What changed

| Area | Before | Now |
|---|---|---|
| Captain app | Adapter for an embedded Google map, a route/ETA placeholder and a captain-position line. The map was never shown with a key | No map in the app. «فتح في خرائط Google» opens the Google Maps app with driving directions to the merchant |
| Order without a usable pickup point | The app rejected the whole response; the server answered 500 for an empty stored point | The order stays visible, the button is disabled and the page explains why. «تحديث» reads the order again |
| Cached answers | Only session and registration routes sent `no-store` | Every `/api/v1` route that runs sends `Cache-Control: no-store` |
| Web, refused Google key | Google's own error box stayed on the page | The Merchant picker switches to OpenStreetMap. The external request says the map is unavailable |

This task added no endpoint, table, column, migration or request. The address lookup endpoint came later the same day ([task](2026-12-13-point-address-lookup.md)).

## 2. Map use cases

| Use case | Actor, screen | Stage | Point: source → storage | Read and refresh | When it fails | Who sees it | State |
|---|---|---|---|---|---|---|---|
| Merchant pickup picker | Admin, `/admin/merchants` | Create or edit a branch | Google Places result or map tap; OpenStreetMap/Photon without a key → `accounts.merchant_pickup_locations.pickup_point` | `GET /admin/merchants/…`, on opening | Falls back to OpenStreetMap | Admin; assigned Captain through the order | Exists. Refusal handling fixed |
| External order destination | Admin, `/admin/orders/external/new` | Order creation | Google result or tap → `orders.orders.destination_point`, address text, place ID | Returned to the assigned Captain only after `picked_up` | Says it is unavailable. No other map, by design (D-A108) | Admin at entry; assigned Captain after pickup | Exists. Refusal handling fixed |
| Pickup navigation | Captain, `/current-order` | `accepted`, `heading_to_pickup` | Order snapshot `orders.orders.pickup_point_snapshot` | `GET /captain/orders/active`. **No request on tap** | Localized message for no point, no app or failed launch | Assigned Captain | Changed to external only (D-A123) |
| Location reporting and eligibility | Captain, foreground, while Available | Before an offer, at offer and at acceptance | Device GPS → `tracking.captain_latest_locations` (one row per Captain) | `PUT /captain/location` every 30 s | Captain is not eligible. A live trip is never cancelled | Admin sees distance and age, not the point | Exists, unchanged |
| Customer navigation | Captain | After pickup | Exact external destination only | — | — | — | **Deferred** |
| Admin live tracking | Admin | — | Latest fix | No route | — | — | **Deferred** |
| Merchant tracking | Merchant | Pickup leg only (D-A96) | Latest fix | No route | — | — | **Deferred** |

Tests for each row are in [section 6](#6-checks).

**Why the three are deferred**

- **Customer navigation:** the server has no pickup confirmation. Arrival alone must not release the exact destination (D-A116), so there is no moment at which navigation would be allowed. Ordinary orders have an area only, never a customer point.
- **Admin live tracking:** there is no Admin read of a Captain's point, and D-A113 §4 deferred it. It needs a contract, a refresh rate, a stale-fix rule and a retention rule.
- **Merchant tracking:** D-A96 allows it only until pickup and requires it to stop at pickup. With no pickup transition, the server could not stop it at the right time.

**The old in-app map.** Removed from code: the map widget, route and position placeholders, their Cubit inputs, the native key setup, and the packages `google_maps_flutter` and `google_api_headers` (14 packages with their dependencies; no other package changed version). The `google.navigation` and `comgooglemaps` declarations, location permissions and GPS reporting stay. Old decisions keep their text and are marked superseded.

## 3. Endpoints and tables

| Route | New or existing | Table |
|---|---|---|
| `GET /captain/orders/active`, `GET /captain/orders/{orderRef}` | Existing; `pickup` may now be `null` | `orders.orders`, `orders.order_assignments` |
| `POST /captain/offers/{offerId}/accept`, `POST /captain/orders/{orderRef}/arrival` | Existing; same nullable `pickup` | Same |
| `PUT /captain/location` | Existing, unchanged | `tracking.captain_latest_locations` |
| `POST /admin/merchants`, `PATCH /admin/merchants/{id}/pickup` | Existing, unchanged | `accounts.merchant_pickup_locations` |
| `POST /admin/orders/external` | Existing, unchanged | `orders.orders` |
| `POST /admin/point-address-lookups` | Added later the same day (D-A124, [task](2026-12-13-point-address-lookup.md)) | None |
| New tables | **None** | — |

**Verified on PostGIS:** points are `geography(Point,4326)`, longitude is X and latitude is Y. Current writes refuse out-of-range values and (0,0). There is no geofence (D-A94).

**Gap found and fixed:** `pickup_point_snapshot` has no database check. An empty legacy point made the active order, acceptance and arrival answer 500. All of them now return the order with `pickup: null`. Current writes cannot create such a point, so no migration was needed.

**Privacy:** offers carry no point. Replays after the assignment ends carry no customer data and no exact destination, but still include the merchant's pickup point. The Admin Merchant directory includes branch points, which are business addresses, for at most ten rows.

**Measured:** one `GET /captain/orders/active` runs two SQL statements, the session check and one order row. A tap on the button sends nothing to SHAHM or Google's APIs.

**OpenAPI and Swagger:** the generated document and `/swagger` were opened on an isolated API. Operation ID, tag, summary, Bearer, schemas, problem codes and `Idempotency-Key` are present on every route above and are now covered by a test. Swagger stays off in Staging.

## 4. Google-derived data we store

| Data | Where | Source | What Google's pages say (read 2026-12-13) |
|---|---|---|---|
| Pickup point | `accounts.merchant_pickup_locations`, copied to each order | Places result, map tap or OpenStreetMap. **Source not recorded** | Places/Geocoding coordinates: up to 30 consecutive days, then delete |
| External destination point | `orders.orders` | Places result or map tap. **Source not recorded** | Same |
| External address text | `orders.orders` | Places name and address, or the address lookup of a tapped point; the Admin cannot see which | Not to be stored beyond the terms |
| External place ID | `orders.orders` | Places result | May be stored without a time limit |

Policies: [Places](https://developers.google.com/maps/documentation/places/web-service/policies), [Geocoding](https://developers.google.com/maps/documentation/geocoding/policies). The rule for a point the Admin taps on a Google map is **unknown**: the service-specific terms could not be read in full. This is not legal advice.

**Proposed plan (D-P65, not approved, nothing built)**

1. Record the source of every point and address: Places, geocoding, map tap, OpenStreetMap, or entered by hand.
2. Keep the place ID. Delete or replace Google coordinates and addresses within 30 days, including the copies on orders.
3. For branches, replace the Google point with one the Merchant confirms independently, such as a device fix at the store.
4. Choose how long the address of a finished order is kept (also D-P50).
5. The client confirms the terms for a tapped point with Google or a lawyer.

Until then, use synthetic orders only.

## 5. Accounts and keys

| Item | Owner | State |
|---|---|---|
| Maps Demo Key for local tests | The developer's personal Google account (approved) | In the git-ignored `web_frontend/.env.local`. Works for the map, search and server address lookup |
| Production Maps projects, browser key, billing, quotas | The client | Not created |
| Google Play publishing account | The client | Not used |

The [Demo Key](https://developers.google.com/maps/billing-and-pricing/demo-key-setup) is for prototypes: 100 requests a day per API, then it pauses, with no charge. It supports Geocoding **v4** but refused the browser geocoder (v3), so the server looks addresses up ([D-A124](2026-12-13-point-address-lookup.md)). Setup: [local runbook](../backend/LOCAL_DEVELOPMENT.md#maps). The Captain app needs no key.

## 6. Checks

| Check | Result |
|---|---|
| Backend, disposable PostGIS | **315 passed** |
| Web tests, types, build | **1214 passed, 5 skipped**; types and build OK |
| Flutter | `flutter analyze` clean; **1239 passed, 2 skipped** |
| Android emulator, real Google Maps app | The button's link opened Google Maps. With Maps disabled, the app reported it as unavailable |
| iOS simulator | App built and started. Google Maps is not installed there: the system accepted the scheme and reported no app |
| Real Google, made-up key | Refusal arrives about 0.5 s after the script loads; both screens then show their fallback |
| Plain Backend build | Blocked by the existing advisories NU1902 and NU1903 |
| Plain Android build | **Fails, before this task too:** `permission_handler_android` needs compile SDK 37. The emulator test used a temporary copy with that check off |

The device checks called the real launcher from a small test app, with a fixed point. The order page itself was tested with widget tests.

**Mocks, not Google:** quota errors were tested with stand-ins only.

### Demo Key check on the local Web app

Done 2026-12-13, after the key was added to `web_frontend/.env.local`, on an isolated `http://localhost:5199` and API. An earlier attempt the same day was blocked because the file had no key.

| Behaviour, with real Google | Merchant pickup picker | External-order destination |
|---|---|---|
| Map drawn by Google | Works | Works |
| Click places the marker and sets the point | Works | Works |
| Search suggestions, and choosing one | Works | Works |
| Address of a clicked point | Works, through the SHAHM API (D-A124) | Works, through the SHAHM API (D-A124) |

The browser's `google.maps.Geocoder` was refused with this key, so the server now looks the address up with Geocoding v4. [Counts, sizes and limits](2026-12-13-point-address-lookup.md).

## 7. Not done, and what is needed

- **Real Google:** behaviour when the daily quota runs out. It was not used up on purpose.
- **Physical phones:** Google Maps on an iPhone, and returning to the order from Maps.
- **Android:** `url_launcher` cannot force a specific app, so another app that handles `google.navigation` could open.
- **Before production:** D-P65, the client's Google projects, a key restricted by site and API, quotas and alerts, and D-P59.
- **Android compile SDK:** needs a separate approved change.
