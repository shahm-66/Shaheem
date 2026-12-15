# 2026-12-15 — B1 layered real-order gate and stabilization follow-up (F2–F6)

Source: the owner's decisions after the Realtime Stage A assessment (2026-12-15, in chat). Implementer: Claude Code.
Branch `merge/yousef-omar`, HEAD `85b47c71d70d933791051f68e9524111e0abb464`. **Local and uncommitted.** No commit, push,
deployment, hosted database or Debug change. Codex is unavailable (usage limit): **no Codex acceptance is claimed**;
ChatGPT will review this before stabilization is considered accepted. **No SignalR or architectural migration was done.**

## Starting point

156 short-status entries, 102 tracked files changed (1,898 insertions, 865 deletions), `git diff --check` clean; the
three iOS skip-worktree files, `shahem/`, the four availability-label files, Debug containers and `backend/.local` untouched.

## B1 — real orders could be opened by an environment name (High)

**Before:** `RealOrderGate` allowed orders whenever the environment was `Development` or `Testing`; a hosted server
started that way created real orders.

**Now (D-A127):** `backend/shahm/Platform/Hosting/RealOrderGate.cs` allows order creation and progression only when
**every** layer holds:

| Layer | Rule | Source |
|---|---|---|
| Build | Debug build only: `RealOrderGate.CompiledForSynthetic` is a compile-time constant (`#if DEBUG`) | `StaticRefusals` → `release_build` |
| Environment | exactly `Development` or `Testing` (ordinal) | `environment` |
| Opt-in | `LocalSynthetic:Enabled` exactly `true` (case-insensitive); missing, empty or other = off | `opt_in` |
| Trusted proxies | none configured (`Network:TrustedProxies`) | `trusted_proxies` |
| Local database | every connection-string host loopback or a Unix socket (`IsLocalDatabase`) | `database_host` |
| Synthetic marker | database comment exactly `shahm-synthetic-v1:<current_database()>` (`SyntheticDatabaseMarker`, cached 5 min marked / 30 s unmarked) | `database_marker` |
| Local request | socket peer loopback, `Host` loopback, none of 18 proxy/CDN headers (`RequestRefusals`) | `remote_address`, `host_header`, `proxy_headers` |

The route filter (`RequireRealOrderGate`) and the persistence backstop (`RealOrderWriteGuard`) use the same evaluation;
the backstop now also checks the async marker. A write outside any request (test fixtures only; no product code does
this) is judged by every layer except the request layers. Startup logs the failing static layers; each refusal logs its
layer names (fixed words). Registered with `AddHttpContextAccessor` and `SyntheticDatabaseMarker` in `ShahmApplication`.

**Why the marker is a database comment:** only the database owner (or a superuser) can set, change or remove it, so the
runtime login cannot (tested); `pg_dump` without `--create` does not carry it, so a restored copy of a real database is
never marked; it needs no migration.

**Bypass scenarios and the layer that stops each** (all tested unless marked):

| Scenario | Stopped by | Evidence |
|---|---|---|
| Release image hosted with `ASPNETCORE_ENVIRONMENT=Development` or `Testing`, every other layer met | build | `real-order-gate-release.test.sh`: Release+Testing **403**, Release+Development **403**; Debug control **201** both |
| Debug image hosted (PaaS) in `Development` | request (proxy headers, non-loopback peer and `Host`), database host, marker | `RealOrderGateLayerTests`, `Each_static_layer_refuses_on_its_own` |
| Local reverse proxy forwarding public traffic to loopback | proxy headers, `Host` | 18 headers each **403**; `Host: api.example.com` / `*.onrender.com` **403** |
| Docker port mapping (peer `172.17.0.1`) | remote address | **403** |
| Trusted proxies configured to rewrite the client | trusted_proxies | **403** |
| Production or restored database behind a local build | marker (unmarked, or marked for another name) | **403** both |
| Opt-in missing, `false`, `yes`, empty, `1` | opt_in | **403** / table test |
| Runtime login marks, unmarks, renames or takes over the database | PostgreSQL ownership | `42501` for all four |
| A proxy deliberately configured to strip every forwarding header and rewrite `Host` to `localhost`, in front of a Debug build with a marked loopback database | **not stoppable by the application** (deliberate operator act); the build and marker layers still require a Debug build and a deliberately marked synthetic database | documented limitation |

