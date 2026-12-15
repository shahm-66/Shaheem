# 2026-12-15 — Deployment threat model, hosted exposure and pickup-point provenance (D-A128)

Source: the owner's review of the B1 corrective work (2026-12-15, in chat). Implementer: Claude Code. Branch
`merge/yousef-omar`, HEAD `85b47c71d70d933791051f68e9524111e0abb464`. **Local and uncommitted.** No commit, push,
deployment, hosted database, Debug database or Debug container change. **B1 is not closed:** the owner keeps it open until
this is reviewed; one residual (a same-machine header-stripping proxy, below) is confirmed and documented, not fixed.
No SignalR work and no architectural migration. Codex is unavailable: no Codex acceptance is claimed.

Previous record: [B1 layered gate](2026-12-15-b1-layered-real-order-gate-and-stabilization-follow-up.md).

## 1. Deployment threat model

| Threat | Control now | Evidence |
|---|---|---|
| Debug artifact deployed to a hosted environment | Only `backend/Dockerfile` is deployable and it publishes `-c Release`; the only Debug image is used by `debug-web.sh` alone, on 127.0.0.1. At startup a Debug build serving network traffic refuses every environment except `Development`/`Testing` | `deploy-artifact-policy.test.sh` (repository checks, the built deploy image); release script: Debug in Staging and Production **refuses to start** |
| Debug image hosted with `ASPNETCORE_ENVIRONMENT=Development` | Not detectable by the environment name; orders still refused by the database host, the new **listener** layer (a container listens on all interfaces), the request layers and the cluster-bound marker | `A_listener_on_a_non_loopback_address_is_refused`, layer tests |
| Release artifact under any configuration | The build layer is a compile-time constant; local opt-ins on a Release build refuse to start | Release in Development, Testing, Staging, Production: **403** without opt-ins, **refused start** with them (13-run script) |
| Same-machine reverse proxy that strips forwarding headers and rewrites `Host` | **Not detectable** by the request layers (order **201** in the test). Needs a Debug build, both local opt-ins and a database marked in that very cluster; a Release deployment is unaffected | `real-order-gate-proxy-and-copy.test.sh`; an ordinary proxy (X-Forwarded-For, public `Host`) is refused **403** (`host_header, proxy_headers`) |
| Synthetic database copied to a hosted environment | The marker is now bound to the cluster's system identifier (v2). `pg_dump --create` carries the comment, but in another cluster it no longer matches | Same script: comment carried **yes**, clusters differ **yes**, order on the copy **403** (`database_marker`), original **201**; v1 and wrong-identifier markers refused in tests |
| Loopback database that is really a tunnel | Not detectable; stated as such | Documented |
| Physical copy of the cluster (same system identifier) | Marker stays valid; needs a Debug build and the opt-ins | Documented residual |
| Production with insecure configuration | Startup refusal: Debug build, local opt-ins, hosted OpenAPI in Production, non-HTTPS browser origins (outside local development) | `LocalDevelopmentRuleTests`, release script, deploy image |

The request layers and a loopback database are **evidence, not proof** of local execution; the docs no longer claim otherwise.

## 2. Swagger, OpenAPI, HSTS and team access (reviewed separately)

New `LocalDevelopment` rule: Debug build + `Development`/`Testing` + explicit `LocalDevelopment:Enabled=true`. Set in
`launchSettings.json`, `debug-web.sh` and the test factory; never in a published setting.

| Control | Before | Now | Tests |
|---|---|---|---|
| Swagger UI | served in `Development`/`Testing`, any build | local development mode only | `HostedExposureTests`; release script (Release in Development/Testing: `404`) |
| OpenAPI document | `Development`/`Testing`, and Staging behind the team gate by default | local development mode; on hosted servers only with `OpenApi:ServeBehindTeamAccess=true` behind the team gate; refused at startup in Production | `StagingHostTests` (default `404` with a team token), `StagingProvisioningScopeTests` (flag on), `Hosted_OpenAPI_is_refused_in_Production_at_startup` |
| HSTS | off in `Development`/`Testing` | on everywhere; the middleware's defaults exclude loopback hosts and send it only on HTTPS answers | `HSTS_is_sent_on_hosted_HTTPS_answers_and_never_to_loopback` |
| Team access | mandatory only in Staging | mandatory everywhere except local development mode and Production; a Release or non-opted-in `Development`/`Testing` host refuses to start without tokens | `HostedExposureTests`, validator tests; release script (`403` without a token in Development/Testing/Staging) |

