# Authentication feature organization review — 2026-12-06

The owner moved the Flutter sign-in screens into `authentication/sign_in/` and the sign-up screens into `authentication/sign_up/`. This task reviewed and finished that move, and checked the matching React feature for the same kind of ownership problem.

**Scope:** folder ownership, imports, router wiring, tests and docs only. D-A103 behaviour, the API and database contracts, and every user-visible route are unchanged. No decision changed, so the approvals register was not edited. Not committed, not pushed and not deployed.

## Flutter

### Final tree

```text
mobile_frontend/lib/view/screens/authentication/
├── sign_in/
│   ├── cubit/   login_cubit.dart, login_state.dart (part)
│   ├── view/    login_screen.dart
│   └── widget/  debug_preview_button.dart, forgot_password_popup.dart, login_failure_message.dart,
│                login_form.dart, login_terms_action.dart
└── sign_up/
    ├── registration_screen/
    │   ├── cubit/   registration_cubit.dart, registration_state.dart (part)
    │   ├── view/    registration_screen.dart
    │   └── widget/  registration_form.dart
    └── registration_status_screen/
        ├── cubit/   registration_status_cubit.dart, registration_status_state.dart (part)
        └── view/    registration_status_screen.dart
```

These did not move:
- `lib/view/app_state/registration/pending_registration_cubit.dart`
- `lib/domain/{entities,errors,repositories,use_cases}/` for registration
- `lib/data/api/api_config.dart`
- `lib/data/repositories/captain_registration_repository_{api,placeholder}.dart`
- `lib/data/storage/registration_credential_store.dart`

### What was checked

- **Every file has a destination.** Each of the 15 deleted files (8 sign-in, 7 sign-up) has a matching new file. A diff against `HEAD` (`81354f3`) shows only import lines changed, in 4 moved files. No owner edits to logic, comments or strings, so nothing needed preserving or reverting.
- **No stale paths or broken imports in code.** No first-party Dart file under `lib/`, `test/` or `integration_test/` still points at `screens/registration_screen`, `screens/registration_status_screen` or `screens/authentication/{view,cubit,widget}`. All 1,678 `import`/`export`/`part` directives resolve to existing files. The three `part` files moved with their libraries.
- **The owner's import updates are complete.** The changes in `go_router.dart` and 13 test files are import lines only (25 lines in 14 files). `main.dart` imports no moved file.
- **Router wiring is unchanged.**
  - `/login` keeps its own `LoginCubit(signIn, sessionCubit)`.
  - `/register` keeps `RegistrationCubit(submitCaptainRegistration)`.
  - `/registration-status` keeps `RegistrationStatusCubit(…)`.
  - Redirects still come only from `resolveRedirect`.
  - Forgot-password (`sign_in/widget/forgot_password_popup.dart`) and «ليس لدي حساب» are covered by the login and flow tests.
- **No empty folders left behind.** The move left no empty or duplicate folders, and the old root folders are gone.

### Placement rationale

- **`authentication/` is one area grouped by what the user is doing:** signing in or signing up. Inside it, each screen keeps the project's usual `view/`, `cubit/` and `widget/` folders, where it has files. The status screen has no widgets, so it has no `widget/` folder, the same as `about_screen`.
- **The form and the waiting screen stay separate.** They have their own routes and their own Cubits with different lifetimes: the form is closed after a receipt, and the status screen is reopened from Splash.
- **`PendingRegistrationCubit` stays app-level state** in `view/app_state/registration/`. `main.dart` creates it once and `go_router.dart` and `resolveRedirect` read it for startup and redirects, so it does not belong to one screen.
- **The domain and data layers stay where they are.** Handling of the proof and password is unchanged.

## React: placement checked, no move made

