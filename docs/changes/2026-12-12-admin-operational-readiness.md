# 2026-12-12 — Admin operational readiness: NO-GO

**Decision: NO-GO.** Admin must not start real operations. The connected screens work locally, but the server has no dispatch: an order stays `pending_dispatch` and no Captain can receive, accept or complete it.

Local and disposable environments only. Nothing was committed, pushed or deployed. Staging, production and `mobile_frontend/` were not changed. No migration, schema or public API changed.

## Risk register

| ID | Severity | Where | Problem and impact | Needed |
|---|---|---|---|---|
| R-01 | Critical | Backend `Dispatch` (does not exist) | No offers, acceptance, assignment or Admin queue. Orders never reach a Captain | Decide D-P46 and the conflicts below, then build |
| R-02 | Critical | Backend `Orders` | No route changes an order's status: no pickup, delivery, cancellation or reassignment. Admin cannot correct an order | Build after R-01; D-P48, D-P49, D-P54 |
| R-03 | Critical | `Finance` / `Orders` | No order takes a commission snapshot or a debit, so commission is never charged | Decide D-P47, rate limits and half-fils rounding; then a delivery command |
| R-04 | Critical | Captain app | It calls sign-in, session, registration, profile and wallet only. No orders, offers, availability or location | Backend routes first, then Yousef |
| R-05 | High | `/admin` | No live screen for governorates and areas, although the API exists. A new system has no areas, so no Merchant can be created without calling the API directly | Connect the existing screens |
| R-06 | High | `/admin` | No live screen to edit a Captain, suspend the account or reset the password. The API exists | Connect the existing screens |
| R-07 | High | `/admin` | No list of all orders (only one branch at a time), no live map, no dispatch screen | Server reads, then screens |
| R-08 | High | `/admin/orders/external/new` | Review only: the server cannot create an external order, and sending is disabled | D-P58 to D-P62, then build |
| R-09 | High | `AuthOptions` | The `staging` profile does not map Merchant creation or Captain registration, so these flows cannot run on Staging | Owner authorization for a wider Staging scope |
| R-10 | High | Staging database | R8 and the corrected `runtime-grants.sql` were not applied there by this work, and the hosted state was not checked. Without the grants no account can be created | Runbook below, with owner approval |
| R-11 | High | Operations | No documented or tested backup and restore for the hosted database | Choose a provider plan; rehearse one restore |
| R-12 | Medium | `GET /admin/captains`, `GET /admin/merchants` | No paging. The wallet screen loads every Captain | Add paging before the list grows |
| R-13 | Medium | Wallet | Admin has no screen or route for a Captain's full ledger. The Captain sees seven days of commissions | Decide, then add a paged read |
| R-14 | Medium | Repository | Over a hundred changed or new files are uncommitted across several tasks | Review by group, then commit by task |
| R-15 | Low | Contracts | `Accounts` and `Orders` use each other's contracts. Neither uses the other's implementation | Accept, or invert one contract later |
| R-16 | Low | `Pricing` | Copy history reads Admin usernames from `auth.users` through the shared context | Use `IAccountNameReader` when this code next changes |

## Decision conflicts

The brief's text differs from the recorded decisions. Nothing was changed; the register stands until the owner says otherwise.

| Subject | Brief | Register |
|---|---|---|
| Dispatch rounds | 5 km, 10 km, then the whole city | 3 km start, 10 km maximum, then the Admin queue; no city-wide round (D-A93) |
| Pickup PIN | Test it "if required" | No PIN (D-A89) |
| Captain rejects an offer | Accept/reject | No Captain decline (D-A91) |
| Captain ledger | Complete history | Seven-day commission history in the Captain app |
| Wallet acceptance threshold | Not until recorded | Already recorded: balance strictly above −1.000 JOD, without holds (D-A109) |

## Changed

