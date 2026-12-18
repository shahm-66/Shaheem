# 2026-12-15 — Stabilization and production readiness (before further feature work)

Source: the owner's task "SHAHM — Stabilization & Production Readiness Before Further Feature Development" (task date
2026-12-14, executed 2026-12-15). Implementer: Claude Code. Independent local review: Codex (separately). Branch
`merge/yousef-omar`, HEAD `85b47c71d70d933791051f68e9524111e0abb464`. **Local and uncommitted.** Nothing was committed,
pushed, deployed, published or migrated on a hosted database; the Debug environment was not touched.

Feature development stays paused until the owner has read this record and Codex's review.

## 1. Starting point

- Branch `merge/yousef-omar`, HEAD as above, `git diff --check` clean, 102 short-status entries (70 tracked files in the
  diff, 1,132 insertions, 759 deletions). The four more than the last assessment are not mine: `app_ar.arb`, its two
  generated files and `app_availability_toggle_test.dart` changed at 23:06–23:07 on 2026-12-14 (availability label
  «متاح / غير متاح»). They are preserved untouched.
- `shahem/` (untracked) is preserved; no file in it changed.
- Running and untouched: `shahm-debug-r7-api` (127.0.0.1:5149) and `shahm-pg-postgis-test` (127.0.0.1:55433).

## 2. iOS project integrity (Phase 1)

`mobile_frontend/ios/Runner.xcodeproj/project.pbxproj` — **explained; not edited.**