Related relaxations moved to the same rule: the `local-test` auth profile and the over-privileged-login warning (readiness
now fails for an over-privileged login in a non-opted-in `Testing` host).

**Open for the owner:** Production keeps the team gate optional (the public access model of Production is undecided); the
release script shows Production answers `401` without a team token.

## 3. Pickup-point provenance (option A)

- **Migration `PickupSourceR10`:** `accounts.merchant_pickup_locations.source` (`text`, not null, no default after the
  migration) and CHECK `ck_merchant_pickups_source`. Existing points become `legacy_unknown`. Reviewed SQL
  `PickupSourceR10.idempotent.sql`; grants unchanged (table-level); ERD R10 generated.
- **API:** `POST /admin/merchants` (`pickup.source`) and `PATCH /admin/merchants/{id}/pickup` (`source`) require one of
  `google_places`, `google_map_tap`, `openstreetmap`, `photon`, `manual`, exact lower-case. Missing → `400
  pickup_source_required`; anything else (including `legacy_unknown`) → `400 pickup_source_unknown`; either Google value →
  `403 pickup_source_not_permitted` (new problem code) before any reservation or write. The Google map tap is treated as
  Google until D-P65 says otherwise.
- **Stored and attributable:** the source is part of the idempotency fingerprint, stored with the point and written to the
  audit event (`pickupSource` on creation, `source: {from, to}` on edits) with the Admin as actor. A new declaration for an
  unchanged point is a recorded change.
- **What the server cannot do:** verify where coordinates really came from. Any client can type a Google coordinate and
  call it `manual`. What is guaranteed: no pickup point without a declaration, no Google declaration stored, no unknown or
  legacy value from a client, and every declaration attributable. A stronger control (for example server-proxied place
  search issuing signed provenance tokens) would change the Web flow and needs an owner decision.
- **No UI change (as instructed).** Consequence: the live Admin pickup forms do not send `source`, so live pickup saves and
  Merchant creation answer `400 pickup_source_required` until a Web follow-up is approved. Demo screens are unaffected.
- `legacy_unknown` points may be Google-derived; D-P65 must cover them too.

## 4. Debug database (not marked)

As decided, `shahm_debug_r7` and both Debug containers were **not** touched. `debug-web.sh` now passes
`LocalDevelopment__Enabled=true` (a rebuilt Debug API would otherwise require team tokens). **Caution:** that script applies
every reviewed migration when it runs, so its next run would apply R10 to the Debug database; it was not run.
Synthetic data for the order checks comes only from new throwaway databases created and seeded by the integration-test
fixtures (code in `tests/Integration`), marked by the test operator with the v2 marker.

## 5. F2–F6 and CI

The earlier corrections are preserved (all their tests pass). The CI workflow gained the copy/proxy script and the deploy
policy check, and was **executed locally**, step by step from the YAML, on a clean copy of the working tree (see Checks).
It has **not** run on a GitHub-hosted runner (no push is allowed). Runner differences are listed below; automated regression
coverage is therefore not yet established in the owner's sense.

## 6. Files

New: `Platform/Hosting/LocalDevelopment.cs`, migration `20261215123811_PickupSourceR10` (+ Designer, idempotent SQL),
`tests/Integration/HostedConfigurationTests.cs`, `tests/Integration/PickupSourceTests.cs`,
`scripts/real-order-gate-proxy-and-copy.test.sh`, `scripts/local_strip_proxy.py`, `scripts/deploy-artifact-policy.test.sh`,
ERD `SHAHM_DATABASE_IMPLEMENTED_2026-12-15_R10-pickup-source.drawio`, this record.
Changed: `RealOrderGate.cs` (marker v2, listener layer), `ShahmApplication.cs` (startup guard, HSTS, OpenAPI/Swagger, gate
created at startup), `TeamAccess.cs`, `AuthOptions.cs`, `BootstrapAdminCommand.cs`, `SchemaReadinessHealthCheck.cs`,
`OpenApiSecurityAndHeaders.cs` (comment), `Merchant.cs`, `MerchantConfiguration.cs`, `MerchantEndpoints.cs`,
`ApiProblems.cs`, model snapshot, `launchSettings.json`, `debug-web.sh`, `real-order-gate-release.test.sh`,
`real_order_gate_client.py`, `ci.yml`; tests `ShahmApiFactory`, `ApiClient`, `RealOrderGateTests`, `StagingTests`,
`ReadinessTests`, `MigrationTests` and the pickup bodies in four test files; docs listed in the CHANGELOG entry.