- **Module boundaries.** `Orders` and `Pricing` reach branches through `Accounts/Contracts/IMerchantBranches`, including the row lock. `Orders` gets the ordering rule from `Pricing/Contracts/IMerchantOrdering`. Captain approval locks the account through `IAccountProvisioning`. Order creation now reads the branch after locking the quote, so it uses fresher data; results are the same.
- **Boundary tests.** `tests/Unit/ModuleBoundaryTests.cs`: access only through contracts, no dependency cycle outside contracts, raw SQL only on the module's own schema, Domain free of EF Core and ASP.NET Core. The documented exceptions are listed in the test. It does not detect reads through `db.Users` (R-16).
- **Authorization matrix.** `AuthorizationMatrixTests` takes the routes from the running host and calls each role route anonymously and as the other roles. It also fixes the list of anonymous routes.
- **Runtime login.** `RuntimeGrantsTests` now covers recharge, debit, commission, registration rejection and the Captain's own reads.
- **Dashboard text.** The "not connected" list named wallets and commission, which are connected, and left out areas and Captain management.

## Evidence

2026-12-12, Windows 11, .NET SDK 10.0.405, Node 24.20.0, PostgreSQL 18 with PostGIS 3.6 in Docker.

| Check | Result |
|---|---|
| `dotnet build Shahm.slnx` | PASS, 0 warnings, 0 errors |
| .NET unit tests | PASS, 35 of 35 (5 new boundary tests; three of them were checked against a planted violation and failed as intended) |
| Backend integration tests | PASS, 217 of 217 (214 before) |
| Pending model changes | PASS, none |
| Docker image build | PASS |
| `npm run coverage` and `npm run build` (with typecheck) | PASS, 1,005 passed, 0 failed, 5 skipped; 94.68 / 92.83 / 95.94 / 96.65 |
| Package audits (NuGet, npm) | PASS, none reported |
| Chrome against a local API and database | PASS, see below |
| Load test | NOT RUN: the repository has no tool for it |
| Flutter | NOT RUN |
| Staging, production | NOT RUN |

Chrome, driven by a temporary script outside the repository:

- Guard on a signed-out link, wrong password, return to the deep link, session restored on reload, sign-out, and a simulated refused session.
- Approve and reject a registration: the approved Captain can sign in, the rejected one cannot.
- Create a Merchant with the form and the map, set coverage and a price; 2.300 JOD is refused because it is not a 0.500 step.
- A Merchant's double-click creates one order (`SH-10001`, 2,500 fils, `pending_dispatch`), which Admin then sees. A Merchant session cannot open `/admin`.
- A double-clicked recharge applies once. A debit whose reply was lost and then retried applies once.
- Commission: 120% refused, 22.5% saved and shown.
- API failure with retry, and a slow API with a loading state.
- No horizontal page overflow on eight screens at 1440, 1280, 1024, 768 and 375 px, right to left.

Not covered in the browser: editing, renaming or suspending a Merchant, resetting a password, and copying prices. These have automated web and API tests only.

## Runbook

**Staging database, only with owner approval:**

1. Confirm host, database and login, and take a backup or a branch copy.
2. Read the migration history, then apply only the missing files from `Migrations/sql/`, in order, up to `FinanceCommissionSettingsR8`.
3. Run `runtime-grants.sql` as the operator and compare the printed table with the file.
4. As the runtime login: sign in, create a test Captain, read the commission rate. Stop if anything returns a permission error.

**When something goes wrong:**

| Situation | Do |
|---|---|
| An order stays `pending_dispatch` | Expected today: dispatch does not exist. Do not promise delivery |
| A recharge or debit has an unknown result | Use «إعادة المحاولة» in the same dialog; it cannot apply twice. After closing the dialog, refresh and check the balance before a new operation |
| A payment cannot be verified | Do not recharge |
| Google Maps is unavailable | The pickup map uses OpenStreetMap when no key is set. The external request screen has no fallback |
| The API is unavailable | Check `/health/ready` (database) and `/health/live`. Give support the `traceId` from the error |

## For Yousef (report only)

- Available now: sign-in, refresh, sign-out, registration, profile, wallet, and `GET /captain/orders/{ref}` for an assigned order (the app does not call it).
- Missing on the server: availability, location, offers, acceptance, pickup, start and complete delivery, full ledger.
- The uncommitted wallet changes in `mobile_frontend/` need Yousef's review. This machine's Flutter is older than the app needs.

## Suggested order of work

1. Owner decisions: D-P46, D-P47, rate limits, rounding, and the conflicts above.
2. Connect areas and Captain management (R-05, R-06). The server routes exist and no decision is needed.
3. Dispatch and the order lifecycle, with the commission snapshot and debit.
4. Captain app integration, then a trial on Staging after a tested restore.
