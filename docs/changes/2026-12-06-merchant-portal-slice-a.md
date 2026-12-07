# 2026-12-06 — Merchant portal on the real API, Slice A (session, account, destinations)

Source: `SHAHM_MERCHANT_PORTAL_DATA_FLOW_AND_IMPLEMENTATION.md` (owner brief, 2026-12-06). Branch `merge/yousef-omar`; all changes are uncommitted. **Nothing was committed, pushed or deployed.** No backend, database or dependency change.

## Scope

Slice A only: a real Merchant session plus the Merchant's own account and orderable destinations. It connects the shell, Settings, «المناطق والأسعار» and the Request Captain eligibility. The request action itself stays unavailable.

Slice B (create order) waits for C6, E5 and the goods-total storage decision. Slice C (order lists and transitions) waits for real transitions. Neither was started.

## Owner choices for this slice (chat, 2026-12-06)

These are implementation choices inside the brief. No approved rule changed, so the approvals register is unchanged.

| Question | Answer |
|---|---|
| Sign-in for the real portal | **A separate real entry**: `/merchant/connect` has its own sign-in card. `/login` and the demo portal `/merchant/*` are unchanged. The real pages live under `/merchant/live/*` behind their own guard |
| Orders before Slice B/C | **Visible, clearly unavailable.** Request Captain shows real eligibility and fees. Its submit button is disabled with a «not connected yet» notice. Order lists state that the order service is not connected. Never demo data |
| Branch | Work in `merge/yousef-omar`, uncommitted |

## What changed (web only)

### One role-aware browser session

`admin_web` and `merchant_web` share the refresh cookie `__Host-shahm_refresh`. Two independent session coordinators would rotate the same cookie against each other, so the existing session became role-aware.

- `infrastructure/data/api/session.ts`:
  - `BackendRole = 'admin' | 'merchant'`.
  - `signIn(username, password, role = 'admin')` sends the matching `clientType`.
  - `currentUser()`, `currentAdmin()` and `currentMerchant()` read the session; `onChange` reports the user.
  - A token whose role is not the expected one (including any Captain token) is revoked through `POST /auth/logout` and never kept. The sign-in then reports `invalid_credentials`.
  - Restoring from the cookie accepts only Admin and Merchant.
  - Signing in as the other role replaces the session in that browser. The Admin review screen then shows its sign-in again.
  - The aliases `createBackendAdminSession` and `BackendAdminSession` remain.
- The recovery rules are unchanged: one coalesced refresh plus one retry on a 401; an outage keeps the session; a refused refresh ends it.

### Merchant reads

- **API module:** `modules/merchant/merchantApi.ts` provides `GET /merchant/account` and `GET /merchant/destinations` with strict parsers.
  - A fee must be a positive integer number of fils.
  - Anything off-contract is `malformed`.
- **Port:** `application/merchantPortal.ts` holds the view types, `MerchantReadFailure` and `MerchantPortalPort`.
  - An unknown blocker code stays visible as `unknown`.
  - `hasMappablePickup`: (0,0) or an out-of-range point is never drawn.
- **Repository:** `repositories/merchantPortalRepository.ts` maps DTOs to views and failures to kinds:
  - network or timeout → `network`
  - malformed → `unexpected`
  - team gate → `unavailable`
  - 401 → `session`
  - 403 → `forbidden`
  - 429 → `rate_limited`
  - 5xx → `unavailable`
- **Wiring:** `app/backend.ts` adds `merchant` to `BackendWiring` and provides `useBackendMerchant`.
- **Never demo data:** a failed read is a typed failure with «إعادة المحاولة», never an empty list.

### Pages (`features/merchant/live/`)

| Route | Content |
|---|---|
| `/merchant/connect` | Explains when `VITE_SHAHM_API_BASE_URL` is unset. Restores once; an existing Merchant session goes to `/merchant/live`. Card «دخول التاجر إلى خادم شهم» with the required-field errors; a failed sign-in clears the password. Link back to «صفحة الدخول التجريبية» |
| `/merchant/live` | Guard: no API or no Merchant session → `/merchant/connect`. Reads the account (failure → retry and sign-out). AppShell subtitle «بوابة التاجر · خادم شهم», no demo tools. Home: Request Captain panel plus «التوصيلات النشطة» and «آخر الطلبات», each stating «خدمة الطلبات غير متصلة بخادم شهم بعد. لا تُعرض هنا أي طلبات تجريبية.» |
| Request Captain panel | Pickup line from the account. Blocker notices (`merchant_inactive`, `pickup_missing`, `pickup_inactive`, `no_orderable_destination`, unknown). The fieldset is disabled when ordering is unavailable. The area select shows "label — fee" and the fee row shows the selected destination. A notice plus a disabled «تأكيد طلب كابتن» (`aria-describedby`). No customer fields until Slice B |
| `/merchant/live/orders` | «سجل الطلبات غير متاح بعد» |
| `/merchant/live/areas` | Destinations table with search and print layout, plus loading, failed, empty and blocker states |
| `/merchant/live/settings` | Read-only store and account rows. Pickup: «لم يحدده فريق شهم بعد», «محدد على الخريطة (اسم المنطقة غير متاح من الخادم بعد)» or «منطقة موقع الاستلام متوقفة حالياً». Map marker only for a real point. Sign-out behind «تأكيد تسجيل الخروج» → `/merchant/connect` |

