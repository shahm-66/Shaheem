# Web implementation status (2026-12-06)

Branch `merge/yousef-omar` (fast-forwarded from `feat/area-bundles-2026-12-02`). Latest verification (2026-12-02): `npm run typecheck` passed; `npm test` → **672 passed**; `npm run build` passed; `npm run coverage` passed (95.86 / 93.31 / 96.16 / 97.71). Log: [`../../quality/VERIFICATION.md`](../../quality/VERIFICATION.md).

## Changed on 2026-12-06 (D-A103)

- New Admin route `/admin/captain-registrations` «طلبات تسجيل الكباتن» (sidebar entry after «الكباتن»; dashboard quick action) — the **first web screen backed by the real API**. Configuration: `VITE_SHAHM_API_BASE_URL` (see `web_frontend/.env.example`); unset → an explanation, never demo data. Smallest Admin session adapter: `infrastructure/shahmApi.ts` (sign-in as `admin_web`, in-memory access token, cookie refresh with `X-Shahm-Csrf`, one refresh + one retry on `401`), wired only in `app/backend.ts`.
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
