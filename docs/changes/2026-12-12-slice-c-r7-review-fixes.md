# 2026-12-12 — Slice C1/C2 and R7 review fixes

**Source:** Codex review handoff "SHAHM review fixes for Claude" (2026-12-12), seven findings on the [2026-12-11 implementation](2026-12-11-slice-c-r7-implementation.md).
**Scope:** local and test only, on branch `merge/yousef-omar`. Uncommitted, not pushed. No hosted migration or deployment.
**Owner rules:** none changed. D-A116 and D-A117 apply as recorded. **D-P59 stays open** (who pays and who receives the external delivery fee).

## Fixes

### 1. [P1] Live Admin web dispatch (`/admin/dispatch`)

The live Admin area had no dispatch screen. It now has «مركز التوزيع» at `/admin/dispatch`, under `RequireBackendAdmin`, with a sidebar link after «التجار». The demo `/demo/admin/dispatch` is unchanged, and the two screens never link to each other.

- **Layers:**
  - port `application/adminDispatch.ts`;
  - API module `infrastructure/data/api/modules/adminDispatch/adminDispatchApi.ts`, with strict parsers: a row whose status and live offer disagree is malformed, and so is a candidate whose verdict contradicts its reasons;
  - repository `infrastructure/data/repositories/adminDispatchRepository.ts`;
  - wiring `BackendWiring.adminDispatch` in `app/backend.ts`.
- **Page** `features/admin/live/dispatch/LiveDispatchPage.tsx`:
  - one queue from `GET /admin/orders` for Merchant and R7 orders, oldest first, with the «طلب خارجي» badge;
  - the status filter is sent to the server as `?status=`;
  - an order with a live offer shows the Captain and expiry, and «عرض خاص» is disabled with its reason.
- **Dialog** `LivePrivateOfferDialog.tsx`:
  - candidates come from `GET /admin/orders/{orderRef}/offer-candidates`; ineligible Captains are disabled and show the server's reasons;
  - flow: choose → «مراجعة العرض» → «تأكيد إرسال العرض» → one `POST …/private-offer`;
  - `useWriteAttempt` keeps the key and body until the outcome is known. A lost answer locks the choice and «إعادة المحاولة» resends the same key. While a request runs, the button is busy, so a double click sends one request;
  - on success the affected row is replaced at once with the server's answer, then the list is re-read;
  - `captain_not_eligible` re-reads the candidates and shows the reasons; `order_not_dispatchable` and `not_found` re-read the queue and disable confirm.
- **New write failure kinds:** `order_not_dispatchable {status}` and `captain_not_eligible {reasons}` in `AdminWriteFailure`, with Arabic messages.
- **Demo parity (D-A115):** the demo Distribution Center already offers the private-offer flow on demo data. No demo gap.

### 2. [P1] Acceptance rechecks expiry and GPS freshness with the time read after every lock

- `CaptainDispatchEligibility.CheckLockedAsync` locks the account, availability and wallet. Only then does it read the server clock and evaluate eligibility. It returns `LockedEligibility(Result, CheckedAt)`.
- `POST /captain/offers/{id}/accept`:
  1. locks the order and the offer;
  2. runs the locked eligibility check;
  3. checks the offer against `CheckedAt`: at `now >= expires_at` the answer is `offer_unavailable` and nothing is written;
  4. checks the eligibility reasons (a location older than 90 s at that time gives `location_stale`).
- The assignment and acceptance are stamped with the time the request proceeds.
- `POST /admin/orders/{orderRef}/private-offer` uses the same locked check, and the offer's times come from `CheckedAt`.

### 3. [P2] Quote expiry after the quote lock (both create paths)

`DeliveryQuoteIssuer.ConsumeAsync` reads the clock right after the quote's `FOR UPDATE` lock and returns that time. Merchant create and Admin external create both use it for the expiry check and the order's `created_at`.

### 4. [P2] Flutter: one acceptance rule for the sheet and the Home card

- New domain `OfferAcceptPolicy` (`lib/domain/entities/offer_accept_policy.dart`):
  - a scheduled offer is always blocked;
  - an offer with no commission snapshot is blocked, unless the local-test exception is on;
  - zero commission is never invented.
