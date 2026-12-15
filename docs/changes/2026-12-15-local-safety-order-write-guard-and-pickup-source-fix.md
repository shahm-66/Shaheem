# 2026-12-15 — Local-only safety, order write guard, runtime privileges and pickup source fix (D-A129)

Source: the owner's stabilization brief of 2026-12-15 (in chat). Implementer: Claude Code. Branch `merge/yousef-omar`, HEAD
`85b47c71d70d933791051f68e9524111e0abb464`. **Local and uncommitted.** No commit, push, merge, deployment, Finance
integration, Realtime, hosted database, Debug database or Debug container change; no script that applies migrations to an
existing database was run. **Stabilization is not accepted:** see "Still blocking".

## 1. Starting point and audit

- Status: 188 short-status entries (118 tracked modified, 70 untracked, nothing staged); identical to the end of the previous
  task (full content compared): no other contributor changed anything since.
- Findings rechecked against source (not the earlier reports):

| # | Finding (confirmed in source) | Severity | Status |
|---|---|---|---|
| A1 | `LocalDevelopment.IsActive` ignored where the API listens: a Debug build on all interfaces with the opt-in served Swagger, made team access optional and allowed `local-test` | High | Fixed |
| A2a | `RealOrderWriteGuard` checked **added** rows only: status changes (offer, acceptance), arrival and offer acceptance done by modification were not refused | High | Fixed |
| A2b | Bulk updates and raw SQL bypass the EF interceptor; no database-side refusal existed (the interceptor had been described as a backstop, not a database boundary) | High | Fixed (R11 trigger) |
| B | Live pickup saves failed since R10 (no `source` sent); a refused Google source would have shown "no permission to manage merchants" | High (broken function) | Fixed |
| C | Readiness did not detect object privileges beyond `runtime-grants.sql` (extra DELETE/TRUNCATE/TRIGGER, CREATE on schema or database, sequence rights) | Medium | Fixed |
| E | `npm ci` not completed. Exact reason: the local npm cache has no tarball for `@types/google.maps-3.58.1` (offline install, no download made). **Correction:** the earlier claim that `node_modules` differs from `package-lock.json` was wrong (`npm ls --all` exits 0; the message came from the symlinked copy) | Correction | Documented |

Already fixed by earlier tasks and rechecked: release-build layer, cluster-bound marker, startup guard, team gate outside
Production, HSTS, Swagger/OpenAPI flags, over-privilege role checks, pickup source column (R10), backup checker, F4–F6.
No bulk or raw write to an order table exists in the API's code (only `SELECT … FOR UPDATE` lock reads).

## 2. Solutions compared and chosen

