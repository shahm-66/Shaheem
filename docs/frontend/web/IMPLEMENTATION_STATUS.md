# Web implementation status (2026-12-06)

Branch `merge/yousef-omar` (fast-forwarded from `feat/area-bundles-2026-12-02`). Latest verification (2026-12-06, Slice B): `npx tsc --noEmit` passed; `npm test` → **794 passed, 1 failed** (the pre-existing brand-copy test), 4 skipped (the opt-in live tests); `npm run build` passed; coverage without the brand test 95.96 / 93.5 / 96.06 / 97.99; live API 4/4. Log: [`../../quality/VERIFICATION.md`](../../quality/VERIFICATION.md).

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
- **Not ported** (reasons in the task record): one-step price copy, removal of «منطقة جديدة» and the `outline-primary` button, and the login «Delivery» lockup.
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

## Still prototype-only (needs the server)

Atomic locks, authorization, idempotency across tabs/devices, real time/clock, SignalR privacy, push, password hashing. localStorage is not a financial system.

## Known gaps

- The Merchant edit form still pre-fills the stored password (same pattern the Captain form had); not in the 2026-12-02 request.
- Closing the browser tab with an open bundle draft is not guarded (closing the dialog is).
- F-3 (Flutter scheduled commitments) and F-6 (Admin-managed governorates) remain — see [`../../decisions/IMPLEMENTATION_ALIGNMENT.md`](../../decisions/IMPLEMENTATION_ALIGNMENT.md#follow-ups-not-done-with-reason).

> **Backend R1 (2026-12-04):** authentication routes now exist (local/test only). Contract differences that affect this client — username pattern, password minimum, cookie/CSRF or secure-storage refresh, and uniform `invalid_credentials` at sign-in — are listed in [`../../changes/2026-12-04-auth-identity.md`](../../changes/2026-12-04-auth-identity.md#frontend-impact-frontend-folders-were-not-changed). The client is not wired yet.
