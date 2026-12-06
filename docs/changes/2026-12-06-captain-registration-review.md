# Captain self-registration and Admin review (D-A103) — 2026-12-06

**Owner decision (2026-12-06, Asia/Amman), recorded as D-A103** in [`../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md` §1.8](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md):

- A person without an account taps «ليس لدي حساب» on the Flutter Login. A form asks for full name, phone, username and password, with the button «إنشاء حساب جديد». The applicant then sees a waiting screen and has no Captain access until an Admin decides.
- The React Admin portal has a dedicated screen, «طلبات تسجيل الكباتن». Name and phone are the main columns, and each row has approve and reject actions.
- ASP.NET Core and PostgreSQL own the request status, the credentials, the review and the activation.
- The form has exactly four fields: no documents, vehicle, ID number, email or OTP.
- The old «إنشاء حساب» popup and the Admin-only Captain creation UI were removed.
- **Supersedes:** the popup in D-A39, and Admin-only Captain creation in D-A53, D-A65 and D-A97 (each marked "Partly superseded by D-A103"). **Still open:** D-P53 (password policy) and D-P45 (username reservation outside local-test).

Status: **implemented and verified locally.** Not committed, not pushed and not deployed. No hosted database was touched, and registration is not mapped under the `staging` profile.

## What changed

### Backend (ASP.NET Core 10, EF Core / Npgsql)

- **New aggregate** `CaptainRegistrationRequest` and table `identity.captain_registration_requests`.
  - Migration `20261206092118_CaptainRegistrationR3`, with the reviewed `sql/CaptainRegistrationR3.idempotent.sql`.
  - One request per user. Status is pending, approved or rejected; a decision is final. The table stores the SHA-256 proof digest, the operation id and a fingerprint, the reviewer and the times.
