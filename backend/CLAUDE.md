# CLAUDE.md — SHAHM Backend

Start with [`docs/backend/README.md`](../docs/backend/README.md) and the approvals register, [`ARCHITECTURAL_DECISIONS.md`](../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md).

## Captain and Merchant directories (D-A119)

- **Order:** Captains by full name then user ID; Merchants by store name then branch ID; all ascending. Approved by the owner ([record](../docs/changes/2026-12-13-directory-name-order.md)). Never go back to registration order.
- **Collation:** use `TablePaging.NameCollation`. Do not rely on the database locale or sort names in C#.
- **Sequence:** authorization and filters in SQL, then the sort, then the page. At most 10 rows. `returnedCount` is the rows on the page; `total` is the filtered count.
- **Shared reads:** wallets, branch pickers and the capped `GET /admin/captains` and `GET /admin/merchants` use the same query as the directories. Change `DirectoryRowsAsync` or `PageRowsAsync`, never one caller.
- **Not covered:** the dispatch queue, registration review queue, order history and offer-candidate ranking keep their own order.
- **Tests:** `DirectoryNameOrderTests`, `CaptainDirectoryTests`, `AdminMerchantManagementTests`.

## Captain number (D-A120)

- `accounts.captains.captain_number` comes only from the column default (`accounts.captain_number_seq`). Never set or update it in code.
- `CaptainNumbers` is the only formatter and parser of `KP-0001`. Gaps are normal. Routes and permissions use the user ID.
- A new sequence or table needs its grant in `deploy/staging/runtime-grants.sql` in the same change.
- [Task record](../docs/changes/2026-12-13-admin-merchant-captain-number-password-ui.md).

## Governorates (D-A125)

- Migration `GovernorateCatalogueR9` seeds the twelve Jordanian governorates (`GovernorateSeed`) with fixed IDs and `reference.governorates.sort_order` 1–12. Only the migration sets `sort_order`; the API never does.
- Lists order by `sort_order` (seeded first), then by Arabic name. An Admin can still add, edit and stop governorates.
- [Task record](../docs/changes/2026-12-14-delivery-areas-governorates-live-integration.md).

## Operations (stabilization, 2026-12-15)

- **Runtime grants:** `deploy/staging/runtime-grants.sql` must let the API do every route as a non-owner login. `RuntimeGrantsTests` checks one path per module; run the whole suite as that login with `SHAHM_TEST_RUNTIME_ROLE=1`. Add a grant in the same change as a new table, sequence, `FOR UPDATE` lock or audit read.
- **Readiness:** `/health/ready` = connectivity + `SchemaReadinessHealthCheck` (migrations applied, grants present; cached after the first pass). `/health/live` never touches the database.
- **Telemetry:** `ShahmTelemetry` tags are fixed words only: never ids, coordinates, addresses, URLs or tokens. Order events and audit refusals are counted at commit (`CommittedEventsInterceptor`).
- **NuGet audit stays on:** fix an advisory by upgrading; never `NoWarn`/`WarningsNotAsErrors` for NU1901–NU1904. EF Core and its tool follow the Identity version (10.0.16); a version change rewrites the `product_version` literal in the reviewed idempotent SQL.
- **Rate limits are per process;** the connection pool is `Maximum Pool Size` in the connection string. Both in [`OPERATIONS.md`](../docs/backend/OPERATIONS.md).
- [Task record](../docs/changes/2026-12-15-stabilization-and-production-readiness.md).

## Corrections after Codex's review (2026-12-15)