- **`features/admin/captain-registrations/` stays.** It is an Admin review feature: page, queue hook, approve and reject actions, and review copy. It sits next to `features/admin/captains/` under the existing `/admin/*` convention. The route `/admin/captain-registrations` in `src/app/App.tsx`, the sidebar entry in `AdminLayout.tsx`, the dashboard quick action and the link from `CaptainsPage` are unchanged.
- **`BackendAdminSignIn.tsx` stays local.**
  - It has one consumer, `CaptainRegistrationsPage.tsx`. No other screen uses the real API, so there is no second sign-in to share.
  - Its text is review-specific («طلبات التسجيل محفوظة في الخادم. ادخل بحساب مدير في الخادم لمراجعتها.»), as are its failure messages in `messages.ts`.
  - Moving it into `features/auth/` would mix it with the demo login. `features/auth/` holds `LoginPage`, the demo sign-in hooks and the backgrounds, which work on the client-side demo session only.
  - Revisit this when a second screen needs the real API: the reusable form would then go under `features/auth/`, and the review copy would stay in the Admin feature.
- **Layer boundaries are correct.**
  - The feature imports only `@/app/backend` (wiring and types) and `@/application/captainRegistrations` (via the port types).
  - `infrastructure/shahmApi.ts` imports only the application contract.
  - No feature imports `@/infrastructure` apart from the documented `placeSearch` exception in `web_frontend/CLAUDE.md`.
- **No web docs needed changes,** because the organization did not change. `docs/frontend/web/ADMIN_PORTAL.md` already describes this placement.

## Docs corrected (live guidance only)

- `mobile_frontend/docs/architecture/CAPTAIN_REGISTRATION_FLOW.md`: the layer table paths, plus a new presentation-layout section with the tree and rationale.
- `mobile_frontend/docs/architecture/ROUTING_AND_STARTUP.md`: the debug-preview removal path.
- `mobile_frontend/docs/architecture/STATE_MANAGEMENT.md`: the `LoginCubit` file path.
- `mobile_frontend/docs/architecture/ARCHITECTURE.md`: the `view/` tree and the screens list now show the authentication grouping.
- `mobile_frontend/docs/ui/SHARED_UI_COMPONENTS_REFERENCE.md`: the `LoginTermsAction` path.
- `mobile_frontend/docs/release/STORE_SUBMISSION_COMPLIANCE.md`: the account-creation row's source paths.
- `mobile_frontend/CLAUDE.md`: the D-A103 routing bullet names the screen folders and the app-level Cubit's home.
- `mobile_frontend/docs/project/PROJECT_STATUS.md`: §0.6 organization note.

**Left as dated snapshots:**
- `docs/02_FILE_BY_FILE_INVENTORY.md`, `docs/01_APPLICATION_AUDIT_REPORT.md` and `docs/quality/reports/2026-11-22-post-fix/*`
- the verification note in `docs/quality/ENGINEERING_LESSONS.md` (it records which files a past task formatted)
- the earlier task record `docs/changes/2026-12-06-captain-registration-review.md`

## Verification

The exact commands are in [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

| Check | Result |
|---|---|
| `flutter analyze` | No issues found |
| Targeted Flutter tests (login, login Cubit, registration flow, registration Cubits, route guard, startup) | 147 passed |
| Full `flutter test` | 1,102 passed |
| `dart format` check on the moved and changed files | 0 changed |
| Web `npm run typecheck` | clean |
| Targeted web tests | 72/73 |
| Full web `npm test` | 712/713 |
| Web `npm run build` | passes |
| `git diff --check` | clean |

The one web failure in both runs is the same «شهم درايف» brand-copy test (`login-dashboard-brand.test.tsx`). It fails identically at `HEAD`, so it is pre-existing and unrelated.

## Handoff note

The owner's move is still in the working tree: the old paths show as deleted (` D`) and `sign_in/` and `sign_up/` show as untracked. Stage both sides together, for example `git add -A mobile_frontend/lib/view/screens/authentication mobile_frontend/lib/view/screens/registration_screen mobile_frontend/lib/view/screens/registration_status_screen`, so Git records renames. The untracked `shahem/` folder is unrelated and was not touched.
