# Captain wallet debit, live map from the server, web Captain portal removed (D-A104–D-A106) — 2026-12-06

**Owner decisions (2026-12-06, Asia/Amman)**, from the prompt "SHAHM_Wallet_Debit_Google_Maps_Backend_Integration_Prompt", are recorded in [register §1.9](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md):

- **D-A104**
  - Every money operation is server-side only.
  - Admin recharge (+) is at most **5 JOD per transaction**.
  - Admin debit (−) cannot exceed the balance, and a manual debit is not revenue.
  - Revenue and commission come only from the server.
  - Partly supersedes D-A84 (the recharge-limit clause).
- **D-A105**
  - The live map shows only Available Captains without an active order, at server positions.
  - Google Maps is used when a key is configured; OpenStreetMap otherwise.
- **D-A106**
  - The web Captain portal is removed; Captains use the Flutter app.

**Status:** web implemented and verified locally. Not committed, not pushed and not deployed. **No backend file was edited.** The backend routes are a [proposal](../backend/proposals/2026-12-06-wallet-location-contracts.md) for the backend owner. Until they exist, the web says the service is not connected and never shows a success.

## What changed (web_frontend)

### Wallets — `/admin/wallets` «محافظ الكباتن»

- **Server-only screen.**
  - It sits behind `features/admin/backend/BackendAdminGate.tsx`, which gives the same states as the registration review: not configured, restoring, sign-in, then the session bar.
  - It has no demo data.
- **Per-row actions:** (+) «شحن المحفظة» and (−) «خصم من المحفظة». The debit is disabled when the balance is ≤ 0.
- **One dialog** (`wallets/WalletOperationDialog.tsx`) runs this flow:
  1. amount;
  2. review (current balance, amount, expected balance);
  3. confirm;
  4. one server call with an `Idempotency-Key`.

  The key is kept after a lost answer, so a retry reuses it; after a definitive refusal a new key is issued. The balance shown afterwards is `balanceAfterFils` from the server, and the list is then re-read. There is no «مرجع السبب» field.
- **Layers:**
  - port and input rules: `application/captainWallets.ts` (`MAX_RECHARGE_FILS`, `rechargeAmountError`, `debitAmountError`, `previewBalance`);
  - API module: `infrastructure/data/api/modules/wallets/captainWalletsApi.ts`;
  - repository: `infrastructure/data/repositories/captainWalletRepository.ts` (404/405/501 → `not_available`);
  - wiring: `app/backend.ts` (`wallets?`).
- **Removed browser money:**
  - `application/walletLedger.ts`;
  - the store actions `rechargeWallet` and `setCommissionRate`;
  - the commission snapshot at acceptance and commitment;
  - the settlement at delivery;
  - `RechargeDialog`;
  - the balance column and recharge action on Captains and the Captain drawer (they now link to `/admin/wallets`).
- **«أرباح شهم»** (`RevenueCard`) and **«إعدادات العمولة»** show «بانتظار ربط الخدمة». The settings keep a labelled preview calculator only. The order drawer says the commission is calculated on the server.

### Live map — `/admin/map`

- **Server-only, behind the gate.** It reads `GET /admin/tracking` (proposed) once a minute, plus a manual refresh. Port, filtering and stale handling are in `application/captainLocations.ts` (`liveMapCaptains`).
- **Who is shown:** active, Available Captains with no active order and a valid, non-(0,0) position. A sample older than 90 s is listed as «موقع متأخر» and not pinned.
- **Removed:**
  - the simulated reports (`application/locationReports.ts`);
  - `LiveMapStats`, `CaptainDetailsPanel` and `MapLegend`;
  - the Captains-table «فتح الموقع على الخريطة» action.
- **Google Maps adapter:**
  - `infrastructure/maps/googleMaps.ts` loads the script once (`language=ar`, `region=JO`) and is re-exported from `app/maps.ts`;
  - `shared/components/map/useGoogleMap.ts`;
  - `live-map/LiveCaptainsMap.tsx` uses Google when `VITE_GOOGLE_MAPS_API_KEY` is set and falls back to OpenStreetMap on failure.
  - Configuration: `@types/google.maps` (dev), `.env.example`, and the CSP report-only origins in `vercel.json`.

### «إضافة تاجر» pickup map on Google Maps (prompt §12)

- `features/admin/merchants/MerchantLocationFields.tsx` switches provider:
  - **with a key:** `GooglePickupMap` (tap to choose, marker shows the choice, no separate pin button) plus Google Places (New) search through the same `LocationSearchField`;
  - **without a key, or if Google fails to load:** the current OpenStreetMap map and Photon search, labelled «الخريطة الحالية (OpenStreetMap)», never presented as Google.