| Problem | Options | Chosen and why |
|---|---|---|
| A1 local-only | (a) check bound addresses after start only; (b) check configured listeners before start, refuse with opt-ins, and re-check bound addresses after start; (c) a separate local-only port | (b): decisions such as Swagger mapping and the team gate are made before the server binds, so configuration must decide; the post-start check catches anything configuration does not show. Missing configuration fails (Kestrel's default is not trusted). (c) adds a second server for no gain |
| A2 order writes | (a) extend the EF interceptor only; (b) a command interceptor parsing SQL text; (c) revoke UPDATE on order tables from the runtime login; (d) database triggers keyed on the synthetic marker + extended EF interceptor + source scan | (d): (a) misses bulk/raw writes; (b) is fragile; (c) breaks cancellation and expiry, which are allowed. Triggers refuse for every writer including the owner, and the runtime login cannot disable them. The database knows only the marker layer, so the API layers stay |
| B pickup source | (a) default to `manual`; (b) source from the provider that produced the point; (c) server-proxied search with signed provenance | (b): the picker already knows the provider, no visual change, no misclassification. (a) is forbidden. (c) changes the flow (owner decision) |
| B area-only edit | (a) require a source always (area-only edits impossible for loaded points); (b) omit only for the exact stored point, keeping its recorded provenance | (b): keeps existing data identifiable, never defaults a new value. **Owner review requested** |
| C privileges | (a) compare every function too; (b) compare tables, sequences, schemas and database | (b): PostgreSQL grants EXECUTE on every function to PUBLIC by default, so a function comparison would only report defaults |

## 3. Provenance: declared, server-verified, legacy

- **Declared** (`google_places`, `google_map_tap`, `openstreetmap`, `photon`, `manual`): what the Admin's client says. Since this
  task the live client sends the provider that produced the point. Not evidence: any client can send any value.
- **Server-verified:** none exists. It would need the server to produce or sign the point (for example a server-proxied search
  issuing signed tokens); taps on a map can never be verified. Needs an owner decision and a flow change.
- **Legacy unknown** (`legacy_unknown`): points stored before R10. Kept on area-only edits; D-P65 must cover them.
- Enforcement: the API refuses Google declarations; the database CHECK limits values to the known set, but it cannot tell
  whether a value is true and does not stop a writer with table rights from storing `google_*` directly (API-only rule).

## 4. Database and migration impact

- New migration **`OrderWriteGuardR11`** (+ reviewed idempotent SQL): two functions in `system`, four BEFORE row triggers on
  the order tables. No table, column or constraint change; ERD R10 stays current. Not applied to any existing database.
- Unmarked databases (every hosted or real one): no writer can create or advance orders; restore of a dump still works (data
  before triggers). A table owner or superuser could disable a trigger: that is an operator act outside the runtime login.
- Runtime grants unchanged; R10 unchanged.

## 5. Security scenarios and results

| Scenario | Result |
|---|---|
| Hosted-style Debug run exposing local mode: opt-ins with `0.0.0.0`, `HTTP_PORTS`, or no listener | **Refused start** (all three; nothing bound) |
| Loopback reverse proxy | Works locally (health `200` via 127.0.0.1); **not reachable** on the LAN address |
| Release build with any configuration | `403` in four environments; refused start with opt-ins |
| Unmarked database / copy in another cluster | `403` (`database_marker`) |
| Missing or ambiguous listener configuration | Not local; refused start with opt-ins (unit cases for urls, ports, endpoints) |
| Existing-order modifications on a Production host (EF, sync and async, no request) | All **refused**, nothing changed; mutation (backstop ignoring modifications) makes the test fail |
| Raw SQL (runtime login and owner), EF `ExecuteUpdate`, EF save without request, on an unmarked database | All **refused** (`SH065`); `DELETE` as runtime `42501`; runtime cannot disable the trigger or replace its function |
| Trigger vs API rules | Agree on all 90 order and 12 offer transitions, assignment changes and five event types |
| Permitted cancellation | Works: raw SQL, API (`200`) and EF on the Production host |
| Same-machine header-stripping proxy | Order `201`: **confirmed residual**, unchanged (needs Debug + opt-ins + marked database in that cluster) |

## 6. Files

Created: `20261215144258_OrderWriteGuardR11.cs` (+ Designer, idempotent SQL), `tests/Integration/OrderWriteProtectionTests.cs`,
this record. Changed (backend): `LocalDevelopment.cs`, `RealOrderGate.cs`, `ShahmApplication.cs`, `TeamAccess.cs`,
`AuthOptions.cs`, `BootstrapAdminCommand.cs`, `SchemaReadinessHealthCheck.cs`, `ShahmExceptionHandler.cs`,
`MerchantEndpoints.cs`, model snapshot, `debug-web.sh` (API on the host, see §13), `real-order-gate-release.test.sh`,
`real-order-gate-proxy-and-copy.test.sh`; tests `HostedConfigurationTests`, `StagingTests`, `ReadinessTests`,
`RealOrderGateTests`, `MigrationTests`, `PickupSourceTests`. Changed (web): `application/adminMerchants.ts`,
`adminMerchantsRepository.ts`, `adminMerchantsApi.ts`, `PickupPointPicker.tsx`, `LivePickupFields.tsx`,
`CreateMerchantDialog.tsx`, `EditMerchantDialog.tsx`, `messages.ts`; tests `merchant-google-map`, `point-address-lookup`,
`admin-merchants`, `admin-merchants-api`, `admin-merchants-repository`. Docs: see the CHANGELOG entry.

## 7. UI non-regression

No markup, layout, label, route or style change: the picker's JSX is unchanged; its callback now carries the provider. New
text appears only on two error paths (refused Google source; missing source field message). Existing component tests pass
unchanged apart from the expected request bodies.

## 8. Performance

- Trigger: one catalog read and one control-file read per written order row (STABLE function); order writes are a few rows per
  command. Not measured; no read path changed.
- EF backstop: iterates tracked entries already in memory; no query added.
- Readiness: one extra catalog query while the readiness pass is not cached.
- Local-mode check: configuration only, once at startup; one post-start callback.
- No N+1, no background work, no new dependency.

## 9. Known limitations

- The same-machine stripping proxy residual (above).
- The database guard knows only the marker; on a marked local database a non-local caller is stopped by the API layers alone.
- Declared provenance is not verified (section 3); Google declarations are refused only by the API.
- Docker Debug API: listens on all interfaces in its container, so a rebuild cannot run in local development mode.
- CI has never run on a GitHub-hosted runner; `npm ci` needs a download (the `@types/google.maps` tarball) not made here.

## 10. Owner decisions needed

1. Accept or mitigate the same-machine stripping-proxy residual.
2. Docker Debug environment: run the API on the host, or another arrangement (rebuilt image refuses local mode).
3. Area-only pickup edits keeping stored provenance (implemented) and the new refusal message text.
4. With a Google key configured no live pickup can be saved until D-P65: decide D-P65, or run the live Admin without a Google key, or approve a provider choice in the UI.
5. Server-verified provenance (signed search results) or accept declared provenance.
6. Production's public access model (team gate optional there).
7. CI on a real runner (push or an approved local runner) and permission for the `npm ci` download.

## 11. Checks run

Local, uncommitted. Disposable PostGIS `postgis/postgis:18-3.6` (amd64 emulated) `shahm-s2-claude-pg` (127.0.0.1:55501)
and `shahm-s2-claude-pg2` (127.0.0.1:55502), removed afterwards. Debug containers and `shahm_debug_r7` not accessed.

| Check | Command | Result |
|---|---|---|
| Backend build | `dotnet build tests/Integration` | 0 warnings, 0 errors |
| Backend full suite | `SHAHM_TEST_POSTGRES=… dotnet test tests/Integration --no-build` | **492 passed, 0 failed, 0 skipped** (architecture, migration and security tests included) |
| Backend restricted runtime suite | same with `SHAHM_TEST_RUNTIME_ROLE=1 SHAHM_TEST_IDENTITY_SUMMARY=…` | **492 passed**; 3,974 requests on 223 hosts all as the runtime login, 0 other, 4 unreadable (database deliberately down) |
| Mutation: backstop ignoring modifications | modification test only | fails as expected; source restored (`cmp` identical) |
| Release / listener matrix | `CONTAINER=… PG_PORT=55501 scripts/real-order-gate-release.test.sh` | **PASS**, 16 runs (13 earlier + `0.0.0.0`, `HTTP_PORTS`, no listener: all refused start) |
| Copy, proxies, loopback proxy | `scripts/real-order-gate-proxy-and-copy.test.sh` (two clusters) | **PASS**: copy 403; ordinary proxy 403; stripping proxy 201 (residual); loopback proxy 200 locally, not reachable on the LAN address |
| Deploy artifact policy | `scripts/deploy-artifact-policy.test.sh` | **PASS** (11 checks; image and containers removed) |
| Web full suite + coverage | `npm run coverage` | **1325 passed, 6 skipped**; 95.23 / 91.91 / 95.73 / 97.51 % (floors held) |
| Web production build | `npm run build` | passes; main JS 715.92 kB (gzip 210.03 kB), +0.8 kB |
| Web type check | `npx tsc -p tsconfig.json --noEmit` | no errors |
| Flutter | `flutter analyze`; `flutter test` | No issues; **1241 passed, 2 skipped** |
| `npm ls --all` (web) | in `web_frontend/` | exit 0 (installed tree matches the lockfile) |

Not run: GitHub-hosted CI, `npm ci` (needs a download), a real browser, devices, anything hosted.

## 12. Still blocking stabilization acceptance

- B1 residual (same-machine stripping proxy) awaiting the owner's decision.
- CI not verified on a GitHub-hosted runner.
- Owner review of this record (no independent Codex review; ChatGPT review pending).

## 13. Follow-up: Debug launcher (same day)

The owner ran `debug-web.sh`. It applied R11 to `shahm_debug_r7` (the database stays unmarked, so order work is refused
there by the triggers too) and the rebuilt Docker API refused to start (`listener_all_interfaces`, `listener_unspecified`)
as expected. `debug-web.sh` now builds the API on the host and runs it with `ASPNETCORE_URLS=http://localhost:5149`,
`--no-launch-profile`, against PostGIS on `127.0.0.1:55433`; it stops the API and web app on exit. The exited container
`shahm-debug-r7-api` is only read for its keys. Checked on a throwaway PostGIS (not the Debug database): local mode on,
listeners `127.0.0.1` and `[::1]` only, readiness 200 with all migrations, Swagger 200, LAN address unreachable.