`App.tsx` registers `/merchant/connect` and the `/merchant/live` layout before the demo `/merchant` route.

## Tests

- **`tests/unit/infrastructure/data/api/session.test.ts`** (23 tests):
  - A Merchant cookie restores a Merchant; a Captain cookie restores nothing.
  - `merchant_web` sign-in works.
  - A wrong-role token is refused and revoked.
  - A role switch notifies listeners.
- **`tests/unit/infrastructure/data/api/merchant-api.test.ts`** (15 tests):
  - Parsing.
  - The bearer token is sent on Merchant reads.
  - Unknown blockers map to `unknown`.
  - A failure is never an empty list.
  - Failure mapping and view helpers.
- **`tests/unit/features/merchant-live.test.tsx`** (16 tests):
  - Connect: not configured, restore, required errors, wrong password, Admin refused.
  - Guard.
  - Shell, Request Captain (orderable, zero destinations, each blocker, failed read with retry), Areas and Settings.
  - Confirmed sign-out.
- **Shared fakes:** `tests/unit/features/backendFakes.ts`. `captain-registrations.test.tsx` now uses them.
- **Opt-in live test `tests/live/merchant-live.test.ts`:**
  - Provisions a governorate, two areas and two branches through the Admin routes.
  - Wrong password; sign-in cookie; own account.
  - No destinations at first (`no_orderable_destination`); coverage alone is not orderable; coverage plus a 2.500 JOD price is orderable.
  - Branch 2 is isolated.
  - A Merchant cannot sign in as `admin_web`, and its token gets `forbidden` on Admin routes.
  - Admin deactivation gives `merchant_inactive` with no destinations while the account stays readable.
  - Reload restores the Merchant; sign-out revokes the session.
- **Shared helper:** `tests/live/browser.ts` (cookie jar plus `Origin`), also used by `backend-live.test.ts`.

Results: [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md). In short, `npm test` gives 784 passed and 1 failed. The failure is the same pre-existing brand test.

## Findings and open items (not decided here)

1. **A stopped pickup area does not block ordering.**
   - `GET /merchant/destinations` raises `pickup_inactive` only from `merchant_pickup_locations.is_active`. That flag is `true` at creation, and no route changes it.
   - Stopping the pickup area (`PATCH /admin/areas/{id}`, `isActive:false`) left the branch orderable in the live run.
   - Whether a stopped pickup area should block new orders is a backend or owner decision. The live test asserts today's behaviour and the web shows whatever blockers the server sends.
2. **No pickup area label.** `MerchantAccountDto.pickup` has `areaId` and `governorateId` but no name, so Settings says the name is unavailable instead of guessing one. A label in the DTO (or a Merchant-readable catalogue read) is needed.
3. **Fee step.** The server requires fees in steps of 500 fils (`ck_merchant_area_prices_fee_step`). The web parser accepts any positive integer and leaves the step to the server.
4. **Before Slice B:** C6, E5, the goods-total column (`mealValue` storage), the commission snapshot moment (D-P47) and scheduled-order timing (D-P49) must be decided.
5. **Before Slice C:** real order transitions.
6. **Hosted use:** keep everything local until hosted authorization and migration are arranged. No Staging team token in any bundle, Vite variable or example.
7. **Pre-existing:** `LOGIN_TITLE` «Shaheem Delivery» vs the brand test and CLAUDE.md «شهم درايف» (unchanged; see the [Omar integration record](2026-12-06-selective-web-integration-omar.md)).

## Docs updated

[`CHANGELOG.md`](CHANGELOG.md), [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md), [`../README.md`](../README.md), [`../frontend/web/MERCHANT_PORTAL.md`](../frontend/web/MERCHANT_PORTAL.md) (live portal; the outdated optional-pin line replaced per D-A88), [`../frontend/web/IMPLEMENTATION_STATUS.md`](../frontend/web/IMPLEMENTATION_STATUS.md), [`../frontend/web/ARCHITECTURE.md`](../frontend/web/ARCHITECTURE.md), [`../backend/AUTHORIZATION_AND_SESSIONS.md`](../backend/AUTHORIZATION_AND_SESSIONS.md) (client note), [`../backend/LOCAL_DEVELOPMENT.md`](../backend/LOCAL_DEVELOPMENT.md) (Merchant live test), `web_frontend/CLAUDE.md`.