- `PendingOffersCubit.acceptBlock` is the single source. The sheet, the Home card and the Cubit's own command guard all use it.
- **Local-test exception:** off by default. It is on only when all of these hold:
  - `--dart-define=SHAHM_LOCAL_TEST_ACCEPT_WITHOUT_EARNINGS=true`;
  - a non-release build;
  - a local API origin: `localhost`, `127.0.0.1`, `::1`, `10.0.2.2`, `*.localhost` or `*.test`.

  With the exception on, the offer shows «اختبار محلي: …» and no earnings number.
- The new ARB key `offerEarningsLocalTest` is in both the Arabic and English files.

### 5. [P2] Captain replays never return assignment-only data after the assignment ends

- **Storage:** `CommandSuccess.StoredBody` is what the replay record stores. Accept and arrival store a Captain DTO with no customer name, phone, notes, goods amount or external destination.
- **Replay (second review, same day):** the first fix still returned the stored body once the assignment had ended, so a record written before the redaction could expose customer data.
  - `IdempotentCommandRunner.RunAsync` now takes `replayBody`, which receives the stored body and must build the answer. For the two Captain commands the stored body is never sent as it is. Other commands pass nothing and replay as before.
  - `CaptainOrderEndpoints.CaptainReplayBodyAsync` returns the current view while the same Captain holds the live assignment, with the exact destination only after pickup.
  - Otherwise it rebuilds the answer from a typed allowlist (`EndedReplayFields`): order id and number, status, store, pickup, area label, fee, creation time, first arrival time and origin. The response shape is unchanged, the assignment-only fields are null, and unknown fields are dropped.
  - The ended answer describes the original operation, not the order's later progress.
  - Legacy rows are safe immediately. No backfill and no migration.

### 6. [P2] Queue filters by effective status before the 200-row limit

`GET /admin/orders` builds the effective-status filter into SQL, then sorts by `created_at` and order number, oldest first, then applies `Take(200)`. The API contract now says oldest first. Previously it said newest first and the code filtered after the limit.

### 7. [P2] Merchant list and detail return the effective status at the expiry boundary

- `GET /merchant/orders`, `GET /merchant/orders/{ref}` and the Admin Merchant orders page (`MerchantOrderReader`) map `offered_privately` with no live offer (`expires_at <= now`) to `pending_dispatch`.
- This uses the same rule as `OrderDispatchLock.EffectiveStatus`, with no writes: the stored status is unchanged and no `offer_expired` event is written.

## Tests added

- **Backend** (`tests/Integration`):
  - new helper `HeldRowLock`: it holds a real row lock on a second connection and waits until `pg_blocking_pids` shows the request waiting before the test advances the clock. The lock is always released in `DisposeAsync`.
  - Acceptance:
    - past expiry after a wallet-lock wait → `offer_unavailable`, no writes;
    - location goes stale during the wait → `location_stale`;
    - acceptance is stamped with the time it proceeds.
  - Merchant and Admin external create past quote expiry after a quote-lock wait → refused, quote left unused. The Admin external test also confirms that a create within validity succeeds.
  - Accept and arrival replays after the assignment ends or the order is cancelled: no assignment-only data, and no phone in the stored payload.
  - Queue: 201 older non-matching orders and one newer matching order → the matching order is listed.
  - Merchant list, detail and Admin Merchant orders at 119 s and 120 s: no writes.
- **Web:**
  - `tests/unit/features/admin-dispatch-live.test.tsx` (7 tests): guarded route and sidebar link, redirect without a session, both origins, the filter sent to the server, a disabled action on a row with a live offer, candidate selection with reasons, one confirmed request on a double click with the row refreshed, a lost answer retried with the same key, `captain_not_eligible`, `order_not_dispatchable`.
  - `tests/unit/infrastructure/data/api/admin-dispatch-api.test.ts` (4 tests): strict parsers, paths, `Idempotency-Key`, failure mapping and the replay flag.
  - `admin-login.test.tsx`: the exact sidebar list now includes «مركز التوزيع».
- **Flutter:**
  - `test/offer_accept_policy_test.dart`;
  - sheet and card tests with and without a commission snapshot, and with the local-test exception;
  - two Cubit tests.

  The Home and preview fixtures now carry a fictional 20% snapshot.

A mutation run against the old behaviour made the 9 new backend tests fail as expected. The fixes were then restored and the build was checked again.

## Verification (actual runs, 2026-12-12)

