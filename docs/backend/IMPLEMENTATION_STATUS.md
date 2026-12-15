# Backend implementation status

**Git state (2026-12-14):** the latest Backend changes, through D-A124, are committed in `723fcd3`; earlier work is in [earlier commits](../changes/2026-12-14-documentation-status-and-history-corrections.md#1-baseline). The documentation corrections to this page and related pages are committed in `85b47c7`. Both are on GitHub in `merge/yousef-omar` ([check](../changes/2026-12-14-git-status-after-documentation-push.md)). "Local/test" means it ran only on local and disposable databases. **Nothing is deployed.**

**2026-12-14: Delivery Areas hard record pagination.** Directory items are flat records with scalar parent context (`parentAreaNameAr`, `parentAreaIsActive`); the separate parent list is gone. **357 passed**. Local, **uncommitted**. [Task](../changes/2026-12-14-delivery-areas-hard-record-pagination-and-self-contained-preview.md).

**2026-12-14: Delivery Areas page size counts records; preview carries its display data.** The directory returns at most ten area and subdivision records per page in tree order, with the context of a continued area; the bundle preview adds `existingIsActive`, `matchedAreaName` and `aliasOwners`. **357 passed**. Local, **uncommitted**. [Task](../changes/2026-12-14-delivery-areas-data-boundary-and-preview-efficiency.md).

**2026-12-14: paged Delivery Areas table.** New `GET /admin/areas/directory`: at most ten top-level areas per page, each with its subdivisions, server-side search and filters. **355 passed**. Local, **uncommitted**. [Task](../changes/2026-12-14-delivery-areas-pagination-and-async-state-corrections.md).

**2026-12-14: Delivery Areas and governorates (D-A125).** Migration `GovernorateCatalogueR9` adds `reference.governorates.sort_order` and seeds the twelve Jordanian governorates; existing ones with the same name keep their ID. The governorate list follows that order. `AdminAreaDto` adds `merchantCoverageCount` and `orderCount`, read in the same statement. No new route. **352 passed**. Local, **uncommitted**. [Task](../changes/2026-12-14-delivery-areas-governorates-live-integration.md).

**2026-12-14: architecture audit, internal moves only.** The orderability rule moved from `PricingEndpoints` to `MerchantOrdering`; the Captain and Merchant order views moved from their endpoint classes to `CaptainOrderViews` and `MerchantOrderViews`. Routes, payloads, SQL and rules are unchanged. New `ArchitectureBoundaryTests`. **345 passed**. Local, **uncommitted**. [Task](../changes/2026-12-14-architecture-separation-audit.md).

**2026-12-13: point address lookup (D-A124).** `POST /admin/point-address-lookups` asks Google Geocoding v4 for the address of a tapped point. New module `Locations`, new setting `Maps:GeocodingApiKey`, no table or migration. **344 passed**. Local/test, in `723fcd3`. [Task](../changes/2026-12-13-point-address-lookup.md).

**2026-12-13: location contracts (D-A123).** `pickup` in the Captain order is `null` when the stored point cannot be used; an empty point caused a 500 before. `/api/v1` answers send `no-store`. No route or migration. **315 passed**. Local/test, in `723fcd3`. [Task](../changes/2026-12-13-google-maps-audit-and-navigation.md).

**2026-12-13: permanent Captain number (D-A120).** Migration `CaptainNumberR8` adds `accounts.captains.captain_number` and its sequence, with a backfill. Admin Captain list and detail return `KP-0001`, and the directory finds a Captain by exact code. The Merchant directory reports `provisioningEnabled`. Full suite **311 passed**. Local/test, in `52c4ba0`. [Task](../changes/2026-12-13-admin-merchant-captain-number-password-ui.md).

**2026-12-13: account directories sort by name (D-A119).** Captains by full name then user ID, Merchants by store name then branch ID, with the `ar-x-icu` collation. The wallet list, branch pickers and capped older lists share the same queries. No route, migration or index. Full suite **301 passed**. Local/test, in `52c4ba0`. [Task](../changes/2026-12-13-directory-name-order.md).

**2026-12-13: one-statement candidates and one-area pricing reads.** The candidate page and its counts come from one SQL statement. Quotes, order creation and a price save read one area. No route, migration or index. Full suite **299 passed**. [Task](../changes/2026-12-13-query-search-and-sessions.md).

**2026-12-13: smaller Admin reads.** Three new read routes (registration count, Merchant summary, orderable areas), candidate ranking in PostgreSQL and a smaller candidate payload. No migration or index. Full suite **289 passed**. Local/test, in `52c4ba0`. [Task](../changes/2026-12-13-api-efficiency-reads.md).

**2026-12-13: Admin Captain eligibility read and the route permission matrix.** One new read route, no schema change, no authorization gap found. Local/test, in `52c4ba0`. [Task](../changes/2026-12-13-admin-captain-management.md), [matrix](AUTHORIZATION_MATRIX.md).

**2026-12-13: the password symbol is now `_` (D-P53).** The missing-symbol code is `password_missing_underscore`. Local/test, in `52c4ba0`. [Task](../changes/2026-12-13-password-underscore-correction.md).

**2026-12-12: password policy (D-P53, D-A118) and Slice C/R7 review fixes.** Local/test, in `52c4ba0`. [Policy](../changes/2026-12-12-password-policy-and-confidentiality.md), [review fixes](../changes/2026-12-12-slice-c-r7-review-fixes.md). The 2026-12-13 documentation task changed no Backend code ([record](../changes/2026-12-13-password-review-docs-and-diagrams.md)).

**2026-12-11: Slice C (C1, C2) and R7 (D-A116, D-A117)** are implemented locally with test orders only. In `52c4ba0`. [Task record](../changes/2026-12-11-slice-c-r7-implementation.md).

- **Migrations:** `DispatchPrivateOfferC1`, `OrderArrivalCancellationC2` and `OrdersAdminExternalR7`. The schema now has 32 tables.
- **C1 private offers:**
  - The shared Admin queue and two-minute private offers.
  - Eligibility is checked at offer and at acceptance.
  - Captain availability, location, offers, acceptance and the active order.
- **C2:** first arrival and Merchant cancellation, under the same order lock.
- **R7:**
  - The Admin quote and the external order.
  - A quote is usable only by the account that issued it.
  - Text is counted in code points.
  - The exact destination goes to the assigned Captain after pickup.
- **Still open:** D-P59.
- **Not built:**
  - Pickup and delivery transitions, public rounds, the outbox, realtime and background expiry.
  - A single-order Admin read.

**2026-12-09 — D-A110:** migration `FinanceRechargeMethodOptionalR6` makes the recharge `transferMethod` optional (NULL when absent; known values still validated; `transfer_method_required` removed). Local/test, in `05195c3`. [Task](../changes/2026-12-09-admin-wallet-write-controls.md).

**2026-12-09 — D-A109** covers recharges above 5.000 JOD, manual debits into negative balance and a new-work threshold. The Finance slice is **implemented and reviewed in local/test, in `019b611`**: migration `FinanceWalletR5`, `POST /admin/captains/{id}/recharges` and `/debits`, the server rule and lockable eligibility check, and `walletAllowsNewWork` on the Admin Captain reads. Dispatch enforcement followed with C1 (2026-12-11). [Decision and implementation scope](../changes/2026-12-09-captain-wallet-policy.md) · [Final verification](../changes/2026-12-09-captain-wallet-policy.md#codex-final-verification-2026-12-09).

The sections below were first written on 2026-12-05 at `488c579` and extended since. Git states were corrected on 2026-12-14. Test counts below are **dated evidence** from [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

## What is where

| Location | Git state | What it is |
|---|---|---|
| `backend/shahm/` (R1) | **Tracked**, committed in `488c579` | The single ASP.NET Core Web project (`net10.0`): authentication and Admin account lifecycle R1 |
| `backend/tests/Integration/` | Tracked | `Shahm.IntegrationTests` (xUnit v3, Microsoft.Testing.Platform) against real disposable PostgreSQL; each test class gets a fresh migrated database |
| Staging work | Tracked, since `4cf748c` | Files: `Platform/Hosting/TeamAccess.cs`, `appsettings.Staging.json`, `backend/Dockerfile`, `backend/.dockerignore`, `backend/deploy/staging/runtime-grants.sql`, `backend/scripts/team-access-token.sh`. Changes to `AuthOptions.cs`, `BootstrapAdminCommand.cs`, `ShahmApplication.cs`, `ApiProblems.cs`, `Program.cs`, `shahm.csproj` and the test infrastructure. Task: [`../changes/2026-12-05-render-staging.md`](../changes/2026-12-05-render-staging.md) |
| R2 backend slice | Tracked, since `4cf748c` | Modules `Catalogue`, `Pricing`, the `Accounts` Merchant and Captain features, Identity rename support, migration `20261205130632_CatalogueMerchantsPricingR2` with its reviewed SQL, `Platform/Hosting/RequestHelpers.cs`, new integration test classes (`CatalogueTests`, `MerchantTests`, `PricingTests`, `CaptainAdminTests`, `MigrationTests`). Task: [`../changes/2026-12-05-backend-implementation-r2.md`](../changes/2026-12-05-backend-implementation-r2.md) |
| `backend/tests/Architecture/` | Tracked (`.gitkeep`) | Empty. The first boundary check, `ArchitectureBoundaryTests`, lives in `tests/Integration/` (2026-12-14, local, uncommitted) |
| `backend/shahm/docs/` | Tracked | R4.1 design handoff package (reference only; `SHA256SUMS.txt`) |
| `shahem/` | **Untracked nested Git repository** | Separate console project (`shahem_backend`, prints "Hello, World!"). Preserved unchanged; not the backend starting point |

## Verified implementation boundary

**Auth R1 (implemented source + local runtime evidence):**
- **Routes:**
  - `POST /api/v1/auth/login`, `/refresh`, `/logout` and `GET /api/v1/auth/me`.
  - `POST /api/v1/admin/captains` (since D-A103 registered only as the operator/test path: `local-test`, or Staging with its provisioning authorization).
  - `POST /api/v1/admin/accounts/{userId}/password-reset` and `/status`.
  - [Contract](API_CONTRACTS.md#implemented--authentication-and-admin-accounts-r1).
- **Support writes and ports:** creating a Captain also writes `accounts.user_profiles`, `accounts.captains`, `auth.username_reservations`, `finance.wallets` (0 fils), `tracking.captain_availability` (unavailable), `system.audit_events` and `system.idempotency_records`. The ports are listed in [`ARCHITECTURE.md`](ARCHITECTURE.md#module-ownership-and-current-state).
- **Offline command** `bootstrap-admin`.
- **Database:**
  - EF migration `20261204204606_AuthIdentityR1`: **16 application tables** (12 R1/business tables including the proposed `auth.username_reservations`, plus 4 Identity framework tables), plus the history table `system.__ef_migrations_history`.
  - Reviewed idempotent SQL is in `backend/shahm/Platform/Persistence/Migrations/sql/`.
  - Details: [`../database/SCHEMA.md`](../database/SCHEMA.md#implemented-subset--migration-authidentityr1-2026-12-04-localtest).
  - Applied only to disposable local databases and the local Staging rehearsal. No hosted database exists.

**R2 (implemented source + local tests, 2026-12-05):**
- **Routes:** governorates, areas and area bundles (preview/commit); Merchant categories (read); Merchants (list, detail, create behind its gate, edit, pickup); per-Merchant pricing, coverage and price copy (preview/commit); Captain list, detail, profile edit and rating; own reads `GET /merchant/account`, `GET /merchant/destinations`, `GET /captain/profile`. [Contract](API_CONTRACTS.md#implemented--catalogue-merchants-pricing-and-captain-administration-r2).
- **Database:** migration `20261205130632_CatalogueMerchantsPricingR2`: +7 tables (23 application tables), PostGIS, area-name normalization function, single-level trigger, seeded categories. [Schema](../database/SCHEMA.md#implemented-subset--migration-cataloguemerchantspricingr2-2026-12-05-localtest). Applied only to disposable local databases (PostgreSQL 18.6 + PostGIS 3.6.4 in Docker).
- Merchant sign-in is now testable locally: a Merchant account can be created in `local-test`.

**R3 (implemented source + local tests + live local acceptance, 2026-12-06, D-A103):**
- **Routes:** `POST /api/v1/captain/registration-requests`, `GET …/{requestId}/status` (anonymous; proof), `GET /api/v1/admin/captain-registration-requests`, `POST …/{requestId}/approve` and `/reject`. [Contract](API_CONTRACTS.md#implemented--captain-self-registration-and-admin-review-r3-d-a103). Mapped in `local-test` (and outside Staging with the D-P45 reference); not under `staging`.
- **Database:** migration `20261206092118_CaptainRegistrationR3`: +1 table (24 application tables). [Schema](../database/SCHEMA.md#implemented-subset--migration-captainregistrationr3-2026-12-06-localtest).
- **Clients:** the Flutter app (registration form, secure-stored proof, waiting screen) and the React Admin review screen call these routes when configured (`SHAHM_API_BASE_URL` / `VITE_SHAHM_API_BASE_URL`). [Task record](../changes/2026-12-06-captain-registration-review.md).

**R4 (implemented source + local tests + live local run, 2026-12-06, D-A104–D-A106):**
- **Routes:** `POST /api/v1/merchant/delivery-quotes`, `POST /api/v1/merchant/orders` (idempotent), `GET /api/v1/merchant/orders`, `GET /api/v1/merchant/orders/{orderRef}`, `GET /api/v1/captain/orders/{orderRef}` (active assignment only); `userNumber` on the own Merchant account and Captain profile. [Contract](API_CONTRACTS.md#implemented--merchant-orders-honored-quotes-and-display-numbers-r4-d-a104d-a106).
- **Database:** migration `20261206170449_OrdersR4`: +3 tables (27), `auth.users.user_number`. [Schema](../database/SCHEMA.md#implemented-subset--migration-ordersr4-2026-12-06-localtest).
- **Clients:** the live React Merchant portal (`/merchant/live/*`) creates and lists orders. At that date Flutter did not call the Captain order route; it does since C1 (2026-12-11). [Task record](../changes/2026-12-06-merchant-slice-b.md).
- **Setting:** `Orders:QuoteLifetimeMinutes` (default 15, 1–1440, validated at start; provisional).

**Admin Merchant management (implemented source + local tests + live local run, 2026-12-08):**
- **Routes:** `GET /api/v1/admin/merchants/directory` (search, filters, stable paging), `PUT /api/v1/admin/merchants/{id}/username` (gated like Merchant creation), `GET /api/v1/admin/merchants/{id}/orders`, `GET /api/v1/admin/merchants/{id}/pricing/copy-history`.
- **Changed:** labels and order totals on `AdminMerchantDto`; the optional `expectedUpdatedAt` guard on the profile edit; the pickup edit creates a missing pickup; price copy `mode` (`overwrite` default, `fill_missing`).
- **Orders contract:** `IMerchantOrderReader` (`MerchantOrderReader`), which provides grouped counts and paged branch orders.
- **No migration.** [Contract](API_CONTRACTS.md#implemented--admin-merchant-management-2026-12-08), [task record](../changes/2026-12-08-admin-merchant-management.md).

**Server pagination (D-A119, 2026-12-13, local, in `52c4ba0`):** ten rows per live table request, through `Platform/Paging/TablePaging.cs`. Five new `…/directory` reads; the older array routes return their first ten rows. No migration. [Task](../changes/2026-12-13-server-table-pagination.md).

**Slice C and R7 (2026-12-11, local, in `52c4ba0`):** see the summary at the top and the [contract](API_CONTRACTS.md#slice-c-private-dispatch-d-a117-implemented-locally-2026-12-11).

**Not built:** public dispatch rounds, order transitions after arrival, completion commission, scheduled orders and commitments, the Admin live map, realtime/outbox/background jobs, generated clients (R2 task record slices 3–6, with their blocking decisions). `accounts.captains.work_governorate_id` is guarded (no approved rule).

**Staging:**
- Prepared and **rehearsed locally** on 2026-12-05: container in `Staging`, local PostgreSQL, restricted runtime role, two team tokens.
- The files are committed since `4cf748c`. **Not deployed.** Hosted verification on Render/Neon is pending the owner's authorizations and accounts ([`STAGING_RENDER.md`](STAGING_RENDER.md)).

**Client integration (2026-12-13).**
- **Flutter** (with `SHAHM_API_BASE_URL`): registration, sign-in and session, rating, availability, foreground location, private offers, active order, arrival. See [mobile status](../frontend/mobile/INTEGRATION_AND_STATUS.md).
- **React** (with `VITE_SHAHM_API_BASE_URL`): the live Admin area and the live Merchant portal. Other screens are the browser demo. See [web status](../frontend/web/IMPLEMENTATION_STATUS.md).
- First wiring notes: [R1 frontend impact](../changes/2026-12-04-auth-identity.md#frontend-impact-frontend-folders-were-not-changed).

## Operations (2026-12-15, local, uncommitted)

**R11 write guard hardening ([record](../changes/2026-12-15-r11-database-write-guard-hardening.md), migration R12):** on an unmarked database the trigger and `OrderWriteRules` allow only the de-escalation columns (order `status`/`updated_at`/`cancelled_at`, offer `status`/`responded_at`/`withdrawn_at`, assignment `ended_at` once); snapshots, ownership and arrival are immutable; cancellation follows D-A91; event history refuses update and delete. No table or column change. Backend 494/494 normal and restricted.

**Local safety and order write guard ([record](../changes/2026-12-15-local-safety-order-write-guard-and-pickup-source-fix.md), D-A129):** listener-aware local development mode; R11 database triggers refuse order work on unmarked databases; EF backstop covers modifications; readiness reports object privileges beyond the grants file; pickup edits may omit `source` only for the unchanged point.

**Deployment threat model and pickup provenance ([record](../changes/2026-12-15-deployment-threat-model-and-pickup-provenance.md), D-A128):** `LocalDevelopment` mode (Debug + `Development`/`Testing` + explicit opt-in) replaces every environment-name relaxation (Swagger/OpenAPI, team gate, `local-test` profile, over-privileged login); `HostedConfigurationGuard` refuses unsafe hosted configurations at startup; HSTS always on; the synthetic marker is bound to the cluster (v2) and a non-loopback listener refuses orders; migration R10 adds `accounts.merchant_pickup_locations.source` with the Google sources refused. Backend 466 passed in both modes; CI executed locally only.

**B1 layered real-order gate and follow-up ([record](../changes/2026-12-15-b1-layered-real-order-gate-and-stabilization-follow-up.md)):** order creation and progression need every layer of local synthetic mode (Debug build, `Development`/`Testing`, `LocalSynthetic:Enabled=true`, no trusted proxies, loopback database, owner-set synthetic database marker, local request; D-A127); a Release build refuses in any environment. Readiness also fails outside `Development`/`Testing` for an over-privileged runtime login. The backup check compares against an independent schema-only reference restore. CI workflow prepared, not run.

**Corrected after Codex's review ([record](../changes/2026-12-15-corrective-stabilization-after-codex-review.md)):** the D-P65 guard refuses order creation and progression outside `Development`/`Testing` (`403 orders_not_enabled`); readiness checks all 105 runtime privileges and rechecks every 5 minutes; the backup check compares full definitions and row contents and fails non-zero; the restricted test mode passes in full (382) with separate operator/runtime identities; exception logs carry route templates and trace ids only.

[Stabilization record](../changes/2026-12-15-stabilization-and-production-readiness.md), details in [`OPERATIONS.md`](OPERATIONS.md):

- **Implemented and tested locally:** advisory-free plain build (Identity, Bcl.Cryptography, EF Core 10.0.16; images 10.0.405/10.0.16); runtime grants for every route; `/health/ready` with migration and grant checks; `Shahm.Api` metrics (offers at commit, audit refusals, GPS reports, address lookups); one statement fewer per stored location report; a connection-budget warning.
- **Verified locally only:** backup and restore of a disposable database ([runbook](../database/BACKUP_AND_RESTORE.md)).
- **Not implemented:** metric/trace export, alerting, hosted backups, retention cleanup (no approved rule, [inventory](../database/RETENTION.md)), push delivery of offers (D-P66), a shared rate limiter.
- **Unverified:** any hosted environment, production capacity, real devices and browsers.

## Dated test evidence

| Date | Scope | Result | Record |
|---|---|---|---|
| 2026-12-04 | Initial R1 | 53 integration tests passed | [VERIFICATION](../quality/VERIFICATION.md) |
| 2026-12-05 | Pre-commit review (forwarded headers, logout CSRF, OpenAPI codes) | 62 passed | same |
| 2026-12-05 | Staging preparation (team access, Staging host/profile, validator) | **78 passed, 0 failed, 0 skipped** on fresh disposable PostgreSQL; plus the local container rehearsal | same |
| 2026-12-05 | R2 backend slice (Catalogue, Merchants, pricing, Captain administration, migrations) | **102 passed, 0 failed, 0 skipped** on PostgreSQL 18.6 + PostGIS 3.6.4 | same |
| 2026-12-06 | R3 Captain self-registration and review (D-A103), migration R2 → R3 | **115 passed, 0 failed, 0 skipped** on PostgreSQL + PostGIS (Docker); live local acceptance 23/23 | same |
| 2026-12-06 | OpenAPI security and contract headers, local Swagger UI, frontend API integration ([task](../changes/2026-12-06-frontend-api-integration-and-swagger.md)) | **117 passed, 0 failed, 0 skipped**; Flutter and React live client tests against a local API 2/2 each | same |
| 2026-12-08 | Admin Merchant management (directory, labels and totals, guarded edits, rename, branch orders, copy modes and history) ([task](../changes/2026-12-08-admin-merchant-management.md)) | **138 passed, 0 failed, 0 skipped** on PostgreSQL + PostGIS (Docker); Swagger UI and browser runs on an isolated database | same |
| 2026-12-09 | Admin wallet recharge/debit controls, recharge method optional (D-A110), migration R5 → R6 `20261209173021_FinanceRechargeMethodOptionalR6` ([task](../changes/2026-12-09-admin-wallet-write-controls.md#verification-results)) | **178 total: 176 passed, 2 failed** (flaky copy-history; order-dependent `Directory_filters…`, passes alone); migrations 7/7; web 933 passed, 0 failed, 5 skipped; typecheck and build OK | same |
| 2026-12-09 | Wallet review fixes: exact amount token, exact legacy balances ([task](../changes/2026-12-09-captain-wallet-policy.md#review-fixes-2026-12-09-claude-uncommitted)) | **176 total: 175 passed, 1 failed** (same flaky copy-history test); Finance/migration/contract 54/54; Swagger UI 9 operations | same |
| 2026-12-09 | Captain wallet Finance slice (D-A109), migration R4 → R5 ([task](../changes/2026-12-09-captain-wallet-policy.md)) | **157 total: 156 passed, 1 failed** (pre-existing flaky copy-history test); wallet + migration 24/24; live isolated API 24/24 | same |
| 2026-12-11 | Slice C (C1, C2) and R7 Admin external order; migrations C2 → R7 ([task](../changes/2026-12-11-slice-c-r7-implementation.md#verification-actual-runs)) | **202 passed, 0 failed** on PostgreSQL + PostGIS (Docker, isolated). The flaky copy-history test is fixed: its two copies are now a fake-clock second apart | same |
| 2026-12-12 | Slice C and R7 review fixes ([task](../changes/2026-12-12-slice-c-r7-review-fixes.md)) | **218 passed, 0 failed** | same |
| 2026-12-12 | Password policy and confidentiality ([task](../changes/2026-12-12-password-policy-and-confidentiality.md)) | **256 passed, 0 failed** | same |
| 2026-12-13 | Rerun for the documentation task, no Backend code change ([task](../changes/2026-12-13-password-review-docs-and-diagrams.md#checks)) | **256 passed, 0 failed, 0 skipped** | same |
| 2026-12-13 | Password symbol changed to `_` ([task](../changes/2026-12-13-password-underscore-correction.md)) | **273 passed, 0 failed, 0 skipped** | same |
| 2026-12-13 | Server pagination for every live table (D-A119) ([task](../changes/2026-12-13-server-table-pagination.md#verification)) | **284 passed, 0 failed, 0 skipped** on password-protected PostGIS | same |
| 2026-12-13 | One-statement candidates, one-area pricing reads ([task](../changes/2026-12-13-query-search-and-sessions.md#checks)) | **299 passed, 0 failed, 0 skipped** on password-protected PostGIS | same |
| 2026-12-13 | Captain number, migration R7 → R8, Merchant provisioning flag ([task](../changes/2026-12-13-admin-merchant-captain-number-password-ui.md#6-checks)) | **311 passed, 0 failed, 0 skipped** on password-protected PostGIS | same |
| 2026-12-06 | R4 Merchant orders, honored quotes, goods amount, display numbers (D-A104–D-A106), migration R3 → R4 ([task](../changes/2026-12-06-merchant-slice-b.md)) | **127 passed, 0 failed, 0 skipped** on PostgreSQL + PostGIS (Docker); React live tests 4/4 against a local API | same |

## Capabilities

| Capability | Decision | Implemented |
|---|---|---|
| Shared ASP.NET Identity; no public registration except Captain self-registration | D-A53, D-A97, D-A103 | **Yes (R1)**: schema `auth`, one role per user, no Identity UI or API routes. **R3:** the Captain registration routes (inactive identity, no role until approval) |
| Captain self-registration + Admin review | D-A103 | **Yes (R3)**: proof + idempotent submission, proof-guarded status, Admin queue, exactly-once approve/reject; not mapped under `staging` |
| JWT 15 min + server-side session check + refresh rotation and reuse detection | D-A53, D-A97 | **Yes (R1)** |
| Session length | D-P44 open | **Configured per profile**, always fixed: 30 days in `local-test` and prepared `staging`. Other profiles need the D-P44 decision reference |
| New-password policy, all roles | D-P53 approved 2026-12-12, symbol `_` since 2026-12-13 | **Implemented**: 8–128, character rules, blocklist and username check; the same in every profile |
| Never reuse usernames | Rule approved (D-A97); mechanism D-P45 open | `auth.username_reservations` is written by every provisioning path, in every profile: the offline `bootstrap-admin` command (one reservation for the first Admin), HTTP Captain and Merchant creation, and Captain renames (old name kept, new name reserved). What is gated is HTTP account creation: `local-test`; in `staging` Captain creation only with the provisioning authorization and Merchant creation never; elsewhere only with the D-P45 decision reference |
| One device session per Captain | D-A97 | **Yes (R1)**: partial unique index |
| Admin create Captain / reset password / suspend-reactivate | D-A53, D-A101, D-A103 | **Yes (R1)**; suspension refusal with an active delivery (D-P54). Direct creation is the operator/test path only since D-A103 |
| Captain profile edit, rating and notes | D-A86, D-A101 | **Yes (R2)** |
| Admin create Merchant | D-A53, D-A94 | **Yes (R2)**, behind its provisioning gate (never under the `staging` profile) |
| Catalogue: governorates, areas, subdivisions, area bundles | D-A94, D-A100 | **Yes (R2)** |
| Per-Merchant coverage, prices, price copy; Merchant orderable destinations | D-A95 | **Yes (R2)** |
| REST `/api/v1`, OpenAPI | D-A54 | **Partial**: auth/account routes (R1), the R2, R3 and R4 routes. OpenAPI in Development, Testing and Staging, with per-operation error codes, the bearer scheme and contract headers. Swagger UI at `/swagger` in Development and Testing only |
| Generated typed Dart/TS clients | D-A54 | No |
| RFC 9457 Problem Details with stable codes | D-A54 | **Yes (R1)** ([matrix](API_CONTRACTS.md#error-code-matrix)) |
| Idempotent commands | D-A56 | **Yes** for Admin account commands (R1), every R2 command and Merchant order creation (R4) |
| Audit | Approved | **Yes** for sign-in, refresh reuse, logout, Admin account actions, R2 catalogue, Merchant, pricing and Captain writes (notes text never stored) and order creation (R4; no customer data) |
| PostgreSQL + EF Core Npgsql, migrations | D-A53 | **Yes (R1–R9, C1, C2)**: 32 tables. PostGIS used for the pickup point (R2) |
| Transactional outbox, SignalR, push, background workers | D-A55, D-A72 | No ([what works without them](REALTIME_AND_BACKGROUND_JOBS.md)) |
| Merchant order creation with honored quote, own-branch reads, assigned-Captain read, display numbers | D-A104–D-A106 | **Yes (R4)**: immediate orders only; dispatched through C1 since 2026-12-11 |
| Private dispatch (Admin queue, two-minute private offer, eligibility, acceptance), Captain availability and location, first arrival, Merchant cancellation | D-A117 | **Yes (C1, C2; local)** |
| Address of a tapped map point, Admin only | D-A124 | **Yes (local)**: Google Geocoding v4 from the server; nothing stored |
| Admin external order (quote ownership, text limits, origin labels, exact destination after pickup) | D-A114, D-A116 | **Yes (R7; local)**. D-P59 is open |
| Public rounds, pickup/delivery transitions, completion commission, outbox and realtime | Approved rules | No (web prototype and Flutter client behaviour only; see [`../decisions/IMPLEMENTATION_ALIGNMENT.md`](../decisions/IMPLEMENTATION_ALIGNMENT.md)) |
| Architecture tests | Proposed | No |
| Shared Staging (Render Free + Neon Free, Postman-only) | Owner brief 2026-12-05 | **Prepared, not deployed**; rehearsed locally |
| Production deployment, migration, secrets | — | **No**: these need separate instructions |

## Local run

Runbook: [`LOCAL_DEVELOPMENT.md`](LOCAL_DEVELOPMENT.md). `appsettings.json` sets no policy profile, so the app refuses to start until one is configured. `appsettings.Development.json` selects `local-test`. Nothing secret is checked in.
