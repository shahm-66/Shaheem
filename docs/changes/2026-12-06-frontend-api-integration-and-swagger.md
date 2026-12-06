# Frontend API integration and Swagger UI — 2026-12-06

Status: **implemented and verified locally.** Not committed, not pushed and not deployed. No Render service exists, so nothing was verified on Render. No hosted database was touched. No decision in the register changed.

## Decisions taken in this task (implementation choices, not product rules)

1. **One base URL per build, origin only.**
   - Flutter `--dart-define=SHAHM_API_BASE_URL` and React `VITE_SHAHM_API_BASE_URL` hold the API origin only: scheme, host and port.
   - `/api/v1` and every operation path live in code. The prefix is added exactly once (`ApiConfig.endpoint` / `apiUrl`).
   - A value with a path, query, fragment or user info is rejected. The app then shows its "not configured" state; it never falls back to demo data.
2. **One transport, one session and one config per frontend.**
   - Shared code: Flutter `lib/data/api/`, React `src/infrastructure/data/api/`.
   - Per-feature calls: `…/modules/<feature>/`.
   - Adapters to domain ports: `…/data/repositories/`.
   - React composes everything only in `src/app/backend.ts`; Flutter only in `main.dart` (`ConfiguredBackend`).
   - The demo entry points (Flutter `DemoApp`, the web localStorage store) never call the API.
3. **Typed failures.**
   - Every call ends in a value or a typed failure: connectivity/network, timeout, caller cancellation (React), malformed answer (non-JSON, wrong shape, unexpected 2xx), session expired (Flutter), or a Problem Details problem.
   - A problem carries `status`, `code`, field errors, `traceId` and `Retry-After` (seconds or HTTP date).
   - Parsing never throws, and the safe `toString` never prints a body or a token.
