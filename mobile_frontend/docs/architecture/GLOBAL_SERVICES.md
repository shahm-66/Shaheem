# SHAHM Flutter — Global Services and App-Level State

**Focused amendment (2026-11-24, D-A82/D-A83; client implemented 2026-11-24):** the Home
emblem/greeting adds no service/request; remove the Home-only wallet read
when its consumer is removed. Preserve Wallet's existing authoritative
owner and confirmed-completion invalidation. Active/completed order read
contracts need optional customer name/phone/delivery notes and required
area/full fee. Reuse already-loaded complete history data; any detail read
is on demand and session-guarded, not per-row or periodic. Customer data
must not enter push, public offer, diagnostics or analytics payloads. Exact
transport schemas and retention rules remain unspecified; no adapter or
new endpoint was implemented by the documentation task.

**Note:** existing Cubits and repository method names below describe the 2026-11-11 Flutter snapshot. The authoritative new target is approved in D-A53–D-A58; no production integration has been implemented in the available source.

The app-wide connectivity monitor, global banner, lifecycle handling, session
state and the auth use cases. Decisions referenced: D-A10 to D-A18, D-R02,
D-R07, D-R08.

---

## 1. What is app-wide

| Component | Path | Instances |
|---|---|---|
| `InternetConnectionService` (`InternetConnectionCheckerPlusService`) | `lib/helper/network/internet_connection_service.dart` | 1, created in `main()` |
| `AppConnectivityCubit` + `AppConnectivityState` | `lib/view/app_state/connectivity/` | 1, created in `MainApp` |
| `GlobalConnectivityBanner` | `lib/view/app_state/connectivity/global_connectivity_banner.dart` | Mounted once in `MaterialApp.router`'s `builder` |
| `AppSessionCubit` + `AppSessionState` | `lib/view/app_state/session/` | 1, created in `MainApp` |
| `AuthRepository` (`AuthRepositoryApi` when `SHAHM_API_BASE_URL` is set, otherwise `AuthRepositoryPlaceholder`) | contract in `lib/domain/repositories/`, implementation in `lib/data/repositories/` | 1, created in `main()` |
| `ConfiguredBackend` (one `ShahmApiTransport`, `AuthApi`, `CaptainApiSession` over `SecureSessionCredentialStore`) | `lib/main.dart`; layer in `lib/data/api/` | 0 or 1, created in `main()` only when the define is valid |
| `CheckAuthStatus`, `GetCurrentUser`, `SignIn`, `SignOut` | `lib/domain/use_cases/` | Stateless, built in `MainApp` (`SignIn` is passed to the router for `LoginCubit`) |

Composition and ownership are described in `ARCHITECTURE.md` §4.

## 2. Connectivity

### 2.1 Service

```dart
enum InternetReachability { unknown, connected, disconnected, checkFailed }

abstract class InternetConnectionService {
  Stream<InternetReachability> get statusChanges; // probes only while listened to
  Future<InternetReachability> checkNow();        // bounded; never unknown
  Future<void> dispose();
}
```

`InternetConnectionCheckerPlusService({connection, checkInterval = 10 s,
checkTimeout = 10 s})`:
- **Real reachability:** it makes real requests to public endpoints, rather
  than reading the Wi-Fi state. Built on `internet_connection_checker_plus`
  3.1.2.
- **Owns its package instance:** `createInstance` rather than the singleton,
  so `dispose()` is safe.
- **Stream:** probes every 10 s only while it has a listener, and emits only
  on change. This is not high-frequency (D-R08).
- **`checkNow()`:**
  - A timeout or error gives `checkFailed`, **never** `disconnected`.
  - Concurrent calls share one probe.
- **No package types** are exposed to Cubits or UI.

### 2.2 `AppConnectivityCubit`

State: `AppConnectivityState { status, isChecking, isDisconnected }`, which
starts `unknown`.

| Method | Behavior |
|---|---|
| `start()` | Subscribe once and run the initial check. Repeated calls do nothing |
| `check()` → `Future<InternetReachability>` | Shared bounded check. A newer stream event supersedes an in-flight check result |
| `pauseMonitoring()` / `resumeMonitoring()` | Cancel the subscription / resubscribe plus one check (resume only after a pause) |
| `close()` | Cancels the subscription |