- **D-P65 guard (D-A127, D-A128):** `RealOrderGate` allows order creation and progression only when every layer holds: Debug build, `Development`/`Testing`, `LocalSynthetic:Enabled=true`, no trusted proxies, loopback database, synthetic marker bound to the cluster (`COMMENT ON DATABASE … 'shahm-synthetic-v2:<db>:<system_identifier>'`), loopback listener, local request. These layers are evidence, not proof, of local execution (a same-machine header-stripping proxy passes the request layers); hosted servers are kept out by running Release builds only. Put `.RequireRealOrderGate()` and `ApiProblems.OrdersNotEnabled` on any new order-creating or order-advancing route; `RealOrderWriteGuard` refuses such writes in the persistence layer as well. Never add a switch, header or setting that bypasses a layer; enabling real orders needs D-P65 decided and owner approval. `scripts/real-order-gate-release.test.sh` proves the Release layer.
- **Over-privilege:** outside local development mode, readiness fails for a superuser, owner or privileged-role login (`SchemaReadinessHealthCheck.ExcessPrivilegesAsync`).
- **Local development mode (D-A128):** `LocalDevelopment.IsActive` = Debug build + `Development`/`Testing` + `LocalDevelopment:Enabled=true`. Only it serves Swagger UI/OpenAPI without a flag, makes the team gate optional, allows the `local-test` profile and tolerates an over-privileged login. Never key a relaxation on the environment name alone. `HostedConfigurationGuard` refuses to start a Debug build outside `Development`/`Testing`, local opt-ins on a Release build or hosted environment, `OpenApi:ServeBehindTeamAccess` in Production and non-HTTPS browser origins; add new unsafe settings there. HSTS is always on. Only `backend/Dockerfile` (Release) is deployable and no other Dockerfile builds Debug; `scripts/deploy-artifact-policy.test.sh` checks it, including the Debug launcher's effective loopback listener (`scripts/debug_launcher_policy.py` reads `debug-web.sh`, never runs it; `scripts/debug-launcher-policy.test.sh` holds the unsafe variants). Change the launcher and keep both passing; never run `debug-web.sh` as a test.
- **Pickup provenance (D-A128, R10):** every pickup write requires `source` (`PickupSources.Declarable`); both Google sources answer `403 pickup_source_not_permitted` while D-P65 is open; older points are `legacy_unknown`. Keep the CHECK `ck_merchant_pickups_source` and `PickupSources.All` equal.
- **Local-only and DB guard (D-A129):** local development mode also needs loopback-only listeners configured explicitly (`LocalDevelopment.ListenerRefusals`); consumers call `LocalDevelopment.IsActive(IServiceProvider)`. Migration R11 triggers refuse order work on unmarked databases (SQLSTATE `SH065` → `403 orders_not_enabled`); keep `OrderWriteRules` and the R11 trigger in step (`OrderWriteDatabaseGuardTests`) and never write order tables with `ExecuteUpdate`/`ExecuteDelete` or raw SQL (`OrderWritePathTests`). A pickup edit may omit `source` only for the unchanged stored point. **R12** (`OrderWriteGuardHardeningR12`) hardened the trigger: on an unmarked database only `OrderWriteRules.*MutableColumns` may change, through the allowed de-escalations; history refuses UPDATE/DELETE. Change the rules only in `OrderWriteRules` and a new migration together, never by editing an applied migration ([record](../docs/changes/2026-12-15-r11-database-write-guard-hardening.md)).
- **Deployment threat scripts:** `real-order-gate-release.test.sh` (Debug/Release × four environments), `real-order-gate-proxy-and-copy.test.sh` (copied database, same-machine proxies); both in CI. [Record](../docs/changes/2026-12-15-deployment-threat-model-and-pickup-provenance.md).
- **CI:** `.github/workflows/ci.yml` runs the normal and restricted suites, the Release gate proof and the backup fault harness on a throwaway PostGIS.
- **Readiness:** add every new privilege to `RuntimePermissionMatrix` and to `runtime-grants.sql` together (`ReadinessTests` keeps them equal).
- **Logs:** log route templates (`ShahmExceptionHandler.RouteLabel`) and trace ids; never a path, query, exception message or body.
- **Tests in runtime-role mode:** fixtures outside a request use the operator; every request must run as the runtime login (the factory checks `current_user`). After migration DDL in a test, call `ReapplyRuntimeGrantsAsync()`.
- **Backup check:** `scripts/backup-restore-check.sh` exits 0 only on identical copies; keep `scripts/backup-restore-check.test.sh` passing.
- [Record](../docs/changes/2026-12-15-corrective-stabilization-after-codex-review.md).
