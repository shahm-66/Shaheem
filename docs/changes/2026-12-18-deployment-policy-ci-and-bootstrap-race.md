# 2026-12-18 — Deployment policy CI check and first-Admin Bootstrap race

Corrections requested after Codex's independent review of `29b7287` (`fix/r11-database-write-guard`), before the merge into
`merge/yousef-omar` (`149f698`), which the owner deferred. Local and **uncommitted**, for Codex review. No merge.

## 1. Deployment-artifact policy (CI blocker)

**Cause.** Since D-A129 the Debug launcher (`backend/scripts/debug-web.sh`) runs the API on the host
(`dotnet run … --no-launch-profile`, `ASPNETCORE_URLS=http://localhost:5149`) and only PostGIS in Docker. The policy test still
required the launcher to use `scripts/Dockerfile.debug` and to contain `--publish 127.0.0.1:5149:10000`. Both checks failed
on the committed source, so the CI step `scripts/deploy-artifact-policy.test.sh` could not pass.

**Correction.**
- `scripts/Dockerfile.debug` is **retired** (deleted). Nothing used it, and its header still presented it as the loopback
  development image. No second launch path was added.
- The repository part of `scripts/deploy-artifact-policy.test.sh` now checks:
  - `backend/Dockerfile` publishes `-c Release` (unchanged);
  - **no** Dockerfile builds Debug (it was "the only Debug image is `Dockerfile.debug`");
  - no workflow or deployment configuration names a Debug Dockerfile **or the Debug launcher**;
  - the launcher's effective listener;
  - the launcher-policy regression.
- **New `scripts/debug_launcher_policy.py`.** It reads the launcher and never runs it (`bash -n` plus a parse). It resolves the
  launcher's own variable assignments and finds the one command that starts the API, then checks:
  - one host `dotnet run`, with `--no-launch-profile` and no `--urls` / `--launch-profile`;
  - every `ASPNETCORE_URLS` address loopback, after variable resolution;
  - a value from the caller's environment (`${VAR:-…}`), a command substitution, or a variable assigned twice **fails**;
  - no `*_PORTS`, `DOTNET_URLS` or `Kestrel__*` assignment;
  - `ASPNETCORE_ENVIRONMENT` is `Development` or `Testing`;
  - no `Kestrel`/`urls`/`*_ports` key in the `appsettings` loaded in that environment;
  - Docker runs only `postgis/postgis:*`, with every `--publish`/`-p` on `127.0.0.1` and no `-P` or host network;
  - no image build, no `shahm.dll` start path, and only the PostGIS container it creates is started.
- **New `scripts/debug-launcher-policy.test.sh`.**
  - It makes 19 unsafe variants in temporary copies; each must fail with a policy violation (exit 1).
  - A variant that no longer applies to the launcher text fails the test, so the negative cases cannot silently become no-ops.
  - The real launcher and an unmodified copy must pass.
  - The deployment-policy script runs it, so the existing CI step covers it; `ci.yml` is unchanged.
- Image phase: unchanged checks (Release build reported, `release_build` order refusal, refused start with local opt-ins in
  four environments). Tag, label and container names now carry a run-unique id
  (`<epoch>-<pid>-<random>`), and cleanup removes only that label and tag.

**Boundary.** Configuration the launcher cannot see is covered by the API itself, not by this check:
- the API loads machine-local user secrets in Development (`UserSecretsId` in `shahm.csproj`), and the caller's shell can add variables;
- for those, `LocalDevelopment.ListenerRefusals` refuses to start with an all-interface, non-loopback or unspecified listener, and `ListensOnLoopbackOnly` stops a run bound beyond loopback (D-A129).

The owner's user secrets were not read.

**How it was verified without running the launcher.** An earlier approach (running a copy of the launcher with every external
command stubbed) was refused in this session and dropped; the launcher has never been executed. The static check was
proven against the real launcher and the 19 variants. The repository checks were also proven against disposable copies of the
policy script with a Debug Dockerfile restored, a workflow running `debug-web.sh`, a `render.yaml` naming the Debug image, a
Debug deploy Dockerfile and a `0.0.0.0` launcher. Each produced the expected `FAIL`, and the clean copy passed.

## 2. First-Admin Bootstrap race

**Cause (verified).** `BootstrapAdminService.RunAsync` runs a read-only pre-check (`DecideAsync`) before asking for the
password. It reads the Admins, then the reservations and users, in **separate statements under Read Committed**, each with its
own snapshot. When a concurrent bootstrap commits the first Admin between those reads, the pre-check sees "no Admin" and then
"name taken", and returns `ConflictExistingAccount` instead of `AlreadyBootstrapped`. That is the intermittent failure of
`Bootstrap_is_concurrency_safe_repeat_safe_and_produces_a_working_admin`.

The re-check under `pg_advisory_xact_lock` was not affected: by the time it runs, every other bootstrap has committed or is
still waiting.

**Correction** (`backend/shahm/Modules/Identity/Features/BootstrapAdmin/BootstrapAdminService.cs`):
- The pre-check now runs in a **Repeatable Read** transaction (`PrecheckAsync`). Both reads describe the same database state,
  and the transaction is rolled back, because it only reads.
- A bootstrap committed after that snapshot is found by the unchanged re-check under the lock, which then returns
  `AlreadyBootstrapped`.
- The locked transaction deliberately stays Read Committed, and a code comment explains why: a Repeatable Read snapshot would
  be taken by the lock statement itself, before the previous holder committed.