## 7. Checks run

Local, uncommitted. Disposable PostGIS `postgis/postgis:18-3.6` (amd64 emulated): `shahm-b1b-claude-pg` (127.0.0.1:55497)
and a second cluster `shahm-b1b-claude-pg2` (127.0.0.1:55498), both removed afterwards. The Debug containers and
`shahm_debug_r7` were not accessed.

| Check | Command / method | Result |
|---|---|---|
| Backend build | `dotnet build tests/Integration` | 0 warnings, 0 errors |
| Backend | `dotnet test tests/Integration --no-build` (final tree) | **466 passed, 0 failed, 0 skipped** |
| Backend, restricted runtime login | same with `SHAHM_TEST_RUNTIME_ROLE=1`, `SHAHM_TEST_IDENTITY_SUMMARY` | **466 passed**; 3,930 requests on 218 hosts all as the runtime login, 0 other, 4 unreadable (database deliberately down) |
| Release in every environment | `scripts/real-order-gate-release.test.sh` | **PASS**, 13 runs: Debug+Testing/Development local **201**; Release+Testing/Development/Staging/Production **403** (gate log `release_build`); Release with local opt-ins (four environments, and the local style) **refused start**; Debug in Staging/Production **refused start**. Exposure on Release: Swagger `404`, OpenAPI `404`, no team token `403` (Production `401`) |
| Copied database, same-machine proxies | `scripts/real-order-gate-proxy-and-copy.test.sh` | **PASS**: copy carries the comment, clusters differ, copy **403** (`database_marker`), original **201**; ordinary proxy **403** (`host_header, proxy_headers`); stripping proxy **201** = confirmed residual |
| Deploy artifact policy | `scripts/deploy-artifact-policy.test.sh` | **PASS**: 5 repository checks; deploy image reports `Build Release` and `release_build`; with local opt-ins it refuses to start in all four environments; image and containers removed |
| CI workflow, executed locally | Each `run:` step of `.github/workflows/ci.yml` in order (bash `-eo pipefail`, job env and working directories) on a clean copy of the working tree | **backend**: all 10 run steps PASS (audit clean; both suites 466/466, 3,929 runtime requests, 0 other; the three gate/policy scripts; backup harness 12 cases as expected). **web**: coverage 1,322 passed / 6 skipped (95.26/91.93/95.73/97.55 %), build, 5 × 85 demo repeats PASS. **flutter**: analyze no issues, 1,241 passed / 2 skipped |
| Web (no change) | covered by the CI run above | as above |
| Flutter (no change) | covered by the CI run above | as above |

**CI limitations (not a GitHub-hosted run):** macOS arm64 instead of `ubuntu-latest`; `uses:` steps skipped and the local
toolchain used (.NET SDK **11.0.101**, the workflow pins 10.0.405, which is not installed here; Node 24.14.1; Flutter 3.44.6);
host ports 5432/5433 changed to 55499/55500 in the copy because another local server holds 5432 (not ours, not touched);
`flutter pub get --offline`; **`npm ci` was not run**: the npm cache lacks `@types/google.maps-3.58.1` (a download, not done),
so the copy used the working tree's installed `node_modules`. *Corrected in the [next record](2026-12-15-local-safety-order-write-guard-and-pickup-source-fix.md): the claim
that this tree "differs from `package-lock.json`" was wrong; `npm ls --all` in `web_frontend/` exits 0. The `magic-string`
message came from the symlinked `node_modules` in the CI copy.* A real runner would install from the lockfile; that result
is unknown until the workflow runs there.

Not run: a GitHub-hosted runner, a real browser, devices, anything hosted. Mutation: the earlier gate mutations still apply;
the new layers are covered by direct negative tests (listener, cluster marker, guard rules).
