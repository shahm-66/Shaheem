# Backend operations: health, telemetry, connections, limits, Maps and benchmarks

**Status on 2026-12-15, checked in the source and on disposable local databases only.** Nothing here is deployed. No hosted
monitoring, backup, alerting or scaling exists. Task record: [stabilization and production readiness](../changes/2026-12-15-stabilization-and-production-readiness.md).
Backups are in [`../database/BACKUP_AND_RESTORE.md`](../database/BACKUP_AND_RESTORE.md); data lifetimes in [`../database/RETENTION.md`](../database/RETENTION.md).

## 1. Health: liveness and readiness

| Endpoint | Checks | Cost per probe | Use it for |
|---|---|---|---|
| `GET /health/live` | Nothing: the process answers | None | Restart decisions. It never touches the database, so a database outage never restarts the API |
| `GET /health/ready` | `postgresql`: `CanConnectAsync` on every probe. `schema` (`SchemaReadinessHealthCheck`): every migration in this build is applied, and the API's own login holds **every** privilege in `RuntimePermissionMatrix` (each table operation, the eight audit columns, schema and sequence usage, and the functions its SQL calls) | Every 5 minutes at most: catalog queries only (no table read, nothing written). Between: one connection check | Traffic decisions (load balancer, deploy gate) |