**Exposure governed by the environment, not by the gate (owner asked to verify):** measured on Debug and Release builds
in `Development` and `Testing`: Swagger UI **200**, OpenAPI **200**, a request without a team token reaches authentication
(**401**, team gate inactive); HSTS is off in those environments (source: `ShahmApplication.cs`). Orders stay refused; the
API description is exposed. **Owner decision:** e.g. make a Release build refuse to start in `Development`/`Testing`, or
serve Swagger/OpenAPI and skip HSTS only when the gate's static layers hold. Not changed here.

**Debug:** the current Debug API (`shahm-debug-r7-api`, Development, `Host=postgres`, port 5149 via Docker mapping) runs
an image built before this change. Once rebuilt it cannot create orders (database host and request layers). Its database
`shahm_debug_r7` (container `shahm-pg-postgis-test`, 127.0.0.1:55433, migrations R1–R9) is local, but synthetic-only data
**could not be proven** (read-only aggregate inspection: 4 users, 1 Merchant, 1 pickup point of unknown source, 0 orders,
2 Captains with stored latest locations, 291 audit rows), so it was **not** marked and not modified. Backup and restore
plan if the owner later approves marking: run `backend/scripts/backup-restore-check.sh` against a **copy** first
(`CREATE DATABASE … TEMPLATE shahm_debug_r7` while Debug is stopped), keep the custom-format dump outside the repository,
then `COMMENT ON DATABASE` as the owner; restore = `pg_restore` into a new database and point Debug at it.

## F2 — over-privileged runtime login