- **Endpoints** (full contract in [`../backend/API_CONTRACTS.md` → R3](../backend/API_CONTRACTS.md#implemented--captain-self-registration-and-admin-review-r3-d-a103)):
  - `POST /api/v1/captain/registration-requests`: anonymous, idempotent and rate-limited, with password hashing behind a concurrency gate.
  - `GET /api/v1/captain/registration-requests/{id}/status`: anonymous, proven by the `X-Shahm-Registration-Proof` header.
  - `GET /api/v1/admin/captain-registration-requests?status=`.
  - `POST /api/v1/admin/captain-registration-requests/{id}/approve` and `…/reject`: Admin only, idempotent, under an advisory lock plus `FOR UPDATE`.
    - A competing decision answers `registration_already_decided` (409).
    - Approval creates the Captain role, profile, Captain row, a 0-fils wallet and unavailable availability in one transaction, and audits the decision.
- **Gates:**
  - `AuthOptions.CaptainRegistrationEnabled`: on in local-test, or in non-Staging profiles that carry the D-P45 reference. Never on in Staging.
  - `AuthOptions.DirectCaptainProvisioningEnabled`: now governs `POST /admin/captains`, which is kept only as a confined operator/test path.
- **Supporting changes:** new problem codes, audit kinds and rate-limit options.
- **Files.** New:
  - `Modules/Accounts/Domain/CaptainRegistrationRequest.cs`
  - `Modules/Accounts/Infrastructure/CaptainRegistrationRequestConfiguration.cs`
  - `Modules/Accounts/Features/CaptainRegistration/{CaptainRegistrationEndpoints,AdminCaptainRegistrationEndpoints,RegistrationProof}.cs`
  - the migration and its SQL
  - `tests/Integration/CaptainRegistrationTests.cs`

  Changed:
  - `IAccountProvisioning.cs`, `AccountProvisioning.cs`, `AuthOptions.cs`
  - `AuditWriter.cs`, `ShahmApplication.cs`
  - `ShahmDbContextModelSnapshot.cs`
  - `ApiProblems.cs`, `ShahmExceptionHandler.cs`
  - tests: `ShahmApiFactory.cs`, `MigrationTests.cs`, `PlatformTests.cs`, `StagingTests.cs`

### Flutter (`mobile_frontend/`)

- **Routes:** `/register` (`RegistrationScreen`) and `/registration-status` (`RegistrationStatusScreen`).
  - `resolveRedirect` gains `pendingRegistration`.
  - A stored request makes startup reopen the waiting screen. Protected routes stay closed to applicants.
- **Domain, data and state layers:**
  - entities, a sealed `RegistrationException`, a repository port and use cases
  - the HTTP adapter (`SHAHM_API_BASE_URL` dart-define) and a "not configured" placeholder
  - `RegistrationCredentialStore` on `flutter_secure_storage`, which keeps only `{requestId, proof}` after a receipt; the password is never stored
  - `PendingRegistrationCubit`, `RegistrationCubit` and `RegistrationStatusCubit`
- **Retries:** a retry after a lost answer reuses the same operation id and proof.
- **Status checks:** the waiting screen checks on show, on resume and on «تحديث الحالة», with no polling.
- **Removed:** `lib/view/screens/authentication/widget/create_account_popup.dart`. Its only caller, `login_screen.dart`, was checked first.
- **Dependency:** `flutter_secure_storage: ^11.2.0` added to `pubspec.yaml` (`flutter pub get`), as the task required secure storage. `pubspec.lock` and the macOS plugin registrant were regenerated.
- **Strings:** new Arabic and English entries in `app_ar.arb` and `app_en.arb`, and gen_l10n output regenerated.
- **Documentation:** all new and changed Dart code carries English doc comments. Flow document: [`../../mobile_frontend/docs/architecture/CAPTAIN_REGISTRATION_FLOW.md`](../../mobile_frontend/docs/architecture/CAPTAIN_REGISTRATION_FLOW.md).
- **Tests:** new `captain_registration_repository_test.dart`, `registration_cubits_test.dart` and `registration_flow_test.dart`; updated `login_screen_test.dart`, `route_guard_test.dart` and `fakes.dart`.

### React Admin (`web_frontend/`)

- **New route** `/admin/captain-registrations` «طلبات تسجيل الكباتن».
  - It appears in the sidebar after «الكباتن» and as a dashboard quick action.
  - It is the first web screen backed by the real API.
- **New files:**
  - `application/captainRegistrations.ts`: the port and types.
  - `infrastructure/shahmApi.ts`: the backend Admin client.
    - The access token is kept in memory only, with the HttpOnly refresh cookie and `X-Shahm-Csrf` on refresh and logout.
    - The review API sends an `Idempotency-Key`.
  - `app/backend.ts`: composition from `VITE_SHAHM_API_BASE_URL`.
  - `features/admin/captain-registrations/*`.
  - `.env.example`.
- **Behaviour:**
  - Confirmations, a per-row lock and an idempotency key reused on retry.
  - The queue is re-read after every decision.
  - Not-configured, sign-in, loading, empty and error states.
- **Removed:**
  - the «إضافة كابتن» button and the `?new=1` effect on `CaptainsPage`
  - the dashboard «إضافة كابتن» link
  - `CaptainFormDialog` create mode; the dialog is now edit-only

  The store's `createCaptain` is kept because it has non-UI callers in tests and fixtures.
- **Tests:**
  - new `tests/unit/infrastructure/shahm-api.test.ts`, `tests/unit/application/captain-registrations.test.ts` and `tests/unit/features/captain-registrations.test.tsx`
  - updated `owner-ui-2026-11-25.test.tsx`, `login-dashboard-brand.test.tsx` and `shells-settings.test.tsx`

### Documentation

- **Decisions:**
  - Register: §1.8 D-A103, plus supersession prefixes on D-A39, D-A53, D-A65 and D-A97.
  - `../decisions/INDEX.md`, `IMPLEMENTATION_ALIGNMENT.md` (row 46) and `OPEN_QUESTIONS.md` (D-P45 and D-P53 notes).
- **Database:**
  - `SCHEMA.md`, `DATA_DICTIONARY.md`, `RELATIONSHIPS_AND_CONSTRAINTS.md`, `BUSINESS_TRANSACTIONS.md`, `READ_MODELS.md`, `EVOLUTION.md` and `README.md`.
  - The ERD generator, a new [implemented R1 + R2 + R3 ERD](../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R3-captain-registration.drawio), and `erd/README.md`.
- **Backend:**
  - `API_CONTRACTS.md`, `AUTHORIZATION_AND_SESSIONS.md`, `ARCHITECTURE.md`, `IMPLEMENTATION_STATUS.md`, `README.md`, `STAGING_RENDER.md` and `LOCAL_DEVELOPMENT.md`.
  - Class diagram page p127, "R3 · Captain registration", and `diagrams/README.md`.
- **Mobile:**
  - The new flow document.
  - `ROUTING_AND_STARTUP.md`, `CLAUDE_PROJECT_INSTRUCTIONS.md`, `STORE_SUBMISSION_COMPLIANCE.md`, `PRODUCT_OVERVIEW.md`, `PROJECT_STATUS.md`, `docs/README.md` and `mobile_frontend/CLAUDE.md`.
  - Dated audit and inventory reports were left unchanged as historical snapshots.
- **Web:**
  - `../frontend/web/ADMIN_PORTAL.md`, `../frontend/web/IMPLEMENTATION_STATUS.md`, `web_frontend/docs/SHAHM-PROJECT.md` §4.1 and `web_frontend/CLAUDE.md`.
- **Quality:** [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md) and [`CHANGELOG.md`](CHANGELOG.md).

The existing staged record [`2026-12-05-hosted-staging-progress.md`](2026-12-05-hosted-staging-progress.md), with its CHANGELOG and VERIFICATION lines, belongs to the earlier Staging work and was not changed by this task.

## Verification

Exact commands and results are in [`../quality/VERIFICATION.md` → 2026-12-06](../quality/VERIFICATION.md):

| Check | Result |
|---|---|
| Backend tests | 115/115 |
| Clean migration to R3 | confirmed |
| ERD catalog | 24 tables, 153 columns, 37 FKs, all `RESTRICT` |
| `flutter analyze` | clean |
| `flutter test` | 1102 passed |
| Web `npm test` | 712/713; the one failure is a pre-existing brand test that fails the same way at HEAD |
| Web `npm run build` | passes |
| Scripted live HTTP acceptance against a local API and database | 23/23 |

No simulator or device run was made.

## Concerns and follow-ups (need an owner decision or a later task)

1. **Web demo has no way to add Captains.** The localStorage prototype starts empty and the create UI was removed. A presenter-only demo tool could restore this; this needs an owner decision.
2. **Flutter recovery gap.** If the app is killed between sending a request and receiving the receipt, nothing is stored. The username then stays reserved until an Admin helps. A recovery contract is not decided.
3. **Flutter sign-in is still a placeholder.** An approved Captain is verified to sign in against the API, but cannot yet sign in from the app (separate auth-integration task).
4. **Password policy mismatch (D-P53 open).** The backend local-test policy is 15 or more characters, while the app only checks that the field is not empty. The server's field codes are shown inline.
5. **The web Captains page still reads the localStorage store.** Approving a request does not add the Captain there.
6. **Text buttons in the review table.** The review table uses text buttons «موافقة» and «رفض» rather than the icon-only `IconAction` row convention, so the two decisions cannot be mistaken for each other.
7. **CSP.** When a hosted API origin exists, add it to the `connect-src` of the Report-Only CSP in `web_frontend/vercel.json`.
8. **Staging.** Registration is never mapped in Staging; hosted rollout needs its own approval (and D-P45).
9. **Not opened in draw.io.** The draw.io files were generated and checked as well-formed XML, but not opened in draw.io.
10. **Pre-existing web test failure.** The `login-dashboard-brand` copy test fails at HEAD. It was not changed in this task.