### 2.3 Lifecycle (D-A18)

`MainApp` owns an `AppLifecycleListener`:
- `onPause` calls `pauseMonitoring`.
- `onResume` calls `resumeMonitoring`.

**How it behaves:**
- **Stale events:** cancelling and later resubscribing (the package README's
  guidance) avoids buffered stale events.
- **Background:** no probes run.
- **Process restart:** monitoring doesn't continue after the OS suspends or
  kills the app. A new process starts with `unknown` and a fresh check.
- **Session:** it is **not** revalidated on resume, and Splash isn't shown
  again.

### 2.4 Global banner

`GlobalConnectivityBanner(child:)` wraps the routed Navigator. It shows a top
bar (in the primary color, inside the safe area) with «لا يوجد اتصال
بالإنترنت» and Retry, which calls the shared `check()` and is disabled while
checking.

**Shown only when:**
- The connection is confirmed `disconnected`, **and**
- The session isn't `SessionUnknown`. During startup, `NoInternetScreen`
  handles offline instead.

**Behavior:**
- `checkFailed` and `unknown` never show it.
- It never navigates.
- The routed child keeps its position in the tree, so toggling the banner
  doesn't rebuild routes or lose their state.
- The top inset is removed from the child while the bar is visible.
- `GlobalConnectivityBanner.barKey` identifies the bar in tests.

### 2.5 Rules for consumers

- **Display:** `context.watch<AppConnectivityCubit>().state`. **One-shot
  check:** `context.read<AppConnectivityCubit>().check()`.
- **Never** create a service, subscribe to it, or add a banner from a screen
  or feature Cubit.
- **Not an API gate** (D-A12):
  - Don't block requests on the cached state, and don't assume they'll
    succeed.
  - Classify each request failure from its real error.
  - An internet probe says nothing about SHAHM backend health.

| State | Meaning | UI |
|---|---|---|
| `disconnected` | No usable public internet | Global banner; startup shows No Internet |
| `connected` | Public internet reachable | No banner |
| `checkFailed` / `unknown` | No reliable result | No "offline" claim; bounded retry at startup |
| Backend unavailable | Internet OK, SHAHM API failing | Feature or service error with Retry |
| Request-specific failure | One request failed | Handled by the repository or feature |

## 3. Session and current user

### 3.1 Approved backend session contract (D-A53)

- ASP.NET Core Identity manages users, Admin permissions, roles, passwords and
  active/suspended status. Admin creates accounts, resets passwords and
  completes profiles; an incomplete captain profile cannot receive offers.
- Access JWT: **15-minute** lifetime, retained **in memory** on Flutter.
  Refresh token: hashed on server, rotated on refresh, **90-day idle
  expiration** renewed on valid authenticated activity. Flutter stores the
  refresh credential only in `flutter_secure_storage`.
- Only one device session is active per captain. A new sign-in immediately
  invalidates the older session while preserving any in-progress order.
  Account suspension/revocation must affect both protected API requests
  and refresh-token renewal immediately, even if an access token has not
  naturally expired. Admin handles the captain's active delivery.
- On an expired access token, try one controlled refresh/retry flow; do
  **not** sign out on every ordinary `401` before checking whether refresh
  can succeed. On rejected/expired/revoked refresh or suspended account,
  clear local credentials and sign out; on a network outage/5xx keep the
  recoverable session state and show a specific error, never an invented
  invalid-password or logged-out response.
- Username is case-insensitive on the server. Trim only its outer spaces
  at sign-in; send password unchanged. Password and tokens are never logged.

### 3.2 Approved REST, realtime, notifications and GPS services

- `data/` owns typed REST clients generated and tested against OpenAPI.
  Use POST business commands for order state changes and stable RFC 9457
  Problem Details error codes. Keep domain repositories and use cases
  independent of generated types.