- A tap also fetches the Google address (`reverseGeocode`). A failure keeps the coordinates and says so.
- A search result Google cannot locate sets no point and shows an error.
- **Search port:** `PlaceCandidate` / `PlaceSearcher` in `infrastructure/placeSearch.ts`, so a provider can resolve the point only when a result is chosen. The Google adapter is `infrastructure/maps/googlePlaces.ts`, exposed via `app/maps.ts`.
- **Loader:** the script now loads `libraries=places`. `useGoogleMap` returns the loaded API, so markers no longer use the `google` global.
- **Configuration:** CSP adds `places.googleapis.com`. `.env.example` lists the APIs to enable: Maps JavaScript, Places (New), Geocoding.
- **Saved data:** only coordinates are saved. The stored address label still comes from Governorate + Area (current data model; no new field). No default point is ever sent, and merchant registration stays independent of delivery areas.

### Admin sidebar: «الكباتن» group (prompt §15)

- «الكباتن» is now one expandable group with two children on their existing routes:
  - «قائمة الكباتن» → `/admin/captains`;
  - «طلبات تسجيل الكباتن» → `/admin/captain-registrations`.
  
  The registration page no longer has a separate top-level item.
- **Behaviour:**
  - The parent only expands and collapses (`aria-expanded` / `aria-controls`, chevron).
  - It opens by itself when a child route is active; the active child gets `aria-current`, and the collapsed parent gets a light tint.
  - Children are indented and stay inside the sidebar on phones.
- **Code:** `shared/components/layout/NavGroup.tsx` (new `ShellNavGroup` item kind), `AppShell.tsx` and `AdminLayout.tsx`.
- **What did not change:** routes, guards and permissions.

### Architecture audit (prompt §13)

The read-only audit of web and backend is in [`../quality/ARCHITECTURE_AUDIT_2026-12-06.md`](../quality/ARCHITECTURE_AUDIT_2026-12-06.md).

- **Web:** layers compliant, 0 import cycles, 0 orphan files.
- **Backend:** structurally a modular monolith, but with Accounts ↔ Finance/Tracking read cycles, one cross-module `Infrastructure` use and no architecture tests. These are reported to Yousef, not changed.

### Captain web portal removed

- **Deleted:** `features/captain/` and the `/captain` route.
- **Sign-in refused:** `useDemoSignIn` refuses Captain accounts with «حسابات الكباتن تعمل من تطبيق كابتن شهم على الجوال، وليس من الموقع.». The rule is in `application/webPortal.ts`.
- **Saved sessions:** a saved Captain session is dropped (`infrastructure/session.ts`), and `homePathFor(captain)` goes to `/login`.
- **Demo panel:** the Captain row is removed.
- **What stays:** Captain accounts, data and Admin management.

## Not done

- **Customer-location map** in the Merchant request form. It conflicts with D-A88 (pin removed) and D-A94 (areas have no boundaries to validate a pin against), so it awaits an owner decision.
- **Backend routes** for recharge/debit, tracking and finance reads. These are proposed only.

## Mobile impact

None. The Flutter app already reads balances and posts locations through the server. [`PROJECT_STATUS.md`](../../mobile_frontend/docs/project/PROJECT_STATUS.md) needs no change.

## Verification (2026-12-06, local)

- **Type-check:** `npx tsc --noEmit -p .` is clean.
- **Tests:** `npx vitest run` gives 781 passed and 2 skipped (49 files). The new tests are:
  - `tests/unit/application/wallet-location-2026-12-06.test.ts` (18): wallet rules, API/repository mapping, live-map filtering, Google loader;
  - `tests/unit/features/wallets-live-map-2026-12-06.test.tsx` (9): wallet page and dialogs, live map page, Captain web sign-in refused;
  - `tests/unit/features/shells-settings.test.tsx` (+2): «الكباتن» group expands and collapses, each child once on its route, auto-expanded with the active child;
  - `tests/unit/features/merchant-google-map-2026-12-06.test.tsx` (10): Google map tap + address, reverse-geocode failure, Places search + locate, unlocatable result, load failure → fallback, no key → current map, adapter calls.
  - Older tests that asserted browser money or the Captain portal were updated or removed.
- **Coverage:** 94.59% statements, 91.37% branches, 94.91% functions, 96.51% lines.
- **Backend build:** `dotnet build` passes (read-only check). Integration tests were not run: no `SHAHM_TEST_POSTGRES`.
- **Not run in a browser with a real Google key:** none is configured on this machine. The Google paths are covered by tests with a fake `google.maps`.
- **Build:** `npm run build` passes. The existing chunk-size warning remains.