4. **Session recovery** follows [`../backend/AUTHORIZATION_AND_SESSIONS.md` §7](../backend/AUTHORIZATION_AND_SESSIONS.md#7-recovery-rules-for-clients):
   - A `401` gets one refresh, then the same request is retried once, with the same `Idempotency-Key` and the same body.
   - Refreshes are coalesced, because the refresh token is single-use.
   - A refused refresh (`400`/`401`, `403 csrf_failed`, or a malformed token answer) ends the session.
   - 5xx, network, timeout, `429` and `403 team_access_denied` keep the credential and never sign out.
   - `401 invalid_registration_proof` belongs to the registration flow and never touches the sign-in session.
5. **Swagger UI.**
   - Swagger UI is served at `/swagger` over the generated `/openapi/v1.json`, in **Development and Testing only**. It uses the `Swashbuckle.AspNetCore.SwaggerUI` 11.0.1 static UI; the document generator is unchanged (Microsoft.AspNetCore.OpenApi).
   - The document now carries a `bearer` security scheme on non-anonymous operations, plus the `Idempotency-Key`, `X-Shahm-Registration-Proof` and `X-Shahm-Csrf` headers. These are derived from route metadata (declared problem codes and a `BrowserCsrfMetadata` marker), not written by hand.
   - The team header is never documented.
6. **Development allowed origin.** `http://localhost:5147`, the Swagger page's own origin, was added to `Auth:Browser:AllowedOrigins` in `appsettings.Development.json`, so `admin_web` sign-in can be tried from Swagger. Staging values are unchanged.
7. **`idempotency_conflict` on review** now shows the generic unexpected-error message in React. Before, it showed "busy, retry", but a retry with the same key and a different body can never succeed.

## Files

### Backend (`backend/`)

- **New:**
  - `shahm/Platform/Hosting/OpenApiSecurityAndHeaders.cs`: the security-scheme document transformer, the operation transformer for security and headers, and `UseLocalSwaggerUi()`.
- **Changed:**
  - `shahm.csproj`: added `Swashbuckle.AspNetCore.SwaggerUI` 11.0.1 (net10.0; it depends only on the ASP.NET Core framework; no known vulnerabilities at the time of the check).
  - `Platform/Hosting/EndpointConventions.cs`: `BrowserCsrfMetadata` and `WithBrowserCsrf()`.
  - `Platform/Hosting/ShahmApplication.cs`: transformer registration, and Swagger UI in Development/Testing.
  - Summaries and descriptions in `Identity/Features/Sessions/SessionEndpoints.cs`, `Accounts/Features/CaptainRegistration/{CaptainRegistrationEndpoints,AdminCaptainRegistrationEndpoints}.cs` and `Accounts/Features/Captains/CaptainEndpoints.cs`.
  - `appsettings.Development.json`: the allowed origin.
  - Tests in `tests/Integration/PlatformTests.cs` (the document's security and headers; Swagger UI served over the generated document) and `StagingTests.cs` (`/swagger` → `403` without a team token, `404` with one).

### Flutter (`mobile_frontend/`)

- **New:**
  - `lib/data/api/`: `api_failure.dart`, `api_transport.dart`, `captain_api_session.dart`.
  - `lib/data/api/modules/`: `auth/{auth_api,auth_dtos}.dart`, `captain_registration/captain_registration_api.dart`, `captain_profile/captain_profile_api.dart`.
  - `lib/data/repositories/{auth_repository_api,captain_account_repository_api}.dart`.
  - `lib/data/storage/session_credential_store.dart` (secure storage key `shahm.captain_session.refresh.v1`; refresh token only).
- **Rewritten:**
  - `lib/data/api/api_config.dart`: origin parsing and the single prefix.
  - `lib/data/repositories/captain_registration_repository_api.dart`: now on the shared transport. Behaviour is unchanged, except that `403 team_access_denied` → service unavailable, and a malformed answer keeps the attempt for a same-key retry.
- **Changed:**
  - `lib/main.dart`: `ConfiguredBackend`, the single composition. The removed `configuredCaptainRegistrationRepository()` is replaced by it.
  - `domain/errors/auth_exceptions.dart` (`AuthRateLimitedException`) and `domain/use_cases/sign_in.dart` (`SignInRateLimited`).
  - The sign-in cubit, state and failure message (`LoginFailure.rateLimited`).
  - ARB `loginRateLimited` (ar and en), with gen_l10n regenerated.
- **Tests:**
  - New: `api_config_test`, `api_transport_test`, `api_test_support`, `captain_api_session_test`, `auth_repository_api_test`, `captain_account_repository_api_test`, and the opt-in `test/live/api_live_test.dart`.
  - Updated: `captain_registration_repository_test` and `login_cubit_test`.
- All new and changed Dart code has English doc comments.

### React (`web_frontend/`)

- **New:**
  - `src/infrastructure/data/api/`: `config.ts`, `errors.ts`, `transport.ts`, `session.ts`.
  - `src/infrastructure/data/api/modules/`: `auth/authApi.ts` and `captainRegistrations/captainRegistrationsApi.ts`.
  - `src/infrastructure/data/repositories/captainRegistrationReviewRepository.ts`.
- **Removed** (`git rm`; replaced by the files above): `src/infrastructure/shahmApi.ts` and `tests/unit/infrastructure/shahm-api.test.ts`.
- **Changed:**
  - `src/app/backend.ts`: `createBackendWiring`, which re-exports the session types.
  - `features/admin/captain-registrations/CaptainRegistrationsPage.tsx`: the backend session bar «متصل بخادم شهم باسم …» with «الخروج من الخادم» behind a confirmation.
  - `messages.ts`: the team-gate sign-in message.
  - `.env.example`: notes that the value is the origin only.
- **Tests:**
  - New: `tests/unit/infrastructure/data/api/{support,config.test,transport.test,session.test}.ts`, `tests/unit/infrastructure/data/repositories/captain-registration-review-repository.test.ts`, and the opt-in `tests/live/backend-live.test.ts`.
  - Updated: `tests/unit/features/captain-registrations.test.tsx` (types; session-bar test).

## Route-to-screen checklist (all 40 operations in the local-test document)

The prefix `/api/v1` is omitted below.

**Column key:**
- **Who:** `anon` = anonymous; otherwise the role the server enforces.
- **Env:** `L` = mapped in `local-test`; `S` = mapped under the `staging` profile in source.
- **Backend:** "tested" = covered by the PostgreSQL integration suite (117/117).
- **Client:** "local e2e" = exercised by a client's live test against the local API on 2026-12-06.

No operation is verified on Render: no service exists.

| # | Method and path | Who | Env | Consuming screen | Backend | Client |
|---|---|---|---|---|---|---|
| 1 | `POST /auth/login` | anon | L S | Flutter Login; React review sign-in card | tested | **local e2e** (both) |
| 2 | `POST /auth/refresh` | anon (refresh credential) | L S | Flutter startup/session; React restore and 401 recovery | tested | **local e2e** (both) |
| 3 | `POST /auth/logout` | any signed-in | L S | Flutter sign-out; React «الخروج من الخادم» | tested | **local e2e** (both) |
| 4 | `GET /auth/me` | any signed-in | L S | Flutter sign-in and «حسابي» user | tested | **local e2e** (Flutter); React module only, unused |
| 5 | `POST /admin/accounts/{userId}/password-reset` | Admin | L S | Web Captains (still localStorage) | tested | not wired |
| 6 | `POST /admin/accounts/{userId}/status` | Admin | L S | Web Captains and Merchants (localStorage) | tested | not wired |
| 7 | `POST /admin/captains` | Admin | L; S only with provisioning authorization | none (operator/test path, D-A103) | tested | not wired (by design) |
| 8 | `GET /admin/captains` | Admin | L S | Web Captains (localStorage) | tested | not wired |
| 9 | `GET /admin/merchant-categories` | Admin | L S | Web Merchants form (localStorage) | tested | not wired |
| 10 | `GET /admin/captain-registration-requests` | Admin | L only | React «طلبات تسجيل الكباتن» | tested | **local e2e** (React) |
| 11 | `POST /admin/captain-registration-requests/{id}/approve` | Admin | L only | React «طلبات تسجيل الكباتن» | tested | **local e2e** (React and the Flutter live test) |
| 12 | `POST /admin/captain-registration-requests/{id}/reject` | Admin | L only | React «طلبات تسجيل الكباتن» | tested | **local e2e** (React and the Flutter live test) |
| 13 | `GET /admin/captains/{captainId}` | Admin | L S | Web Captain detail (localStorage) | tested | not wired |
| 14 | `PATCH /admin/captains/{captainId}` | Admin | L S | Web Captain edit dialog (localStorage) | tested | not wired |
| 15 | `PUT /admin/captains/{captainId}/rating` | Admin | L S | Web Captain rating (localStorage) | tested | not wired |
| 16–19 | `GET/POST /admin/governorates`, `GET/PATCH /admin/governorates/{id}` | Admin | L S | Web Catalogue/regions (localStorage) | tested | not wired |
| 20–23 | `GET/POST /admin/areas`, `GET/PATCH /admin/areas/{id}` | Admin | L S | Web Catalogue/areas (localStorage) | tested | not wired |
| 24–25 | `POST /admin/areas/bundles/preview`, `POST /admin/areas/bundles` | Admin | L S | Web area bundles (localStorage) | tested | not wired |
| 26 | `GET /admin/merchants` | Admin | L S | Web Merchants (localStorage) | tested | not wired |
| 27 | `POST /admin/merchants` | Admin | L; never S | Web Merchants create (localStorage) | tested | not wired |
| 28–30 | `GET/PATCH /admin/merchants/{id}`, `PATCH …/pickup` | Admin | L S | Web Merchant detail (localStorage) | tested | not wired |
| 31–35 | `GET …/pricing`, `PUT …/pricing/{areaId}`, `PUT …/coverage`, `POST …/pricing/copy/preview`, `POST …/pricing/copy` | Admin | L S | Web Merchant pricing (localStorage) | tested | not wired |
| 36 | `POST /captain/registration-requests` | anon | L only | Flutter `/register` | tested | **local e2e** (Flutter; React test submits directly) |
| 37 | `GET /captain/registration-requests/{id}/status` | anon + proof | L only | Flutter `/registration-status` | tested | **local e2e** (Flutter) |
| 38 | `GET /merchant/account` | Merchant | L S | Merchant portal (localStorage) | tested | not wired |
| 39 | `GET /merchant/destinations` | Merchant | L S | Merchant portal (localStorage) | tested | not wired |
| 40 | `GET /captain/profile` | Captain | L S | Flutter «حسابي» rating | tested | **local e2e** (Flutter) |

**Wired per frontend:**
- **Flutter:** 1, 2, 3, 4, 36, 37 and 40.
- **React:** 1, 2, 3, 10, 11 and 12.

**Slice 3:** the Flutter rating (40) was the next implemented endpoint with an existing screen. The web Catalogue, Merchant and pricing screens are built on the localStorage store and its `Result` actions. Moving them is a store-to-API refactor across many files, so it was not started here (see the limitations).

## URLs

- **Swagger UI (local):** `http://localhost:5147/swagger`.
- **OpenAPI:** `http://localhost:5147/openapi/v1.json`.
- **Hosted:** none. No Render service exists, and Swagger UI is not mapped in Staging.

## Contract discrepancies and notes (recorded, not approvals)

1. **Password policy (D-P53, open).** The backend local-test minimum is 15 characters; Flutter sign-in and registration check 8–128. The server's field codes are shown inline.
2. **Hosted registration (D-P45, open).** Registration routes are not mapped under `staging`.
3. **Account deletion (D-P39).** No route exists, so the Flutter deletion request still reports not configured.
4. **`/auth/me` has no phone number.** The Flutter `AppUser` built from the API has no phone. `fullName` can be `null`; the app falls back to the username.
5. **The pending/rejected applicant sign-in is the generic `invalid_credentials`** (server rule). The app cannot tell the user that their request is pending from the Login screen. The waiting screen covers that.
6. **Session loss inside a feature call** (Flutter rating) is shown as "unavailable". The app signs out at the next startup check, not immediately.
7. **Web Captains and approvals.** Approving a request does not add the Captain to the web Captains page, which is still localStorage.
8. **The Flutter debug preview** (D-A40) still exists alongside the real sign-in.

## Verification

Exact commands are in [`../quality/VERIFICATION.md` → 2026-12-06, frontend API integration](../quality/VERIFICATION.md).

| Check | Result |
|---|---|
| Backend suite (PostgreSQL + PostGIS, Docker) | **117/117** |
| OpenAPI after vs before | 40 = 40 operations, the same set; 36 secured, 4 anonymous; headers: `Idempotency-Key` ×19, `X-Shahm-Registration-Proof` ×2, `X-Shahm-Csrf` ×2; no team header |
| Swagger UI in headless Chrome | Rendered from the live document: 40 operations, 10 tags, Authorize button, no load error |
| Swagger routes by HTTP | anonymous invalid login → `401 invalid_credentials`; signed-in `GET /auth/me` → 200; no token → 401; approve without a key → `400 invalid_idempotency_key` |
| `flutter analyze` / `dart format` | clean / 0 changed |
| `flutter test` | **1,141 passed**, 2 skipped (live) |
| Flutter live (local API) | **2/2** |
| Web typecheck / build | clean / passes |
| Web `npm test` | **745 passed**, 1 failed (the pre-existing «شهم درايف» brand test), 2 skipped (live) |
| Web live (local API) | **2/2** |
| Web coverage (without the brand test) | 95.95 % statements, 93.5 % branches, 95.9 % functions, 97.9 % lines |

**Not run:** no iOS or Android simulator or device run; no interactive browser session (the Chrome extension was not connected); nothing on Render.

## Open approvals and next steps

1. **Hosted Swagger UI:** choose an access arrangement. The options and the exact deployment step are in [`../backend/STAGING_RENDER.md` → Hosted Swagger UI](../backend/STAGING_RENDER.md#hosted-swagger-ui-not-approved).
2. **Render service:** still pending owner setup (GitHub app access, service creation). Nothing may be deployed without approval.
3. **Hosted registration:** D-P45, and a rollout for migration R3 on Neon.
4. **Password policy:** D-P53.
5. **Account deletion contract:** D-P39.
6. **Web screens on the API:** Captains, Catalogue, Merchants and pricing need a planned store-to-API migration (more than 10 files; plan first).
7. **CSP:** when a hosted API origin exists, add it to `connect-src` in `web_frontend/vercel.json`.
