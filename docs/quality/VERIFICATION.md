# Verification log

Record actual runs only, with the date, the command and the result. Planned checks are labelled as planned.

## 2026-12-18 — Deployment policy CI check and Bootstrap race

[Record](../changes/2026-12-18-deployment-policy-ci-and-bootstrap-race.md#3-checks). Branch `fix/r11-database-write-guard` (uncommitted, on `29b7287`); source copy outside the repository, SDK 10.0.403 pinned in the copy only.

| Check | Result |
|---|---|
| `dotnet build tests/Integration`; Release build of `shahm`; `dotnet list … --vulnerable --include-transitive` | 0 warnings, 0 errors; no vulnerable packages |
| `scripts/debug-launcher-policy.test.sh` | PASS: real launcher passes; 19/19 unsafe variants rejected |
| `scripts/deploy-artifact-policy.test.sh`, repository part (plus five negative copies) | PASS on the corrected source; negative copies FAIL as expected |
| Web `npm run coverage` / `npm run build` / `npm run test:demo-repeat` | 1325 passed, 6 skipped / PASS / PASS (5 rounds) |
| Flutter 3.44.6 `analyze --no-pub` / `test --no-pub` | no issues / 1241 passed, 2 skipped |
| Backend suites, Bootstrap regressions, image phase, gate, proxy/copy, backup scripts | **not run**: disposable containers not approved in this session |

## 2026-12-15 — R11 database write guard hardening (migration R12)

[Record](../changes/2026-12-15-r11-database-write-guard-hardening.md#5-tests-and-checks-actual-runs-2026-12-15-disposable-postgis-postgispostgis18-36-only). Branch `fix/r11-database-write-guard`; disposable PostGIS on 127.0.0.1:55504–55506, removed afterwards.

| Check | Result |
|---|---|
| `dotnet build tests/Integration`; Release build of `shahm` | 0 warnings, 0 errors |
| `dotnet test tests/Integration` (owner / restricted runtime login) | **494 / 494 passed** each; 4,006 requests as the runtime login, 0 other, 4 unreadable |
| Guard tests: direct SQL (runtime + owner), parity (300+ cases), model columns | pass; two mutations (SQL and C#) each fail the tests, files restored |
| Migration: reviewed SQL = generated; all reviewed SQL twice on a fresh database; R12 Down/Up | equal; 0 failures; pass |
| Release gate, proxy/copy, backup/restore scripts | PASS, PASS, ALL CASES OK |
| Deploy policy script | PASS with the committed `debug-web.sh` (the uncommitted local launcher edit fails 2 checks; not in this change) |

## 2026-12-15 — Local-only safety, order write guard and pickup source fix

[Record](../changes/2026-12-15-local-safety-order-write-guard-and-pickup-source-fix.md#11-checks-run). Local, uncommitted. Disposable PostGIS on 127.0.0.1:55501 and :55502.

| Check | Result |
|---|---|
| Backend full / restricted | **492 / 492 passed**; 3,974 requests all as the runtime login |
| Release, listener, copy, proxy, deploy scripts | all PASS (stripping proxy = documented residual) |
| Web coverage / build | **1325 passed, 6 skipped**; build passes |
| Flutter analyze / test | no issues; **1241 passed, 2 skipped** |

Correction to the entry below: the installed web dependencies match `package-lock.json` (`npm ls --all` exit 0).

## 2026-12-15 — Deployment threat model, hosted exposure and pickup provenance

[Record](../changes/2026-12-15-deployment-threat-model-and-pickup-provenance.md#7-checks-run). Local, uncommitted. Disposable PostGIS clusters on 127.0.0.1:55497 and :55498.

| Check | Command / method | Result |
|---|---|---|
| Backend | `dotnet test tests/Integration --no-build` | **466 passed, 0 failed, 0 skipped** |
| Backend, restricted runtime login | same with `SHAHM_TEST_RUNTIME_ROLE=1` | **466 passed**; 3,930 requests on 218 hosts all as the runtime login |
| Release in every environment | `scripts/real-order-gate-release.test.sh` | PASS (13 runs) |
| Copied database and proxies | `scripts/real-order-gate-proxy-and-copy.test.sh` | PASS; stripping proxy = confirmed residual (201) |
| Deploy artifact policy | `scripts/deploy-artifact-policy.test.sh` | PASS |
| CI workflow | each `run:` step executed locally on a clean copy | backend, web, flutter all PASS with listed substitutions (no `npm ci`; local SDK 11.0.101; ports) |

Not run: a GitHub-hosted runner, a real browser, devices, anything hosted.

## 2026-12-15 — B1 layered real-order gate and stabilization follow-up

[Record](../changes/2026-12-15-b1-layered-real-order-gate-and-stabilization-follow-up.md#checks-run). Local, uncommitted. Disposable PostGIS `postgis/postgis:18-3.6` (amd64 emulated) on 127.0.0.1:55496.

| Check | Command / method | Result |
|---|---|---|
| Backend build | `dotnet build tests/Integration` | 0 warnings, 0 errors |
| Backend | `dotnet test tests/Integration --no-build` | **416 passed, 0 failed, 0 skipped** |
| Backend, restricted runtime login | same with `SHAHM_TEST_RUNTIME_ROLE=1`, `SHAHM_TEST_IDENTITY_SUMMARY` | **416 passed**; 3,803 requests on 188 hosts all as the runtime login; 4 unreadable (database deliberately down) |
| Release layer | `backend/scripts/real-order-gate-release.test.sh` | PASS: Debug 201/201, Release **403/403** (Testing/Development) |
| Backup check | `backup-restore-check.sh`; `backup-restore-check.test.sh` | PASS; 12/12 fault cases as expected |
| Web | coverage (twice, once under full CPU load); `test:demo-repeat`; build | **1322 passed, 6 skipped**; 5 × 85 passed; build passes |
| Flutter (no change) | `flutter analyze`; `flutter test` | No issues; **1241 passed, 2 skipped** |

Not run: CI on a runner, a real browser, devices, anything hosted.

## 2026-12-15 — Corrective stabilization after Codex's review

[Record](../changes/2026-12-15-corrective-stabilization-after-codex-review.md#checks-run). Local, uncommitted. Disposable PostGIS `postgis/postgis:18-3.6` (amd64 emulated) on 127.0.0.1:55495.

| Check | Command / method | Result |
|---|---|---|
| Backend plain build and audit | `dotnet build tests/Integration`; `dotnet list … --vulnerable --include-transitive` | 0 warnings, 0 errors; no vulnerable packages |
| Backend | `dotnet test tests/Integration --no-build` | **382 passed, 0 failed, 0 skipped** |
| Backend, restricted runtime login | same with `SHAHM_TEST_RUNTIME_ROLE=1`, `SHAHM_TEST_IDENTITY_SUMMARY` | **382 passed, 0 failed**; 3,760 requests on 127 hosts all as the runtime login; 4 unreadable (database deliberately down) |
| D-P65 guard | `RealOrderGateTests` (Production profile, restricted login) | 10 passed; with the gate forced open 8 fail |
| Readiness matrix | `ReadinessTests` | 7 passed; all 105 privileges revoked one by one |
| Exception logs | `ExceptionLogRedactionTests` | 2 passed; with the old logging the id is found |
| Backup check | `backend/scripts/backup-restore-check.test.sh` | 10 cases as expected (0 / 1 / 3); source unchanged |
| Web | `npm run coverage` twice (default parallel) and once under full CPU load; focused demo test ×10; `npm run build` | **1320 passed, 6 skipped** every run; 95.26/91.93/95.73/97.55 %; 10/10; build passes (Node v24.14.1) |
| Flutter (no change) | `flutter analyze`; `flutter test` | No issues; **1241 passed, 2 skipped** |

Not run: a real browser, devices, anything hosted.

## 2026-12-15 — Stabilization and production readiness

[Task record](../changes/2026-12-15-stabilization-and-production-readiness.md#13-checks-run-this-task). Local, uncommitted. Disposable PostGIS `postgis/postgis:18-3.6` (amd64 emulated) on 127.0.0.1:55494.

| Check | Command / method | Result |
|---|---|---|
| Backend plain build (no suppression) | `dotnet build tests/Integration` | **0 warnings, 0 errors** (was: NU1902/NU1903 errors) |
| NuGet audit | `dotnet list <project> package --vulnerable --include-transitive` | No vulnerable packages |
| Backend | `dotnet test tests/Integration --no-build` | **367 passed, 0 failed, 0 skipped** |
| Backend as the runtime login | same with `SHAHM_TEST_RUNTIME_ROLE=1` | 309/367; 58 fixture-only failures; **0 permission refusals on API requests** |
| Staging image | `docker build --file backend/Dockerfile` (temporary tag) | Built; runtimes 10.0.16 |
| Backup/restore | `backend/scripts/backup-restore-check.sh` | **PASS**, 33 tables, 0 differences |
| Web | `npm run coverage`; `npm run build` | **1320 passed, 6 skipped**; 95.26/91.93/95.73/97.55 %; main JS 715.12 kB (gzip 209.79 kB) |
| Flutter | `flutter analyze`; `flutter test` | No issues; **1241 passed, 2 skipped** |

Not run: a real browser (none connected), physical devices, native-architecture benchmarks, anything hosted.

## 2026-12-14 — Delivery Areas hard record pagination

[Task record](../changes/2026-12-14-delivery-areas-hard-record-pagination-and-self-contained-preview.md#5-tests-actual-runs). Local, uncommitted.

| Check | Command / method | Result |
|---|---|---|
| Backend | `dotnet test tests/Integration --no-build` on a disposable PostGIS container | **357 passed, 0 failed** |
| Web | `npm test`; `npm run build`; `npm run coverage` | **1313 passed, 6 skipped**; build passes; floors hold |

Not run: a real browser, the opt-in live test, Flutter.

## 2026-12-14 — Delivery Areas data boundary and preview efficiency

[Task record](../changes/2026-12-14-delivery-areas-data-boundary-and-preview-efficiency.md#4-tests-actual-runs). Local, uncommitted.

| Check | Command / method | Result |
|---|---|---|
| Backend | `dotnet test tests/Integration --no-build` on a disposable PostGIS container | **357 passed, 0 failed** |
| Web | `npm test`; `npm run build`; `npm run coverage` | **1310 passed, 6 skipped**; build passes; floors hold |

Not run: a real browser, the opt-in live test, Flutter.

## 2026-12-14 — Delivery Areas pagination and async-state corrections

[Task record](../changes/2026-12-14-delivery-areas-pagination-and-async-state-corrections.md#4-checks-actual-runs). Local, uncommitted.

| Check | Command / method | Result |
|---|---|---|
| Backend | `dotnet test tests/Integration --no-build` on a disposable PostGIS container | **355 passed, 0 failed** |
| Web | `npm test`; `npm run build`; `npm run coverage` | **1306 passed, 6 skipped**; build passes; floors hold |
| Regression proof | The snapshot and session checks removed on backed-up copies, then restored | 4 new tests failed without them; all 20 pass with them |

Not run: a real browser, the opt-in live test, Flutter.

## 2026-12-14 — Delivery Areas and governorates (D-A125)

[Task record](../changes/2026-12-14-delivery-areas-governorates-live-integration.md#4-checks-actual-runs). Local, uncommitted; temporary containers only.

| Check | Command / method | Result |
|---|---|---|
| Backend | `dotnet test tests/Integration --no-build` on a disposable PostGIS container | **352 passed, 0 failed** |
| Migration R9 | Fresh database; R8 → R9 with the reviewed SQL run twice (`psql -f`); conflict case | As expected (see the record) |
| Local API | Port 5181, Development, disposable database | Health 200, OpenAPI 200, Swagger UI loads, catalogue flows as expected |
| Web | `npm test`; `npm run build`; `npm run coverage` | **1297 passed, 6 skipped** (one is the new opt-in live test, skipped without a server); build passes; floors hold |
| Web live wiring | `tests/live/catalogue-live.test.ts` against the local API | 1 passed |

Not run: a real browser (the extension was not connected), screenshots, Flutter.

## 2026-12-14 — Architecture separation audit

[Task record](../changes/2026-12-14-architecture-separation-audit.md#5-checks). Local, uncommitted.

| Check | Command / method | Result |
|---|---|---|
| Flutter | `flutter analyze`; `flutter test` | No issues; **1239 passed, 2 skipped** |
| Web | `npm test`; `npm run build` | **1265 passed, 5 skipped**; build passes |
| Backend build | `dotnet build tests/Integration/… '-p:WarningsNotAsErrors="NU1902;NU1903"'` | Succeeds |
| Backend integration | `dotnet test tests/Integration --no-build` on a disposable PostGIS container (port 55499), removed afterwards | **345 passed, 0 failed**. An earlier run on that container, started before the database was ready, reported 310 failures |

Not run: screenshots, Playwright, other browsers, devices, Lighthouse, load tests.

**Follow-up after Codex's review (Web only):** `npm test` **1280 passed, 5 skipped**; `npm run build` passes. A temporary bad domain import made the real boundary scan fail, and removing it made it pass. Flutter and Backend were not run again. [Record](../changes/2026-12-14-architecture-separation-audit.md#7-follow-up-after-codexs-review-2026-12-14).

## 2026-12-14 — Documentation checks only

[Task record](../changes/2026-12-14-documentation-status-and-history-corrections.md#5-checks). **No application tests, builds or Google calls were run.**

| Check | Command / method | Result |
|---|---|---|
| Git baseline | `git rev-parse`, `git ls-remote origin refs/heads/merge/yousef-omar` | Local HEAD and GitHub both at `723fcd3` |
| R4.1 checksums, full manifest | `shasum -a 256 -c SHA256SUMS.txt` | **38 of 39 match**. `05_DECISIONS_AND_REVIEWS.md` does not, because of an edit in `a5eb83c` |
| Realtime and dispatch status | Read the Backend source | Matches the new status table |
| Links and anchors | Script over the changed files and the external handoff | **783 links checked, none broken** |
| `git diff --check` | — | Clean |

## 2026-12-13 — Point address lookup

[Task record](../changes/2026-12-13-point-address-lookup.md#6-checks). Disposable PostGIS, synthetic Admin, public points, Debug services untouched.

| Check | Command / method | Result |
|---|---|---|
| Backend integration | `dotnet test tests/Integration --no-build`, built with `'-p:WarningsNotAsErrors="NU1902;NU1903"'` | **344 passed**. The run before it: 343 passed, 1 failed (`Bootstrap_is_concurrency_safe…`), an [existing race](../changes/2026-12-13-point-address-lookup.md#6-checks) |
| Plain Backend build | `dotnet build` | Blocked by the existing advisories NU1902 and NU1903 |
| Web | `npm run coverage`, `tsc --noEmit`, `vite build` into a temporary folder | **1259 passed, 5 skipped**. Coverage 96.07 / 93.34 / 96.97 / 98.24. Types and build OK |
| Web live tests | Isolated API | **5 of 5** |
| Real Demo Key, both screens | Headless Chrome, `http://localhost:5199` | Map, tap, address, search and retry work. One lookup for one tap and for five quick taps; none for moving, zooming or a suggestion |
| Refused key | Made-up key, real Google | Message shown, point kept |
| Quota exhausted, timeout | Fixtures only | Passed; **not checked with real Google** |
| Debug launcher | `bash -n`, key parsing with sample files | OK. **Not launched** |

## 2026-12-13 — Google Maps audit and external navigation

[Task record](../changes/2026-12-13-google-maps-audit-and-navigation.md#6-checks). Disposable PostGIS, synthetic points, Debug services untouched.

| Check | Command / method | Result |
|---|---|---|
| Backend integration | `dotnet test … '-p:WarningsNotAsErrors="NU1902;NU1903"'` | **315 passed** |
| Empty pickup point | New test, run before and after the fix | Failed with 500, then passed |
| Plain Backend build | `dotnet build` | Blocked by the existing advisories NU1902 and NU1903 |
| Web | `npx vitest run --coverage`, `tsc --noEmit`, `vite build` into a temporary folder | **1214 passed, 5 skipped**. Coverage 95.97 / 93.16 / 96.76 / 98.19 |
| Refused Google key | Headless Chromium, real Google, made-up key | Refused at 1.52 s, fallback at 1.53 s |
| Flutter | `flutter analyze`, `flutter test` | Clean; **1239 passed, 2 skipped** |
| Android | Emulator with Google Maps, real launcher | Opened Maps; "unavailable" with Maps disabled. Plain `flutter build apk` fails on compile SDK 37, also at `52c4ba0` |
| iOS | Simulator build and run, real launcher | Scheme accepted; no Maps app on the simulator |
| Maps Demo Key, both Web pickers | First attempt | **Blocked:** no key in `web_frontend/.env.local`. Done later, see the section above. [Outcomes](../changes/2026-12-13-google-maps-audit-and-navigation.md#demo-key-check-on-the-local-web-app) |
| Physical phones | — | **Not run** |

## 2026-12-13 — Captain number, Merchant page alignment, password fields

[Task record](../changes/2026-12-13-admin-merchant-captain-number-password-ui.md). Disposable PostGIS, synthetic data, Debug services untouched.

| Check | Command / method | Result |
|---|---|---|
| Backend integration, migration and backfill | build with `'-p:WarningsNotAsErrors="NU1902;NU1903"'`, then `dotnet test … --no-build` | **311 passed, 0 failed, 0 skipped** |
| Plain Backend build | `dotnet build` | Blocked by the existing advisories NU1902 and NU1903 |
| Web | `npm run coverage`, `tsc --noEmit`, `vite build` into a temporary folder | **1209 passed, 0 failed, 5 skipped** (the opt-in live tests). Coverage 95.04 / 92.78 / 96.28 / 97. Types and build OK |
| Web live tests | `npx vitest run tests/live --no-file-parallelism` against an isolated API | **5 of 5 passed** |
| Browser | Headless Chromium, production build, isolated API | Captain and Merchant lists, drawers and dialogs checked, desktop and 390 px. No console errors |
| Flutter | `flutter analyze`, `flutter test` | Clean; **1237 passed, 2 skipped** |
| iOS keyboard | Separate iPhone 17e simulator, iOS 26.5 | Old keyboard type: Latin only. New type: Arabic available, masked and shown |
| Diagrams | XML, unique IDs, connectors, page links | Valid. Not opened in draw.io |
| Android, physical devices, hosted database | — | Not run |

## 2026-12-13 — Captain and Merchant lists sorted by name

[Task record](../changes/2026-12-13-directory-name-order.md). Disposable password-protected PostGIS, synthetic data, Debug services untouched.

| Check | Command / method | Result |
|---|---|---|
| Backend integration | build with `'-p:WarningsNotAsErrors="NU1902;NU1903"'`, then `dotnet test … --no-build` | **301 passed, 0 failed, 0 skipped** (2 new, 1 rewritten for the new order) |
| Do the new tests catch a wrong order? | Temporarily used collation `C`, then a descending tie-breaker | Both new tests failed each time. Code restored and rebuilt before the full run |
| Web | `npm run coverage`, `tsc --noEmit`, `vite build` into a temporary folder | **1200 passed, 0 failed, 5 skipped**. Coverage 94.98 / 92.74 / 96.24 / 96.99. Build OK |
| Web live tests | `npx vitest run tests/live --no-file-parallelism` against an isolated API | **5 of 5 passed** |
| Diagrams | XML and unique ids per page | Valid. Not opened in draw.io |
| Flutter, browser, hosted database | — | Not run. No Dart or screen change; hosted access is outside the task |

## 2026-12-13 — One-statement reads, economical search and session fixes

[Task record](../changes/2026-12-13-query-search-and-sessions.md#checks), with the measurements. Disposable password-protected PostGIS, synthetic data, Debug services untouched.

| Check | Command / method | Result |
|---|---|---|
| Plain Backend build | `dotnet build` | **Fails** on NU1902/NU1903 package advisories (existing) |
| Backend integration | build with `'-p:WarningsNotAsErrors="NU1902;NU1903"'`, then `dotnet test … --no-build` | **299 passed, 0 failed, 0 skipped** (10 new). 8 of the 10 fail on the old code |
| Web | `npm run coverage`, `tsc --noEmit`, `vite build` into a temporary folder | **1200 passed, 0 failed, 5 skipped**. Coverage 94.98 / 92.74 / 96.24 / 96.99. Build OK |
| Web live tests | `npx vitest run tests/live --no-file-parallelism` against an isolated API | **5 of 5 passed** |
| Browser | headless Chrome, production build, two tabs, API restarted with another signing key to expire access tokens | All 17 checks passed |
| Flutter | `flutter analyze`, `flutter test`, and `test/live` against an isolated API | Clean; **1235 passed, 2 skipped**; live **2 of 2** |
| iOS simulator | scratch build of the real session, Keychain and API, launched three times | Passed on a separate iPhone 17e simulator (iOS 26.5): sign-in, Keychain restore after relaunch with three calls at once, and a sign-out that overtook a refresh. The stored token was gone and the server session revoked |
| Class Diagram | XML and unique ids per page | Valid. Not opened in draw.io |
| Android, physical devices, hosted, Safari, Firefox | — | Not run |

## 2026-12-13 — Smaller Admin reads

[Task record](../changes/2026-12-13-api-efficiency-reads.md), with the before and after measurements. Disposable password-protected PostGIS, synthetic data, Debug services untouched.

| Check | Command / method | Result |
|---|---|---|
| Backend integration | build with `'-p:WarningsNotAsErrors="NU1902;NU1903"'`, then `dotnet test … --no-build` | **289 passed, 0 failed, 0 skipped** (5 new). The first full run had 2 failures: an OpenAPI list in wrong order (fixed) and an older intermittent bootstrap test (see the record) |
| Candidate ranking | Old and new builds compared on 5,000 Captains: every page, four searches, ties, stale fixes, revoked sessions, missing rows | 7,177 output lines, **identical** |
| Web | `npm run coverage`, `tsc --noEmit`, `vite build` into a temporary folder | **1174 passed, 0 failed, 5 skipped**. Coverage 94.93 / 92.88 / 96.23 / 96.86 (floors met). Build OK |
| Web live tests | `npx vitest run tests/live --no-file-parallelism` against a disposable API | **5 of 5 passed** |
| Browser | headless Chrome, production build, requests counted. 1360 px; the area list and offer dialog also at 390 px | Dashboard 1 read, drawer 2, area list 1 per page or search, offer dialog 1, copy preview 1. No overflow or exception |
| Class Diagram | XML and unique ids per page | Valid. Not opened in draw.io |
| Flutter, hosted, Safari, Firefox | — | Not run: no Dart change |

## 2026-12-13 — Server pagination for live tables (D-A119)

[Task record](../changes/2026-12-13-server-table-pagination.md#verification). Disposable password-protected PostGIS, synthetic data, Debug services untouched.

| Check | Command / method | Result |
|---|---|---|
| Backend integration | build with `'-p:WarningsNotAsErrors="NU1902;NU1903"'`, then `dotnet test tests/Integration --no-build` | **284 passed, 0 failed, 0 skipped** |
| Web | `npm run coverage`, `npm run build` | **1161 passed, 0 failed, 5 skipped**. Coverage 94.93 / 92.88 / 96.21 / 96.85 (floors met). Build OK |
| Web live tests | `npx vitest run tests/live --no-file-parallelism` against a disposable API | **5 of 5 passed**, three runs. An earlier parallel run failed one sign-in with `409 concurrent_update` |
| Browser | headless Chrome, 1360 and 390 px, real API | Page 2 of every paged table and the Captain search work; no overflow or exception |
| Flutter | — | Not run: no Dart change |

## 2026-12-13 — Live Admin Captain management

[Task record](../changes/2026-12-13-admin-captain-management.md). macOS (Darwin 25.6). Disposable databases in the isolated PostGIS test container; synthetic credentials only.

| Check | Command / method | Result |
|---|---|---|
| Backend plain build | `dotnet build tests/Integration` | **Failed:** 6 errors, all `NU1902`/`NU1903` package advisories |
| Backend integration | build with `'-p:WarningsNotAsErrors="NU1902;NU1903"'`, then `dotnet test tests/Integration --no-build` | **277 passed, 0 failed, 0 skipped** (4 new authorization tests) |
| Web | `npm run coverage`, `npm run build` | **1138 passed, 5 skipped, 0 failed**. Coverage 94.92 / 93.05 / 96.36 / 96.91 (floors met). Build OK |
| Flutter | `flutter analyze`, `flutter test` | No issues. **1229 passed, 2 skipped** |
| Browser | Headless Chrome, production build, local API | List, drawer, edit, taken username, weak and valid reset, rating 0 and 4.25, suspend, reactivate, both placeholders, at 1360 and 390 px. No sideways page scroll at 390, 768 or 1920 px, no console error. After a reset the old token and old password got `401`; after a suspension sign-in got `401`. No password in the page, browser storage or API log |
| Active-delivery refusal | Backend and Web tests | Passed. Not repeated in the browser |
| Class Diagram | XML, unique ids, connector ends and page links; five pages rendered | Valid, text fits. Not opened in the draw.io app |
| Hosted, physical device, Safari, Firefox, live client test files | — | Not run |

## 2026-12-13 — Password symbol changed to `_` (D-P53)

[Task record](../changes/2026-12-13-password-underscore-correction.md). macOS (Darwin 25.6). Disposable databases in the isolated PostGIS test container; synthetic credentials only.

| Check | Command / method | Result |
|---|---|---|
| Backend plain build | `dotnet build tests/Integration` | **Failed:** 6 errors, all `NU1902`/`NU1903` package advisories |
| Backend integration | build with `'-p:WarningsNotAsErrors="NU1902;NU1903"'`, then `dotnet test … --no-build` | **273 passed, 0 failed, 0 skipped** |
| Flutter | `flutter analyze`, `flutter test` | No issues. **1229 passed, 2 skipped** |
| Web | `npm test`, `npm run coverage`, `npm run build` | **1093 passed, 5 skipped, 0 failed**. Coverage 94.82 / 93 / 96.24 / 96.85 (floors met). Build OK. One earlier run failed 8 tests while an iOS build loaded the machine; the idle rerun passed |
| Live clients | Local API on a disposable database | Web 5 of 5, Flutter 2 of 2 |
| First-Admin command | `bootstrap-admin` | Four invalid passwords refused (exit 6), a valid one accepted |
| Browser | Headless Chrome, production build | `/admin/captains` is guarded and loads the live list; «_» inserts at the cursor; a legacy `ـ` password signs in |
| Phone keyboard | Temporary iOS simulator | Both insert actions work with the software keyboard |
| Links and whitespace | Markdown link check on the changed docs, `git diff --check` | `git diff --check` clean. Every link added by this task resolves. The 24 broken links found are old ones: 21 in the dated Arabic snapshot and 3 to the never-created `mobile_frontend/docs/archive/` |
| Physical device, Android, Safari, Firefox, hosted | — | Not run |

## 2026-12-13 — Password review fixes, documentation and diagrams

[Task record](../changes/2026-12-13-password-review-docs-and-diagrams.md). macOS (Darwin 25.6). Disposable databases in the isolated PostGIS test container; synthetic credentials only.

| Check | Command / method | Result |
|---|---|---|
| Backend plain build | `dotnet build tests/Integration` | **Failed:** 6 errors, all `NU1902`/`NU1903` package advisories |
| Backend integration | build with `'-p:WarningsNotAsErrors="NU1902;NU1903"'`, then `dotnet test … --no-build` | **256 passed, 0 failed, 0 skipped** |
| Flutter | `flutter analyze`, `flutter test` | No issues. **1226 passed, 2 skipped** |
| Web | `npm test`, `npm run coverage`, `npm run build` | **1077 passed, 5 skipped, 0 failed**. Coverage 94.81 / 92.98 / 96.23 / 96.84 (floors met). Build OK |
| Redirects | Headless Chrome with a `307` to the same and another origin | Password body reached only the intended server |
| Demo storage | Headless Chrome with data from older versions | No password left in storage after the first load |
| Schema | R1→R7 on a disposable database | 32 tables, 236 columns, 64 FKs, 25 UNIQUE, 67 CHECK; matches both workbooks |
| Diagrams | XML, ids, connector ends, page links | ERD 48 pages and Class 150 pages, 0 errors. Not opened in draw.io |
| Links and whitespace | Markdown link check, `git diff --check` | `git diff --check` clean. Every link in the current docs resolves. Broken links remain in three places, all from before this task: files since removed, in the dated Arabic snapshot (21); Omar's files never merged, in one proposal (3); and the never-created `mobile_frontend/docs/archive/` (3) |
| Device, live API, hosted | — | Not run |

## 2026-12-12 — Password policy and confidentiality (D-P53, D-A118)

[Task record](../changes/2026-12-12-password-policy-and-confidentiality.md). macOS (Darwin 25.6). Backend against disposable databases in the isolated PostGIS test container; synthetic credentials only.

| Check | Command / method | Result |
|---|---|---|
| Backend integration | build with `'-p:WarningsNotAsErrors="NU1902;NU1903"'`, then `dotnet test tests/Integration --no-build` | **256 passed, 0 failed, 0 skipped** |
| First-Admin command | `bootstrap-admin` on a disposable database | Out-of-policy password refused (exit 6); valid 8-character password accepted (exit 0) |
| Flutter | `flutter analyze`, `flutter test` | No issues. **1226 passed, 2 skipped** |
| Web | `npx vitest run --coverage`, `npm run build` | **1034 passed, 0 failed, 5 skipped**. Coverage 94.74 / 92.88 / 96.07 / 96.84 (floors met). Build OK |
| Browser, device, live API | — | Not run |

## 2026-12-12 — Slice C1/C2 and R7 review fixes

[Task record](../changes/2026-12-12-slice-c-r7-review-fixes.md). macOS (Darwin 25.6), Node v24.14.1. Backend against the isolated PostGIS test container with disposable databases (dropped by the fixtures); the application database and hosted instances were not touched.

| Check | Command / method | Result |
|---|---|---|
| Backend integration | `SHAHM_TEST_POSTGRES=… dotnet test tests/Integration` | **211 passed, 0 failed** (includes migration tests and 9 new lock-wait / replay / queue / effective-status tests) |
| Backend, second review of finding 5 | build with `'-p:WarningsNotAsErrors="NU1902;NU1903"'`, then `dotnet test tests/Integration --no-build` | **218 passed, 0 failed, 0 skipped**. A plain `dotnet test` stops at restore on new NuGet advisories (details in the task record) |
| Mutation check | new backend tests against the pre-fix behaviour | the 9 new tests failed as expected; fixes restored, build re-verified |
| Web | `npm test`, `npm run build`, `npm run coverage` | **1015 total: 1010 passed, 0 failed, 5 skipped**. Build OK. Coverage 94.70 / 92.91 / 96.04 / 96.80 (floors met) |
| Flutter | `flutter analyze`, `flutter test` | No issues. **1172 passed, 2 skipped** |
| Browser | — | Not run: needs a signed-in Admin against a running API; ports 5147/5149 were off limits. Covered by jsdom route tests |

## 2026-12-11 — Slice C1/C2 and R7 external orders (D-A116/D-A117)

[Task record](../changes/2026-12-11-slice-c-r7-implementation.md). macOS (Darwin 25.6). The backend ran against an isolated PostGIS test container with scratch databases that were dropped afterwards; the application database and hosted instances were not touched.

| Check | Command / method | Result |
|---|---|---|
| Backend integration | `SHAHM_TEST_POSTGRES=… dotnet test tests/Integration` | **202 passed, 0 failed** |
| Web | `npm test`, `npm run build`, `npm run coverage` | **1004 total: 999 passed, 0 failed, 5 skipped**. Build OK. Coverage 94.77 / 92.99 / 95.92 / 96.71 (floors met) |
| Flutter | `flutter analyze`, `flutter test` | No issues. **1164 passed, 2 skipped** |
| Catalogue | Scratch database migrated from empty to R7, catalogue queries | 32 tables, 236 columns, 64 FKs (all RESTRICT), 25 UNIQUE, 67 CHECK |
| Not run | Browser walk-through, Playwright, hosted migration | Not run in this task |

## 2026-12-09 — Demo «طلب كابتن خارجي», demo registration queue, quick actions (D-A114/D-A115)

[Task record](../changes/2026-12-09-external-captain-request-design.md#demo-version-2026-12-09). macOS (Darwin 25.6), Node 24, from `web_frontend/`. Web only; docs-only for backend (no server code).

| Check | Command / method | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | Clean |
| Unit + component | `npx vitest run --coverage` | **987 total: 982 passed, 0 failed, 5 skipped**; coverage 94.62 / 92.76 / 95.86 / 96.61 (floors met) |
| Build | `npm run build` | OK (existing chunk-size warning only) |
| Not run | Browser walk-through, Playwright | Not run in this task |

## 2026-12-09 — «طلب كابتن خارجي» entry points

[Task record](../changes/2026-12-09-omar-remaining-features.md). macOS (Darwin 25.6), Node 24, from `web_frontend/`. Web only.

| Check | Command / method | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | Clean |
| Targeted | `npx vitest run` on `admin-external-delivery`, `admin-login` | **35 passed** |
| Web tests | `npm test` | **973 total: 968 passed, 0 failed, 5 skipped** |
| Build | `npm run build` | OK (existing chunk-size warning) |

## 2026-12-09 — Omar remaining features (D-A113)

[Task record](../changes/2026-12-09-omar-remaining-features.md). macOS (Darwin 25.6), Node 24, from `web_frontend/`. Web only.

| Check | Command / method | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | Clean |
| Targeted | `npx vitest run` on `merchant-google-map-2026-12-06`, `use-place-search`, `infrastructure/google-places-adapter`, `review-fixes` | **28 passed** (8 + 3 + 4 + 13) |
| Web tests | `npm test` | **972 total: 967 passed, 0 failed, 5 skipped** |
| Coverage | `npm run coverage` | 94.55 / 92.76 / 95.81 / 96.43 |
| Build | `npm run build` | OK (existing chunk-size warning) |
| Not tested | A real Google key in a browser | No key in this environment; Google behaviour is covered with a fake `google.maps` only |

## 2026-12-09 — Admin sidebar «الكباتن» group (D-A112)

[Task record](../changes/2026-12-09-omar-captains-nav-group.md#verification). macOS (Darwin 25.6), Node 24, from `web_frontend/`. Web only.

| Check | Command / method | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | Clean |
| Targeted | `npx vitest run` on `shells-settings`, `admin-login`, `admin-captain-wallets`, `shared/appShell` | **65 passed** (57 + 8) |
| Web tests | `npm test` | **956 total: 951 passed, 0 failed, 5 skipped** |
| Coverage | `npm run coverage` | 92.63 / 91.64 / 94.35 / 93.99 |
| Build | `npm run build` | OK (existing chunk-size warning) |

## 2026-12-09 — Demo wallets recharge/debit (D-A109/D-A110)

[Task record](../changes/2026-12-09-admin-wallet-write-controls.md#demo-wallets-2026-12-09). macOS (Darwin 25.6), Node 24, from `web_frontend/`. Web only.

| Check | Command / method | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | Clean |
| Targeted | `npx vitest run` on `owner-rules-2026-11-25` (domain), `store-accounts`, `owner-ui-2026-11-25` | **97 passed** |
| Web tests | `npm test` | **951 total: 946 passed, 0 failed, 5 skipped** |
| Coverage | `npm run coverage` | 92.58 / 91.59 / 94.29 / 93.94 |
| Build | `npm run build` | OK (existing chunk-size warning) |

## 2026-12-09 — Demo Distribution Center three-column layout (D-A111)

[Task record](../changes/2026-12-09-omar-dispatch-layout.md#verification). macOS (Darwin 25.6), Node 24, from `web_frontend/`. Web only; no backend change, so the backend suite was not rerun.

| Check | Command / method | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | Clean |
| Targeted | `npx vitest run` on `dispatch-center-2026-12-08`, `status-counts`, `login-dashboard-brand` | **14 passed** |
| Web tests | `npm test` | **944 total: 939 passed, 0 failed, 5 skipped** |
| Coverage | `npm run coverage` | 92.52 / 91.53 / 94.25 / 93.89 |
| Build | `npm run build` | OK (existing chunk-size warning) |

## 2026-12-09 — Admin wallet recharge/debit controls, migration R5 → R6 (D-A110)

[Task record](../changes/2026-12-09-admin-wallet-write-controls.md#verification-results). macOS (Darwin 25.6), .NET 10, `dotnet-ef` 10.0.15, Node 24, PostGIS container `shahm-pg-postgis-test` on 127.0.0.1:55433. Migration `20261209173021_FinanceRechargeMethodOptionalR6`.

| Check | Command / method | Result |
|---|---|---|
| Reviewed SQL | From `backend/shahm`: `dotnet ef migrations script 20261209122231_FinanceWalletR5 20261209173021_FinanceRechargeMethodOptionalR6 --idempotent -o Platform/Persistence/Migrations/sql/FinanceRechargeMethodOptionalR6.idempotent.sql` | Written; equal to the EF script in `MigrationTests` |
| Migration tests | From `backend/`: `SHAHM_TEST_POSTGRES="Host=127.0.0.1;Port=55433;Username=shahm_test;Database=postgres" dotnet test --project tests/Integration/Shahm.IntegrationTests.csproj --filter-class "*MigrationTests"` | **7 total, 7 passed, 0 failed** (incl. new R5 → R6 upgrade/down test) |
| Full backend suite | Same, no filter, three runs | **178 total: 176 passed, 2 failed** (then 177/1, 176/2). Failures: flaky `Copy_modes_are_bound_to_the_preview…`; order-dependent `Directory_filters_counts_and_pages_are_stable_and_validated` (passes alone 3/3; digits of its random tag match other merchants' phone numbers). Neither touches Finance |
| Web | From `web_frontend/`: `npm run typecheck`, `npm test`, `npm run coverage`, `npm run build` | Typecheck clean; **938 total: 933 passed, 0 failed, 5 skipped**; coverage 92.48 / 91.53 / 94.13 / 93.89; build OK |

## 2026-12-09 — Real Admin settings: commission card

[Task record](../changes/2026-12-09-admin-commission-settings.md). Isolated ports and scratch database as in the wallet entries below; the user's API on 5147 was not touched.

| Check | Command / method | Result |
|---|---|---|
| Focused | From `web_frontend/`: `npx vitest run tests/unit/features/admin-live-commission-settings.test.tsx` | **5 passed** |
| Web | `npm test`, `npm run build`, `npm run coverage` | **923 passed, 0 failed, 5 skipped**; build OK; coverage 92.49 / 91.54 / 94.04 / 93.88 |
| Browser | Headless Chrome (CDP 9334) → Vite 5199 → API 5151, scratch DB `shahm_commission_ui`, synthetic Admin via `/login` | 1280 and 375 px: RTL, no horizontal scroll, card inside viewport, three example rows, nothing focusable in the card; Tab reaches sign-out (visible ring), Enter opens / Escape closes the confirmation; sign-out → `/login`; no secret in storage; no console errors |
| Precision (reproduction only) | Node, same expressions as `commissionFils` / `formatMoneyExact` vs BigInt | `commissionFils(9007199254740967, 2000)` one fils high; `MAX_SAFE_INTEGER` fils formatted one fils low — recorded, not fixed |
| Cleanup | logs grep; drop DB; remove secret files | 0 credential matches; DB dropped; ports free; container stopped |

## 2026-12-09 — Codex verification of the FinanceWalletR5 review fixes

[Final verification](../changes/2026-12-09-captain-wallet-policy.md#codex-final-verification-2026-12-09).

| Check | Command / method | Result |
|---|---|---|
| JSON binding and work threshold | Reflection against the local Debug API assembly. Deserialized streamed JSON into the two compiled request DTOs with `JsonSerializerOptions.Web` and ran the compiled amount validator and work rule. | **32/32** binding and validation cases. The rule blocked −1,001 and −1,000 fils and allowed −999 fils. |
| Web | From `web_frontend`, `vitest run --configLoader runner` on Node 24.14.1 and `tsc --noEmit`. | **918 passed, 5 skipped, 0 failed** at the reviewed snapshot. TypeScript passed. |
| Class Diagram | Parsed the draw.io XML. Validated card bounds, local connector references and navigation. | All 134 pages retained. |

The live Swagger UI, browser and PostgreSQL integration checks below were run by Claude Code.

## 2026-12-09 — Captain wallet review fixes (D-A109)

[Review fixes](../changes/2026-12-09-captain-wallet-policy.md#review-fixes-2026-12-09-claude-uncommitted). Same environment and secret handling as the Finance slice entry below; the user's API on 5147 was not touched.

| Check | Command / method | Result |
|---|---|---|
| Finance, migration, contract, Captain admin | From `backend/`: `SHAHM_TEST_POSTGRES=… dotnet test tests/Integration --filter "FullyQualifiedName~WalletTests\|FullyQualifiedName~MigrationTests\|FullyQualifiedName~ContractTests\|FullyQualifiedName~CaptainAdminTests"` | **54 passed, 0 failed** |
| Full backend suite | `SHAHM_TEST_POSTGRES=… dotnet test tests/Integration` | **176 total: 175 passed, 1 failed** — the known flaky `Copy_modes_are_bound_to_the_preview…` (documented separately) |
| Mutation | Whole-valued fractions/exponents narrowed through `decimal` again | 4 raw-literal rows fail (`1000.0`, `1000.00000000000000000000000001`, `1e3`, `1E+3`); restored |
| Web | From `web_frontend/`: `npm test`, `npm run build`, `npm run coverage` | **918 passed, 5 skipped**; build OK; coverage 92.49 / 91.54 / 94.04 / 93.88 |
| Swagger UI (real clicks; headless Chrome, CDP 9334) | API on `http://localhost:5151`, scratch DB `shahm_wallet_fix`, bootstrapped synthetic Admin, Captains created by API, one legacy balance set by SQL | 9 operations: 5 × 201 with receipts and exact strings (including one replay with `Idempotent-Replayed: true`), 4 × 400 (`amount_not_integer` ×3, `amount_must_be_number`); DB state matched the receipts; no idempotency record for refusals |
| Browser | Vite 5199 → API 5151, real `/login` | `/admin/wallets`: 6 rows incl. `-9,223,372,036,854,775.808 د.أ`; no write buttons; storage empty |
| Logs and cleanup | grep API and Vite logs | 0 credential matches; scratch DB dropped, secrets deleted, ports free, container stopped |

## 2026-12-09 — Codex review of FinanceWalletR5

[Findings and acceptance cases](../changes/2026-12-09-captain-wallet-policy.md#codex-implementation-review-2026-12-09).

| Check | Observed result |
|---|---|
| Web and TypeScript | Node 24.14.1, `vitest run --configLoader runner` and `tsc --noEmit` → **914 passed, 5 skipped** and clean typecheck. |
| Fractional amount | Deserialized each compiled DTO using ASP.NET web JSON defaults and called `ValidateAmount` from the compiled API. Raw and quoted `1000.00000000000000000000000001` passed as 1,000 whole fils on both commands. Binding/validation reproduction only. |
| Legacy balance | Called the real web parser and adapter with one normal and one unsafe `bigint` balance. The entire read returned `malformed`. |
| R5 SQL and diagrams | Applied reviewed R1–R5 SQL on a disposable PostGIS container and queried the catalog → **29 tables, 202 columns, 53 FKs, 0 non-RESTRICT**. Verified working draw.io XML, page links, bounds and connectors. |
| Independent integration attempt | Synthetic Admin bootstrap stalled before authentication. The xUnit host timed out building `IHost`. No independent authenticated HTTP run or Swagger clicks completed. Review container removed. |

## 2026-12-09 — Captain wallet Finance slice (D-A109)

[Task record](../changes/2026-12-09-captain-wallet-policy.md#implementation-result-2026-12-09-claude-uncommitted-for-codex-review). macOS (Darwin 25.6), .NET 10, Node 24.14.1, PostGIS container `shahm-pg-postgis-test` on 127.0.0.1:55433 (Docker Desktop started for this run). Passwords and the connection string were kept in mode-600 scratch files, never printed, and deleted afterwards. The user's API on 5147 was not touched.

| Check | Command / method | Result |
|---|---|---|
| Wallet + migration tests | From `backend/`: `SHAHM_TEST_POSTGRES=… dotnet test tests/Integration --filter "FullyQualifiedName~WalletTests\|FullyQualifiedName~MigrationTests"` | **24 passed, 0 failed** |
| Full backend suite | `SHAHM_TEST_POSTGRES=… dotnet test tests/Integration` (two runs) | **157 total: 156 passed, 1 failed** both times. The failure is the pre-existing, intermittent `AdminMerchantManagementTests.Copy_modes_are_bound_to_the_preview…` (frozen fake clock → tie in `OccurredAt DESC, Id`; 1 of 4 isolated reruns failed). `ContractTests` 7/7 after adding the two paths. `tests/Architecture` has no project |
| Mutation checks | Rule changed to `>=`; `FOR UPDATE` removed from the command lock | 2 tests fail (−1,000 boundary, recovery); the concurrent-debit chain test fails. Both restored |
| Isolated API | Scratch DB `shahm_wallet_d109` migrated R1→R5, `bootstrap-admin --password-stdin`, API in Development on `http://localhost:5151`; scenario script by HTTP | **24/24**: 6.000 on +4.000 → 10.000; 12.000 debit from 10.000 → −2.000 (`manual_adjustment`, needs 1.001); −1.001 / −1.000 blocked, −0.999 and 0 allowed (receipt and list); Captain token 403, anonymous 401; same-key replay (`Idempotent-Replayed: true`, same entry); conflicts for other amount, other kind, other Captain; 6 concurrent debits → one serialized chain to −4.200; `amount_not_integer`, `amount_must_be_positive`, `amount_out_of_range` (2^53), `transfer_method_invalid`, `reason_required`, `balance_out_of_range`, `not_found` |
| Ledger and audit | `psql` on the scratch DB | 8 `manual_adjustment` (Σ −17,700), 7 `recharge_credit`, 7 recharge rows; 8 `wallet.debited` + 7 `wallet.recharged` audit events |
| OpenAPI / Swagger UI | `/openapi/v1.json`; headless Chrome `--dump-dom /swagger/index.html` | `RechargeCaptainWallet`, `DebitCaptainWallet` with `201/400/401/403/404/409/413/415/503`, `Idempotency-Key` header; receipt schema fields as documented; `AdminCaptainDto.walletAllowsNewWork`. Tag «Admin captain wallets» rendered; no load error. "Try it out" not clicked by hand |
| API log | grep for password / bearer / token patterns | 0 matches |
| Rollback | `WalletTests` trigger on `finance.wallet_entries` for one wallet | 500 without detail; balance, entries, audit and idempotency record unchanged; same key then succeeds |
| Web | From `web_frontend/`: `npm test`, `npm run build`, `npm run coverage` | **914 passed, 5 skipped**; build OK; coverage 92.44 / 91.45 / 94.02 / 93.87 (floors unchanged) |
| Browser | Vite `--port 5199` with `VITE_SHAHM_API_BASE_URL=http://localhost:5151` (process env; `.env.local` untouched), headless Chrome CDP 9334, real `/login` | `/admin/wallets` reached from the sidebar; 4 rows equal to the server (−4.200, 9,007,199,254,740.991, 0.000, −1.500 د.أ), balances in `dir="ltr"`, no recharge/debit button, local and session storage empty |
| Flutter | From `mobile_frontend/`: `flutter analyze`, `flutter test` (no Flutter code changed; the app consumes no wallet endpoint yet) | No issues; **1,141 passed, 2 skipped** |
| ERD | `generate_implemented_erd.py` on throwaway DB `shahm_erd_r5` | 29 tables, 202 columns, 53 FKs, 0 non-RESTRICT; well-formed XML; not opened in draw.io |
| Cleanup | — | Scratch DBs dropped, password files deleted, ports 5151/5199/9334 free, container stopped |

**Not run:** stale-offer and active-trip scenarios (no dispatch routes exist); hosted or Staging run; Swagger clicks by hand.

## 2026-12-09 — Captain wallet policy (D-A109)

[Task record](../changes/2026-12-09-captain-wallet-policy.md). This was a documentation and diagram update. Finance integration and Swagger checks are planned in the task record.

| Check | Result |
|---|---|
| Existing web baseline | Node 24.14.1, `node node_modules/vitest/vitest.mjs run --configLoader runner` from `web_frontend` → **905 passed, 5 skipped**. This does not exercise the new policy. |
| Editable diagrams | Parsed both draw.io files and checked new card bounds, connector targets, page IDs and links. Class Diagram 134 pages and ERD 16 pages. Existing pages were preserved apart from the contents links. No draw.io visual pass. |
| Dated backend package | `shasum -a 256 -c SHA256SUMS.txt` in `backend/shahm/docs` → 38 matched and one pre-existing mismatch for `05_DECISIONS_AND_REVIEWS.md`. Its working-tree SHA-256 equals the Git `HEAD` version. The active addendum lives outside the manifest. |

## 2026-12-08 — Login brand: «DELIVERY» under the logo (D-A108)

[Task record](../changes/2026-12-08-login-brand-delivery.md). Node 24.14.1. Presentation-only change; no backend change.

| Check | Command and result |
|---|---|
| Baseline (Codex) | `login-dashboard-brand`, `admin-login`, `merchant-live` → 57 passed, 1 failed (the «شهم درايف» assertion) |
| Focused suites | From `web_frontend/`: `npx vitest run tests/unit/features/login-dashboard-brand.test.tsx tests/unit/features/admin-login.test.tsx tests/unit/features/merchant-live.test.tsx` → **59 passed** (the brand test now runs once per entry) |
| Typecheck and build | `npx tsc --noEmit` → passed; `npm run build` → passed |
| Full web suite | `npm test` → **905 passed, 0 failed, 5 skipped** |
| Browser (Arabic RTL) | Vite on 5199, headless Chrome (throwaway profile). `/login` and `/demo/login` at 375×812, 768×1024, 1280×900, 1024×500 (short landscape, desktop panel) and 740×360 (phone landscape, phone header). In all 10: «DELIVERY» (text-transform uppercase) directly under the logo and centred on it, the tagline below it and fully in view, both `rgb(38, 61, 52)`, the title `ltr` in an `rtl` page, logo alt «شهم — SHAHM», no horizontal overflow; at ≥768 px the lockup sits inside the panel. Links: `/login` → «دخول التجار» `/merchant/connect` and «النسخة التجريبية» `/demo/login`; `/demo/login` → «العودة إلى تسجيل الدخول» `/login`. Demo tab order from the auto-focused username: password, show password, forgot password, «دخول», demo tools, back link, then the preview-only background switcher («الافتراضي» shown active). Reduced motion: title and car animations `none` (normal: `rise`, `shahm-car-drive`). Console errors: 0 |
| API coverage | `web_frontend/.env.local` points to `http://localhost:5149`, an API started outside this session (PID 89546). `/login` therefore ran its usual session check there; with no session it showed the form. No sign-in or write was made; 5147 untouched |
| Cleanup | Stopped Vite and Chrome; deleted the Chrome profile |

## 2026-12-08 — Delivery areas: one header action (D-A107)

[Task record](../changes/2026-12-08-delivery-areas-top-level-add.md). Node 24.14.1, demo route only (local store; no API or database).

| Check | Command and result |
|---|---|
| Baseline (Codex) | 41 tests across `areas-captains-2026-12-02.test.tsx`, `area-bundle.test.ts`, `owner-ui-2026-11-25.test.tsx` |
| Focused suites | From `web_frontend/`: `npx vitest run tests/unit/features/areas-captains-2026-12-02.test.tsx tests/unit/application/area-bundle.test.ts tests/unit/features/owner-ui-2026-11-25.test.tsx` → **43 passed** (2 new; header assertion updated) |
| Typecheck and build | `npx tsc --noEmit` → passed; `npm run build` → passed |
| Full web suite | `npm test` → **903 passed, 1 failed, 5 skipped**; the failure is the pre-existing `login-dashboard-brand` test |
| Browser (Arabic RTL) | Vite on 5199, headless Chrome (throwaway profile), demo Admin via «الدخول كـالإدارة», `/demo/admin/areas` at 1280 px and 375 px. **Results:** RTL; the header held exactly one button, «إضافة حزمة مناطق», with the primary fill; no page overflow on the page or in the dialog; a one-area bundle with aliases and notes passed review and was created; focusing the new row's «إضافة تفرع إلى …» and «تعديل …» and pressing Enter opened «تفرع جديد» and «تعديل المنطقة», and Escape closed them; console errors: 0. The script's first keyboard attempt targeted «خلدا», which was hidden by the post-create governorate filter; rerun on the new row |
| Cleanup | Stopped Vite and Chrome; deleted the Chrome profile. 5147 and 5149 (processes outside this session) untouched |

## 2026-12-08 — Merchant price-copy late commit responses

[Change record](../changes/2026-12-08-merchant-price-copy-design.md). Node 24.14.1, mocked Admin port only.

| Check | Command and result |
|---|---|
| Typecheck | From `web_frontend/`: `npx tsc --noEmit` → passed |
| Focused suites | `npx vitest run tests/unit/features/admin-merchants.test.tsx tests/unit/infrastructure/data/api/admin-merchants-api.test.ts tests/unit/infrastructure/data/api/admin-merchants-repository.test.ts` → **59 passed** (31 + 4 + 24) |
| Regression check | Ownership check removed alone → only the retry-key test failed; lifecycle check removed alone → only the return-to-A test failed; both restored → all pass |
| Full web suite | `npm test` → **901 passed, 1 failed, 5 skipped**; the failure is the pre-existing `login-dashboard-brand` test |

## 2026-12-08 — Merchant price-copy review fixes

[Review fixes](../changes/2026-12-08-merchant-price-copy-design.md). Node 24.14.1, mocked Admin port only (no API, database or browser run).

| Check | Command and result |
|---|---|
| Typecheck | From `web_frontend/`: `npx tsc --noEmit` → passed |
| Focused suites | `npx vitest run tests/unit/features/admin-merchants.test.tsx tests/unit/infrastructure/data/api/admin-merchants-api.test.ts tests/unit/infrastructure/data/api/admin-merchants-repository.test.ts` → **57 passed** (29 + 4 + 24) |
| Regression check | With the old behaviour temporarily restored in both components, 8 tests failed (the 7 new regression tests and the updated summary test); after restoring the fix, all 29 feature tests pass |
| Full web suite | `npm test` → **899 passed, 1 failed, 5 skipped**; the failure is the pre-existing `login-dashboard-brand` test |

## 2026-12-08 — Merchant price-copy review UI

[Task record](../changes/2026-12-08-merchant-price-copy-design.md). Node 24.14.1, branch `merge/yousef-omar`, uncommitted. Isolated API on 5151 (5147 and 5149 belong to processes outside this session and were left untouched), Vite on 5199, headless Chrome on 9334 with a throwaway profile, scratch database `shahm_copy_e2e` on the test PostGIS container (55433).

| Check | Command and result |
|---|---|
| Focused suites | From `web_frontend/`: `npx vitest run tests/unit/features/admin-merchants.test.tsx tests/unit/infrastructure/data/api/admin-merchants-api.test.ts tests/unit/infrastructure/data/api/admin-merchants-repository.test.ts` → **50 passed** (22 + 4 + 24; 7 new feature tests) |
| Typecheck | `npx tsc --noEmit` → passed |
| Full web suite | `npm test` → **892 passed, 1 failed, 5 skipped**. The failure is the pre-existing `login-dashboard-brand` test, which still cannot find «شهم درايف» |
| Coverage | `npx vitest run --coverage --exclude tests/unit/features/login-dashboard-brand.test.tsx` → 92.39 / 91.34 / 93.95 / 93.80. The thresholds are met; the earlier 96% figure predates the imported external-delivery code |
| Build | `npm run build` → passed (existing chunk-size warning) |
| Lint | `npx eslint …` → cannot run: no ESLint configuration in `web_frontend` (pre-existing) |
| Scratch setup | `CREATE DATABASE shahm_copy_e2e`; `dotnet ef database update`; `bootstrap-admin --password-stdin` with a mode-600 synthetic password; API with `ASPNETCORE_ENVIRONMENT=Development --urls http://localhost:5151`; `VITE_SHAHM_API_BASE_URL=http://localhost:5151 npx vite --port 5199` |
| Browser (Arabic RTL, real API) | The CDP script seeded the design record's example through the API, then ran the live dialog. **Results:** `dir` is RTL. At 1280 px, «إكمال الناقص فقط» showed 1 new and 2 kept, Enter opened the detail, and the commit closed the dialog. A mode change cleared the preview. «استبدال الأسعار المختلفة» showed 2 updated and 1 unchanged, with the stop-orders warning; confirmation stayed disabled until approval, then the commit succeeded. The history row appeared. **Server state afterwards:** Khalda 3.000 active; Abdoun 2.000 active and covered (target-only, untouched); Marj 2.500 active and still uncovered; Jubeiha 3.000 inactive, covered, not orderable. History rows were `overwrite` 0/2/1/0 and `fill_missing` 1/0/0/2. At 375 px the zero-write preview showed its message with confirmation disabled, Enter opened the detail, the page did not overflow and the dialog fitted. Storage held no token or password. Console errors: 0 |
| Logs | Fixed-string search for both synthetic passwords in the API, Vite and Chrome logs and the script output → 0 matches |
| Cleanup | Stopped the API (5151), Vite and Chrome; `DROP DATABASE shahm_copy_e2e WITH (FORCE)`; deleted the password files, API log and Chrome profile |


## 2026-12-08 — Selective Omar web interface integration

[Task record](../changes/2026-12-08-omar-web-interface-integration.md). Node 24.14.1, current local Admin session and API, no database or API source change.

| Check | Method and result |
|---|---|
| Source reference | `git ls-remote --exit-code origin refs/heads/Omar-Shaheem` matched the local source object `56655d8`. |
| Web baseline | In `web_frontend`, `node node_modules/vitest/vitest.mjs run --configLoader runner`: 881 passed, 1 failed, 5 skipped. Failure is the known «شهم درايف» assertion. |
| Web after port | Same test command: 885 passed, 1 failed, 5 skipped. Four new feature tests cover the real guard, explicit choice and bounded search, missing pickup and Google configuration, displayed server fee, cleared area confirmation and disabled order creation. |
| Typecheck and build | `node node_modules/typescript/bin/tsc --noEmit` and `node node_modules/vite/bin/vite.js build --configLoader runner --outDir /tmp/shahm-omar-web-dist-final-20261208` passed. The preview has a 15.00 kB lazy bundle. The main chunk still triggers Vite's 500 kB advisory. |
| Coverage | Same test runner with `--coverage --exclude tests/unit/features/login-dashboard-brand.test.tsx --coverage.reportsDirectory /tmp/shahm-omar-coverage-20261208`: 882 passed, 5 skipped. Statements 92.39%, branches 91.34%, functions 93.95%, lines 93.80%. Configured floors passed. |
| Browser preview | Opened `/admin/orders/external/new` with a real Admin session and verified empty search, Google missing-key notice, disabled creation and zero console errors. At width 375 px, RTL document and content were both 375 px. The map with a configured key was exercised with a mock in the feature tests; no real Google Maps key was configured for this run. |
| Diagrams and scope | XML and navigation checked for both editable diagrams. `git diff --check` clean. The API code, database migrations and Flutter sources did not change. |

## 2026-12-08 — Live Admin Merchant management (task [`../changes/2026-12-08-admin-merchant-management.md`](../changes/2026-12-08-admin-merchant-management.md))

**Environment:**
- macOS, .NET SDK 10.0.403, Node 24.14, PostGIS container `shahm-pg-postgis-test` (PostgreSQL 18.6) on `127.0.0.1:55433`. Docker Desktop was started for this run.
- Isolated API on 5149, Vite on 5199, Chrome 158 headless with a throwaway profile.
- The API on 5147 was not touched. It now runs as PID 38618 rather than the 58300 seen earlier, a restart outside this session.
- Synthetic passwords came from session-scratch files (mode 600) and were deleted afterwards.

**Nothing was committed, pushed or deployed.**

| Scope | Command / method | Result |
|---|---|---|
| Backend baseline | From `backend/`: `SHAHM_TEST_POSTGRES="Host=127.0.0.1;Port=55433;Username=shahm_test;Database=postgres" dotnet test --project tests/Integration/Shahm.IntegrationTests.csproj` | First attempt: 126 failed because Docker was not running. After `docker start shahm-pg-postgis-test`: **127 passed** |
| New backend tests | Same command with `-- --filter-class "*AdminMerchantManagementTests"` | **11 passed** (after fixing four test-side mistakes: category label «مطاعم», the browser `Origin` on Merchant logins, lower-case normalized names, a non-selectable category) |
| Full backend suite | Same command | **138 passed, 0 failed, 0 skipped**; `dotnet build` 0 warnings, 0 errors |
| Web focused | From `web_frontend/`: `npx vitest run tests/unit/features/admin-merchants.test.tsx tests/unit/infrastructure/data/api/admin-merchants-api.test.ts tests/unit/infrastructure/data/api/admin-merchants-repository.test.ts` | 15 + 4 + 24 passed |
| Typecheck | `npx tsc --noEmit` | exit 0 |
| Full web tests | `npm test` | **878 passed, 1 failed** (pre-existing `login-dashboard-brand` brand-copy test, unchanged), 5 skipped |
| Coverage | `npx vitest run --coverage --exclude tests/unit/features/login-dashboard-brand.test.tsx` | 96.08 / 93.77 / 96.58 / 98.07 (thresholds met). An earlier run failed the 90% functions floor at 88.03% until adapter tests were added |
| Build | `npm run build` | Succeeded |
| Scratch database | `CREATE DATABASE shahm_merchant_e2e`; `dotnet ef database update --connection "…Database=shahm_merchant_e2e"`; `bootstrap-admin --username e2e_admin --database shahm_merchant_e2e --password-stdin < <file>` | Migrated to R4, no new migration; Admin created |
| Local API | From `backend/`: `ConnectionStrings__Shahm="…Database=shahm_merchant_e2e" ASPNETCORE_ENVIRONMENT=Development dotnet run --project shahm/shahm.csproj --no-launch-profile --urls http://localhost:5149` | `/health/live` 200 |
| Swagger UI | `http://localhost:5149/swagger`. CDP script: authorize via Swagger UI's `preauthorizeApiKey('bearer', …)` (not persisted), then for each operation open it, type its parameters and body, press Execute, and read Swagger's own response table | See «Swagger UI results» below this table |
| Browser | `VITE_SHAHM_API_BASE_URL=http://localhost:5149 npx vite --port 5199 --strictPort`. CDP script on the real screens | See «Browser results» below |
| Logs | Keyword and fixed-string search for each synthetic password in the API log, the Vite log and both script outputs | 0 matches |
| Cleanup | Stopped the API, Vite and Chrome; `DROP DATABASE shahm_merchant_e2e WITH (FORCE)`; deleted the password files, API log and Chrome profile | Done |

**Swagger UI results:**
- **Catalogue:** `CreateGovernorate` 201, `CreateArea` 201.
- **Create:** `CreateMerchant` 201, and the generated request carried `Idempotency-Key` and `Authorization: Bearer`; no password in the answer. The same key resent → 201 with the same `merchantId`.
- **Reads:** `ListMerchantDirectory` 200 (found, with label); `GetMerchant` 200 (governorate name, `orderCount` 0).
- **Status edits:** `UpdateMerchant` commercial off 200 (`loginActive` still true). The stale `expectedUpdatedAt` → 409 `concurrent_update` / `merchant_changed`. `SetAccountStatus` off and on, 200 each.
- **Pricing:** `SetMerchantCoverage` 200; `SetMerchantPrice` 2500 → 200, orderable; 2250 → 400 `delivery_fee_step`; `GetMerchantPricing` 200.
- **Other reads:** `ListMerchantOrders` 200; `ListPricingCopyHistory` 200.
- **Rename:** `RenameMerchantAccount` 200 (same `userId`).

The missing-key case was not repeatable in Swagger UI (it keeps the last typed key). The integration tests cover the full error matrix.

**Browser results:**
- **Directory:** the Admin signs in, and «التجار» is in the sidebar.
- **Create:** filled the form (governorate, area, map tap and place point, username, password) → banner «تم إنشاء …». No password in local or session storage.
- **Reload:** after a reload, the search finds the row (label, governorate, phone and status from PostgreSQL). The «الطلبات موقوفة» filter hides it.
- **Drawer:** map marker, username, server counters, both switches.
- **Statuses:** commercial off (confirmed) → «الطلبات موقوفة»; login off (confirmed) → «الدخول موقوف», and a sign-in then got 401; both re-enabled.
- **Edit:** the business save and the pickup save each confirmed separately.
- **Before pricing:** the new branch signed in and `orderingAvailable` was false (`no_orderable_destination`).
- **Pricing:** covered one area; 2.250 refused locally; 2.500 saved; the row shows «2.50 د.أ متاحة».
- **Order:** the branch then ordered `SH-10001`, and the Admin orders page showed «SH-10001 بانتظار التوزيع … 2.50 د.أ».
- **Copy:** fill-missing preview «جديد: 1 …», confirmed; the history shows «إكمال الناقص»; coverage unchanged.
- **Separation:** `/admin/orders` showed the real-area notice; at 375 px there was no horizontal overflow; the branch signed in at `/merchant/connect` and opened `/merchant/live`.
- **Storage:** no token or password in storage.
- **Console:** no errors in the final run. One earlier run logged a single bare «Uncaught» with no details, which did not reproduce.

**Not run:**
- Flutter (unchanged).
- Hosted environments.
- A browser `5xx` or Staging gate (covered by unit tests).

## 2026-12-08 — Live Merchant «دعم شهم» without demo contacts (task [`../changes/2026-12-08-live-merchant-support.md`](../changes/2026-12-08-live-merchant-support.md))

**Nothing was committed, pushed or deployed. Web only; no API or database used.**

| Scope | Command / method | Result |
|---|---|---|
| Related suites | From `web_frontend/`: `npx vitest run tests/unit/features/merchant-live.test.tsx tests/unit/features/shells-settings.test.tsx tests/unit/features/review-fixes.test.tsx tests/unit/features/admin-login.test.tsx` | **77 passed**. New tests:<br>- live dialog with a demo contact configured → «قنوات التواصل مع شهم غير متاحة بعد», no link;<br>- demo dialog → the demo contact as a `https://wa.me/…` link |
| Mutation check | Live dialog temporarily back on `SupportContactList` | The live test failed (1), as expected; restored |
| Typecheck | `npx tsc --noEmit` | exit 0 |
| Full tests | `npm test` | **838 passed, 1 failed** (pre-existing `login-dashboard-brand` brand-copy test, unchanged), 5 skipped |

**Not run:** browser check and live API tests (component swap only, no API call).

## 2026-12-07 — Admin login follow-up: restore outcome, demo boundary, cleanup (task [`../changes/2026-12-07-web-admin-login.md`](../changes/2026-12-07-web-admin-login.md))

**Environment:**
- As in the entry below.
- Scratch database `shahm_login_e2e2` (synthetic Admin `e2e_admin`, one synthetic Merchant), API on 5149, Vite on 5199, Chrome 158 headless with a throwaway profile.
- The user's API on 5147 was left running.
- Passwords came from session-scratch files (mode 600) and were deleted afterwards.

**Nothing was committed, pushed or deployed. Web only.**

| Scope | Command / method | Result |
|---|---|---|
| Focused unit | From `web_frontend/`: `npx vitest run tests/unit/features/admin-login.test.tsx tests/unit/infrastructure/data/api/session.test.ts` | **29 + 34 passed** |
| Mutation check | The restore hook temporarily mapped `unavailable` to settled (the old behaviour), then restored | Admin and Merchant outage tests failed (2), as expected |
| Typecheck | `npx tsc --noEmit` | exit 0 |
| Full tests | `npm test` | **836 passed, 1 failed** (pre-existing `login-dashboard-brand` brand-copy test, «شهم درايف» not found; unchanged), 5 skipped |
| Coverage | `npx vitest run --coverage --exclude tests/unit/features/login-dashboard-brand.test.tsx` | 833 passed, 5 skipped; 95.97 / 93.46 / 96.07 / 98.00 (thresholds met) |
| Build | `npm run build` | Succeeded (existing chunk-size warning) |
| Scratch database and API | As below, with database `shahm_login_e2e2` | Migrated to R4; Admin created; `/health/live` 200 |
| Live API | `SHAHM_LIVE_API=http://localhost:5149 SHAHM_LIVE_ADMIN_USER=e2e_admin SHAHM_LIVE_ADMIN_PASSWORD_FILE=<file> SHAHM_LIVE_MERCHANT_PASSWORD_FILE=<file> npx vitest run tests/live` | **5/5 passed** (restore now asserts `{ status: 'restored' }` and `{ status: 'absent' }` against the real server) |
| Browser regression | The first-pass CDP script, run again | All checks passed as before. `clientType`: `admin_web`, `admin_web`, `merchant_web`. No token in storage; only the HttpOnly `__Host-shahm_refresh` cookie; console errors: none |
| Browser outage (phased CDP script) | Signed in at `/login`, then stopped the 5149 API; reloaded `/admin/captain-registrations`; restarted the API; clicked «إعادة المحاولة» | See the phase results below this table |
| Logs | Keyword search and a fixed-string search for each synthetic password in the API logs, the Vite log and the script outputs | 0 secrets (keyword hits only on result labels such as `passwordCleared`) |
| Cleanup | Stopped the API, Vite and Chrome; `DROP DATABASE shahm_login_e2e2 WITH (FORCE)`; deleted the password files, API logs and Chrome profile | Done; 5147 untouched |

**Outage phases:**
- **API down:**
  - «تعذّر التحقق من جلستك لأن خادم شهم لا يستجيب الآن…» was shown.
  - The path stayed `/admin/captain-registrations`, with no sidebar and no table.
  - A retry while still down stayed closed.
- **API back:**
  - The retry opened the registrations page at the same path.
  - `/admin/orders` showed «هذه الصفحة غير موجودة في لوحة الإدارة الحية», with no demo content.
- **After logout:**
  - The real «نسيت كلمة المرور؟» dialog read only «لإعادة تعيين كلمة المرور، يُرجى التواصل مع إدارة شهم.».
  - With a demo Admin session, `/demo/admin` and `/demo/admin/captains` had no links into `/admin`.
  - That demo session opening `/admin` went to `/login`.

**Not run:**
- Backend and Flutter suites (unchanged).
- A `5xx`, `429` or team-gate answer in the browser (covered by session unit tests; the browser used a stopped API).
- Hosted environments (out of scope).

## 2026-12-07 — Main web login on the SHAHM API (task [`../changes/2026-12-07-web-admin-login.md`](../changes/2026-12-07-web-admin-login.md))

**Environment:**
- As on 2026-12-06: macOS, Node 24.14, .NET SDK 10.0.403, PostGIS container on `127.0.0.1:55433`, Chrome 158 headless.
- The user's API on port 5147 was left running; this run used 5149.
- Synthetic passwords were read from session-scratch files (mode 600), never echoed or logged, and deleted afterwards.

**Nothing was committed, pushed or deployed. Web only.**

| Scope | Command / method | Result |
|---|---|---|
| Baseline | Before this task: from `web_frontend/`, `npm test` | 796 passed, 1 failed (`login-dashboard-brand`), 5 skipped |
| New unit tests | From `web_frontend/`: `npx vitest run tests/unit/features/admin-login.test.tsx` | **20 passed** |
| Changed suites | `npx vitest run tests/unit/features/captain-registrations.test.tsx tests/unit/features/shells-settings.test.tsx tests/unit/features/review-fixes.test.tsx tests/unit/infrastructure/adapters.test.ts` | All passed |
| Typecheck | `npx tsc --noEmit` | exit 0 |
| Full tests | `npm test` | **816 passed, 1 failed** (the same brand test, which cannot find «شهم درايف»), 5 skipped (opt-in live files) |
| Coverage | `npx vitest run --coverage --exclude tests/unit/features/login-dashboard-brand.test.tsx` | 813 passed, 5 skipped; 95.96 / 93.5 / 96.06 / 97.99 (thresholds met) |
| Build | `npm run build` | Succeeded (existing chunk-size warning) |
| Scratch database | `docker exec shahm-pg-postgis-test psql -U shahm_test -d postgres -c 'CREATE DATABASE shahm_login_e2e;'`; then from `backend/`: `dotnet ef database update --project shahm/shahm.csproj --connection "Host=127.0.0.1;Port=55433;Username=shahm_test;Database=shahm_login_e2e"`; then `bootstrap-admin --username e2e_admin --database shahm_login_e2e --password-stdin < <file>` | Migrated to R4; Admin created |
| Local API | From `backend/`: `ConnectionStrings__Shahm="Host=127.0.0.1;Port=55433;Username=shahm_test;Database=shahm_login_e2e" ASPNETCORE_ENVIRONMENT=Development dotnet run --project shahm/shahm.csproj --no-launch-profile --urls http://localhost:5149` | `/health/live` 200 |
| Browser | `VITE_SHAHM_API_BASE_URL=http://localhost:5149 npx vite --port 5199 --strictPort`. Headless Chrome (`--remote-debugging-port=9333`, throwaway profile, cookies cleared). Session-scratch CDP script; one synthetic Merchant provisioned through the Admin API | See the results below this table |
| API log | `grep -ciE "password\|refreshToken\|accessToken"`, and a fixed-string search for each synthetic password in the API log, the Vite log and the script output | 0 matches |
| Cleanup | Stopped the 5149 API, Vite and Chrome; `DROP DATABASE shahm_login_e2e WITH (FORCE)`; deleted the password files, the API log and the Chrome profile | Done; 5147 untouched |

**Browser results:**

*Sign-in*
- `/admin/captain-registrations` without a session → `/login`.
- The login page links to `/merchant/connect` and `/demo/login`, with no demo panel.
- Wrong password: the generic message, the password cleared, and the user stays on `/login`.
- The valid Admin returned to `/admin/captain-registrations`, with no password field and no server session bar.
- No demo session key was written.

*Admin area*
- Dashboard: «… بانتظار المراجعة: 0» (real, empty database) and the not-connected notice. No «مؤشرات التشغيل», «حسابات المنصة» or broadcast switch.
- Navigation: لوحة التحكم / طلبات تسجيل الكباتن / الإعدادات, and the sidebar opens registrations.
- A reload of `/admin` restored the session.
- Storage: no token in local or session storage. The only cookie is `__Host-shahm_refresh` (HttpOnly, SameSite=Strict).
- At 375 px there is no horizontal overflow.

*Sign-out and other sessions*
- Logout asked for confirmation, then went to `/login` showing «تم تسجيل خروجك.». A later visit to `/admin` went to `/login`.
- Merchant sign-in at `/merchant/connect` → `/merchant/live`. That session opening `/admin` → `/login`, with the Merchant notice.
- `/demo/login` shows the demo panel. Demo Admin → `/demo/admin` with demo KPIs, and that session opening `/admin` → `/login`.

*Requests and console*
- `POST /api/v1/auth/login` carried `clientType` `admin_web`, `admin_web` and `merchant_web`.
- Console errors: none.

The first browser run found that the logout notice appeared only after an unneeded cookie refresh. The login page now skips the restore when the guard reports that the session just ended. A unit assertion was added and the run was repeated green.

**Not run:**
- Backend and Flutter suites (unchanged).
- A Captain registration in the browser (count 0; unit tests cover the count and the cap).
- Hosted environments (out of scope).

## 2026-12-07 — Merchant order retry fix (task [`../changes/2026-12-07-merchant-order-retry-fix.md`](../changes/2026-12-07-merchant-order-retry-fix.md))

**Environment:** as on 2026-12-06 (macOS, Node 24.14, .NET SDK 10.0.403, PostGIS container on `127.0.0.1:55433`). The user's API on port 5147 was left running; this run used 5149. Synthetic passwords were generated into session-scratch files (mode 600), never echoed, and deleted afterwards.

**Nothing was committed, pushed or deployed. Web only.**

| Scope | Command / method | Result |
|---|---|---|
| Baseline | Slice B record: `npm test` | 794 passed, 1 failed (`login-dashboard-brand`), 4 skipped |
| Focused | From `web_frontend/`: `npx vitest run tests/unit/features/merchant-live.test.tsx` | **24 passed** (2 new: close/reopen replay; replay after quote expiry then definitive refusal) |
| Typecheck | `npx tsc --noEmit` | exit 0 |
| Full tests | `npm test` | **796 passed, 1 failed** (the same brand test), 5 skipped (opt-in live files) |
| Coverage | `npx vitest run --coverage --exclude tests/unit/features/login-dashboard-brand.test.tsx` | 793 passed, 5 skipped; 95.96 / 93.5 / 96.06 / 97.99 (thresholds met) |
| Build | `npm run build` | Succeeded (existing chunk-size warning) |
| Scratch database | `docker exec shahm-pg-postgis-test psql -U shahm_test -d postgres -c 'CREATE DATABASE shahm_retry_fix;'`; from `backend/`: `dotnet ef database update --project shahm/shahm.csproj --connection "Host=127.0.0.1;Port=55433;Username=shahm_test;Database=shahm_retry_fix"`; `bootstrap-admin --username e2e_admin --database shahm_retry_fix --password-stdin < <file>` | Migrated to R4; Admin created |
| Local API | From `backend/`: `ConnectionStrings__Shahm="Host=127.0.0.1;Port=55433;Username=shahm_test;Database=shahm_retry_fix" ASPNETCORE_ENVIRONMENT=Development dotnet run --project shahm/shahm.csproj --no-launch-profile --urls http://localhost:5149` | `/health/live` 200 |
| Live API | From `web_frontend/`: `SHAHM_LIVE_API=http://localhost:5149 SHAHM_LIVE_ADMIN_USER=e2e_admin SHAHM_LIVE_ADMIN_PASSWORD_FILE=<file> SHAHM_LIVE_MERCHANT_PASSWORD_FILE=<file> npx vitest run tests/live` | **5/5 passed** (3 files; new `merchant-retry-live`: first answer dropped after the server answered, close/reopen, retry with the same key and byte-identical body) |
| Persisted rows | `psql … -d shahm_retry_fix -c "select u.username, count(o.id), string_agg(o.order_number::text, ','), max(o.goods_amount_fils), max(o.delivery_fee_fils) from auth.users u join accounts.merchants m on m.user_id=u.id left join orders.orders o on o.merchant_id=m.id where u.username like 'live_retry_%' group by 1"` | `live_retry_…|1|10001|12350|2500` — **one order** |
| API log | `grep -ciE "password\|refreshToken\|accessToken\|<test customer name>"` | 0 matches |
| Cleanup | Stopped the 5149 API; `DROP DATABASE shahm_retry_fix WITH (FORCE)`; deleted password files and log | Done; 5147 untouched |

**Not run:** browser walk-through of the new dialog state; backend and Flutter suites (unchanged).

## 2026-12-06 — Merchant Slice B: honored quote, orders, goods amount, display numbers (task [`../changes/2026-12-06-merchant-slice-b.md`](../changes/2026-12-06-merchant-slice-b.md))

**Environment:** macOS (Darwin 25.6), .NET SDK 10.0.403, Node 24.14, PostGIS test container `shahm-pg-postgis-test` on `127.0.0.1:55433`. The user's own API on port 5147 was left running and untouched; this run used port 5149. Passwords were read from session-scratch files, never echoed or logged, and deleted afterwards.

**Nothing was committed, pushed or deployed. Backend, migration `OrdersR4` and web changed; local databases only.**

| Scope | Command / method | Result |
|---|---|---|
| Baseline | Before the change: backend suite; from `web_frontend/`: `npm test` | Backend 117 passed; web 784 passed, 1 failed (`login-dashboard-brand`), 3 skipped |
| Backend build | From `backend/`: `dotnet build` | 0 warnings, 0 errors |
| Backend suite | From `backend/`: `SHAHM_TEST_POSTGRES="Host=127.0.0.1;Port=55433;Username=shahm_test;Database=postgres" dotnet test --project tests/Integration/Shahm.IntegrationTests.csproj` | **127 passed, 0 failed, 0 skipped**. New: `OrderTests` (10: quote honored after a price change, binding to branch/destination/single order + replay, expiry + eligibility at submission, goods 12.350/0/omitted + field validation, Captain read only while assigned + suspension guard, Merchant reads by UUID and number limited to the own branch, concurrent creations + race on one quote, user numbers, reference parsing); `MigrationTests` R4 (applied list, reviewed SQL equal to `dotnet ef migrations script 20261206092118_CaptainRegistrationR3 20261206170449_OrdersR4 --idempotent`, R3 → R4 user backfill); OpenAPI list with the 4 new paths and 3 new codes |
| Scratch database | `docker exec shahm-pg-postgis-test psql -U shahm_test -d postgres -c 'CREATE DATABASE shahm_slice_b;'`, then from `backend/`: `dotnet ef database update --project shahm/shahm.csproj --connection "Host=127.0.0.1;Port=55433;Username=shahm_test;Database=shahm_slice_b"` | Migrated to R4 |
| Synthetic Admin | From `backend/`: `ConnectionStrings__Shahm=… ASPNETCORE_ENVIRONMENT=Development dotnet run --project shahm/shahm.csproj --no-launch-profile -- bootstrap-admin --username e2e_admin --database shahm_slice_b --password-stdin < <file>` | Created |
| Local API | From `backend/`: `ConnectionStrings__Shahm="Host=127.0.0.1;Port=55433;Username=shahm_test;Database=shahm_slice_b" ASPNETCORE_ENVIRONMENT=Development dotnet run --project shahm/shahm.csproj --no-launch-profile --urls http://localhost:5149` | Started |
| Web unit (changed files) | From `web_frontend/`: `npx vitest run tests/unit/features/merchant-live.test.tsx tests/unit/infrastructure/data/api/merchant-api.test.ts` | 22 + 19 passed |
| Typecheck | From `web_frontend/`: `npx tsc --noEmit` | exit 0 |
| Full web tests | From `web_frontend/`: `npm test` | **794 passed, 1 failed** (the same pre-existing brand test), 4 skipped (opt-in live files) |
| Live API | From `web_frontend/`: `SHAHM_LIVE_API=http://localhost:5149 SHAHM_LIVE_ADMIN_USER=e2e_admin SHAHM_LIVE_ADMIN_PASSWORD_FILE=<file> SHAHM_LIVE_MERCHANT_PASSWORD_FILE=<file> npx vitest run tests/live` | **4/4 passed** (adds the Slice B block: quote, Admin price change, order keeps the quoted fee, replay with the same key, new quote at the new price, order list and lookup by number, other branch refused) |
| Browser | `VITE_SHAHM_API_BASE_URL=http://localhost:5149 npx vite --port 5199 --strictPort`; headless Chrome 158 (`--remote-debugging-port=9333`, throwaway profile, cookies cleared); session-scratch CDP script provisioning through the Admin API | Area options show no fee; quote 2.50; Admin raised the price to 3.50 with the form open; the review still showed 2.50 and the order (`SH-10004`) was stored at 2.50; the next quote showed 3.50; toast «تم إنشاء الطلب SH-10005» with «لم يُسند إلى كابتن بعد»; Orders page lists the order; Settings shows `U-…`; 375 px: no horizontal overflow; no token in local or session storage; console errors: none |
| Coverage | From `web_frontend/`: `npx vitest run --coverage --exclude tests/unit/features/login-dashboard-brand.test.tsx` | 95.96 % statements, 93.5 % branches, 96.06 % functions, 97.99 % lines (thresholds met) |
| Build | From `web_frontend/`: `npm run build` | Succeeded (existing chunk-size warning) |
| ERD | Throwaway database `shahm_erd_r4` migrated from empty; `PGHOST=127.0.0.1 PGPORT=55433 PGUSER=shahm_test PGDATABASE=shahm_erd_r4 python3 -I docs/database/erd/tools/generate_implemented_erd.py docs/database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R4-orders.drawio "Implemented R1–R4 (orders)" implemented-r4` | 27 tables, 185 columns, 47 FKs; 0 non-RESTRICT FKs; well-formed XML; database dropped |
| API log | `grep -ciE "password\|refreshToken\|accessToken\|<test customer phone>"` on the 5149 API log | 0 matches |
| Cleanup | Stopped the 5149 API, Vite and headless Chrome; dropped `shahm_slice_b`; deleted the password files and the browser profile | Done; the user's API on 5147 untouched |

**Not run:** no hosted run; Flutter unchanged (it does not call the new Captain route yet) and was not rerun; no interactive browser session.

## 2026-12-06 — Merchant portal on the real API, Slice A (task [`../changes/2026-12-06-merchant-portal-slice-a.md`](../changes/2026-12-06-merchant-portal-slice-a.md))

**Environment:** macOS (Darwin 25.6), .NET SDK 10.0.403, Node 24.14, PostGIS test container `shahm-pg-postgis-test` on `127.0.0.1:55433`. The user's own API on port 5147 was left running and untouched, so this run used port 5149. Passwords were read from session-scratch files, never echoed or logged, and deleted afterwards.

**Nothing was committed, pushed or deployed. No backend or database change.**

| Scope | Command / method | Result |
|---|---|---|
| Baseline | From `web_frontend/` before the change: `npm test` | 750 passed, 1 failed (`login-dashboard-brand`), 2 skipped |
| Scratch database | `docker exec shahm-pg-postgis-test psql -U shahm_test -d postgres -c 'CREATE DATABASE shahm_merchant_slice;'`, then from `backend/`: `dotnet ef database update --project shahm/shahm.csproj --connection "Host=127.0.0.1;Port=55433;Username=shahm_test;Database=shahm_merchant_slice"` | Migrated |
| Synthetic Admin | From `backend/`: `ConnectionStrings__Shahm=… ASPNETCORE_ENVIRONMENT=Development dotnet run --project shahm/shahm.csproj --no-launch-profile -- bootstrap-admin --username e2e_admin --database shahm_merchant_slice --password-stdin < <file>` | Created |
| Local API | From `backend/`: `ConnectionStrings__Shahm="Host=127.0.0.1;Port=55433;Username=shahm_test;Database=shahm_merchant_slice" ASPNETCORE_ENVIRONMENT=Development dotnet run --project shahm/shahm.csproj --no-launch-profile --urls http://localhost:5149` | Started; `/health/live` 200 |
| New unit tests | From `web_frontend/`: `npx vitest run tests/unit/infrastructure/data/api/session.test.ts tests/unit/infrastructure/data/api/merchant-api.test.ts tests/unit/features/merchant-live.test.tsx` | 23 + 15 + 16 passed |
| Typecheck | From `web_frontend/`: `npx tsc --noEmit` | exit 0 |
| Full tests | From `web_frontend/`: `npm test` | **784 passed, 1 failed** (the same brand test), 3 skipped (the opt-in live files) |
| Live API | From `web_frontend/`: `SHAHM_LIVE_API=http://localhost:5149 SHAHM_LIVE_ADMIN_USER=e2e_admin SHAHM_LIVE_ADMIN_PASSWORD_FILE=<file> SHAHM_LIVE_MERCHANT_PASSWORD_FILE=<file> npx vitest run tests/live` | **3/3 passed** (`backend-live` 2, `merchant-live` 1). Merchant: wrong password refused; sign-in sets the refresh cookie; own account; no destinations at first (`no_orderable_destination`); coverage alone not orderable; coverage + 2,500 fils orderable with that fee; branch 2 isolated; `admin_web` sign-in with Merchant credentials refused; Merchant token → `forbidden` on the Admin queue; Admin deactivation → `merchant_inactive`, no destinations, account still readable; reload restores the Merchant; sign-out, after which restore is refused. The first run failed on an assumption in the test: stopping the pickup **area** left `orderingAvailable: true`, because `pickup_inactive` reads the pickup row's own flag (open item 1 in the task record). The test now asserts the contract-backed deactivation instead |
| Browser | `VITE_SHAHM_API_BASE_URL=http://localhost:5149 npx vite --port 5199 --strictPort`; headless Chrome 158 (`--remote-debugging-port=9333`, throwaway profile); a session-scratch CDP script provisioned two fresh branches through the Admin API (one covered and priced at 3,000 fils, one with nothing) | `/merchant/live` without a session → `/merchant/connect`; wrong password → stays, password cleared; sign-in → `/merchant/live`; area select «اختر منطقة التوصيل», «توصيل … — 3.00 د.أ»; «تأكيد طلب كابتن» disabled with `aria-describedby`; not-connected notices shown; no demo tools; no token in local or session storage (only the existing `shahm-demo-tick-leader` key); Areas lists the row; reload keeps the session; Settings shows the pickup text, the map and «مفعّل»; 375 px: no horizontal overflow; «تأكيد تسجيل الخروج» → `/merchant/connect`, and a reload stays there; the second branch shows the zero-destinations notice with the fieldset and button disabled; `/login` unchanged; console errors: none |
| Coverage | From `web_frontend/`: `npx vitest run --coverage --exclude tests/unit/features/login-dashboard-brand.test.tsx` | 781 passed, 3 skipped; 96.1 % statements, 93.73 % branches, 95.94 % functions, 97.93 % lines (thresholds met). `npm run coverage` itself stops on the pre-existing brand failure |
| Build | From `web_frontend/`: `npm run build` | Succeeded (existing chunk-size warning) |
| Lint | `npm run lint` | Not available: no `lint` script |
| Whitespace | `git diff --check`; trailing-whitespace grep over the new untracked files | Clean |
| API log | `grep -ciE "password\|refreshToken\|accessToken"` on the 5149 API log | 0 matches |
| Cleanup | Stopped the 5149 API, Vite and headless Chrome; `DROP DATABASE shahm_merchant_slice WITH (FORCE)`; deleted the password files and the browser profile | Done; the user's API on 5147 untouched |

**Not run:** no interactive browser session; no hosted run; Flutter is unaffected and was not rerun.

## 2026-12-06 — selective web integration from `origin/Omar-Shaheem` (task [`../changes/2026-12-06-selective-web-integration-omar.md`](../changes/2026-12-06-selective-web-integration-omar.md))

**Nothing was committed, pushed or deployed.**

| Scope | Command / method | Result |
|---|---|---|
| Source | `git fetch origin Omar-Shaheem`; `git rev-parse HEAD FETCH_HEAD`; `git merge-base HEAD FETCH_HEAD` | HEAD `7b78b18d`, source `e687016f`, merge base = HEAD |
| Incoming review | `git log --left-right --cherry-pick --no-merges --oneline HEAD...FETCH_HEAD`; `git diff --find-renames HEAD...FETCH_HEAD -- web_frontend/` | 13 commits; 22 web files reviewed per feature |
| Baseline | From `web_frontend/`: `npm run typecheck`; `npm test`; `npm run build` | Clean; **745 passed, 1 failed** (`login-dashboard-brand`, «شهم درايف» vs `LOGIN_TITLE` «Shaheem Delivery»), 2 skipped; build passes |
| Port | `git show FETCH_HEAD:web_frontend/src/application/merchantPricingFilters.ts` and `…/MerchantPricingPage.tsx` into the target; filter tests split out of the two incoming test files | — |
| New tests | From `web_frontend/`: `npx vitest run tests/unit/application/merchant-pricing-filters.test.ts tests/unit/features/merchant-pricing-filters.test.tsx` | 5 passed |
| Typecheck | From `web_frontend/`: `npx tsc --noEmit` | exit 0 |
| Full tests | From `web_frontend/`: `npm test` | **750 passed, 1 failed** (the same brand test), 2 skipped |
| Build | From `web_frontend/`: `npm run build` | Succeeded (existing chunk-size warning) |
| Browser | `npx vite --port 5188`; headless Chrome 158 (`--remote-debugging-port`, throwaway profile); session-scratch CDP script: demo Admin session → `/admin/pricing` | Filter group rendered; من 5 / إلى 1 → «الحد الأدنى يجب أن يكون أقل من أو يساوي الحد الأعلى.», both inputs `aria-invalid="true"`, `aria-describedby="pricing-range-msg"`; `1.5` → «أدخل عدداً صحيحاً (0 أو أكثر)»; `٢` accepted; «مسح الفلاتر» → bounds empty, search kept, button disabled; 375 px: no horizontal overflow, `dir="rtl"`; console errors: none. No Merchants in the live demo, so row matching was not exercised in the browser |
| Lint | `npm run lint` | Not available: no `lint` script |
| Whitespace | `git diff --check`; `git diff --cached --check` | Clean |

## 2026-12-06 — frontend API integration and Swagger UI (task [`../changes/2026-12-06-frontend-api-integration-and-swagger.md`](../changes/2026-12-06-frontend-api-integration-and-swagger.md))

**Environment:** macOS (Darwin 25.6), .NET SDK 10.0.403, PostGIS test container `shahm-pg-postgis-test` on `127.0.0.1:55433`. The local API ran in Development on `http://localhost:5147` against the scratch database `shahm_api_slice` (migrated with `dotnet ef database update --connection "Host=127.0.0.1;Port=55433;Username=shahm_test;Database=shahm_api_slice"`), with a synthetic Admin bootstrapped through `--password-stdin`. Passwords were read from files and never echoed or logged.

**Nothing was committed, pushed or deployed. No Render service exists; no hosted check was possible.**

| Scope | Command / method | Result |
|---|---|---|
| Backend suite | From `backend/`: `SHAHM_TEST_POSTGRES="Host=127.0.0.1;Port=55433;Username=shahm_test;Database=postgres" dotnet test --project tests/Integration/Shahm.IntegrationTests.csproj` | **117 passed, 0 failed, 0 skipped**; build with 0 warnings. New: the OpenAPI security and headers test, the local Swagger UI test, and the Staging `/swagger` gate |
| Local API | From `backend/`: `ConnectionStrings__Shahm=… ASPNETCORE_ENVIRONMENT=Development dotnet run --project shahm/shahm.csproj --no-launch-profile --urls http://localhost:5147` | Started; used for every live row below |
| OpenAPI comparison | `curl http://localhost:5147/openapi/v1.json`, compared by script with the document saved before the change | 40 operations before and after, identical set; all have operation ids and tags; `bearer` scheme; 36 secured, 4 anonymous; headers `Idempotency-Key` ×19, `X-Shahm-Registration-Proof` ×2, `X-Shahm-Csrf` ×2; `X-Shahm-Team-Access` absent |
| Swagger UI by HTTP | `curl` on `/swagger`, `/swagger/index.html` and `/swagger/index.js` | 301 → 200, 200; the config points at `/openapi/v1.json` with `persistAuthorization: false` |
| Swagger UI rendered | Google Chrome headless (throwaway profile): `--headless=new --virtual-time-budget=8000 --dump-dom http://localhost:5147/swagger/index.html` | 40 operation blocks, 10 tags, Authorize button, operation ids shown (`Login`, `Refresh`, `Logout`, `GetMe`, …), no "Failed to load API definition" |
| Anonymous route | `POST /api/v1/auth/login` with a wrong password, `Origin: http://localhost:5147`, `admin_web` | `401`, `application/problem+json`, `code: invalid_credentials`, with `traceId` |
| Authorized route | Login as the synthetic Admin (`admin_web`), then `GET /api/v1/auth/me` with the bearer token | `200`, role `Admin`, `clientType: admin_web` |
| Documented errors | `GET /api/v1/auth/me` without a token; `POST …/captain-registration-requests/{id}/approve` without `Idempotency-Key` | `401`; `400 invalid_idempotency_key` |
| API log | `grep -ciE "password\|refreshToken\|accessToken\|proof"` on the API log after all live runs | 0 matches |
| Flutter analyze / format | From `mobile_frontend/`: `flutter analyze`; `dart format --output=none --set-exit-if-changed lib test` | No issues found; 257 files, 0 changed |
| Flutter tests | From `mobile_frontend/`: `flutter test` | **1,141 passed**, 2 skipped (the opt-in live file), 0 failed |
| Flutter live | From `mobile_frontend/`: `SHAHM_LIVE_API=http://localhost:5147 SHAHM_LIVE_ADMIN_USER=<admin> SHAHM_LIVE_ADMIN_PASSWORD_FILE=<file> flutter test test/live/api_live_test.dart` | **2/2 passed** (run twice). Approve flow: register, validation and duplicate refused, pending applicant cannot sign in, approve and replay (`Idempotent-Replayed`), status approved, Captain sign-in, restore from secure storage, `me`, rating "not rated", logout, old refresh token refused. Reject flow: reject, a second decision → 409, no sign-in, wrong proof → 401 |
| Web typecheck | From `web_frontend/`: `npm run typecheck` | Clean |
| Web tests | From `web_frontend/`: `npm test` | **745 passed, 1 failed, 2 skipped.** The failure is the pre-existing `login-dashboard-brand` «شهم درايف» test (unchanged; fails at HEAD). The skipped tests are the opt-in live file |
| Web live | From `web_frontend/`: `SHAHM_LIVE_API=http://localhost:5147 SHAHM_LIVE_ADMIN_USER=<admin> SHAHM_LIVE_ADMIN_PASSWORD_FILE=<file> npx vitest run tests/live` | **2/2 passed.** Invalid credentials; sign-in sets the HttpOnly refresh cookie; reload restores from the cookie; the queue lists new requests; approve, then the same key replays; reject; a second decision → `already_decided` [rejected]; sign-out, after which restore is refused; a forged refresh cookie gives no session |
| Web coverage | From `web_frontend/`: `npx vitest run --coverage --exclude tests/unit/features/login-dashboard-brand.test.tsx` | 95.95 % statements, 93.5 % branches, 95.9 % functions, 97.9 % lines (thresholds met) |
| Web build | From `web_frontend/`: `npm run build` | Succeeded (existing chunk-size warning); the bundle contains no team header |
| Web lint | `npm run lint` | Not available: no `lint` script |

**Not run:** no simulator or device run; no interactive browser session (the Chrome extension was not connected; headless Chrome was used for the Swagger render); no hosted run.

Afterwards the local API was stopped, the scratch database `shahm_api_slice` was dropped, and the scratch password files were deleted.

## 2026-12-06 — authentication feature organization (task [`../changes/2026-12-06-auth-feature-organization.md`](../changes/2026-12-06-auth-feature-organization.md))

No code behaviour changed. Only documentation was edited in this task; the Dart moves are the owner's.

| Scope | Command / method | Result |
|---|---|---|
| Move completeness | `git show HEAD:<old path> \| diff - <new path>` for the 15 deleted files | Each file has a destination; only `package:` import lines differ |
| Stale paths | `grep -rnE "screens/(registration_screen\|registration_status_screen\|authentication/(view\|cubit\|widget))/" lib test integration_test` | No matches |
| Import resolution | Script resolving every `import`/`export`/`part` under `lib/`, `test/` and `integration_test/` | 1,678 directives, 0 broken |
| Analyzer | From `mobile_frontend/`: `flutter analyze` | No issues found |
| Targeted tests | From `mobile_frontend/`: `flutter test test/login_screen_test.dart test/login_cubit_test.dart test/registration_flow_test.dart test/registration_cubits_test.dart test/route_guard_test.dart test/startup_flow_test.dart` | 147 passed |
| Full tests | From `mobile_frontend/`: `flutter test` | **1,102 passed**, 0 failed |
| Format | From `mobile_frontend/`: `dart format --output=none --set-exit-if-changed` on `lib/view/screens/authentication`, `go_router.dart` and the 13 modified tests | 29 files, 0 changed |
| Web typecheck | From `web_frontend/`: `npm run typecheck` | Clean |
| Web targeted tests | From `web_frontend/`: `npx vitest run` on the captain-registrations feature, application and adapter tests, `shells-settings`, `login-dashboard-brand` and `owner-ui-2026-11-25` | 72 passed, 1 failed (the pre-existing «شهم درايف» brand-copy test) |
| Web full tests | From `web_frontend/`: `npm test` | 712 passed, 1 failed (the same test; same as the D-A103 baseline and `HEAD`) |
| Web build | From `web_frontend/`: `npm run build` | Succeeded (existing chunk-size warning) |
| Web lint | `npm run lint` | Not available: no `lint` script in `package.json` |
| Whitespace | `git diff --check` | Clean |

Not run: no simulator, device or browser run. The routes and screens did not change.

## 2026-12-06 — Captain self-registration and Admin review, D-A103 (task [`../changes/2026-12-06-captain-registration-review.md`](../changes/2026-12-06-captain-registration-review.md))

**Environment:** macOS (Darwin 25.6, Apple Silicon) and .NET SDK 10.0.403. The PostGIS test target is the same container as R2: `shahm-pg-postgis-test` on `127.0.0.1:55433`, PostgreSQL 18.6, PostGIS 3.6.4. Docker Desktop was started for this task.

**Nothing was committed, pushed or deployed; no hosted database was touched.**

| Scope | Command / method | Result |
|---|---|---|
| Backend suite | From `backend/`: `SHAHM_TEST_POSTGRES="Host=127.0.0.1;Port=55433;Username=shahm_test;Database=postgres" dotnet test --project tests/Integration/Shahm.IntegrationTests.csproj` | **total 115, failed 0, succeeded 115, skipped 0** (12.5 s), after the last code change. New: `CaptainRegistrationTests`, plus migration, gate and Staging cases |
| Clean migrate | From `backend/`: `dotnet tool restore && dotnet ef database update` on an empty scratch database | All three migrations recorded, through `20261206092118_CaptainRegistrationR3` |
| ERD | `docs/database/erd/tools/generate_implemented_erd.py` against the R3 database | 24 tables, 153 columns, 37 FKs, all `RESTRICT`; XML well-formed. Not opened in draw.io |
| Class diagram | XML parse of `SHAHM_BACKEND_CLASS_DIAGRAM_2026-12-05_R4_1_AUTH_R1.drawio` | Well-formed; 127 pages, new p127 "R3 · Captain registration" |
| Live acceptance | Local API (`local-test`, `http://localhost:5147`) on scratch database `shahm_e2e_d103` with a bootstrapped Admin; `python3 -I e2e_d103.py` (session scratch script, not in the repo) | **23/23 passed.** Covered: submit, replay, `idempotency_conflict` with another proof, status with the proof, wrong proof → 401, pending applicant sign-in → 401, `username_unavailable`, queue without session → 401, Admin sign-in with the HttpOnly refresh cookie, queue order and fields, approve, approve replay (`Idempotent-Replayed: true`), competing same decision → `changed:false`, reject after approve → 409 `registration_already_decided` [approved], reject of a second request, queue empty, status approved/rejected, approved Captain sign-in → 200 Captain, rejected applicant sign-in → 401, CORS preflight allows `Authorization` and `Idempotency-Key` with credentials. Scratch database dropped afterwards |
| Flutter analyze | From `mobile_frontend/`: `flutter analyze` | No issues found |
| Flutter tests | From `mobile_frontend/`: `flutter test` | **1102 passed**, 0 failed |
| Web tests | From `web_frontend/`: `npm test` | **712 passed, 1 failed.** The failure is `tests/unit/features/login-dashboard-brand.test.tsx` («شهم درايف» brand copy); it fails identically at HEAD (checked in a temporary worktree). It is pre-existing and was not changed here |
| Web coverage | From `web_frontend/`: `npx vitest run --coverage --exclude <that brand test>` | Statements 95.93 %, branches 93.39 %, functions 95.73 %, lines 97.8 % |
| Web build | From `web_frontend/`: `npm run build` | Succeeded |
| Whitespace | `git diff --check` (repository) | Clean |

**Not run:**
- No iOS or Android simulator or device run. The fallback was widget tests through `MainApp` and the real router (`test/registration_flow_test.dart`, including 320 px at text scale 2), plus the scripted HTTP acceptance above.
- No browser run of the web screen against the live API. It is covered by component tests with a fake port and by adapter tests with a fake `fetch`.

## 2026-12-05 — hosted Neon migration verification

The live `shahm_staging` SQL query confirmed both migration IDs, PostGIS 3.6.4 and 23 application tables. Render runtime checks are pending. [Task record](../changes/2026-12-05-hosted-staging-progress.md).

## 2026-12-05 — backend R2: Catalogue, Merchants, pricing, Captain administration (task [`../changes/2026-12-05-backend-implementation-r2.md`](../changes/2026-12-05-backend-implementation-r2.md))

Environment:
- macOS (Darwin 25.6, Apple Silicon), .NET SDK 10.0.403, EF Core 10.0.15, Npgsql 10.0.4 (+ NetTopologySuite plugin 10.0.4).
- **PostGIS test target** (owner-approved): image `postgis/postgis:18-3.6`, digest `sha256:4a43e3c3e5d55b9208240fc71db543b79c638766280c625a425bd0a2390989c4`, platform `linux/amd64` (emulated), container `shahm-pg-postgis-test` on `127.0.0.1:55433`, PostgreSQL 18.6, PostGIS 3.6.4.
- The instance on port 5432 and the owner's cluster on `127.0.0.1:55432` were **not touched**.

**Nothing was committed, pushed or deployed; no hosted database was touched.**

| Scope | Command / method | Result |
|---|---|---|
| Baseline | Full suite on the PostGIS target before any change | **78 passed**, 0 failed, 0 skipped |
| Build | `dotnet build` (Web + tests) | Succeeded |
| Integration suite | `SHAHM_TEST_POSTGRES="Host=127.0.0.1;Port=55433;Username=shahm_test;Database=postgres" dotnet test --project tests/Integration/Shahm.IntegrationTests.csproj` | **total 102, failed 0, succeeded 102, skipped 0** (11 s), after the last code change. New: `CatalogueTests` 6, `MerchantTests` 5, `PricingTests` 5, `CaptainAdminTests` 4, `MigrationTests` 3, `StagingProvisioningScopeTests` 1 |
| Clean migrate | `dotnet ef database update` on an empty database | Both migrations recorded; `postgis` extension present |
| Upgrade R1 → R2 | `MigrationTests` (EF) and the reviewed SQL with `psql -v ON_ERROR_STOP=1` on an R1 database with fixture rows, applied twice | Fixture rows kept (rating 4.25, 1 reservation); 10 categories; second run a no-op |
| Downgrade | `MigrationTests`: R2 → R1 → R2 | R2 objects (tables, both functions) removed; R1 rows kept; up again succeeds |
| SQL parity | `pg_dump --schema-only` of the SQL-upgraded vs the EF-migrated database; `MigrationTests` compares the reviewed files with `IMigrator.GenerateScript` | Identical except whitespace inside the two function bodies and pg_dump's random `\restrict` tokens; both reviewed files match the migrator (R1 file differs only by one pre-existing trailing newline) |
| Model drift | `dotnet ef migrations has-pending-model-changes` | No changes |
| Catalog checks | `psql` over `pg_constraint`/`pg_indexes` | 35 FKs, all `RESTRICT`, 0 `CASCADE`; named constraints as listed in [`../database/RELATIONSHIPS_AND_CONSTRAINTS.md`](../database/RELATIONSHIPS_AND_CONSTRAINTS.md#implemented-r2-cataloguemerchantspricingr2) |
| Normalization | `reference.normalize_area_name` on the R4.1 examples | Matches (`ام اذينه`, `amman`, `ος`, `i̇stanbul`) |
| Runtime grants | `runtime-grants.sql` with a scratch runtime role; R2 writes in a rolled-back transaction | Writes allowed; `DELETE` on `reference.areas` and `INSERT` into `reference.merchant_categories` denied |
| Local API + OpenAPI | `dotnet run` (Development, scratch database in the container, `127.0.0.1:5299`); `GET /openapi/v1.json`; unauthenticated calls | 27 API paths, `area_name_conflict` and `preview_outdated` in the catalog; R2 routes → `401 authentication_required`. Authenticated flows are covered by the integration suite on the real host |
| ERD | `generate_implemented_erd.py` against R1-only and R1 + R2 databases | R1 diagram: one-cell diff (`numeric(3,2)`); R2 diagram: 23 tables, 142 columns, 35 FKs; XML well-formed. Not opened in draw.io |
| Whitespace and links | `git diff --check`; trailing-whitespace grep on untracked files; relative-link and anchor script over the edited markdown | Clean; 0 broken links |
| Cleanup | — | Scratch databases and role dropped; only `postgres` remains in the container. The container itself is kept for review (remove with `docker rm -f shahm-pg-postgis-test`) |

Not testable yet (no orders, dispatch, wallet or tracking code): first-winner acceptance, arrival/cancel races, simultaneous recharges, completion retries, revoked or late location access.

## 2026-12-05 — backend documentation alignment (task [`../changes/2026-12-05-backend-docs-alignment.md`](../changes/2026-12-05-backend-docs-alignment.md))

**Documentation checks only.** No build, test, runtime or hosted check was run in this task, and the counts quoted in the edited docs are the earlier dated results below.

| Scope | Command / method | Result |
|---|---|---|
| Whitespace | `git diff --check` | Clean (exit 0) |
| Links | Relative-link and heading-anchor script over `docs/backend/*.md`, `docs/changes/*.md`, `docs/decisions/*.md`, `docs/project/*.md`, `docs/README.md`, `mobile_frontend/docs/project/PROJECT_STATUS.md` | 0 broken (after restoring the `#error-code-matrix` anchor used by the R1 record and fixing two internal anchors) |
| Cited paths | `test -e` on the source, script, config and SQL paths named in the edited docs | All exist |
| R4.1 package intact | `shasum -a 256 -c backend/shahm/docs/SHA256SUMS.txt` | All OK |
| Source comparison | Manual reading of the endpoint, options, pipeline, problem, idempotency, cookie, script and appsettings sources against each edited statement | Corrections listed in the task record |
| Conversation link | Fetch of the owner-designated shared chat | Not readable (empty "Shared chat" page); the local 2026-12-02 handoff was used |

## 2026-12-05 — shared Staging preparation (task [`../changes/2026-12-05-render-staging.md`](../changes/2026-12-05-render-staging.md))

Environment:
- macOS (Darwin 25.6), .NET SDK 10.0.403.
- PostgreSQL 18.4 (`backend/scripts/local-postgres.sh`, `127.0.0.1:55432`).
- Docker 29.9.2 (Docker Desktop).
- Base images `mcr.microsoft.com/dotnet/sdk:10.0.404` / `aspnet:10.0.15`. Their digests are recorded in `backend/Dockerfile`.

**Nothing was deployed.** Render, Neon, branch push and TLS to Neon were not exercised.

| Scope | Command / method | Result | Notes |
|---|---|---|---|
| Builds | `dotnet build` (Web + tests) | 0 warnings, 0 errors | — |
| Integration suite | `eval "$(backend/scripts/local-postgres.sh test-env)"; cd backend && dotnet test --project tests/Integration/Shahm.IntegrationTests.csproj` | **total 78, failed 0, succeeded 78, skipped 0**; 3 runs after the last code change | 16 new tests: team access, Staging host, startup refusals, validators. 0 test databases left |
| Gate regressions | Team access middleware disabled temporarily, suite run, code restored | **6 failed** (5 team-access, 1 Staging host); 72 passed | — |
| Image | `docker build --file backend/Dockerfile --tag shahm-api-staging:local backend` (arm64), plus `--platform linux/amd64` | Both built. Image ≈ 392 MB, user `app`, port 10000, runtime 10.0.15, no `appsettings.Development.json`, no secret-like layers/args. amd64 ran as x86_64 under emulation | Context excludes tests, scripts, docs, `.local/` |
| Fail closed (container) | `docker run` with no environment, with `Development`, and with `Staging` without team digests | Each **exits with status 1** and a message naming the missing keys | Before the `Program.cs` fix the process hung "up" as PID 1 after the unhandled exception |
| Migration as operator | `psql -v ON_ERROR_STOP=1 -f AuthIdentityR1.idempotent.sql` on a rehearsal database | `20261204204606_AuthIdentityR1` recorded | — |
| Runtime grants | `psql -v runtime_role=… -f backend/deploy/staging/runtime-grants.sql` | 16 tables granted as designed. As the runtime login: `CREATE TABLE` → permission denied; `DELETE FROM system.audit_events` → permission denied | — |
| Operator bootstrap in Staging | `ASPNETCORE_ENVIRONMENT=Staging dotnet run … bootstrap-admin --password-stdin` | Without `StagingScopeAuthorization`: refused (exit 3, reason printed). With a reference labelled **REHEARSAL-ONLY (not an owner authorization)**: Admin created. Password not in the output | No JWT keys needed |
| Two-developer flow | Container in `Staging`, as the restricted runtime login, two team tokens from `team-access-token.sh`; Python client | No team token: login and OpenAPI → `403 team_access_denied`. With token: OpenAPI 200. Admin (dev1): browser login (cookie only), me, refresh rotated, create Captain 201, replay `Idempotent-Replayed: true`. Captain (dev2): native login (body refresh, no cookie), me = Captain, Admin route `403 forbidden`, native refresh 200. Admin logout without CSRF 403, with CSRF 200 (cookie cleared), then me 401 / refresh 401; Captain unaffected. Also password reset (1 session revoked, old password 401), suspend (login 401) and reactivate | Container log: 0 occurrences of either token, the Admin password or the runtime password; no error lines |
| Cleanup | — | Rehearsal container, database, runtime role and all secret files removed | `shahm_local` untouched |

Not run: Render deploy, Neon, real HTTPS/TLS (`SSL Mode=VerifyFull`, `Channel Binding=Require` not exercised locally), browser clients (this stage is Postman-only).

## 2026-12-05 — authentication R1 pre-commit review (task [`../changes/2026-12-04-auth-identity.md`](../changes/2026-12-04-auth-identity.md#pre-commit-review-follow-up-2026-12-05))

Environment:
- macOS (Darwin 25.6), .NET SDK 10.0.403.
- **Fresh PostgreSQL 18.4 cluster** created by `backend/scripts/local-postgres.sh up` in `backend/.local/postgres` on `127.0.0.1:55432`. The earlier scratchpad cluster was stopped first. Port 5432 was not touched.
- Google Chrome 158.0.8127.108. The Claude in Chrome extension was not connected, so installed Chrome ran headless with a throwaway profile.

| Scope | Command | Result | Notes |
|---|---|---|---|
| Local DB from clean | `local-postgres.sh up` (twice), `secrets`, `migrate` (twice), `status` | Cluster initialized, `shahm_local` created, `AuthIdentityR1` applied, then a no-op; `admins: 0` | `backend/.local/` is git-ignored (`backend/.gitignore:6`) |
| Builds | `dotnet build` of `shahm.csproj` and `Shahm.IntegrationTests.csproj` | 0 warnings, 0 errors (both) | — |
| Integration suite | `eval "$(backend/scripts/local-postgres.sh test-env)"; cd backend && dotnet test --project tests/Integration/Shahm.IntegrationTests.csproj` | **total 62, failed 0, succeeded 62, skipped 0**; 4 runs after the last code change, all on the fresh cluster (1 right after it was created, 3 in the final gate) | 9 new tests: 5 forwarded-header, 4 logout (3 CSRF variants + native); the old logout test was rewritten as the browser success case. OpenAPI contract test extended. 0 test databases left |
| Regressions catch the defects | Pre-fix behaviour restored temporarily (middleware always on with empty trust lists; logout without checks), suite run, code restored | **6 failed** (both no-proxy forwarded tests, the 3 CSRF logout variants, native logout with Origin); 56 passed | The untrusted-peer test passes either way, as expected: the old code was correct once a proxy was configured |
| Model drift / SQL | `has-pending-model-changes`; regenerated idempotent script vs the committed one | No changes; byte-identical | No schema change in this follow-up |
| Real browser, documented endpoint | Page `http://localhost:5173` (allowed Origin) → API `http://localhost:5147` (`--launch-profile http`, Development), verification DB with a throwaway bootstrapped Admin | login 200 (no refresh token in the body; cookie not visible to JS) → me 200 → refresh 200 → logout without CSRF **403 `csrf_failed`** → me 200 and refresh 200 (still usable) → logout with CSRF 200 → me 401 `invalid_session` → refresh 401 `invalid_refresh_token` | The `Secure` `__Host-` cookie works on `http://localhost` in Chrome. The API log contained no password, bearer token or cookie value. Verification DB and password file deleted |
| Real browser, cross-site host | Same page → API `http://127.0.0.1:5147` | Login 200, but every refresh 401 `invalid_refresh_token` | `SameSite=Strict` cookie withheld across `localhost`/`127.0.0.1`. Runbook updated to use `localhost` |
| Whitespace / preserved work | `git diff --check`; `git status`; `git -C shahem status` | Clean; `LoginBrand.tsx` and `shahem/` unchanged | — |

Not run: other browsers (Safari/Firefox); the HTTPS launch profile; Docker; architecture tests; production anything.

## 2026-12-04 — authentication R1 (task [`../changes/2026-12-04-auth-identity.md`](../changes/2026-12-04-auth-identity.md))

Environment:
- macOS (Darwin 25.6), .NET SDK 10.0.403 (runtime 10.0.14).
- **PostgreSQL 18.4 (Homebrew)**: a disposable cluster created for this task on `127.0.0.1:55432` (trust auth, local only), not the user's instance on 5432. Docker was not used.
- Branch `merge/yousef-omar` at `e417ea9`.

| Scope | Command | Result | Notes |
|---|---|---|---|
| Web project build | `dotnet build backend/shahm/shahm.csproj` | **Build succeeded**, 0 warnings, 0 errors | `TreatWarningsAsErrors` and XML docs enabled |
| Test project build | `dotnet build backend/tests/Integration/Shahm.IntegrationTests.csproj` | **Build succeeded**, 0 warnings, 0 errors | — |
| Integration suite | `cd backend && SHAHM_TEST_POSTGRES="Host=127.0.0.1;Port=55432;Username=shahm_dev;Database=postgres" dotnet test --project tests/Integration/Shahm.IntegrationTests.csproj` | **total 53, failed 0, succeeded 53, skipped 0** (≈ 8 s) | Run 5 times after the last code change, all green. Each test class creates, migrates and drops its own database; 0 left behind after a clean run |
| Model drift | `dotnet ef migrations has-pending-model-changes` | "No changes have been made to the model since the last migration." | — |
| Reviewed SQL matches the migration | `dotnet ef migrations script --idempotent` vs the committed file | Byte-identical | Saved without a BOM |
| SQL applies and is idempotent | `psql -v ON_ERROR_STOP=1 -f AuthIdentityR1.idempotent.sql`, twice, on an empty database | Both runs succeed; 16 tables | Scratch database dropped afterwards |
| Migration via EF | `dotnet ef database update --connection …shahm_local` | Applied `20261204204606_AuthIdentityR1`; a second run was a no-op | `shahm_local` kept for the owner, without an Admin |
| Bootstrap (real CLI) | `bootstrap-admin --username … --database shahm_handover_check --password-stdin`, run 3× plus a different username and a wrong database | Exit 0 "created", then exit 0 "already bootstrapped; password not modified" twice. A different username was refused (exit 7, conflict). A wrong `--database` was refused (exit 4). Exactly 1 Admin | Generated password, never printed. Output and logs searched for it: 0 matches |
| Live Admin flow (real API, Development) | Python `urllib` against `http://127.0.0.1:5199` | login 200 (cookie `__Host-shahm_refresh`, no refresh token in the body, `no-store`) → me 200 → refresh 200 (rotated) → refresh without CSRF 403 `csrf_failed` → sign-in with the "repeat" password 401 → logout 200 → me 401 `invalid_session` → refresh 401 `invalid_refresh_token` → `POST /auth/register` 404 | API log searched for the password, bearer tokens and cookie values: 0 matches. Check database dropped afterwards |
| Whitespace | `git diff --check` | No issues | — |
| Preserved work | `git status`; `git -C shahem status` | `LoginBrand.tsx` edit and `shahem/` staged files unchanged | Frontend folders not modified |

Not run: Docker/Testcontainers (not used); architecture tests (none exist); production anything.

## 2026-12-04 — backend folder structure (task [`../changes/2026-12-04-backend-folder-structure.md`](../changes/2026-12-04-backend-folder-structure.md))

Environment: macOS (Darwin 25.6), .NET SDK 10.0.403. Branch `merge/yousef-omar` at `e417ea9`.

| Scope | Command (repository root) | Result | Notes |
|---|---|---|---|
| Web scaffold build | `dotnet build backend/shahm/shahm.csproj --nologo --disable-build-servers -p:UseSharedCompilation=false` | **Build succeeded**, 0 warnings, 0 errors | Run before and after the docs changes; template code only |
| Ignore rules | `git check-ignore -v -- backend/shahm/bin/ backend/shahm/obj/` | Ignored by `backend/.gitignore:2` (`[Bb]in/`) and `:3` (`[Oo]bj/`) | Also confirmed for `backend/tests/Integration/bin/` and `backend/tests/Architecture/obj/`; `bin/`/`obj/` no longer listed as untracked |
| Placeholders | `find backend/shahm/Modules backend/shahm/Platform backend/tests -name .gitkeep` | 15 files, one per requested leaf folder | — |
| Whitespace | `git diff --check` | No issues | Untracked new files checked separately with `grep` for trailing spaces: none |
| Preserved work | `git status`; `git -C shahem status` | `LoginBrand.tsx` edit and `shahem/` staged files unchanged | — |
| Backend tests | — | **None exist** | No test project yet; nothing run |

## 2026-12-02 — area bundles and Captain admin actions (task [`../changes/2026-12-02-areas-and-captains.md`](../changes/2026-12-02-areas-and-captains.md))

| Scope | Command (directory) | Result | Notes |
|---|---|---|---|
| Web types | `npm run typecheck` (`web_frontend/`) | Passed | — |
| Web tests | `npm test` | **672 passed** (37 files) | +`area-bundle.test.ts`, `captain-admin-2026-12-02.test.ts`, `areas-captains-2026-12-02.test.tsx`; `area-import.test.ts` removed with the feature |
| Web build | `npm run build` | Passed | Chunk-size warning only (pre-existing) |
| Web coverage | `npm run coverage` | **Passed** — 95.86 / 93.31 / 96.16 / 97.71 (stmt / branch / func / lines) | Floors in `vitest.config.ts` unchanged |
| Web lint | — | **No lint script exists** | — |
| Flutter | `flutter analyze`; `flutter test` (`mobile_frontend/`) | No issues; **1,069 passed** | No Flutter code changed in this task |
| Web runtime | Vite on 127.0.0.1:5199 + isolated headless Chrome | Scenarios 16–33 as expected | Steps, expected and actual results: [`evidence/2026-12-02/README.md`](evidence/2026-12-02/README.md) — 375/768/1280/1920 px |
| Flutter runtime | `flutter run` on the iOS Simulator (demo) | Launch only | No input can be sent to the simulator from this session |

## 2026-12-02 — follow-up runtime review (F-1, F-2, F-4, F-5)

| Scope | Command | Result |
|---|---|---|
| Web after `d905f2a`/`11e8ec8` | `npm test`; `npm run build`; `npm run coverage` | 645 passed; passed; passed (95.6 / 93.16 / 95.98 / 97.57) |
| Flutter after `c0f0493` | `flutter analyze`; `flutter test` | No issues; 1,069 passed |
| Web runtime | Isolated browser, port 5199 | Evidence 01–15 (import, Merchant with Governorate → Area, select-all without prices, independent subdivision price, copy pricing without coverage, new Captain unavailable at 0) |
| Flutter runtime | iOS Simulator | Native launch screen (`evidence/2026-12-02/flutter/01-launch.png`) |

## 2026-12-02 — decision alignment (branch `merge/yousef-omar`)

Environment: macOS (Darwin 25.6), Node v24.14.1, Flutter SDK as installed locally.

| Scope | Command (directory) | Result | Notes |
|---|---|---|---|
| Web baseline (before changes) | `npm test` (`web_frontend/`) | 647 passed (33 files) | — |
| Flutter baseline (before changes) | `flutter analyze`; `flutter test` (`mobile_frontend/`) | No issues; 1,079 passed | — |
| Web after changes | `npm test` | **660 passed** (34 files) | +`tests/unit/application/decisions-2026-12-02.test.ts`; superseded assertions updated in place (hold, per-transaction cap, wallet threshold, 5 km rounds, reject, pre-acceptance cancel, no-name rule) |
| Web after changes | `npm run build` (tsc incl. tests + vite build) | Passed | Pre-existing chunk-size warning only |
| Web coverage gate | `npm run coverage` | **Not run in this task** | Floors in `vitest.config.ts` untouched |
| Flutter after changes | `flutter gen-l10n`; `flutter analyze` | No issues found | — |
| Flutter after changes | `flutter test` | **1,070 passed, 0 failed** | −11 decline-only tests removed with the command; +2 arrival Cubit tests; demo e2e taps «وصلت للمتجر» first |
| Backend | — | **Nothing to run** | No Web API project or tests exist |
| Visual check (browser / device) | — | **Not performed** | No browser or device walkthrough was done; RTL/LTR and responsive behaviour were not re-checked visually |

### What these tests prove — and what they do not

- Web tests prove the prototype's **rules** (resulting-balance cap examples, no hold, net earnings incl. missing snapshot, arrival idempotency, Merchant/Admin cancellation rights and the arrival-vs-cancel ordering inside one store update, scheduled start/busy check, rating audit, Merchant first-name projection, migration keeping records).
- They do **not** prove PostgreSQL locks, cross-device concurrency, server authorization, SignalR/cache privacy or push behaviour. Those need the backend ([`../database/BUSINESS_TRANSACTIONS.md`](../database/BUSINESS_TRANSACTIONS.md)).
- Flutter tests use fakes and the debug demo; no real backend, map key or device was used.