| Suite | Command | Result |
|---|---|---|
| Backend | `SHAHM_TEST_POSTGRES=… dotnet test tests/Integration` (isolated PostGIS container, disposable databases) | **211 passed, 0 failed** (202 before + 9 new), including migration tests |
| Web | `npm test` | **1015 total: 1010 passed, 0 failed, 5 skipped** |
| Web | `npm run build` | OK (the existing chunk-size warning only) |
| Web | `npm run coverage` | 94.70 / 92.91 / 96.04 / 96.80 (statements / branches / functions / lines). Floors 90 / 85 / 90 / 90 met |
| Flutter | `flutter analyze` / `flutter test` | No issues. **1172 passed, 2 skipped** |

The web suites ran on Node v24.14.1, so the Node 25 storage flag was not needed. One web run made while the backend suite was running at the same time had three timeouts in unrelated tests. The run repeated on its own passed in full.

**Browser check:** not run. The live screen needs a signed-in Admin session against a running API. The user's API on port 5147 and the 5149 instance were off limits, and starting a separate API with credentials was outside this task. The route, candidate selection and private-offer request are covered by the jsdom tests above.

### Second review of finding 5 (replay redaction)

| Check | Result |
|---|---|
| Backend `dotnet test tests/Integration --no-build` after `dotnet build tests/Integration '-p:WarningsNotAsErrors="NU1902;NU1903"'` | **218 passed, 0 failed, 0 skipped** (211 before + 7 new cases) |
| Mutation: send the stored body again after the assignment ends | The 6 legacy cases failed as expected, 212 passed. The fix was then restored |

- **Tests:** legacy acceptance in the C1, C2 and R7 formats with a real Merchant cancellation; legacy arrival in the C2 and R7 formats, where the fixture ends the assignment; one external order through pickup and assignment end, for current and for legacy records. The legacy payloads are written out in `tests/Integration/Infrastructure/CaptainReplayFixtures.cs`, not through the production DTO.
- **Build blocker, not caused by this change:** NuGet now reports advisories for pinned packages, including `Microsoft.AspNetCore.Identity.EntityFrameworkCore` 10.0.14 (GHSA-47j5-f64q-w7xc) and `Microsoft.Bcl.Cryptography` 10.0.2 (GHSA-jhxf-6qff-p2jg). Warnings are errors, so a plain `dotnet build` or `dotnet test` stops at restore. The flag above keeps them visible as warnings for that run only. No project file or package version was changed; the upgrade needs its own decision.

## API and contract drift

- **Behaviour:**
  - `GET /admin/orders` is now oldest first, filtered before the limit;
  - the Merchant list and detail and the Admin Merchant orders page return the effective status;
  - Captain accept and arrival replays are redacted after the assignment ends;
  - the server time is read after locks for acceptance, private offer and quote consumption.
- **Classes and signatures:**
  - `CommandSuccess.StoredBody`, and `IdempotentCommandRunner.RunAsync(..., replayBody)`;
  - `LockedEligibility` and `CaptainDispatchEligibility.CheckLockedAsync`; the constructor now takes a `TimeProvider`;
  - `DeliveryQuoteIssuer.ConsumeAsync(..., TimeProvider clock, ct)` now returns `(failure, quote, now)`;
  - `MerchantOrderReader(db, clock)`;
  - `OrderDispatchLock.OrdersWithLiveOfferAsync`.
- **Web:** route `/admin/dispatch`; `BackendWiring.adminDispatch`; `AdminWriteFailure` kinds `order_not_dispatchable` and `captain_not_eligible`.
- **Flutter:** `OfferAcceptPolicy`; `createAppRouter(offerAcceptPolicy:)`; the `SHAHM_LOCAL_TEST_ACCEPT_WITHOUT_EARNINGS` define; ARB `offerEarningsLocalTest`.
- **Schema:** no change and no migration, so the ERD and schema docs are unchanged.
- **Known residue:** replay records written before this fix may still hold full Captain payloads at rest, in local test databases only. Replays no longer return that data.

## Documents updated

[`API_CONTRACTS.md`](../backend/API_CONTRACTS.md), [`VERIFICATION.md`](../quality/VERIFICATION.md), [`CHANGELOG.md`](CHANGELOG.md), the [2026-12-11 task record](2026-12-11-slice-c-r7-implementation.md) (link to this record), the web [`CLAUDE.md`](../../web_frontend/CLAUDE.md), the mobile [`CLAUDE.md`](../../mobile_frontend/CLAUDE.md) and [`PROJECT_STATUS.md`](../../mobile_frontend/docs/project/PROJECT_STATUS.md).
