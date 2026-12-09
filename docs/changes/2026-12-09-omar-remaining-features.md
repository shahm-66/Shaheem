# Omar's remaining features — kept, deferred, ported (D-A113)

- **Date:** 2026-12-09 (Asia/Amman)
- **Branch:** `merge/yousef-omar` (local, uncommitted; nothing committed or pushed)
- **Source:** Omar's commits up to `ee52226` only. His later push (including the revert `0b97c84`) was fetched earlier but not used.
- **Owner approval:** Yousef asked which decisions were still open, then approved my recommendations: «خلص تم اعتمد الذي قلته انت». Register: [§1.16 D-A113](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md). Omar's own decision numbers are not imported.
- **Earlier ports in this series:** [D-A111 Distribution Center](2026-12-09-omar-dispatch-layout.md), [demo wallets](2026-12-09-admin-wallet-write-controls.md#demo-wallets-2026-12-09), [D-A112 Captains nav group](2026-12-09-omar-captains-nav-group.md). Overview: [Omar integration record](2026-12-08-omar-web-interface-integration.md).

## Decisions and results

| Item | Previous | Approved (D-A113) | Done |
|---|---|---|---|
| §3 Captain simulator | `/demo/login` listed «الدخول كـكابتن» per Captain. Omar deleted the simulator, refused Captain demo sign-in and purged Captain sessions | Keep the simulator, because demo orders progress through it. The panel lists Admin and Merchant sign-ins only. Captains are reached through one presenter link «محاكي الكابتن (للعرض)», which has a Captain select and the note «لتقديم مسار الطلب فقط: يعمل الكباتن من تطبيق كابتن شهم على الجوال.». Omar's `useDemoSignIn` refusal and session purge were not taken | `DemoAccountsPanel.tsx`. `/captain` unchanged |
| §4 Live map | Demo map from the local store. Omar's branch called a tracking snapshot | Deferred: it needs a backend `GET /admin/tracking`, which is not built. The demo map is unchanged | No code. Omar's proposal copied as reference input only: [`../backend/proposals/2026-12-06-wallet-location-contracts.md`](../backend/proposals/2026-12-06-wallet-location-contracts.md). Its wallet section is superseded by D-A109/D-A110 and its D-A numbers are Omar's own |
| §5 Demo money | Simulated commission, «أرباح شهم» and ledger | Unchanged. Live money stays server-owned (D-A109/D-A110) | No code |
| §6 Merchant pickup map | OSM `LocationPicker` + Photon on live `/admin/merchants` and the demo merchant form | Google Maps + Places when `VITE_GOOGLE_MAPS_API_KEY` is set. Otherwise OSM + Photon, labelled as such. Tap or search result only, coordinates only, no backend change | See below |

## §6 implementation

- **`features/admin/merchants/GooglePickupMap.tsx`** (from Omar's `ba0687e`/`56655d8`): Google map, tap to choose, non-draggable marker, `focus` pans without choosing, and `onFail` triggers the fallback. It uses our existing `useGoogleMap` and `loadGoogleMaps`.
- **`features/admin/merchants/PickupPointPicker.tsx`** (new, shared): the search field, the map and the «الموقع المحدد» line.
  - With a key: Google Places search through our `createGooglePlaceSearch`, memoised once per mount. A tap gets its address from `reverseGeocode`; a newer choice always wins, and a failed lookup keeps the point.
  - With no key, or after a load failure: `LocationPicker` + Photon, with the note «الخريطة الحالية (OpenStreetMap)…» or «تعذّر تحميل خرائط Google…».
- **`LivePickupFields.tsx` (live) and `MerchantLocationFields.tsx` (demo)** use `PickupPointPicker`. Governorate, area and validation are unchanged. The submitted payload is unchanged: the server still receives coordinates only.
- **`GoogleDestinationMap.tsx`** (external delivery) is now a thin wrapper over `GooglePickupMap`, with its label and marker title unchanged. The external-delivery flow still has no OSM fallback (D-A108 scope).
- **Not changed:** `googleMaps.ts`, `googlePlaces.ts` and `app/maps.ts` keep our API. Omar's `mapProvider` and `searchGooglePlaces` exports were not adopted, and `LocationSearchField` keeps our stale-selection guard, which Omar's version lacked.
- **`vercel.json`:** the Report-Only CSP now allows the Google Maps origins (`maps.googleapis.com`, `places.googleapis.com`, `maps.gstatic.com`, and `*.googleapis.com` / `*.gstatic.com` images). They were missing even for the existing external-delivery map.
- **`.env.example`:** the comment now names the pickup map as well.

## Tests

- **`tests/unit/features/merchant-google-map-2026-12-06.test.tsx`** (ported from Omar and adapted to `googleMapsConfigured` / `createGooglePlaceSearch`), 8 tests:
  - Demo form with Google:
    - a tap sets the point and its address;
    - a failed reverse geocode keeps the point;
    - search goes to Google Places and not Photon, and the result pans the map;
    - a result that cannot be located sets no point;
    - a load failure falls back to OSM.
  - Demo form with no key: OSM + Photon, and Google is never called.
  - Live `LivePickupFields` with a key (Places search + tap + address).
  - Live `LivePickupFields` with no key (OSM + Photon).
- **`tests/unit/infrastructure/google-places-adapter.test.ts`**: Omar's 4 adapter tests (Arabic/JO request, locate on choice only, no invented point, AbortError, reverse geocode null on failure), run against our adapter.
- **`tests/unit/features/use-place-search.test.ts`**: Omar's 3 tests, unchanged. They pass against our hook.
- **`tests/unit/features/review-fixes.test.tsx`**: new D-A113 §3 test. The panel shows only Admin and Merchant sign-ins, and the simulator link signs in as a Captain.

## «طلب كابتن خارجي» entry points (follow-up, 2026-12-09)

Yousef said Omar's «طلب كابتن خارجي» did not show on his side.

**Where it was reachable before this change:** only from the live `/admin` dashboard header, through a button labelled «معاينة التوصيل الخارجي» → `/admin/orders/external/new`. There was no sidebar item and no live Orders page, and nothing in the demo `/demo/admin` linked to it. That is why it does not appear in the local demo version.

**How Omar's version worked at `ee52226` (`d3bd31e`, `56655d8`):**
- It never created an order. «إنشاء الطلب وإرساله للتوزيع» was disabled, because the SHAHM server has no service to create an external order and no dispatch service. There was no demo-store write and no API write; the screen only read the Merchant directory and pricing.
- His demo dashboard «طلب كابتن خارجي» and demo Orders «إنشاء توصيل خارجي» links pointed at `/admin/orders/external/new`. That is the live route, so they were demo → live links, which the 2026-12-07 boundary forbids.
- His `ee52226` `App.tsx` and `ExternalDeliveryPage.tsx` also still contain unresolved merge-conflict markers.
- So there is nothing to port as a working demo route.

**Changed:**
- The live sidebar (`LiveAdminLayout`) gains «طلب كابتن خارجي» (after «التجار») → `/admin/orders/external/new`.
- The live dashboard button is renamed «طلب كابتن خارجي».
- The screen's title is now «طلب كابتن خارجي», with the description «معاينة فقط: … إرسال الطلب غير متاح بعد لأن خادم شهم لا يوفّر إنشاء الطلب الخارجي.».
- Sending stays disabled. Live routes only; no demo link and no demo route.

**Tests:**
- `admin-login`: the sidebar links now include «طلب كابتن خارجي» with its href.
- `admin-external-delivery`: a new test checks that the dashboard and sidebar links both open the screen, which reads «معاينة فقط» and keeps creation disabled.

**Resolved later on 2026-12-09:** Yousef asked for the demo version (D-A115). The demo screen now creates demo orders and dispatches them, and Omar's «طلبات تسجيل الكباتن» dashboard shortcut is on both dashboards. See [Demo version](2026-12-09-external-captain-request-design.md#demo-version-2026-12-09).

## Skipped from Omar's branch (with reasons)

| Item | Reason |
|---|---|
| `docker-compose.yml` | Hard-coded database and pgAdmin passwords (`POSTGRES_PASSWORD: postgres`, `PGADMIN_DEFAULT_PASSWORD: admin`). Not taken. |
| Backend Order classes / `OrdersR4` migration | Clash with Yousef's implemented R4 Order entity and migration. |
| One-step price copy | Conflicts with D-A95 (preview, `fill_missing` default, separate overwrite confirmation). The approved expandable review is already in place. |
| External-delivery split | Already adopted earlier (D-A108 scope, external delivery preview). |
| `tools/refine-project.mjs`, `tools/refine-project.py` | Workspace tooling, not product code. |
| `docs/PROJECT_DOCUMENTATION_AR.md` | Stale Arabic overview, a review dated 2026-11-06 at commit `8c12ea6`, before D-A88–D-A113. For example, it still lets the Captain reject offers, which D-A91 removed, and has Admin creating Captain accounts, which D-A103 removed. The English owning docs are the source of truth. |

## Verification

See the [verification log](../quality/VERIFICATION.md) entry for 2026-12-09 «Omar remaining features (D-A113)».