`SchemaReadinessHealthCheck.ExcessPrivilegesAsync` reports: superuser, create role, create database, replication,
bypass row-level security, ownership of the database, of an application schema or of objects in one, membership (direct
or inherited) of 13 privileged predefined roles, and membership of any role that itself has one of these. Outside
`Development`/`Testing` any excess makes readiness `503`; locally it is logged (Debug and tests use the owner login, and
`debug-web.sh` waits on readiness). Tests: Production host as owner → `503` naming superuser and database ownership;
as the runtime login → `200`; each of 8 excess kinds granted alone is reported exactly and clears; Testing as owner →
`200` with a warning. Note: a managed host that puts the login in its own admin role (e.g. Neon's `neon_superuser`) is
refused until a dedicated runtime login exists.

## F3 — checker gaps for cast types and operator grouping

The checker now also restores an **independent schema-only dump** of the source into a reference database and compares
the restored schema to it **exactly** (CHECK casts and parentheses included). New fault cases: a CHECK changed only in
cast type (`::numeric`) and only in grouping now fail (exit 1). Harness: **12/12** as expected; source dump hash unchanged.
(One first attempt used a "cast change" PostgreSQL stores identically, so it rightly passed; the case was corrected.)

## F4 — CI for the restricted mode

`.github/workflows/ci.yml` (prepared, **not run**: no runner or `act` here; YAML parses): Backend plain build with the
audit, both suites (restricted: fails if any request ran as another identity), the Release gate proof, the backup fault
harness, all on a throwaway PostGIS container; Web coverage, build and five shuffled demo-route repeats; Flutter analyze
and test. No secrets, read-only permissions, no deployment.

## F5 — unobserved failure versus the fix

Codex observed intermittent failures under default parallel coverage on a 2-CPU host; **they were never reproduced here**
(3 default runs before the first fix all passed). The first fix (preload + waits) was cause-based. Added now:
`demo-lazy-slow-chunk.test.tsx` deterministically delays the demo chunk 1.5 s: a synchronous query finds nothing, waiting
finds the screen, and a real screen never requests the demo chunk; `npm run test:demo-repeat` (5 shuffled runs; CI).
While writing it, the new test itself timed out once under heavy load (default 5 s per-test limit < delay + cold load);
it now has the same explicit 60 s budget as the preload, and its timing assertion was replaced by a load-count assertion.

## F6 — Realtime security requirement

Recorded in `docs/backend/REALTIME_AND_BACKGROUND_JOBS.md`: the hub's `?access_token=` must be read only on the hub path
and redacted from application, request, trace and proxy logs, with a test; plus revocation, origin and D-P65 rules.

## D-P65 pickup-point sources

The Admin picker (`web_frontend/src/features/admin/merchants/PickupPointPicker.tsx`) produces coordinates from four
sources; the server receives only `latitude`/`longitude` (`accounts.merchant_pickup_locations` stores the point, no
source and no address; the address shown is display-only):

| Source | Proposed class |
|---|---|
| Google Places search result (`createGooglePlaceSearch`) | Google-derived |
| Tap on the Google basemap (`GooglePickupMap`) | **Open** (D-P65 itself asks what applies to a point tapped on a Google map) |
| Tap on the OpenStreetMap basemap (`LocationPicker`, when no Google key or Google fails) | Manual, not Google |
| Photon search result (OpenStreetMap data) | Not Google |

There is no typed coordinate entry. Options for approval: (a) record a `pickup_source` with each point (API, schema, Web)
and refuse Google sources until D-P65; (b) let the real Admin pick only on OpenStreetMap until D-P65 (visible UI change);
(c) refuse pickup writes outside local synthetic mode (blocks Merchant onboarding in production). **Nothing changed.**
Nothing is deployed, so no Google-derived point is stored in a real environment today.

## Checks run

Local, uncommitted. Disposable PostGIS `postgis/postgis:18-3.6` (amd64 emulated) `shahm-b1-claude-pg` on 127.0.0.1:55496,
removed afterwards. The Debug containers were only read (read-only transactions, aggregates only).

| Check | Command / method | Result |
|---|---|---|
| Backend build | `dotnet build tests/Integration` | 0 warnings, 0 errors |
| Backend | `dotnet test tests/Integration --no-build` | **416 passed, 0 failed, 0 skipped** |
| Backend, restricted runtime login | same with `SHAHM_TEST_RUNTIME_ROLE=1`, `SHAHM_TEST_IDENTITY_SUMMARY` | **416 passed, 0 failed**; 3,803 requests on 188 hosts all as the runtime login, 0 as another identity, 4 unreadable (database deliberately down) |
| Gate and order classes | `RealOrderGateTests`, `RealOrderGateLayerTests`, Dispatch, Order, AdminExternalOrder | 92 passed; with the request layers forced open the layer test fails (source restored, `cmp` identical) |
| Release layer | `backend/scripts/real-order-gate-release.test.sh` | **PASS**: Debug+Testing 201, Debug+Development 201, Release+Testing **403**, Release+Development **403**; Swagger 200, OpenAPI 200, no team token 401 in all four |
| Readiness and over-privilege | `ReadinessTests` | 9 passed |
| Backup check | `backup-restore-check.sh`; `backup-restore-check.test.sh` | PASS (33 tables, exact + normalized); **12/12** fault cases as expected; source dump hash unchanged |
| Web | slow-chunk test; `npm run test:demo-repeat`; `npm run coverage` (twice, once under full CPU load); `npm run build` | 2/2; 5 × 85 passed; **1322 passed, 6 skipped** both; 95.26/91.93/95.73/97.55 %; build passes |
| Flutter (no change) | `flutter analyze`; `flutter test` | No issues; **1241 passed, 2 skipped** |
| CI workflow | YAML parse | Parses (jobs backend, web, flutter); **not run** |

One full normal run before the last fix failed `StagingHostTests` (readiness 503): the new F2 check correctly refused
the Staging host because that test connected as the superuser owner. The test now uses the restricted runtime login
(`RestrictedRuntimeRole = true`); the class and both full suites then passed. The first Web coverage run failed once (the
new slow-chunk test's own timeout, fixed as described under F5).

Not run: CI on a runner, a real browser, devices, anything hosted.