| Fact | Evidence |
|---|---|
| Git hides local changes to it | `git ls-files -v` shows `S` (skip-worktree) on `ios/Podfile`, `project.pbxproj` and `Runner.xcworkspace/contents.xcworkspacedata`; so `git status` and `git diff` show nothing |
| Hashes | Codex's start copy `5e825dc3…`; current and Codex's end copy `be9da326…`; HEAD `9f3fa51b…` (HEAD has no CocoaPods integration at all) |
| What changed | Only the "[CP] Copy Pods Resources" build phase disappeared (Codex's `ios-project-observed-change.diff`) |
| Cause | A `pod install` at 22:35:34 (rewrote `Podfile.lock`, `Pods/Manifest.lock`, the Pods project and xcconfigs). `google_maps_flutter` had been removed from `pubspec.yaml`, so the only pod left is `Flutter`; the Nov 11 resource script still copied `GoogleMapsResources.bundle`. CocoaPods 1.16.2 drops an empty resource phase |
| Proof | On a disposable copy: the reconstructed before-file (`5e825dc3…`, reverse patch) + `pod install` with the current Podfile and plugins gives **byte-identical** `be9da326…` |
| Who ran it | Not proven. Codex's scripts run no `pod install`, `flutter build` or `flutter run`. At 23:14:37–39 a Flutter tool run rewrote the same file (same content), `flutter_export_environment.sh` and a `.dill` — the pattern of an IDE-launched `flutter run`, which runs `pod install` when needed |

Conclusion: the current file is the correct generated state for the current dependencies. No action needed; the owner
may want to know that three iOS files are `skip-worktree` on this machine.

## 3. NuGet advisories (Phase 3)

A plain `dotnet build tests/Integration` failed with NU1902/NU1903:

| Package | Was | Path | Advisory | Fixed |
|---|---|---|---|---|
| `Microsoft.AspNetCore.Identity.EntityFrameworkCore` | 10.0.14 | direct | [GHSA-47j5-f64q-w7xc](https://github.com/advisories/GHSA-47j5-f64q-w7xc) (CVE-2026-136581, moderate, DoS) | 10.0.16 |
| `Microsoft.Extensions.Identity.Core` | 10.0.14 | via Identity | GHSA-47j5-f64q-w7xc and [GHSA-fq9x-gv3c-8fxr](https://github.com/advisories/GHSA-fq9x-gv3c-8fxr) (CVE-2026-133289, high, DoS) | 10.0.16 |
| `Microsoft.Bcl.Cryptography` | 10.0.2 | JwtBearer → IdentityModel.Tokens 8.19.2 (8.25.0 still asks ≥ 10.0.2) | [GHSA-jhxf-6qff-p2jg](https://github.com/advisories/GHSA-jhxf-6qff-p2jg) (CVE-2026-128145, high, DoS) | 10.0.16 |

Changes (smallest safe set):

- `shahm.csproj`: Identity 10.0.14 → **10.0.16**; a direct `Microsoft.Bcl.Cryptography` **10.0.16** reference (lifts the
  transitive version to the patched one; to be removed when IdentityModel depends on a patched version). JwtBearer and
  OpenApi stay 10.0.14 (no advisory).
- Identity 10.0.16 **requires EF Core Relational 10.0.16**, so EF Core moved from 10.0.15 to 10.0.16: the EF design package
  and the `dotnet-ef` tool (`dotnet-tools.json`) follow. The 11 reviewed idempotent scripts each changed one literal, the
  `product_version` written to `__EFMigrationsHistory` (`'10.0.15'` → `'10.0.16'`), so they still equal the generated
  scripts. No DDL changed; already-migrated databases skip those inserts. `dotnet ef migrations has-pending-model-changes`:
  none. The Designer files keep their historical annotation.
- The same advisories cover the **shared runtimes** up to 10.0.15: `backend/Dockerfile` now uses `sdk:10.0.405` and
  `aspnet:10.0.16` (released 2026-12-08), pinned by multi-arch digest; the image builds and reports runtimes 10.0.16.
- `scripts/Dockerfile.debug` no longer sets `WarningsNotAsErrors=NU1901–NU1904` (it used to downgrade every audit warning).
  Takes effect only when the Debug image is rebuilt by its owner; the running Debug container was not touched.
  *Historical:* the Debug image was retired on 2026-12-18 after the launcher moved the API to the host
  ([record](2026-12-18-deployment-policy-ci-and-bootstrap-race.md)).
- Result: plain `dotnet build tests/Integration` → **0 warnings, 0 errors**; `dotnet list … --vulnerable
  --include-transitive` → no vulnerable packages in either project. No suppression anywhere.
- Note: this Mac's installed .NET runtimes are 10.0.12/10.0.14 (vulnerable range); updating them is the owner's machine
  maintenance.

## 4. Runtime permissions and readiness (Phase 4)

- **Matrix** derived from the running API, not from schema names; documented in
  [`../backend/OPERATIONS.md` §2](../backend/OPERATIONS.md#2-runtime-database-login) and in the grants file.
- **Method:** an opt-in test mode (`SHAHM_TEST_RUNTIME_ROLE=1`) migrates as the owner, creates a fresh
  `NOSUPERUSER NOCREATEDB NOCREATEROLE` login, runs the shipped `runtime-grants.sql` for it and points the API at it. New
  tables started with `SELECT, INSERT` only; `UPDATE` was added only where a run proved a route needs it.
- **Defects found and fixed:** the file stopped at R1/R2/R5 (`orders`, `dispatch`, registration, latest location and the
  order sequence were missing); `tracking.captain_availability` lacked `UPDATE` since R5 (the switch locks its row); the
  price-copy history reads `system.audit_events` (now a column-level `SELECT` of eight columns; subject, session and reason
  stay unreadable).
- **Results:** first restricted run 163 failures; final run **309 of 367 passed, 58 failed, 0 API requests refused** (no
  "Unhandled failure" log line carries a permission error; the 2 such lines are the tests' deliberate wallet fault
  injections, `FlakyWalletProvisioner` and `ThrowingWallets`, also present in the normal run). The 58 are tests that read or write fixtures through the API's own
  connection (`__ef_migrations_history`, audit inspection, setup rows).
- **Standing tests:** `RuntimeGrantsTests` (one path per module as the restricted login + 11 refusals) fails on the old
  grants file and passes on the new one.
- **Readiness:** `SchemaReadinessHealthCheck` added to `/health/ready` (migrations applied, runtime can use every mapped
  table and sequence; cached after the first pass) — `ReadinessTests` (4) cover migrated, not migrated, missing grant,
  re-granted, cached-after-pass, live without database, and the connection-budget log.

## 5. Observability (Phase 5.1)

Vendor-neutral, no new package, nothing exported: `Shahm.Api` meter (`shahm.order.events` counted at commit through
`CommittedEventsInterceptor`, `shahm.audit.refusals`, `shahm.location.reports` and duration, `shahm.address.lookups`),
plus the built-in ASP.NET Core and Npgsql meters, readiness logs and trace ids. Details and what is still unavailable:
[`../backend/OPERATIONS.md` §3](../backend/OPERATIONS.md#3-telemetry-vendor-neutral-nothing-exported-yet).
`TelemetryTests`: exact counts (offer, accept; replay and refused acceptance count nothing), fixed-word tags only, route
templates not raw paths, Npgsql metrics present, no secret in logs. With no listener the API runs unchanged (the rest of
the suite).

## 6. Backup and restore (Phase 5.2)

Runbook and owner choices: [`../database/BACKUP_AND_RESTORE.md`](../database/BACKUP_AND_RESTORE.md). Local exercise on a
disposable database: dump 136,517 bytes in 0.39 s, restore 0.86 s, **33 tables, 0 differences**, migrations, constraints,
indexes, PostGIS 3.6.4, geography, sequences and 78 grants identical. Script:
[`backend/scripts/backup-restore-check.sh`](../../backend/scripts/backup-restore-check.sh) (refuses the Debug container).
Hosted backups: **not configured, not tested.**

## 7. Retention (Phase 6)

Inventory: [`../database/RETENTION.md`](../database/RETENTION.md). **No rule is approved; no cleanup was implemented;
every record is kept.** The first candidates (expired refresh tokens, unused expired quotes, completed idempotency records
after an approved replay window) are proposals in D-P68. Audit and financial records are never deleted to save space.

## 8. Database and API performance (Phase 7)

Measured on disposable databases (PostGIS amd64 emulated on macOS arm64; indicative only):
[`../backend/OPERATIONS.md` §6](../backend/OPERATIONS.md#6-measured-database-paths-disposable-emulated-indicative-only).

- **7.1 Area order counts: unchanged.** Grouped page-ID counting was never faster (5.0–12.2 ms current vs 6.8–17.3 ms
  grouped; identical rows) although it read fewer buffers on unvacuumed distributed data. No index added.
- **7.2 Session check: unchanged.** Key lookups, 9 buffers, ~0.03 ms execution, 0.1–0.2 ms planning with 100,005 sessions.
  Revocation stays immediate; no cache.
- **7.3 Location report: 3 → 2 statements for a stored sample** (upsert `RETURNING received_at`); a repeat still reads the
  row back. p50 2.11–2.23 → 1.77–1.84 ms. Tests: statement count, and 20 concurrent first reports all answer 200 with the
  newest sample stored (3 runs).
- **7.4 Pool budget:** documented; a once-per-process warning when one instance's pool could exhaust the database.
- **7.5 Rate limits:** per process; `RateLimitScopeTests` shows two processes each allow the full limit while the lockout
  count is shared.
- **7.6 Dispatch ranking: unchanged.** 2,002 Captains p50 8.6 ms; 12,002 Captains p50 38.5 ms. Reconsideration triggers
  recorded.

## 9. Web bundle and demo clock (Phase 8.1)

- Every demo screen now loads from one lazy chunk (`src/app/demoPages.ts`); `DemoRuntime` is the pathless layout of the
  demo routes and owns the one-second simulation clock and the cross-tab store sync, so real screens never start them.
- Main JS **999,526 → 715,159 bytes raw, 282,120 → 208,466 bytes gzip (−26 %)**; the demo chunk is 286,392 / 76,574.
  117 modules left the main chunk (demo store, seed, demo session, `browserState`, demo pages, Captain simulator, demo
  credentials). Leaflet (the OSM fallback map, used by real screens too) stays.
- UI unchanged: same routes, screens and texts; the demo chunk's loading fallback is empty (no new text).
- Tests: architecture (main entry's static reach contains no demo module, with a negative fixture; every demo route under
  `DemoRuntime`), `demo-clock-scope` (the whole `App` on `/login` and `/merchant/connect` writes no tick; `/demo/login`
  does; both live checks fail on the old code). Five existing demo tests now wait for the lazy screen (`findBy…`; same
  assertions).
- No real browser was available (no Chrome extension connected), so no browser smoke test ran.

## 10. Flutter (Phase 8.2)

`ShahmApiTransport` now sends an `http.AbortableRequest` and aborts it when the 15-second limit passes, so the connection
is closed instead of left running; the caller still gets `ApiTimeoutFailure` (unconfirmed command, same key on retry).
Caller-side cancellation (screen closed, background, session change) is **not** wired: those requests run to their answer
or time limit and are ignored by the session-guarded callers. Two tests added. No device was used; no device or battery
claim is made. The iOS project was not touched.

## 11. Google Maps (Phase 8.3)

SKU map, key placement and the billing checklist: [`../backend/OPERATIONS.md` §7](../backend/OPERATIONS.md#7-google-maps-usage-keys-and-cost-controls).
The server key never reaches a client. The local `.env.local` browser key is embedded in local builds by design (it is
git-ignored); its referrer and API restrictions must be checked in the Google console. No Google call was made.

## 12. Decisions still required (Phase 2)

| Item | Status | Exact question for the owner |
|---|---|---|
| **D-P59** external-order fee | Open | On an external order, who pays the delivery fee (the Merchant, the customer, or SHAHM), and who receives or collects it (the Captain in cash, SHAHM)? Affects the order snapshot, the Captain's collection screen, settlement and audit; nothing is built for it |
| **D-P65** Google-derived data | Open, **blocks real orders** | Which source is stored for each point and address, for how long, and what replaces or deletes it. No code flag exists: real orders are blocked because nothing is deployed to production and Staging requires team tokens |
| **D-P66** offer delivery (new) | Open | The approved target is FCM/APNs push as a "re-read" hint plus REST (D-A43, D-A72, D-A55). Needed: the Firebase/APNs project and credentials, and whether an interim **bounded foreground poll** (for example every 15 s while Available on Home) may be used until push works — polling needs its own decision (D-A68). Today an unattended Captain can miss a two-minute offer |
| **D-P67** hosting (new) | Open | Provider, region and tier for API and PostgreSQL (with PITR backups), instance count and connection limit, monitoring collector, Google billing project and quotas |
| **D-P68** operational retention (new) | Open | Approve or change the proposals in [`RETENTION.md`](../database/RETENTION.md) (refresh tokens, sessions, quotes, idempotency window, audit period) |
| OTP | Out of scope | — |

## 13. Checks run (this task)

| Check | Command | Result |
|---|---|---|
| Backend plain build | `dotnet build tests/Integration` | 0 warnings, 0 errors |
| Advisory audit | `dotnet list <project> package --vulnerable --include-transitive` | none, both projects |
| Backend suite | `SHAHM_TEST_POSTGRES=<disposable :55494> dotnet test tests/Integration --no-build` | **367 passed, 0 failed, 0 skipped** (357 before the task + 10 new) |
| Restricted login | same with `SHAHM_TEST_RUNTIME_ROLE=1` | 309/367; the 58 failures all throw the permission error in test code; 0 refusals on API requests |
| Migrations | `--filter-class …MigrationTests`; `dotnet ef migrations has-pending-model-changes` | 15/15; no pending model changes |
| Doc links | relative links and anchors of the 19 changed Markdown files | 509 checked; 0 broken from this task |
| Whitespace | `git diff --check`, new files | clean |
| Staging image | `docker build --file backend/Dockerfile …` (temporary tag, removed) | built; runtimes 10.0.16 |
| Web | `npm run coverage`, `npm run build` | **1,320 passed, 6 skipped**; 95.26 / 91.93 / 95.73 / 97.55 %; build ok |
| Flutter | `flutter analyze`, `flutter test` | no issues; **1,241 passed, 2 skipped** |

## 14. Final state

Counts are in §13 and in [VERIFICATION](../quality/VERIFICATION.md). The disposable PostGIS container
(`shahm-stab-claude-pg`, 127.0.0.1:55494, with its benchmark databases) and every API process started for this task were
removed; the temporary image `shahm-stab-claude:verify` was removed; scratch builds that had embedded the local browser Maps
key were deleted. The Debug containers kept running untouched. The `project.pbxproj` hash is unchanged (`be9da326…`) and
`shahem/` has no changed file.
