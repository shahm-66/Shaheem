# 2026-12-13 — Password review fixes, documentation and diagrams

Branch `merge/yousef-omar`, uncommitted. Source: the owner's handoff "SHAHM password review fixes, documentation, and diagram reconciliation". Later the same day the required password symbol changed from `ـ` to `_` ([record](2026-12-13-password-underscore-correction.md)); the results below predate that. It follows the [password policy record](2026-12-12-password-policy-and-confidentiality.md) and the rules D-P53 and D-A118. No Backend, Flutter or dependency change.

**D-P59 stays open:** who pays, and who receives, the delivery fee on an external order.

## Web fixes

### The demo no longer saves passwords

Before, the demo store wrote demo account passwords to `localStorage`.

- A saved demo account now holds only a random `credentialRef`. The password stays in the store's memory (`application/demoCredentials.ts`).
- **After a reload**, a password typed earlier for a demo account no longer works. The account opens from «أدوات وحسابات العرض» on `/demo/login`, without a password. The built-in demo Admin can still sign in.
- **Data saved by older versions** is cleaned at the first load of the new version:
  - A valid save is written back without passwords, and business data is kept.
  - A malformed or unsupported save is discarded, and older `shahm-demo-v*` keys are removed.
  - If the browser refuses the write, the saved entry is removed and the data stays in memory for that tab.
  - Old passwords are never logged, hashed or reused, so they stop working.
- **Limit:** a browser that never opens the new version keeps its old entry.

### Password requests refuse redirects

A `307` or `308` answer makes a browser send the same body to another address. Admin and Merchant sign-in, Merchant creation and password reset now use `redirect: 'error'`, for the same origin too. The user sees the normal connection error. The transport also applies the rule to any body with a password field, in case a new request forgets to declare it.

## Status by surface

"Local" means implemented and tested against disposable local databases. Nothing is deployed, and nothing has been checked on a physical device.

| Surface | Implemented | Needs local configuration | Device check | Planned or open |
|---|---|---|---|---|
| Backend | R1–R7, Slice C1/C2, password policy | Docker PostGIS, or the Debug launcher | — | Pickup and delivery transitions, completion commission, public rounds, outbox, realtime |
| Web live areas | Admin: Merchants, pricing, registrations, wallets, external orders, dispatch. Merchant: immediate orders, cancellation before arrival | `VITE_SHAHM_API_BASE_URL` (set by the Debug launcher) | Desktop Chrome only | Live map, commission settings |
| Web demo | Full prototype on browser data | None | Desktop Chrome only | — |
| Captain app | Registration, sign-in, rating, availability, foreground location, offers, active order, arrival | `SHAHM_API_BASE_URL` (set by the Flutter launchers) | Simulator only: app start and one API call ([run](2026-12-12-flutter-string-api.md)) | External destination display, steps after arrival, wallet, history, push |
| Password rules | Every create and reset path, all clients | — | Typing «ـ» not checked on a device | — |
| Google Maps, web | Customer point and Merchant pickup | Browser key, empty by default | — | Data rights, provenance and retention undocumented |
| Google Maps, Flutter | Map adapter | Native key and `SHAHM_GOOGLE_MAPS=true` | Never rendered with a key | Routes |
| Staging | Prepared and rehearsed locally | Owner accounts and approvals | — | First deployment |

## Baselines described in the docs