- Unchanged:
  - one advisory lock, the provisioning path, at most one first Admin;
  - decision precedence (an existing Admin decides first);
  - password handling and the no-prompt path for already-resolved cases;
  - rollback on provisioning failure;
  - the CLI and the runtime privileges.
- No sleep, retry, broader accepted outcome or new lock.

**Regression** (`backend/tests/Integration/BootstrapRaceTests.cs`):

| Test | What it pins |
|---|---|
| `Precheck_reports_already_bootstrapped_when_the_first_admin_commits_between_its_reads` | **Deterministic.** A test-only EF command interceptor, armed for one async flow, holds caller A's username-reservation query; caller B bootstraps and commits; A is released. A must return `AlreadyBootstrapped` with B's user id; one Admin and one bootstrap audit row |
| `Concurrent_same_name_case_variants_and_other_names_create_exactly_one_admin` | six simultaneous calls: same name in three case variants (one repeated), plus two other names. Exactly one `Created`; same-name calls `AlreadyBootstrapped` with the same id; other names `ConflictDifferentAdmin`. One user, one reservation, one profile, one audit row. A repeat asks for no password and keeps the hash; the winner's password signs in |
| `Existing_and_reserved_names_stay_genuine_conflicts_without_a_password_prompt` | an existing Merchant name (any case) and a name kept reserved after a rename are `ConflictExistingAccount` without a password prompt. The Merchant keeps its role and password hash. After an Admin exists, the different-Admin conflict decides first |
| `A_rejected_password_rolls_back_everything_and_releases_the_lock` | no user, reservation, profile or audit row after `PasswordRejected`; the next bootstrap is not blocked |
| `Cancelling_while_waiting_for_the_lock_writes_nothing_and_releases_it` | another session holds the bootstrap lock; cancelling the waiting bootstrap writes nothing, leaves no waiter, and a later bootstrap succeeds |

The existing end-to-end test, including first-Admin sign-in and an authorized operation, is unchanged.

## 3. Checks

Environment:
- Source copy outside the repository; SDK 10.0.403 pinned in the copy's `backend/global.json` only, keeping the
  Microsoft.Testing.Platform runner setting; temporary NuGet HTTP cache.
- Node 24.14.1. Flutter 3.44.6, as a cloned SDK, the same version as CI.
- The owner's Debug API (5149), standalone API (5147), Vite and `shahm-pg-postgis-test` were running and were not touched.

| Check | Result |
|---|---|
| Backend build (tests + app), NuGet audit on, no NU190x suppression | **PASS**, 0 warnings, 0 errors |
| Vulnerability audit (`dotnet list … --vulnerable --include-transitive`, both projects) | **no vulnerable packages** |
| Release build | **PASS** |
| `debug-launcher-policy.test.sh` | **PASS**: real launcher and copy pass; 19/19 unsafe variants rejected for the intended reason |
| Deployment policy, repository part, plus negative copies | **PASS** on the corrected source; the five unsafe copies fail as expected |
| Web `npm run coverage` (default parallelism) | **1325 passed, 6 skipped**; 95.2 / 91.88 / 95.64 / 97.51 % |
| Web `npm run build` (typecheck + production) | **PASS** (existing large-chunk warning) |
| Web `npm run test:demo-repeat` | **PASS** (5 shuffled rounds, 86/86 each) |
| Flutter `flutter pub get --enforce-lockfile --offline`, `flutter analyze --no-pub` | lockfile unchanged; **no issues** |
| Flutter `flutter test --no-pub` | **1241 passed, 2 skipped** (`SHAHM_LIVE_API` opt-in tests; not pointed at Debug) |
| Backend suites (normal and `SHAHM_TEST_RUNTIME_ROLE=1`), Bootstrap regressions, old-code mutation proof, 20-round repetition, migration/R12 tests, deployment-policy image phase, Release gate matrix, proxy/copy, backup faults | **NOT RUN.** Each needs a disposable PostGIS container or a Docker image build. Starting the owned disposable containers was refused in this session; it waits for the owner's approval. No result is claimed |

No GitHub-hosted CI run exists for this change.

## 4. Documentation and diagrams

- Updated:
  - [`OPERATIONS.md`](../backend/OPERATIONS.md) (deployment policy, launcher check);
  - [`LOCAL_DEVELOPMENT.md`](../backend/LOCAL_DEVELOPMENT.md) (retired image, CI check);
  - [`RELATIONSHIPS_AND_CONSTRAINTS.md`](../database/RELATIONSHIPS_AND_CONSTRAINTS.md) (bootstrap pre-check snapshot);
  - `backend/CLAUDE.md`.
- Older records [2026-12-15 R11/R12](2026-12-15-r11-database-write-guard-hardening.md) and
  [stabilization](2026-12-15-stabilization-and-production-readiness.md) carry a *historical* note; their evidence is not
  rewritten.
- **Class diagram unchanged.** It shows `BootstrapAdminCommand` only. The change adds one private method, `PrecheckAsync`, to
  `BootstrapAdminService`; no public member, dependency or responsibility changes.
- **ERD unchanged.** No table, column, constraint, migration or grant changed. R1–R12 are untouched and nothing was applied to
  any database.

## 5. Still open

- D-P59, D-P65, D-P66, D-P67 and D-P68 remain open.
- The same-machine header-stripping proxy residual remains open and is not accepted.
- The broad `dispatch_expired` source-state question remains open.
- OTP, Finance, Realtime, polling and push are out of scope.
- Directory reads (D-A119) are not touched.
- **Owner review needed:** retiring `scripts/Dockerfile.debug`. It is reversible from Git history; nothing in the repository used it.
