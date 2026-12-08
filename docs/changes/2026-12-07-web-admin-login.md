# 2026-12-07 — Main web login on the SHAHM API (Admin), with an explicit demo entry (and follow-up cleanup)

Source: owner brief `SHAHM_WEB_LOGIN_API_FOR_CLAUDE.md` (2026-12-07). Branch `merge/yousef-omar`, on top of the uncommitted Slice A and Slice B work and the order retry fix ([record](2026-12-07-merchant-order-retry-fix.md)).

Scope:
- Web only. No backend, auth-policy, database, dependency or mobile change, and no new endpoints.
- Not committed, not pushed and not deployed.

## What changed

**Before:**
- `/login` signed in to the prototype's local demo session.
- `/admin` was the demo Admin area.
- The only real-API Admin screen, «طلبات تسجيل الكباتن», had its own second sign-in card and its own session bar.

**After:**

| Area | Behaviour |
|---|---|
| `/login` (`features/auth/LoginPage.tsx`) | **Sign-in:**<br>- Same layout and styling.<br>- The form signs an Admin in through the one backend session coordinator: `backend.client.signIn(username.trim(), password, 'admin')`, which sends `POST /api/v1/auth/login` with `clientType: "admin_web"`.<br>- Success goes to `/admin`, or to the `/admin/…` deep link that sent the user here. Only paths under `/admin` are accepted, so there is no open redirect.<br>- It never touches the demo session.<br><br>**Other states:**<br>- Without `VITE_SHAHM_API_BASE_URL`, a configuration notice replaces the form.<br>- While the cookie session is being restored, a status line is shown.<br>- When a Merchant backend session is open, a notice links to `/merchant/live`.<br><br>**Entries:** «دخول التجار» → `/merchant/connect`; «النسخة التجريبية (بيانات محلية)» → `/demo/login` |
| Failures (`features/auth/backendSignIn.ts`) | - Wrong credentials: one generic message.<br>- Rate limited, unavailable, network, forbidden origin, team-protected environment and unexpected answers each have their own message.<br>- Submit is disabled while pending, and the password is cleared and focused after a failure.<br>- The messages moved here from the registration review. |
| Guard (`features/auth/RequireBackendAdmin.tsx`) | - Wraps every `/admin` route. Only a backend session with the Admin role passes; a Merchant session and the demo session go to `/login`.<br>- On a reload it waits for one cookie restore (`useBackendRestore`).<br>- With no session it sends the requested path as `state.from`.<br>- When the session ends inside the area it leaves at once, with `state.ended`. `signed_out` shows «تم تسجيل خروجك.»; `expired` shows «انتهت جلستك في خادم شهم…». No refresh is attempted for a session known to have just ended. |
| Real Admin area (`features/admin/live/`) | - `LiveAdminLayout`: navigation لوحة التحكم, طلبات تسجيل الكباتن, الإعدادات; the footer shows the username; no demo tools, broadcast switch or alerts.<br>- `LiveAdminDashboard`: the pending registrations count from `GET /admin/captain-registration-requests?status=pending` («200+» at the server's 200-row cap), with loading, error and retry states. A card names the sections with no API and shows **no numbers** for them.<br>- `LiveAdminSettingsPage`: name, username and role (read-only), and sign-out behind «تأكيد تسجيل الخروج». |
| «طلبات تسجيل الكباتن» | - The inline sign-in card, the restore and the «الخروج من الخادم» bar were removed; the guard owns the session.<br>- If it is ever rendered outside the guard without an Admin, it shows a link to `/login` and reads nothing.<br>- The empty state no longer links to the demo «الكباتن». |
| Demo (explicit) | - `/demo/login` (`DemoLoginPage.tsx`) keeps the demo form, its 350 ms pause and the `DemoAccountsPanel`, and links back to `/login`.<br>- The old demo Admin pages are at `/demo/admin/*` behind the demo `RequireSession`.<br>- Demo redirects (guards, sign-out, demo Merchant and Captain pages) use `/demo/login`, and `homePathFor(admin)` is `/demo/admin`.<br>- «طلبات تسجيل الكباتن» left the demo navigation. |
| Routes | - `app/routes.ts` holds the roots.<br>- `AppRoutes` was extracted from `App` so tests mount the real route table.<br>- `/` and unknown paths go to `/login`.<br>- `/merchant/connect` and `/merchant/live/*` are unchanged; `MerchantConnectPage` links to «دخول الإدارة» and «النسخة التجريبية». |
| `LoginForm` | Takes `onSubmit(username, password) → Promise<message \| null>` and an optional placeholder. It no longer imports the demo store or the demo sign-in. |

**Security:**
- The access token stays in memory.
- The refresh credential stays in the `__Host-shahm_refresh` cookie (HttpOnly, SameSite=Strict), as before.
- Nothing about the backend session is written to browser storage, `VITE_` variables or logs.
- The module flag that tells a chosen sign-out from an expired session holds no credential.

## Files

**New:**
- `web_frontend/src/app/routes.ts`
- `web_frontend/src/features/auth/backendSignIn.ts`, `RequireBackendAdmin.tsx` and `DemoLoginPage.tsx`
- `web_frontend/src/features/admin/live/LiveAdminLayout.tsx`, `LiveAdminDashboard.tsx` and `LiveAdminSettingsPage.tsx`
- `web_frontend/tests/unit/features/admin-login.test.tsx`

**Changed:**
- **App and auth:** `App.tsx`, `LoginPage.tsx`, `components/LoginForm.tsx`, `RequireSession.tsx`, `hooks/useSignOut.ts`, `infrastructure/session.ts`, `captain-registrations/CaptainRegistrationsPage.tsx`.
- **Demo links moved to `/demo/admin`:** `AdminLayout.tsx`, `MerchantsPage.tsx`, `captains/CaptainsPage.tsx`, `dashboard/DashboardPage.tsx`, `dashboard/LatestOrdersTable.tsx`, `merchant-pricing/MerchantPricingCard.tsx`, `merchants/MerchantFormDialog.tsx`.
- **Demo redirects moved to `/demo/login`:** `CaptainApp.tsx`, `MerchantLayout.tsx`, `MerchantPortal.tsx`, `MerchantSettingsPage.tsx`, `areas/MerchantAreasPage.tsx`, `orders/MerchantOrdersPage.tsx`, `live/MerchantConnectPage.tsx`.
- **Tests:** `captain-registrations.test.tsx`, `shells-settings.test.tsx`, `review-fixes.test.tsx` (phase 6), `adapters.test.ts`.

## Tests

| Check | Result |
|---|---|
| `npx vitest run tests/unit/features/admin-login.test.tsx` | **20 passed** |
| What `admin-login.test.tsx` covers | **Sign-in:**<br>- Admin sign-in sends the `admin` role, lands on `/admin` and creates no demo session.<br>- Wrong password: the generic message, the password cleared and focused, and the user stays on `/login`. A Merchant's credentials sent with the Admin role are refused the same way.<br>- Network, rate-limited, unavailable and forbidden-origin failures each get a message distinct from the credential error.<br>- Not configured: a notice and no form.<br>- Submit disabled while pending (no second request).<br>- The Merchant and demo entries are present, and the demo panel appears only at `/demo/login`.<br><br>**The real Admin area:**<br>- The sidebar opens registrations without a password field, and the dashboard shows the real count and no demo sections or tools; «200+» at the cap.<br>- A deep link goes to `/login` and returns after sign-in, and a reload waits for one restore.<br>- Sign-out confirms, revokes and goes to `/login` with no extra refresh. A server-ended session shows the expired message.<br>- Merchant and demo sessions are refused, and demo sign-in goes to `/demo/admin` without touching the backend session. |
| Updated tests | - `captain-registrations.test.tsx`: 10 passed. The three sign-in and session-bar tests were replaced by "no sign-in of its own", "loads directly with the Admin session" and "a lost session ends the session and the guard returns to `/login`".<br>- `shells-settings.test.tsx`: demo routes, plus a check that every demo nav link is under `/demo/admin`.<br>- `review-fixes.test.tsx` phase 6: the same assertions on `DemoLoginPage`.<br>- `adapters.test.ts`: `homePathFor(admin)` is `/demo/admin`. |
| `npx tsc --noEmit` | exit 0 |
| `npm test` | **816 passed, 1 failed, 5 skipped**. Baseline before this task: 796 / 1 / 5. The failure is the pre-existing `login-dashboard-brand` test, which cannot find «شهم درايف»; its reason is unchanged and unrelated |
| Coverage (brand test excluded) | 95.96 / 93.5 / 96.06 / 97.99 (unchanged; thresholds met) |
| `npm run build` | Succeeded (existing chunk-size warning) |
| Browser end-to-end check | Passed: real API on an isolated local database with a synthetic Admin and Merchant, headless Chrome. Details in [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md) |

**Not run:**
- Flutter and backend suites (no change there).
- Hosted environments (out of scope).
- A Captain registration in the browser run, so the live count was 0 there. A non-zero count and the cap are covered by unit tests.

## Findings and open points

These were raised in the first pass. The owner's follow-up brief settled items 1–4, and the follow-up section below records how. Item 5 remains.

1. **Fixed: `restore()` now tells an outage from "no session".** On a reload during an outage, the area stays closed with a retry; only an absent session goes to sign-in.
2. **Done: `BackendAdminSignIn.tsx` and `signInFailureMessage` deleted** (owner approval in the follow-up brief).
3. **Done: demo-to-real links removed** from the demo dashboard and the demo «الكباتن» page.
4. **Done: real "Forgot password?"** now shows the generic instruction only. Demo contacts appear only on `/demo/login`.
5. **Stale bookmarks.** Demo paths under `/admin/…` stay in the real area. Signed out, they go to `/login`; signed in, they show «هذه الصفحة غير موجودة في لوحة الإدارة الحية». They never redirect into the demo, which is at `/demo/admin/…`.
6. **Fixed 2026-12-08 ([record](2026-12-08-live-merchant-support.md)): the live Merchant portal's «دعم شهم» dialog** (`LiveMerchantLayout`) still lists support contacts from the demo store, through `SupportContactList`. It is outside this brief, which covered only the login's "Forgot password?". The same rule should apply there: no demo contacts in a real area until the API serves verified ones.

## Follow-up (2026-12-07): `SHAHM_WEB_ADMIN_LOGIN_FOLLOW_UP_FOR_CLAUDE.md`

| Brief item | Change |
|---|---|
| 1. Remove obsolete sign-in | Deleted `features/admin/captain-registrations/BackendAdminSignIn.tsx`, and `signInFailureMessage` with its unused `SignInFailure` import from `captain-registrations/messages.ts`. References were checked across `src`, `tests` and the docs; the dated 2026-12-06 record keeps its historical mention, and the Slice C plan was updated. The shared mapping `adminSignInMessage` (`features/auth/backendSignIn.ts`) is kept and used by `/login` |
| 2. Demo-to-real links | Removed the «طلبات تسجيل الكباتن» links from the demo `DashboardPage` and `CaptainsPage`; the Captains page description now says applicants are approved in the live Admin area. The real navigation link is kept. Demo screens stay under `/demo/admin/*`. **New** `features/admin/live/LiveAdminNotFound.tsx`: a `*` child of the real `/admin` route that shows a notice and a link to `/admin`, never a redirect into the demo |
| 3. Forgot password | `ForgotPasswordHelp` no longer reads the demo store. It takes an optional `contacts` slot, which `LoginForm` passes through as `supportContacts`. Only `DemoLoginPage` fills it, with the **new** `components/DemoSupportContacts.tsx`. The real `/login` shows «لإعادة تعيين كلمة المرور، يُرجى التواصل مع إدارة شهم.» only |
| 4. Restore outcome | **Session:** `BackendSession.restore()` returns `RestoreOutcome`, one of `restored` (with the user), `absent` or `unavailable`, through the existing single in-flight refresh. `endsSession` decides absent (refused `400`/`401`, `403 csrf_failed`, unreadable answer, or a role this client never keeps) versus unavailable (network, timeout, `5xx`, `429`, Staging team gate).<br><br>**Hook:** `useBackendRestore` moved to `app/backend.ts`. It returns `{ state: 'checking' \| 'settled' \| 'unavailable', retry }` and is the only restore caller.<br><br>**Guards** (`RequireBackendAdmin`, `LiveMerchantLayout`): on `unavailable` they keep the area closed and render the **new** shared `SessionCheckUnavailable` («تعذّر التحقق من الجلسة», «إعادة المحاولة», plus a link to the role's sign-in page). They redirect only when the session is settled and absent.<br><br>**Entry pages** (`/login`, `/merchant/connect`): an unavailable restore only skips the automatic redirect, and the form stays usable.<br><br>**Shared:** `FullPageStatus` moved to `shared/components/layout/` (it was duplicated in two places) |

**Follow-up files:**
- **New:** `features/admin/live/LiveAdminNotFound.tsx`, `features/auth/components/DemoSupportContacts.tsx`, `shared/components/layout/FullPageStatus.tsx`, `shared/components/layout/SessionCheckUnavailable.tsx`.
- **Deleted:** `features/admin/captain-registrations/BackendAdminSignIn.tsx`.
- **Changed:**
  - Session and app: `infrastructure/data/api/session.ts`, `app/backend.ts`, `app/App.tsx`.
  - Auth: `features/auth/RequireBackendAdmin.tsx`, `LoginPage.tsx`, `DemoLoginPage.tsx`, `backendSignIn.ts`, `components/LoginForm.tsx`, `components/ForgotPasswordHelp.tsx`.
  - Merchant live: `features/merchant/live/LiveMerchantLayout.tsx`, `MerchantConnectPage.tsx`.
  - Demo and registrations: `features/admin/dashboard/DashboardPage.tsx`, `captains/CaptainsPage.tsx`, `captain-registrations/messages.ts`.
  - Tests: `admin-login.test.tsx`, `session.test.ts`, `backendFakes.ts`, `merchant-live.test.tsx`, `login-dashboard-brand.test.tsx` (demo dashboard test only), `tests/live/backend-live.test.ts`, `tests/live/merchant-live.test.ts`.

**Follow-up tests (actual results):**

| Check | Result |
|---|---|
| `npx vitest run tests/unit/features/admin-login.test.tsx` | **29 passed** (20 before, 9 new). New:<br>- Outage on reload keeps `/admin` closed (no sidebar, no data, path kept); a retry while still down stays closed; a retry after recovery opens the requested page; three restores in all.<br>- A refused session goes to `/login`, and sign-in returns to the page.<br>- An outage seen only by `/login` leaves the form usable.<br>- Merchant: outage → retry state, then recovery opens the portal; a refused restore goes to `/merchant/connect`.<br>- The demo dashboard and demo Captains page contain no link into `/admin`, while the real navigation keeps the registration link.<br>- A stale `/admin/orders` with a demo session open shows the real-area notice, and signed out `/admin/wallets` goes to `/login`.<br>- The real "Forgot password?" shows no demo contacts; the demo one does |
| Mutation check | With the hook made to treat `unavailable` as settled (the old behaviour), the Admin and Merchant outage tests fail (2 failed); the code was then restored |
| `npx vitest run tests/unit/infrastructure/data/api/session.test.ts` | **34 passed**. Restore is absent for `401`, `400`, `403 csrf_failed`, a Captain token and an unreadable answer. It is unavailable for network, `503`, `500`, `429` and the team gate, and each of these then restores on the next call through the same coordinator (refresh calls only). Timeout → unavailable |
| `login-dashboard-brand.test.tsx`, demo dashboard test | Now expects **no** registration link and no `/admin` link (passes). The file's separate brand-copy test still fails as before |
| `npx tsc --noEmit` | exit 0 |
| `npm test` | **836 passed, 1 failed, 5 skipped**. The only failure is the pre-existing `login-dashboard-brand` brand-copy test, which cannot find «شهم درايف»; it is unrelated and unchanged |
| Coverage (brand test excluded) | 95.97 / 93.46 / 96.07 / 98.00 (thresholds met) |
| `npm run build` | Succeeded (existing chunk-size warning) |
| Live API (isolated database `shahm_login_e2e2`, API on 5149) | **5/5 passed** (`tests/live`, with the new restore outcome assertions) |
| Browser | The full first-pass flow passed again on the same database. A phased outage run also passed: sign in, stop the API, reload `/admin/captain-registrations`, restart the API, retry. Details in [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md) |

## Docs updated

- Frontend: [`../frontend/web/ADMIN_PORTAL.md`](../frontend/web/ADMIN_PORTAL.md), [`../frontend/web/ARCHITECTURE.md`](../frontend/web/ARCHITECTURE.md), [`../frontend/web/MERCHANT_PORTAL.md`](../frontend/web/MERCHANT_PORTAL.md), [`../frontend/web/IMPLEMENTATION_STATUS.md`](../frontend/web/IMPLEMENTATION_STATUS.md), `web_frontend/CLAUDE.md`.
- Backend: [`../backend/AUTHORIZATION_AND_SESSIONS.md`](../backend/AUTHORIZATION_AND_SESSIONS.md) (client use only; policy unchanged), [`../backend/LOCAL_DEVELOPMENT.md`](../backend/LOCAL_DEVELOPMENT.md).
- Records: [`CHANGELOG.md`](CHANGELOG.md), [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md), [`../README.md`](../README.md).