- **Integration:** `merge/yousef-omar` and `origin/new-omar` both point to `05195c3`. That commit contains the selected changes from Omar's branch and the schema through R6, whose physical diagram includes UNIQUE and CHECK constraints. Slice C, R7 and everything after are in the working tree only.
- **Slice C and R7:** [implementation](2026-12-11-slice-c-r7-implementation.md) and [review fixes](2026-12-12-slice-c-r7-review-fixes.md). Captain accept and arrival replays return an explicit list of fields, so data meant only for the assigned Captain is not returned after the assignment ends.
- **Captain accounts:** self-registration with Admin review is the product path, and it is never mapped under `staging`. Direct creation (`POST /admin/captains`) is an operator and test path: `local-test`, or Staging with its own authorization.
- **Debug, API origins and maps:** [local runbook](../backend/LOCAL_DEVELOPMENT.md#flutter-debug-launchers).

## Diagrams

| File | Result | Evidence |
|---|---|---|
| [ERD workbook](../backend/diagrams/SHAHM_DATABASE_ERD_2026-12-05_R4_1_AUTH_R1.drawio) | Updated, 35 → 48 pages | Implemented R7 and Slice C views added. 32 tables and 64 foreign keys match the migrated catalogue |
| [Class Diagram workbook](../backend/diagrams/SHAHM_BACKEND_CLASS_DIAGRAM_2026-12-05_R4_1_AUTH_R1.drawio) | Updated, 147 → 150 pages | Implemented pages checked against the source. The same catalogue comparison passes |
| [R7 physical diagram](../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-11_R7-dispatch-external.drawio) | Kept | Regenerated from a migrated disposable database and identical |
| R1–R6 physical diagrams, R3 package, R4.1 archive pages, `backend/shahm/docs/models/` | Kept | Dated history. Workbook pages that looked current are now labelled as snapshots |

- `order_assignments.end_reason` stays marked as planned; the column does not exist.
- Old design pages are kept as snapshots. Pages link to the current views from 00 START and from the [diagrams index](../backend/diagrams/README.md).
- **Checked:** XML, unique ids, connector ends and page links, with no errors. The 21 changed pages were rendered with a local approximate renderer. **Not opened in draw.io**, which is not installed here.

## Documentation

- Corrected stale "not built", "planned" and "demo only" statements in `docs/`, `mobile_frontend/docs/`, `web_frontend/docs/`, the READMEs and both `CLAUDE.md` files.
- Dated records keep their text, with a link to the current page where they could mislead.
- Demo account passwords were removed from the README, two Arabic documents and `web_frontend/CLAUDE.md`.
- The checksummed R4.1 package was not edited. An [implementation update](../../backend/shahm/docs/2026-12-13-IMPLEMENTATION_UPDATE.md) sits beside it. One package file, `05_DECISIONS_AND_REVIEWS.md`, has not matched its checksum since an earlier commit.

## Found, not changed

- The live Admin dashboard still lists orders and the dispatch centre under «أقسام لم تُربط بالخادم بعد», although `/admin/dispatch` is connected (`LiveAdminDashboard.tsx`, `NOT_CONNECTED`).

## Checks

| Check | Result |
|---|---|
| Backend plain build | **Failed:** 6 errors, all NuGet advisories `NU1902`/`NU1903`. Packages: `Microsoft.Bcl.Cryptography` 10.0.2, `Microsoft.Extensions.Identity.Core` 10.0.14, `Microsoft.AspNetCore.Identity.EntityFrameworkCore` 10.0.14. Versions were not changed |
| Backend build with those two advisories as warnings, then integration tests | **256 passed, 0 failed, 0 skipped** |
| `flutter analyze`, `flutter test` | No issues. **1226 passed, 2 skipped** |
| Web `npm test` | **1077 passed, 5 skipped, 0 failed** |
| Web `npm run coverage` | 94.81 / 92.98 / 96.23 / 96.84 (statements / branches / functions / lines; floors met) |
| Web `npm run build` | OK |
| Mutation: remove the redirect rule | 21 of 27 redirect tests failed, then it was restored |
| Browser (headless Chrome, synthetic credentials) | Old saved passwords removed at first load; shop data kept; old password refused; panel entry and the built-in Admin work after reload. A `307` to the same or another origin reached only the intended server |
| Markdown links and anchors, `git diff --check` | `git diff --check` clean. Every link in the current docs resolves. Broken links remain in three places, all from before this task: files since removed, in the dated Arabic snapshot (21); Omar's files never merged, in one proposal (3); and the never-created `mobile_frontend/docs/archive/` (3) |

**Not done:** physical device, live API run for this task, draw.io itself, hosted checks. The API on port 5149 was not rebuilt. Its container was created on 2026-12-12 at 22:42, before the final password policy code, so restart the web Debug target before testing passwords there.
