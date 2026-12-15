# Web implementation status (2026-12-13)

**Git state (2026-12-14):** all Web work below is committed and on GitHub in `723fcd3`, except the 2026-12-14 entries marked uncommitted. Nothing is deployed. [Record](../../changes/2026-12-14-documentation-status-and-history-corrections.md).

**Pickup source sent (2026-12-15, [record](../../changes/2026-12-15-local-safety-order-write-guard-and-pickup-source-fix.md), D-A129).** The picker reports the provider of each chosen point and the live create/edit forms send it; an unchanged loaded point is sent without one. Saves work again where the source is permitted (OpenStreetMap/Photon, i.e. without a Google key); a Google-picked point is refused by the API (D-P65) with its own message. No layout, label or route change; the only new text is that refusal message and the field message for a missing source. Web **1325 passed, 6 skipped**.

**Pickup source required by the API (2026-12-15, [record](../../changes/2026-12-15-deployment-threat-model-and-pickup-provenance.md), D-A128).** No Web change in that task. The live Admin pickup forms (`LivePickupFields`, Merchant creation) do not send the new required `source`, so live pickup saves now answer `400 pickup_source_required`; the follow-up must send the picker's actual source (Google results and Google-map taps are refused while D-P65 is open). Demo screens are unaffected.

**Slow demo chunk (2026-12-15, [record](../../changes/2026-12-15-b1-layered-real-order-gate-and-stabilization-follow-up.md#f5--unobserved-failure-versus-the-fix)).** `demo-lazy-slow-chunk.test.tsx` delays the demo chunk on purpose and `npm run test:demo-repeat` runs the demo-route files five times shuffled; no app change. The API's `403 orders_not_enabled` now applies everywhere except local synthetic mode (D-A127).

**Lazy demo tests (2026-12-15, after Codex's review, [record](../../changes/2026-12-15-corrective-stabilization-after-codex-review.md#f5--lazy-demo-tests-made-deterministic-medium)).** Test files that open demo routes load the demo chunk once (`tests/unit/features/demoChunk.ts`) and wait for their screen with `findBy…`; no app change. The API's new `403 orders_not_enabled` (order creation and private offers outside local environments) shows the generic failure for now. Default-parallel coverage: **1320 passed, 6 skipped**, twice.

**Demo split and clock scope (2026-12-15, uncommitted, [record](../../changes/2026-12-15-stabilization-and-production-readiness.md#9-web-bundle-and-demo-clock-phase-81)).** Every demo screen loads from one lazy chunk (`src/app/demoPages.ts`); `DemoRuntime` is the layout of the demo routes and owns the one-second demo clock and store sync, so real screens no longer touch localStorage every second. Main JS 999,526 → 715,159 bytes (gzip 282,120 → 208,466). Same routes, screens and texts. Web tests **1320 passed, 6 skipped**. No real-browser check (no browser connected).

**Live Delivery Areas (D-A125, 2026-12-14, uncommitted).** `/admin/areas` on the Catalogue API, with a nav entry after «الكباتن». The demo page and the live page share one screen and dialogs; the demo keeps its store, static governorates and saved-routes card. The live bundle is planned by the server's preview. Rendered markup of the header, filters and table is identical to the demo's for the same data. `npm test` → **1297 passed**, 6 skipped (one is the new opt-in live test, skipped without a server). [Task](../../changes/2026-12-14-delivery-areas-governorates-live-integration.md).

**Address of a tapped point (D-A124, 2026-12-13).** Both Admin map pickers ask the SHAHM API instead of the browser geocoder. Quick taps make one request, and a failure keeps the point with a retry. Checked with the real Demo Key. `npm run coverage` → **1259 passed**, 5 skipped. [Task](../../changes/2026-12-13-point-address-lookup.md).

**Refused Google key (2026-12-13).** Google reports a refused key after the map loads. The Merchant picker now switches to OpenStreetMap and the external request says the map is unavailable. A valid key was [checked later](../../changes/2026-12-13-point-address-lookup.md). **1214 passed**, 5 skipped. [Task](../../changes/2026-12-13-google-maps-audit-and-navigation.md).

**Captain number, status order and Merchant alignment (D-A120–D-A122, 2026-12-13).** «رقم الكابتن» comes first in the live and demo lists and is searchable. Operational status comes before account status. Create and rename explain when they are unavailable. Password fields have no insertion button. `npm run coverage` → **1209 passed, 0 failed, 5 skipped** (the opt-in live tests). Needs an API with R8. [Task](../../changes/2026-12-13-admin-merchant-captain-number-password-ui.md).

**Captain and Merchant lists by name (D-A119, 2026-12-13).** The server sorts them; no Web behaviour changed. `npm run coverage` → **1200 passed**, 5 skipped. [Task](../../changes/2026-12-13-directory-name-order.md).

**Economical search and session fixes (2026-12-13).** Search fields ask only when useful and cancel old requests. Late answers, two tabs and sign-out with an expired token are handled. `npm run coverage` → **1200 passed**, 5 skipped. [Task](../../changes/2026-12-13-query-search-and-sessions.md).

**Smaller reads (2026-12-13).** The dashboard count, Merchant drawer, external order area list, copy review and offer candidates ask only for what they show. `npm run coverage` → **1174 passed**, 5 skipped. [Task](../../changes/2026-12-13-api-efficiency-reads.md).

**Server pagination (D-A119, 2026-12-13).** Every live Admin and Merchant table shows numbered pages of ten from the server, with search and filters applied there. `npm run coverage` → **1161 passed**, 5 skipped. [Task](../../changes/2026-12-13-server-table-pagination.md).

**Live Captain management (2026-12-13).** `/admin/captains`: details drawer, edit, password reset, rating, suspend and reactivate, on the local/test API. Recharge, live map and completed deliveries are placeholders. `npm test` → **1138 passed**, 5 skipped. [Task](../../changes/2026-12-13-admin-captain-management.md).

**Password symbol (D-P53, 2026-12-13).** New passwords need `_` instead of `ـ`, live and demo. The «_» button appears only on new-password fields. Older passwords still sign in. [Task](../../changes/2026-12-13-password-underscore-correction.md).

**Password review fixes (2026-12-13).** The demo no longer saves passwords, and old saved ones are removed at first load. Requests that carry a password refuse redirects. [Task](../../changes/2026-12-13-password-review-docs-and-diagrams.md).

**Password policy (D-P53, D-A118, 2026-12-12).** One rule for every new password, live and demo. [Task](../../changes/2026-12-12-password-policy-and-confidentiality.md).

**Slice C and R7 (2026-12-11, review fixes 2026-12-12).** Live «مركز التوزيع», external order creation, Merchant cancellation before arrival and origin labels, against the local/test API. [Task](../../changes/2026-12-11-slice-c-r7-implementation.md), [fixes](../../changes/2026-12-12-slice-c-r7-review-fixes.md).

**Demo parity (D-A115, 2026-12-09).** Demo `/demo/admin/orders/external/new` creates demo external orders and dispatches them; demo `/demo/admin/captain-registrations` queue with a presenter registration tool; «طلبات تسجيل الكباتن» quick action on the live and demo dashboards. At that date the live external request was review only; it became live on 2026-12-11.

**«طلب كابتن خارجي» (2026-12-09).** The review-only `/admin/orders/external/new` is now in the live sidebar and the live dashboard button under that name. Omar's version never created an order. (Superseded: live creation since 2026-12-11, demo route since D-A115.) [Task](../../changes/2026-12-09-omar-remaining-features.md).

**D-A113 (2026-12-09).** From Omar's remaining items: `/demo/login` lists Admin and Merchant sign-ins only, with one presenter link «محاكي الكابتن (للعرض)» (simulator kept); the Merchant pickup point (live `/admin/merchants` and demo form) uses Google Maps + Places when a key is configured, else OSM + Photon (`PickupPointPicker`, `GooglePickupMap`); live map deferred (no `GET /admin/tracking`), demo money unchanged. `npm test` → **967 passed, 0 failed**, 5 skipped. [Task](../../changes/2026-12-09-omar-remaining-features.md).

**D-A112 (2026-12-09).** Both Admin sidebars have one collapsible «الكباتن» group (`shared/components/layout/NavGroup.tsx`, from Omar's `ba0687e`): real `/admin` groups «طلبات تسجيل الكباتن» and «محافظ الكباتن»; demo `/demo/admin` groups «قائمة الكباتن» and «محافظ الكباتن». `npm test` → **951 passed, 0 failed**, 5 skipped. [Task](../../changes/2026-12-09-omar-captains-nav-group.md).

**Demo wallets (2026-12-09, D-A109/D-A110).** `/demo/admin/wallets` now has the live dialog shape over the demo store: «شحن المحفظة» (amount only, no 5.000 JOD limit) and «خصم من المحفظة» (amount + reason, may go below zero, `manual_debit` ledger entry excluded from revenue/earnings), with the −1.000 JOD warning and a «شرط الرصيد» column (warning only). `RechargeDialog` replaced by `wallets/WalletOperationDialog`. `npm test` → **946 passed, 0 failed**, 5 skipped. [Task](../../changes/2026-12-09-admin-wallet-write-controls.md#demo-wallets-2026-12-09).

**D-A111 (2026-12-09, demo).** `/demo/admin/dispatch` uses Omar's three-column layout («العروض القائمة» / «الطلبات المؤجلة» / «بحاجة لتدخل الإدارة», waiting orders in the third) without KPI cards, rounds banner or descriptions; the demo dashboard no longer has «توزيع يدوي». `npm test` → **939 passed, 0 failed**, 5 skipped. [Task](../../changes/2026-12-09-omar-dispatch-layout.md).

**D-A109 (2026-12-09).** The live `/admin/wallets` «محافظ الكباتن» shows server balances with three decimals, the server's work badge and refresh. **D-A110:** recharge (amount only) and debit (amount + reason) controls from Omar's dialog are wired to the R5 commands, without caps. The current demo wallet remains a dated baseline. [Wallet record](../../changes/2026-12-09-captain-wallet-policy.md).

**Commission settings card (2026-12-09).** The real `/admin/settings` shows «إعدادات العمولة» read-only: unavailable status and one fixed example at the default rate; the commission API does not exist yet. `npm test` → **923 passed, 0 failed**, 5 skipped; build passed; coverage 92.49 / 91.54 / 94.04 / 93.88; RTL browser check at 1280/375 px against an isolated API passed. [Task record](../../changes/2026-12-09-admin-commission-settings.md)

Branch `merge/yousef-omar`. Login brand (2026-12-08, D-A108): «DELIVERY» under the logo on `/login` and `/demo/login`; `npm test` → **905 passed, 0 failed**, 5 skipped (the long-standing `login-dashboard-brand` failure is resolved by the approved wording); build passed; browser check at 375/768/1280 px and two short landscape viewports passed. [Task record](../../changes/2026-12-08-login-brand-delivery.md).

Delivery areas header (2026-12-08, D-A107, demo): one «إضافة حزمة مناطق» header action; `ZoneDialog` keeps edit and subdivision modes only; `npm test` → **903 passed, 1 failed** (pre-existing brand test), 5 skipped; build passed; RTL browser check at 1280/375 px passed. [Task record](../../changes/2026-12-08-delivery-areas-top-level-add.md).

Price-copy review UI (2026-12-08, approved option 1): `LiveCopyPricingDialog` + new `CopyPlanReview`; `npx tsc --noEmit` passed; `npm test` → **892 passed, 1 failed** (the same pre-existing brand-copy test), 5 skipped; `npm run build` passed; coverage without the brand test 92.39 / 91.34 / 93.95 / 93.80; Arabic RTL browser run at 1280 px and 375 px against an isolated API passed. [Task record](../../changes/2026-12-08-merchant-price-copy-design.md).

Verification for live Admin Merchant management (2026-12-08): `npx tsc --noEmit` passed; `npm test` → **878 passed, 1 failed** (the pre-existing brand-copy test), 5 skipped (opt-in live tests); `npm run build` passed; coverage without the brand test 96.08 / 93.77 / 96.58 / 98.07; browser run against an isolated local API passed. Log: [`../../quality/VERIFICATION.md`](../../quality/VERIFICATION.md).

## Changed on 2026-12-08 — Selective Omar web integration ([task](../../changes/2026-12-08-omar-web-interface-integration.md))

- `/admin/orders/external/new` is a protected preview reached from the real Admin dashboard. It reads the current Merchant directory and branch pricing through the existing Admin port.
- Google Maps and Places are optional, scoped to the preview. With no key, the preview displays the map availability message. Order submission and dispatch are unavailable.
- Existing server auth, orders, pricing, the demo routes and Flutter keep their current scope. See the [verification log](../../quality/VERIFICATION.md) for this port's runs.

## Changed on 2026-12-08 — Live Admin Merchant management ([task](../../changes/2026-12-08-admin-merchant-management.md))

- **Screens:** the real Admin area gains «التجار» (`/admin/merchants`), the branch orders page and the per-branch areas and prices page (`features/admin/live/merchants/`).
- **Layers:** `application/adminMerchants.ts`, `modules/adminMerchants/adminMerchantsApi.ts`, `repositories/adminMerchantsRepository.ts`, wired as `BackendWiring.adminMerchants`.
- **Writes:** every write keeps its key and exact body until the outcome is known (`useWriteAttempt`).
- **Tests:** `admin-merchants.test.tsx` (15), `admin-merchants-api.test.ts` (4), `admin-merchants-repository.test.ts` (24). `admin-login.test.tsx` expects the new nav item.
- **Demo:** `/demo/admin/merchants` is unchanged.

## Changed on 2026-12-07 — Admin login follow-up ([task](../../changes/2026-12-07-web-admin-login.md#follow-up-2026-12-07-shahm_web_admin_login_follow_up_for_claudemd))

- **Restore outcome:** `restore()` returns `restored`, `absent` or `unavailable`.
  - The Admin and Merchant guards keep their area closed with «إعادة المحاولة» while the server is unavailable, and go to sign-in only when the session is absent.
  - `useBackendRestore` now lives in `app/backend.ts`.
- **Removed:** `BackendAdminSignIn.tsx` and `signInFailureMessage`, and the demo dashboard and demo Captains links into the real queue.
- **New:** `LiveAdminNotFound` for unknown `/admin/…` paths (no redirect into the demo). The real "Forgot password?" no longer shows demo contacts.
- **Tests:** `admin-login.test.tsx` has 29 tests; `session.test.ts` has 34.

## Changed on 2026-12-07 — Main login on the SHAHM API ([task](../../changes/2026-12-07-web-admin-login.md))

- **Login and session:** `/login` signs an Admin in with `admin_web` and leads to the real Admin area at `/admin`.
  - `/admin` is guarded by `RequireBackendAdmin`, which restores the session on reload, refuses Merchant and demo sessions, and returns to `/login` on sign-out or an expired session.
  - The shared `LoginForm` now takes its sign-in function from the page.
- **Real Admin area** (`features/admin/live/`):
  - Dashboard: the pending registrations count is the only figure, and sections with no API show no number.
  - «طلبات تسجيل الكباتن» has no sign-in of its own any more.
  - Settings: the account and sign-out.
- **Demo moved** to `/demo/login` and `/demo/admin/*`. The registrations item left the demo navigation.
- **Endpoints used:** no new endpoints. Still `POST /auth/login|refresh|logout` (`admin_web`) and `GET /admin/captain-registration-requests`.
- **Tests:**
  - New `tests/unit/features/admin-login.test.tsx` (20 tests).
  - `captain-registrations`, `shells-settings`, `review-fixes` (phase 6) and `adapters` were updated for the new routes.

## Changed on 2026-12-07 — Merchant order retry fix ([task](../../changes/2026-12-07-merchant-order-retry-fix.md))

- `useLiveOrderForm` keeps a sent attempt (key + exact payload) until its outcome is known, across review close/reopen and quote expiry; only a definitive refusal starts a fresh quote and a new key. Fixes a duplicate order after a lost answer.
- `OrderReviewDialog` gained an optional `outcomeUnknown` state («تعذّر التأكد من حفظ الطلب», «إعادة المحاولة»); the demo portal does not use it.
- Tests: 2 new in `merchant-live.test.tsx`; new opt-in `tests/live/merchant-retry-live.test.ts`.

## Changed on 2026-12-06 — Merchant Slice B ([task](../../changes/2026-12-06-merchant-slice-b.md))

- **API module and repository:** `merchantApi.ts` gained `quote`, `createOrder` (sends `Idempotency-Key`) and `orders` with strict parsers (goods `null` vs `0` kept); `merchantPortalRepository.ts` maps write failures (`quote_expired`, `quote_used`, `ordering_unavailable`, `invalid`) and never sends a fee.
- **Feature:** `useLiveOrderForm.ts` (quote per area with a stale-answer guard, validation, one key per review, re-quote on expiry) and a rewritten `LiveRequestCaptainPanel.tsx` reusing `OrderReviewDialog`; `LiveOrderList.tsx` for Home and Orders; Settings shows the user number.
- **Endpoints now used:** `POST /merchant/delivery-quotes`, `POST /merchant/orders`, `GET /merchant/orders`.
- **Tests:** `merchant-live.test.tsx` (22), `merchant-api.test.ts` (19), Slice B block in `tests/live/merchant-live.test.ts`. `npm test`: 794 passed, 1 failed (the same brand test), 4 skipped.
- **Privacy:** the draft, customer phone and tokens are never written to browser storage or logs.

## Changed on 2026-12-06 — Merchant portal on the real API, Slice A ([task](../../changes/2026-12-06-merchant-portal-slice-a.md))

- **Session:** the backend session is role-aware (`BackendRole` Admin or Merchant; `currentUser`, `currentAdmin`, `currentMerchant`). A wrong-role token is revoked; Captain tokens are refused.
- **Reads:** `modules/merchant/merchantApi.ts`, `application/merchantPortal.ts` and `repositories/merchantPortalRepository.ts`, wired as `BackendWiring.merchant`.
- **Pages:** `/merchant/connect` and `/merchant/live/*` in `features/merchant/live/` (see [`MERCHANT_PORTAL.md`](MERCHANT_PORTAL.md)). Order creation and order lists are shown as not connected.
- **Endpoints now used:** `POST /auth/login|refresh|logout` with `merchant_web`, `GET /merchant/account`, `GET /merchant/destinations`.
- **Tests:** `merchant-api.test.ts`, `merchant-live.test.tsx`, role cases in `session.test.ts`, and the opt-in `tests/live/merchant-live.test.ts`. `npm test`: 784 passed, 1 failed (the same brand test), 3 skipped.

 ([task](../../changes/2026-12-06-selective-web-integration-omar.md))

- **Ported:** the «أسعار التجار» priced-zone filters (`application/merchantPricingFilters.ts`, a376dd1). The page has a labelled filter card, «عدد المناطق المسعّرة» من/إلى with inline validation, an invalid range that is not applied, and «مسح الفلاتر» that leaves the name search alone. Tests: `tests/unit/application/merchant-pricing-filters.test.ts` and `tests/unit/features/merchant-pricing-filters.test.tsx`.
- **Deferred in this historical pass.** Later reviews verified the [price-copy review UI](../../changes/2026-12-08-merchant-price-copy-design.md), [single bundle header](../../changes/2026-12-08-delivery-areas-top-level-add.md) and [DELIVERY login brand](../../changes/2026-12-08-login-brand-delivery.md).
- `npm test`: 750 passed, 1 failed (the brand test, unchanged from the baseline), 2 skipped.

## Changed on 2026-12-06 — shared API layer ([task](../../changes/2026-12-06-frontend-api-integration-and-swagger.md))

- `infrastructure/shahmApi.ts` was replaced by `infrastructure/data/api/`: `config.ts`, `errors.ts`, `transport.ts`, `session.ts` and `modules/{auth,captainRegistrations}/`. `infrastructure/data/repositories/captainRegistrationReviewRepository.ts` was added. Everything is wired in `app/backend.ts` (`createBackendWiring`).
- The session follows the recovery rules in `AUTHORIZATION_AND_SESSIONS.md` §7. A refresh outage (5xx, network, timeout or the team gate) now **keeps** the session. A refused refresh (400, 401, 403 such as `csrf_failed`, or a malformed answer) ends it. Refreshes are coalesced, and a retry repeats the same request (same `Idempotency-Key` and body).
- The review screen gained a session bar: «متصل بخادم شهم باسم …» with «الخروج من الخادم» behind a confirmation. Sign-in shows a team-gate message («هذه البيئة محمية بوصول الفريق…») instead of “wrong password”. `idempotency_conflict` now shows the unexpected-error message instead of “busy”.
- **Endpoints used:** `POST /auth/login`, `/auth/refresh` and `/auth/logout` (`admin_web`), plus `GET /admin/captain-registration-requests` and `POST …/{id}/approve|reject`. `GET /auth/me` is in the auth module but no screen uses it, because the refresh answer already carries the user. All other screens are still localStorage.
- Tests: new `tests/unit/infrastructure/data/api/{config,transport,session}.test.ts` and `tests/unit/infrastructure/data/repositories/captain-registration-review-repository.test.ts`, plus the session-bar feature test. The opt-in live test `tests/live/backend-live.test.ts` is skipped without `SHAHM_LIVE_API`. `npm test`: 745 passed, 1 failed (the same pre-existing brand test), 2 skipped.

## Changed on 2026-12-06 (D-A103)

- New Admin route `/admin/captain-registrations` «طلبات تسجيل الكباتن» (sidebar entry after «الكباتن»; dashboard quick action) — the **first web screen backed by the real API**. Configuration: `VITE_SHAHM_API_BASE_URL` (see `web_frontend/.env.example`); unset → an explanation, never demo data. Smallest Admin session adapter: `infrastructure/shahmApi.ts` (since replaced by `infrastructure/data/api/`, see above; sign-in as `admin_web`, in-memory access token, cookie refresh with `X-Shahm-Csrf`, one refresh + one retry on `401`), wired only in `app/backend.ts`.
- Direct Captain creation removed from the UI: `CaptainsPage` «إضافة كابتن», `?new=1`, the dashboard «إضافة كابتن» link and `CaptainFormDialog`'s create mode. Edit, detail, status, password reset, rating and recharge are unchanged. The store's `createCaptain` remains as an internal demo/test operation with no UI.
- **Consequence for the demo site:** the localStorage prototype starts empty, so new demo Captains can no longer be added from the UI (approved applicants live in the backend, not in the browser store). Whether to add a presenter-only demo tool is an open question for the owner.
- Tests: `tests/unit/infrastructure/shahm-api.test.ts`, `tests/unit/application/captain-registrations.test.ts`, `tests/unit/features/captain-registrations.test.tsx`; create-mode tests rewritten for edit-only. `npm run build` passes; `npm test` 712/713 (the failing `login-dashboard-brand` brand-copy test fails identically at HEAD — pre-existing).
- `vercel.json`: no change. When a hosted API origin is configured, add it to `connect-src` of the Report-Only CSP.

## Changed on 2026-12-02

- Wallet: hold removed; resulting-balance recharge cap (≤ 5.000 JOD) with headroom; demo 2-JOD threshold removed; net lifetime earnings with missing-snapshot handling.
- Captain simulator: no «رفض»; «وصلت للمتجر» before «تم الاستلام»; customer leg without map; optional customer name/notes; wallet = balance + lifetime cards + 7-day debits; account shows the rating (0 ≠ not rated); scheduled commitments with «بدء الذهاب للاستلام».
- Admin:
  - Cancel at any stage except delivered.
  - Scheduled orders confirmed as commitments.
  - Dispatch policy text 3/10 km.
  - Areas: Governorate → Area → Subdivision with no City (`d905f2a`); «تفرع» wording; **«إضافة حزمة مناطق»** with review before writing (D-A100, `fe88bed`).
  - Captains: edit without password, separate «إعادة تعيين كلمة المرور», rating 0 shown and settable, rating metadata only on value change, truthful status dialog (D-A101).
- Merchant: optional name/notes; first-name-only Captain; no Captain phone; cancel before arrival; no customer pin (area only).
- Tests: `decisions-2026-12-02.test.ts`, `area-bundle.test.ts`, `captain-admin-2026-12-02.test.ts`, `areas-captains-2026-12-02.test.tsx`; superseded assertions updated in place.

## Admin Merchant management register

Updated 2026-12-13. [How each action works](../../changes/2026-12-13-admin-merchant-captain-number-password-ui.md#3-admin-merchant-actions).

**Verified (local/test):** list, search and filters; details; create; edit; pickup; order reception; sign-in access; username; password reset; prices, coverage and price copy; branch orders; external delivery.

| Upcoming work | Needed first |
|---|---|
| Merchant branch display number | Owner decision D-P64, then a migration |
| Create and rename on Staging | D-P45 and the Staging authorization |
| Branch orders and external delivery on Staging | Reviewed grants on the R3–R7 tables |
| Real external deliveries | D-P59: who pays and who receives the fee |
| Admin order cancellation and financial corrections | D-P48, plus D-P59 for external orders |
| Merchant rating, wallet or live tracking | Not approved. Needs an owner request first |

## Still prototype-only (needs the server)

Atomic locks, authorization, idempotency across tabs/devices, real time/clock, SignalR privacy, push, password hashing. localStorage is not a financial system.

## Known gaps

- The Merchant edit form still pre-fills the stored password (same pattern the Captain form had); not in the 2026-12-02 request.
- Closing the browser tab with an open bundle draft is not guarded (closing the dialog is).
- F-3 (Flutter scheduled commitments) and F-6 (Admin-managed governorates) remain — see [`../../decisions/IMPLEMENTATION_ALIGNMENT.md`](../../decisions/IMPLEMENTATION_ALIGNMENT.md#follow-ups-not-done-with-reason).

> **Backend R1 (2026-12-04):** authentication routes now exist (local/test only). Contract differences that affect this client — username pattern, password minimum, cookie/CSRF or secure-storage refresh, and uniform `invalid_credentials` at sign-in — are listed in [`../../changes/2026-12-04-auth-identity.md`](../../changes/2026-12-04-auth-identity.md#frontend-impact-frontend-folders-were-not-changed). The client is not wired yet.
