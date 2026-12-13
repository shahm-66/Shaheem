# SHAHM Flutter — Captain registration and waiting flow (D-A103)

Owner decision **D-A103** (2026-12-06): a person without an account registers
from Login and waits for an Admin decision. The backend owns the request
status, the credentials, the review and the activation; the app only
submits, remembers how to ask about the request, and shows the answer.
Task record: [`../../../docs/changes/2026-12-06-captain-registration-review.md`](../../../docs/changes/2026-12-06-captain-registration-review.md).
API contract: [`../../../docs/backend/API_CONTRACTS.md`](../../../docs/backend/API_CONTRACTS.md#implemented--captain-self-registration-and-admin-review-r3-d-a103).

## 1. User flow

```text
Login ── «ليس لدي حساب» (push) ──► /register  «إنشاء حساب كابتن»
                                     │  full name · phone · username · password
                                     │  «إنشاء حساب جديد»
                                     ▼  backend receipt only (go — replaces the form)
                              /registration-status  «حالة طلب التسجيل»
                    pending  «طلبك قيد المراجعة»   → «تحديث الحالة», «العودة لتسجيل الدخول» (request kept)
                    approved «تمت الموافقة على طلبك» → «تسجيل الدخول» (request forgotten) → normal Login
                    rejected «لم تتم الموافقة على طلبك» → «العودة لتسجيل الدخول» (request forgotten)
                    untracked «تعذّر متابعة الطلب من هذا الجهاز» (proof refused) → back to Login
```

- Exactly **four fields**. No documents, vehicle, ID number, email or OTP —
  adding any needs an owner decision.
- The applicant gets **no session** at any point. Approval does not sign the
  Captain in: they use the normal Login with the username and password they
  chose. Since 2026-12-06 sign-in uses the API too when
  `SHAHM_API_BASE_URL` is set ([task](../../../docs/changes/2026-12-06-frontend-api-integration-and-swagger.md)).
- «لدي حساب بالفعل» and the app bar's Back return to Login.

## 2. Routes and the redirect policy

| Path | Screen | Access |
|---|---|---|
| `/register` | `RegistrationScreen` | Public (`RouteGuard.registrationRoutes` ⊂ `publicRoutes`) |
| `/registration-status` | `RegistrationStatusScreen` | Public |

`resolveRedirect` stays the only startup/auth policy. It gains one input,
`pendingRegistration` (`PendingRegistrationState` from the app-level
`PendingRegistrationCubit`):

| Session | Location | Rule |
|---|---|---|
| Unauthenticated | `/register`, `/registration-status` | Allowed |
| Unauthenticated | Splash `/` after startup | `PendingRegistrationUnknown` → wait (no redirect yet); `PendingRegistrationOutstanding` → `/registration-status`; `PendingRegistrationNone` → `/login` |
| Unauthenticated | Any protected route (`/home`, deep link, Back) | `/login`, as before — a pending applicant has no session, so Home stays closed |
| Authenticated | Registration routes | Treated like other public routes (→ the post-sign-in destination: Home, or Current Order when one is active) |
| Unknown (startup) | Registration routes | Unchanged startup rules: a public route stays open while startup checks run |

The router refresh listens to `PendingRegistrationCubit` as well. The
startup recovery guard in `main.dart` skips both registration locations.

## 3. Layers and files

| Layer | File | Responsibility |
|---|---|---|
| Domain | `lib/domain/entities/captain_registration.dart` | `CaptainRegistrationDetails` (its `toString` never contains the password), `CaptainRegistrationState`, `CaptainRegistrationStatus` |
| Domain | `lib/domain/errors/registration_exceptions.dart` | Sealed `RegistrationException`: Validation (field codes), UsernameUnavailable, Throttled (`retryAfter`), Connectivity, ServiceUnavailable, ProofInvalid, Conflict, NotConfigured, Unexpected |
| Domain | `lib/domain/repositories/captain_registration_repository.dart`, `lib/domain/use_cases/captain_registration.dart` | Port + `SubmitCaptainRegistration`, `CheckCaptainRegistrationStatus`, `HasStoredCaptainRegistration`, `ClearCaptainRegistration` |
| Data | `lib/data/api/string_api.dart` | `StringApi`: the `SHAHM_API_BASE_URL` value, the `/api/v1` prefix and the paths `registrationRequests` and `registrationStatus(requestId)` |
| Data | `lib/data/api/api_config.dart` | `ApiConfig.baseUri`: the validated origin (unset or invalid → placeholder repository). `endpoint` joins origin, prefix and path once |
| Data | `lib/data/api/api_transport.dart`, `lib/data/api/api_failure.dart` | The one shared transport (timeout, connectivity mapping) and the typed `ApiFailure` / `ApiProblem` (status, code, field errors, `traceId`, `Retry-After`) |
| Data | `lib/data/api/modules/captain_registration/captain_registration_api.dart` | The two calls: submit (`Idempotency-Key` + `X-Shahm-Registration-Proof`, expects `201`) and status (proof header, expects `200`) |
| Data | `lib/data/repositories/captain_registration_repository_api.dart` | Adapter: retry with the same operation id, proof and payload; `ApiFailure` → typed exception mapping (`403 team_access_denied` → service unavailable; `401 invalid_registration_proof` stays in this flow and never touches the sign-in session); storing the reference after a receipt |
| Data | `lib/data/repositories/captain_registration_repository_placeholder.dart` | "Not configured" answers when no base URL is set |
| Data | `lib/data/storage/registration_credential_store.dart` | `RegistrationCredentialStore` port + `SecureRegistrationCredentialStore` (`flutter_secure_storage`) |
| View (app) | `lib/view/app_state/registration/pending_registration_cubit.dart` | Reads storage once at startup; any storage error counts as "none" so startup never blocks |
| View | `lib/view/screens/authentication/sign_up/registration_screen/` | `RegistrationCubit` (form state, local checks, failure counter; the password is not kept in state), `RegistrationForm`, `RegistrationScreen` |
| View | `lib/view/screens/authentication/sign_up/registration_status_screen/` | `RegistrationStatusCubit` (Loading / Ready / Unavailable / Untracked; coalesced refresh), `RegistrationStatusScreen` |

The login feature is unchanged apart from the «ليس لدي حساب» action:
`LoginCubit` knows nothing about registration.

Presentation layout (owner move, 2026-12-06): sign-in and sign-up share one
authentication area, and each screen keeps the usual `view/`, `cubit/` and
`widget/` folders where it has files:

```text
lib/view/screens/authentication/
├── sign_in/                          # /login — LoginScreen, LoginCubit, login widgets
└── sign_up/
    ├── registration_screen/          # /register — form, RegistrationCubit
    └── registration_status_screen/   # /registration-status — waiting screen, RegistrationStatusCubit
```

The form and the waiting screen stay separate because they have their own
routes and Cubit lifetimes. `PendingRegistrationCubit` stays in
`lib/view/app_state/registration/`: `main.dart` and `go_router.dart` use it
for startup and redirects, so it is app-level state rather than part of one
screen. Entities, use cases and the repository port stay in `lib/domain/`;
the HTTP adapter and the secure proof store stay in `lib/data/`.

## 4. Submission, retry and the proof

- Each new attempt creates an **operation id** (UUID v4, sent as
  `Idempotency-Key`) and a **proof** (32 `Random.secure` bytes, unpadded
  base64url, header `X-Shahm-Registration-Proof`). The server stores only the
  proof's SHA-256 digest.
- A retry with **identical details** after a transient failure
  (connectivity, timeout, 5xx/`service_unavailable`, 429) reuses the same
  operation id and proof, so a lost response can never create a second
  request. A definitive answer (validation, username taken, conflict) or
  changed details start a new attempt.
- Only after a backend receipt does the app store `{requestId, proof}` as one
  JSON value under `shahm.captain_registration.v1` in platform secure storage
  (iOS accessibility `first_unlock_this_device`). The password is never
  stored, logged or put in state. `RegistrationCubit` holds it privately and
  drops it, with the field, after a definitive answer and on close; it stays
  only while the same request can be retried (no connection, throttled,
  outage). The repository's in-memory attempt never contains it, and the
  waiting screen receives only the request id and the proof (D-A118).
- Local checks are convenience only: name required and ≤ 100, phone through
  `Validators.phone` (Arabic-Indic digits normalized), username through
  `Validators.loginUsername`, and the password through `PasswordPolicy`
  (`lib/util/validators/password_policy.dart`, D-P53), which shows every
  broken rule; it is sent exactly as typed. The server decides, and its field
  codes (`password_too_short`, `phone_invalid`, `username_unavailable`, …)
  are shown inline on the matching field; unknown codes show a generic field
  message.

## 5. Waiting screen

- Checks once when shown and again (coalesced into one request) whenever the
  app returns to the foreground (`AppLifecycleListener.onResume`) or the user
  taps «تحديث الحالة». No periodic polling.
- A failed refresh keeps the last confirmed status and shows a small live
  message under it; with no status yet it shows a retry state.
- A refused proof (`401 invalid_registration_proof`) clears the stored
  reference and shows the untracked explanation.
- No Back button: it is the root of the unauthenticated waiting flow.
- Restart: the stored reference makes startup open `/registration-status`
  again.

## 6. Known limitation

If the app is killed **after** sending a submission and **before** the
receipt arrives, the in-memory attempt is lost and nothing is stored (the
password is never persisted, so the request cannot be replayed). The
username is then reserved by the server-side request; a later submission
with the same username gets «اسم المستخدم مستخدم مسبقاً». The same applies
when details change after a transient failure. Recovery needs Admin help
until a recovery contract is decided.

## 7. Tests

| Suite | Covers |
|---|---|
| `test/captain_registration_repository_test.dart` | Request shape and headers, proof format, lost-response replay, new operation after a definitive answer, problem → exception mapping, timeout, status read with the stored proof only, clear |
| `test/registration_cubits_test.dart` | Local checks, normalization, password kept as typed, double-tap guard, server field codes, failure counter, coalesced refresh, refusal → untracked, startup lookup never blocks |
| `test/route_guard_test.dart` (group "registration flow") | Public registration routes, splash → waiting screen / Login, protected routes closed for an applicant |
| `test/registration_flow_test.dart` | Through `MainApp` and the real router: Login → form → submit → pending; Home deep link refused; inline server errors; restart resumes the waiting screen; foreground re-check; approved → Login; rejected/untracked forget the request; retry state; 320 px at text scale 2 |
| `test/login_screen_test.dart` | «ليس لدي حساب» opens `RegistrationScreen`; Back returns to Login |