- SignalR pushes foreground changes, while FCM/APNs carry **operational
  order alerts** (D-A72); **PostgreSQL** remains authoritative for orders,
  offers and wallet. There is no notification feed or unread count. An order
  event (push, SignalR, resume/reconnect) only **requests an authoritative
  REST re-read**: pending offers through `PendingOffersCubit`, the active
  order through `CurrentOrderCubit`'s coalesced recovery read. Event payloads
  never become state. Subscriptions are owned by the authenticated scope and
  are cancelled on sign-out, session change or account deletion; late
  answers are dropped by generation checks. No production push adapter
  exists yet (no credentials, no event schema invented).
  Never hold a persistent mobile SignalR channel in the background as a
  requirement.
- PostgreSQL transactional outbox persists critical business events with
  operation records; worker retries delivery. Device push cannot be
  guaranteed and must have bounded offer TTL. Enforce expiry on REST accept.
- GPS target updates every 30s and freshness for new offers is 90s as
  checked by Backend. No new offers when location expires; do not cancel an
  existing delivery. Availability requires location **and** push permission.
- End-user navigation state: `AppSessionCubit` is the single memory-only
  holder of user/session readiness (name and phone for Profile come from
  it). `CurrentOrderCubit` (authenticated-scope instance, D-A73) refreshes on
  acceptance, startup and foreground return, without periodic polling.
  There is no `NotificationsCubit`.

### 3.3 Historical Flutter domain contract (not yet production-integrated)

`AuthRepository` has `hasStoredSession`, `validateSession`, `getCurrentUser`,
`signIn`, `clearSession`. Existing use cases are `CheckAuthStatus`,
`GetCurrentUser`, `SignIn`, `SignOut`. `AppSessionCubit` states:
`SessionUnknown`, `SessionUnauthenticated`, `SessionAuthenticated(user)`.
Its attempt-generation checks still guard against stale async results;
`endSession()` invalidates attempts and signs out.

Without `SHAHM_API_BASE_URL` the repository is the deliberate
**BackendNotConfigured** placeholder. With it (2026-12-06, [task](../../../docs/changes/2026-12-06-frontend-api-integration-and-swagger.md)),
`AuthRepositoryApi` signs in as `captain_mobile` and keeps only the refresh
token, in platform secure storage (D-P03). The access token stays in memory.
- Startup restores the session with one refresh.
- `CaptainApiSession` coalesces simultaneous refreshes (the token is
  single-use). On a `401` it refreshes once and retries the same request
  once.
- A refused refresh (`400`/`401`) clears the token and ends the session.
- A call or refresh belongs to the session that started it (2026-12-13). After
  a sign-out or another sign-in it ends with `ApiSessionSuperseded`: the
  closed session is never restored, the new one is never ended, and callers
  treat the outcome as unknown. Secure-storage writes run in order.
- A 5xx, network failure, timeout or `403 team_access_denied` keeps the token
  and reports "service unavailable"; it is never treated as a sign-out.
- Sign-in failures: `401` → invalid credentials; `429` → «محاولات تسجيل دخول
  كثيرة…» (`Retry-After` is kept); a non-Captain role → invalid profile, and
  the session is revoked.
Do not fabricate a session or claim failed network integration means no
active order. Blocked credentials must **not** be retained
under the outdated D-P16 pending policy.

### 3.4 Timeout classification (R04, 2026-11-22, ARCH-06)

Every use case wraps its repository call in `.timeout(...)` as a safety net.
What a `TimeoutException` means depends on the **kind of operation**, not on
one generic state framework:

| Operation | Use case | Timeout → | Known offline → | Not distinguished |
|---|---|---|---|---|
| Read: session check | `CheckAuthStatus` | `AuthCheckServiceUnavailable` (session kept, never logout) | (connectivity checked first by Splash) | — |
| Read: current user | `GetCurrentUser` | `CurrentUserUnavailable` (never "unauthorized") | — | — |
| Read: active order | `GetActiveOrder` | `ActiveOrderServiceUnavailable` (never "no order") | `ActiveOrderNoInternet` | — |
| Read: availability | `GetCaptainAvailability` | `AvailabilityServiceUnavailable` | `AvailabilityNoInternet` | — |
| Read: wallet / statistics | `GetWallet`, `GetDeliveryStatistics` | `WalletFailure` / `DeliveryStatisticsFailure` (retryable; never zero) | `…NoInternet` | No separate service state in these contracts |
| Read: eligible offers | `GetEligibleOffers` | `EligibleOffersFailure` (never "no offers") | `EligibleOffersNoInternet` | Same |
| Read: declined offers | `GetDeclinedOffers` | `DeclinedOffersFailure` (never "empty") | `DeclinedOffersNoInternet` | Same |
| Read: rating | `GetCaptainRating` | `RatingFailure` (never "no ratings") | `RatingNoInternet` | Same |
| Command: sign in | `SignIn` | `SignInServiceUnavailable` (no session created) | `SignInNoInternet` | — |
| Command: availability change | `ChangeCaptainAvailability` | `AvailabilityServiceUnavailable` → the Cubit keeps the last confirmed value and shows "could not confirm" | same notice | — |
| Command: accept offer (decline removed 2026-12-02, D-A91) | `AcceptOrderOffer` | `OfferCommandUnconfirmed` (neither success nor rejection; the offer/active-order reads reconcile) | `OfferCommandUnconfirmed` | — |
| Command: arrive at pickup / confirm pickup / start / complete delivery (D-A81, D-A90) | `ArriveAtPickup`, `ConfirmPickup`, `StartDelivery`, `CompleteDelivery` | `OrderCommandUnconfirmed` (also for a server error after sending); the action stays blocked until reconciled, start/complete keep their operation key | `OrderCommandNoInternet` ("not sent") | Wrong PIN / locked / state conflict are typed rejections, never transport failures |
| Read: completed deliveries, order outcome, pickup route | `GetCompletedDeliveries`, `GetOrderOutcome`, `GetPickupRoute` | retryable failure / still unknown / route unavailable (never "empty", "delivered" or a straight line) | `…NoInternet` | — |
| Command: account deletion | `RequestAccountDeletion` | **`AccountDeletionUnconfirmed`** (added R04): "no answer in time; we don't know whether the request arrived; your account is not treated as deleted"; no further submission from that screen | `AccountDeletionNoInternet` ("not sent") | — |

**Rules (lesson L-05):**
- A read timeout is "the service did not answer": the read's
  service-unavailable outcome where the contract has one, otherwise its
  retryable failure. It is never "offline", never "not configured", never
  an empty list, zero or "none", and never a logout.
- A command timeout is an **unknown outcome**. Never report success, never
  report rejection, never say "not sent". Prevent an automatic resend and
  let the authoritative read path reconcile.
- A server rejection stays a rejection (typed exception), not a transport
  failure; explicit blocked/revoked-session results keep their own path.
- Add a new public state only when a consumer must show something different
  (as the deletion copy had to); don't widen contracts for symmetry.
- Tests: `test/timeout_policy_test.dart`, `test/auth_use_cases_test.dart`,
  `test/current_order_test.dart`.

## 4. Remaining implementation work (not undecided product rules)

Write the concrete auth/OpenAPI DTOs, token rotation/session database tables,
server-side suspension and one-device invalidation, centralized HTTP error
handling, push token registration for order alerts, SignalR
groups/events, GPS uploads, and the account-deletion session revocation
contract (D-P39). The backend and real credential storage were not present in the
supplied Flutter code; device and integration testing has not been run.

## 5. Tests

- `test/connectivity_test.dart`: the service (real package with a custom
  check callback, no network) and the Cubit (start-once, stale checks,
  pause and resume, close).
- `test/auth_use_cases_test.dart`: every use-case outcome and the model
  mapping.
- `test/splash_cubit_test.dart`: startup transitions, reuse of the shared
  check, auto-resume, stale results.
- `test/startup_flow_test.dart`: the full app.
  - The banner on Home and on Login from the same global state.
  - The banner hidden for `checkFailed`, mounted once, page state kept, and
    a single monitor subscription.
  - Logout.