- **Answer:** `200 Healthy` or `503 Unhealthy`, one word. The anonymous answer never says what failed.
- **The reason is in the log**, for example `Schema not ready: 1 migration(s) not applied, first 20261214145315_GovernorateCatalogueR9.` or `Runtime permissions missing: UPDATE on table tracking.captain_availability.` A missing schema usage is reported once, for the schema.
- **A pass is reused for 5 minutes** (`SchemaReadinessState.RecheckAfter`), then checked again; a failure is never cached. So a grant missing at start is never `Healthy`, and a grant revoked **after** a pass is reported within 5 minutes at most (until then it shows as failing requests). Pinned by `ReadinessTests`, which also revoke each required privilege one by one (corrected 2026-12-15, F2: the earlier check accepted "any SELECT or INSERT").
- **Over-privilege (F2, 2026-12-15; D-A128, D-A129):** outside local development mode (never by environment name alone), readiness also fails when the login holds object privileges beyond `runtime-grants.sql` (table DELETE/TRUNCATE/TRIGGER/REFERENCES, sequence rights, CREATE on an application schema or the database; directly, through a role or via PUBLIC; function EXECUTE is not compared because PUBLIC has it by default), and when the login is a superuser, can create roles or databases, has replication or row-level-security bypass, owns the database or an application schema or object, or is a member (directly or inherited) of a privileged predefined role (`pg_read_all_data`, `pg_write_all_data`, `pg_monitor`, …) or of any role that has one of these. Locally it is only logged, because Debug and the tests connect as the owner. A managed host that adds the login to its own admin role (Neon's `neon_superuser`, for example) is therefore refused until a dedicated runtime login is used.
- **The matrix equals `runtime-grants.sql`** (a test compares them), so readiness never asks for a privilege the login is not given, plus the functions (`st_makepoint`, `st_setsrid`, `st_x`, `st_y`, `reference.normalize_area_name`, `pg_advisory_xact_lock`, `hashtextextended`) that PostgreSQL lets `PUBLIC` execute.
- **At startup** nothing blocks: the API starts, `/health/live` is `200`, and `/health/ready` stays `503` until the database is reachable and migrated. Migrations are never run by the API (operator step).
- The first readiness pass logs `Readiness: every migration is applied …` and the connection budget line below.
- Both endpoints stay reachable without a team token in Staging (`TeamAccessMiddleware`).

## 2a. Real-order gate and hosted configuration (D-P65 open; D-A127, D-A128)

Order creation and progression (the five routes in [API contracts](API_CONTRACTS.md#403-orders_not_enabled)) need
**every** layer below; one failing layer answers `403 orders_not_enabled`, and the persistence backstop refuses the write
even outside the routes. At startup the API logs its build, environment and local development mode, and the gate logs its
failing static layers (`release_build`, `environment`, `opt_in`, `trusted_proxies`, `database_host`); each refused request
logs its layers (`listen_address`, `remote_address`, `host_header`, `proxy_headers`, `database_marker`). No layer reads
anything the caller sends.

| Layer | Holds when | Defeats |
|---|---|---|
| Build | Debug build (`#if DEBUG`, fixed at compile time) | Any Release image, whatever environment or setting it is given |
| Environment | exactly `Development` or `Testing` | Production, Staging, any other or lower-case name |
| Opt-in | `LocalSynthetic:Enabled` is exactly `true` (case-insensitive); missing or other = off | Accidental `Development`/`Testing` |
| Trusted proxies | `Network:TrustedProxies` empty | Forwarded headers rewriting the client address |
| Local database | every host is loopback or a Unix socket | Any managed or remote database reached by its own address |
| Synthetic marker | `COMMENT ON DATABASE <db> IS 'shahm-synthetic-v2:<db>:<system_identifier>'` (from `pg_control_system()`); only the owner can set it | Pointing a local build at a real database; a dump of a synthetic database restored in **another** cluster (a hosted copy), even with `pg_dump --create`, which carries the comment |
| Local listener | every address the server listens on is loopback | A Debug image in a container (it listens on all interfaces) |
| Local request | socket peer loopback, `Host` loopback, no `Forwarded`/`X-Forwarded-*`/`X-Real-IP`/`Via`/CDN client-IP headers | PaaS routers, ordinary reverse proxies, Docker port mapping |

**These layers are evidence, not proof, of local execution.** Tested residuals (`scripts/real-order-gate-proxy-and-copy.test.sh`):
a proxy on the same machine that strips every forwarding header and rewrites `Host` to loopback passes the request layers
(order `201` in the test); a loopback database can be a tunnel to a remote one; a *physical* copy of the cluster (same
system identifier) keeps a valid marker. Each needs a Debug build, the explicit local opt-ins and a database deliberately
marked in that cluster. What keeps hosted servers out is the deployment policy below: they run Release builds.

**Deployment policy (D-A128).** Only Release artifacts are deployable: `backend/Dockerfile` publishes `-c Release`, and no
other Dockerfile in the repository builds Debug. The Debug launcher (`debug-web.sh`) runs the API on the host with
`dotnet run --no-launch-profile` and `ASPNETCORE_URLS=http://localhost:5149` (D-A129); the former Debug image
`scripts/Dockerfile.debug` had no user after that change and was retired on 2026-12-18. No workflow or deployment
configuration may name a Debug Dockerfile or the Debug launcher. At startup the API refuses to run
(`HostedConfigurationGuard`) when:

| Refused configuration | Why |
|---|---|
| A Debug build serving network traffic outside `Development`/`Testing` | A Debug artifact never serves a hosted environment (the in-memory test server, which has no listener, is the only exception) |
| `LocalDevelopment:Enabled` or `LocalSynthetic:Enabled` set on a Release build or outside `Development`/`Testing` | A local opt-in on a hosted server is a mistake to stop loudly |
| `OpenApi:ServeBehindTeamAccess` in Production | No hosted API description in Production |
| A non-HTTPS `Auth:Browser:AllowedOrigins` entry outside local development mode | Hosted browsers are HTTPS only |

`scripts/real-order-gate-release.test.sh` runs the same source as Debug and Release in all four environments with and
without the opt-ins (13 runs); `scripts/deploy-artifact-policy.test.sh` checks the repository policy and runs the built
deploy image (`Build Release`, `release_build` refusal, refused start with the opt-ins in every environment). Its
repository part also checks the Debug launcher's **effective** listener with `scripts/debug_launcher_policy.py`, which
reads the launcher and never runs it: one host `dotnet run` with `--no-launch-profile` and no `--urls`; every
`ASPNETCORE_URLS` address loopback and resolved from literals in the launcher (a value taken from the caller's environment
or a command substitution fails); no `*_PORTS`, `DOTNET_URLS` or `Kestrel__*` override; a local environment; no listener in
the loaded `appsettings`; Docker for PostGIS only, published on `127.0.0.1`, no image build and no other container
started. `scripts/debug-launcher-policy.test.sh` proves it rejects 19 unsafe variants made in temporary copies. Machine-local
configuration the launcher cannot see (user secrets, the caller's shell) stays covered by the API itself: it refuses to
start with a non-loopback or unspecified listener and stops when bound beyond loopback.

**Database-side guard (D-A129, migration R11).** The persistence interceptor sees EF saves only, so it is not a database
boundary. R11 adds triggers that refuse creating or advancing order work (inserts, acceptance, arrival, offers, progress
events, re-targeted assignments) on any database not marked synthetic in its own cluster, whatever writes it: EF, bulk
`ExecuteUpdate`, raw SQL, the runtime login or the owner (only an owner or superuser could disable the trigger; the runtime
login cannot). The API answers that refusal (`SH065`) as `403 orders_not_enabled`. Cancelling and expiry stay allowed. The
EF backstop now also refuses modifications that advance orders, and a source scan forbids bulk or raw writes to the order
tables in the API. The database only knows the marker layer; on a marked local database the API's other layers apply.
**R12 hardening ([record](../changes/2026-12-15-r11-database-write-guard-hardening.md)):** an UPDATE may change only the de-escalation columns (order `status`, `updated_at`, `cancelled_at`;
offer `status`, `responded_at`, `withdrawn_at`; assignment `ended_at` from null, once); the trigger compares the whole row, so
snapshots, ownership, customer data and arrival are immutable. Cancellation needs a cancellable status and no arrival
(D-A91); offers close only from `open`; order history refuses UPDATE and DELETE for every login. R12 is additive (R11 is
already on the Debug database); apply it like any reviewed migration.

**Local development mode (D-A128, D-A129)** = Debug build + `Development`/`Testing` + `LocalDevelopment:Enabled=true` +
**loopback-only listeners configured explicitly** (`ASPNETCORE_URLS` or `Kestrel:Endpoints`; `HTTP_PORTS`, all-interface or
LAN addresses, or no listener configuration fail it, and with a local opt-in the API refuses to start). After start the
bound addresses are checked again; a local run bound beyond loopback stops. It is set
in `launchSettings.json`, `debug-web.sh` and the test factory. The environment name alone relaxes nothing:

| Control | Local development mode | Any other run (Release build, no opt-in, Staging, Production) |
|---|---|---|
| Swagger UI `/swagger` | served | never served (`404`) |
| OpenAPI `/openapi/v1.json` | served | only with `OpenApi:ServeBehindTeamAccess=true` behind the team gate; refused at startup in Production |
| Team access gate | optional | required (startup fails without `TeamAccess:Members`), except Production, whose public access model is an open owner decision |
| HSTS | on (loopback hosts excluded by the middleware) | on; the header is sent on HTTPS answers |
| `local-test` auth profile | allowed | refused at startup |
| Over-privileged runtime login | logged | readiness `503` |

**Enabling orders locally:** a Debug build run on the host (`dotnet run`), `ASPNETCORE_ENVIRONMENT=Development`,
`LocalDevelopment__Enabled=true`, `LocalSynthetic__Enabled=true`, `ConnectionStrings__Shahm` with `Host=127.0.0.1`, the API
listening on loopback only, and, as the database owner, the v2 marker on a new throwaway database that holds synthetic data
only. The integration tests do this for every test database.

**Debug environment:** the owner decided (D-A128) that `shahm_debug_r7` is **not** marked and stays untouched. The Debug API
reaches it as `Host=postgres`, listens on all interfaces inside its container and receives requests through Docker's port
mapping, so once rebuilt with this code it cannot create or advance orders. `debug-web.sh` now passes
`LocalDevelopment__Enabled=true` (without it a rebuilt Debug API would require team tokens); it also applies every reviewed
migration on start, so its next run would apply R10 to the Debug database. Do not run it until that is approved.

## 2. Runtime database login

[`backend/deploy/staging/runtime-grants.sql`](../../backend/deploy/staging/runtime-grants.sql) now covers every implemented route (R1–R9, C1, C2). It was derived from the running API, not from schema names:

1. `RuntimeGrantsTests` runs one real path of every module as a login that holds **only** that file, and checks that the login cannot run DDL, change or delete audit rows, read the audit's subject/session/reason, change the order history or ledger, reset a sequence, or truncate.
2. `SHAHM_TEST_RUNTIME_ROLE=1 dotnet test tests/Integration` runs the **whole suite** that way: every API request (second hosts included) uses the runtime login, while fixtures, assertions and migration DDL use the operator; after a migration test recreates tables the operator re-applies the shipped grants. Each request's `current_user` is observed and a host fails if any request ran as anything else. Result 2026-12-15 (corrected, F4): **382 of 382 passed; 3,760 requests on 127 hosts all ran as the runtime login**; 4 could not be read (database deliberately unreachable). `SHAHM_TEST_IDENTITY_SUMMARY=<file>` writes the per-host counts.

What changed (2026-12-15): `orders` and `dispatch` schemas; the four order tables, offers, registration requests and latest locations; `orders.order_number_seq`; `UPDATE` on `tracking.captain_availability` (the availability switch locks its row, missing since R5); `SELECT` on eight audit columns for the price-copy history; read-only `__ef_migrations_history` for readiness. `UPDATE` on a table also covers the `SELECT … FOR UPDATE` locks the API takes.

## 3. Telemetry (vendor-neutral, nothing exported yet)

The API publishes `System.Diagnostics.Metrics` instruments. Nothing is sent anywhere until an operator attaches a collector (for example `dotnet-counters monitor --process-id <pid> --counters Shahm.Api,Microsoft.AspNetCore.Hosting,Npgsql`). With no collector the instruments cost nothing and never stop the API.

| Need | Instrument | Tags |
|---|---|---|
| HTTP count, status, latency per endpoint | `http.server.request.duration` (ASP.NET Core) | `http.route` = the **template** (`/api/v1/captain/offers/{offerId}/accept`), method, status |
| Database time, failures, pool pressure | `Npgsql` meter: command duration, connections in use / idle / max, pending connection requests | data source |
| Offer lifecycle | `shahm.order.events` | `shahm.event`: `offered_privately`, `offer_expired`, `offer_accepted`, `pickup_arrived`, `order_cancelled`. Counted **at commit**: a rolled-back or replayed command counts nothing. Refused acceptances (`offer_unavailable`, `captain_not_eligible`) show as `409` on the accept route |
| Authentication and authorization failures | `shahm.audit.refusals` (committed audit rows that are not a success) plus `401`/`403` on `http.server.request.duration` | `shahm.audit_event` (audit type), `shahm.outcome` |
| GPS reports | `shahm.location.reports`, `shahm.location.report.duration` | `shahm.result`: `stored`, `ignored`, `invalid`, `not_captain` |
| Google address lookups | `shahm.address.lookups` | `shahm.outcome`: `answered`, `unavailable`, `quota_exhausted`, `failed` |
| Start, stop, readiness | Logs: `Microsoft.Hosting.Lifetime`, the readiness lines in §1 | — |
| Correlation | Each request has a W3C trace id; problem answers carry `traceId`; Npgsql database spans join the request's trace when a tracer listens | — |

**Exception logs (corrected 2026-12-15, F6):** an unexpected failure is logged with the **route template** (`/api/v1/admin/orders/{orderRef}/private-offer`), the trace id (also the problem body's `traceId`), the exception types, a PostgreSQL error's SQLSTATE and constraint name, and the stack frames. Never the path, the query string, the exception message (it can hold key values) or any body. EF Core's own failure events (which print the message) are switched off for the same reason. Request lines (`Microsoft.AspNetCore`, raw paths at Information) and SQL command text stay at Warning in `appsettings.json`. Tested by `ExceptionLogRedactionTests` with database errors carrying synthetic order, Captain and Merchant ids.

**Privacy and cardinality rule (tested, `TelemetryTests`):** SHAHM tags are fixed lower-case words only. Never a user, order, offer or session id, a coordinate, an address, a raw URL, a token or a body. Logs never carry passwords, tokens, cookies or authorization headers (existing tests plus the telemetry flow check).

**Not available until the owner chooses a collector:** an OTLP exporter (`OpenTelemetry.Exporter.OpenTelemetryProtocol` plus the hosting package, not added), traces export, dashboards, alerting, error tracking, log shipping. Structured JSON console logs need only configuration: `Logging__Console__FormatterName=json`. Proposed log and telemetry retention: 14 days for request logs, 90 days for metrics; access limited to the operators; **owner decision**.

## 4. Connection budget

Every API instance has one Npgsql pool per connection string. Its size is the connection string's `Maximum Pool Size` (default **100**). The rule:

```text
(API instances × Maximum Pool Size) + worker pools (none today) + migration/admin/monitoring reserve ≤ database connections for this login
```

- **Configuration:** set `Maximum Pool Size` in `ConnectionStrings__Shahm` (environment). No other setting exists or is needed.
- **Startup check:** after the first readiness pass the API compares its pool with `max_connections` minus the reserved slots and with the login's own `rolconnlimit`, and logs a **warning** when this one instance could exhaust them (`Connection budget: this instance's pool may open 100 but the database accepts 97 …`). It never fails readiness.
- **Safe single-instance baseline** (to be confirmed with the chosen tier): one instance, `Maximum Pool Size` no more than the tier's limit minus about 10 for migration, admin and monitoring.
- **Before a second instance:** the tier's connection limit and whether a pooler sits in front (PgBouncer in transaction mode ignores session state; Npgsql's defaults are compatible), divide the budget, and solve §5.

## 5. Rate limits are per process

Sign-in (per IP, per username), refresh, registration, registration status and point-address lookups use in-memory .NET rate limiters. Each API process counts alone, so **N instances allow N times each limit** (`RateLimitScopeTests` runs two processes on one database). The account lockout (failed attempts) is stored in the database and stays shared.

Until a single shared limiter exists (a gateway or a distributed limiter, chosen with the hosting decision), the limits are a **single-instance** protection, not a global security boundary. No Redis is added for this.

## 6. Measured database paths (disposable, emulated; indicative only)

Environment: macOS arm64; PostgreSQL 18.6 + PostGIS 3.6.4 in `postgis/postgis:18-3.6` **amd64 under emulation** (no arm64 image is published); API Release build on the host; loopback. These are not capacity figures.

| Path | Statements | Result | Decision |
|---|---|---|---|
| Delivery Areas directory, 50,002 orders, 26 records, concentrated vs distributed, vacuumed vs not | 4 | Row statement median 5.0–12.2 ms (correlated counts) vs 6.8–17.3 ms (grouped page-ID count), identical rows. Endpoint p50 3.9–8.2 ms, p95 6.0–11.6 ms | Keep the correlated counts: the grouped form read fewer buffers on unvacuumed distributed data (1,840 vs 10,768) but was never faster. Both use `ix_orders_destination_area_id`; no index added |
| Session check (every protected request), 100,005 sessions | 1 | Key lookups only, 9 buffer hits, warm planning 0.1–0.2 ms, execution ~0.03 ms | Unchanged: immediate revocation kept; no cache |
| Captain location report | 3 → **2** for a stored sample | Upsert now returns `received_at`; a repeat still reads the row back (keeps concurrent first reports answering 200). p50 2.11–2.23 → 1.77–1.84 ms | Changed (2026-12-15) |
| Offer candidates (haversine over all Captains in SQL) | 1 ranking | 2,002 Captains: p50 8.6 ms, p95 11.3; 12,002 Captains: p50 38.5 ms, p95 41.8 | Unchanged (Admin action; list shows every Captain with distance, so a radius prefilter would change the result). **Reconsider** when Captains exceed ~10,000 or the endpoint's p95 passes 100 ms in production telemetry, and before automatic rounds (D-P46). A PostGIS prefilter needs a proof that it can never drop a candidate the approved rule would rank |

## 7. Google Maps usage, keys and cost controls

| Code path | What it calls | Billable SKU (Google Maps Platform) | Key |
|---|---|---|---|
| Web `GooglePickupMap` (`useGoogleMap`) on pickup and external-delivery screens | Maps JavaScript API map load | Dynamic Maps, per map load | Browser key `VITE_GOOGLE_MAPS_API_KEY` |
| Web `googlePlaces.ts` search (350 ms debounce, session token) | `AutocompleteSuggestion.fetchAutocompleteSuggestions` | Autocomplete requests (session usage) | Browser key |
| Web place selection | `place.fetchFields(['location'])` | Place Details Essentials (ends the session) | Browser key |
| Backend `POST /admin/point-address-lookups` (tap → address) | Geocoding API (reverse, Arabic, JO) | Geocoding | Server key `Maps:GeocodingApiKey`, never sent to a browser or the app |
| Flutter «فتح في خرائط Google» | `google.navigation:` / `comgooglemaps://` URLs | None (opens the Google Maps app) | No key |
| Demo screens | OpenStreetMap / Photon | None | — |

- **Keys:** the server key exists only in backend configuration. The browser key is public by nature (it is in the built bundle), so it must have **HTTP-referrer restrictions** (the real Admin origins only) and **API restrictions** (Maps JavaScript API and Places API (New) only). The server key needs **API restriction** to Geocoding and, where the host has fixed egress addresses, **IP restriction**. Verify both in the Google Cloud console; this repository cannot.
- **Cost controls checklist (owner, in the billing project):** a budget with alert thresholds at 50/90/100 %; per-API **quotas** (requests per day) on Geocoding, Places and Maps JavaScript set from the expected volume; a usage dashboard per SKU; key restrictions above. A budget alert does **not** stop charges; only quotas cap usage.
- **Tests never call Google** (`Maps:GeocodingApiKey` is empty in every test; quota, timeout and refusal paths use a fake Google HTTP handler in `PointAddressTests`).
- The production billing project, its quotas and key restrictions are **pending the owner** (hosting decision, D-P67).

## 8. Benchmarks (plan; not yet run on native or production-like hardware)

Tools in [`backend/scripts/bench/`](../../backend/scripts/bench): `seed-orders.sql` (50,000 orders, concentrated or distributed over 26 areas), `seed-captains.sql` (N Captains with sessions, wallets and fixes), `run-api.sh` (Release API against a disposable database, random keys, no user secrets), `directory_client.py` and `location_client.py` (loopback timings, synthetic test credentials never printed), `area_count_ab.py` (SQL A/B with plans). Every script refuses the Debug container and database.

Still required before any capacity statement:

1. A **native** PostgreSQL/PostGIS (arm64 host, or an x86 host for the amd64 image) sized like the chosen tier.
2. **Read and mixed workloads** with independent authenticated Captains (one session each) reporting every 30 s, Admin/Merchant reads, and order creation, offer and acceptance.
3. A **soak** of at least 1 hour after a separate warm-up.
4. Record p50/p95/p99, throughput, error rate, CPU, memory, connections in use and pool waits, query time, locks, buffer hits/reads, WAL volume, temp spills and payload sizes.
5. Report results as measurements of that environment, never as a user capacity.
