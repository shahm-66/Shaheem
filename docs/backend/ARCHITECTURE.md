# Backend architecture

Status labels used here: **approved** (owner register), **implemented** (source in `backend/shahm/`), **placeholder** (folder only), **planned/design** (R4.1 package or this documentation; not code).

## Approved direction

D-A53–D-A56 and D-A97 (register §1.1, §1.6) approve:
- ASP.NET Core Web API with ASP.NET Identity.
- PostgreSQL through EF Core Npgsql (PostGIS for points).
- REST under `/api/v1`, described by an authoritative OpenAPI document, with generated, vetted Dart and TypeScript clients.
- RFC 9457 Problem Details with stable codes.
- SignalR in the foreground and FCM/APNs as "re-read" hints, with REST/PostgreSQL authoritative.
- A lightweight PostgreSQL transactional outbox and idempotent business commands.

Neither full CQRS nor microservices is required.

## One deployable: a modular monolith (implemented)

- **The backend is one ASP.NET Core Web project**, [`backend/shahm/shahm.csproj`](../../backend/shahm/shahm.csproj): `Microsoft.NET.Sdk.Web`, `net10.0`. EF Core 10.0.16 / Npgsql 10.0.4 (EF Core 10.0.15 until 2026-12-15, raised with the Identity security fix: [record](../changes/2026-12-15-stabilization-and-production-readiness.md#3-nuget-advisories-phase-3)). Operational behaviour (health, telemetry, connection budget, per-process rate limits): [`OPERATIONS.md`](OPERATIONS.md).
  - Entry point: `backend/shahm/Program.cs`. It runs the API, or runs the offline `bootstrap-admin` command when that is the first argument.
- **One shared PostgreSQL database and one `ShahmDbContext`.** Each module contributes `IEntityTypeConfiguration` classes for the schema it owns.
- **The code shape follows the R4.1 class design** ([walkthrough](../../backend/shahm/docs/02_CLASS_DIAGRAM_R4_1.md)): module folders, feature folders per use case, and narrow `Contracts/` ports.
  - A split into class libraries or a separate worker deployment is a later option. It is justified only by proven boundaries or measured load ([R4.1 research](../../backend/shahm/docs/04_ARCHITECTURE_RESEARCH_AND_OPERATIONS.md#alternatives-considered)).
- **History:** the folders were created on 2026-12-04 ([record](../changes/2026-12-04-backend-folder-structure.md)) and R1 added code the same day ([record](../changes/2026-12-04-auth-identity.md)).

```text
backend/
├── .gitignore                 # bin/, obj/, .local/, TestResults/
├── shahm/                     # the single Web project (deployable)
│   ├── Program.cs             # API host; `bootstrap-admin` runs the offline CLI instead
│   ├── shahm.csproj
│   ├── appsettings.json       # no policy profile → refuses to start until one is configured
│   ├── appsettings.Development.json   # local-test profile (published image excludes this file)
│   ├── appsettings.Staging.json       # staging profile
│   ├── docs/                  # R4.1 design handoff package (reference only; checksummed)
│   ├── Modules/<Module>/{Contracts,Domain,Features/<UseCase>,Infrastructure,Queries}/
│   └── Platform/              # Persistence, Problems, Idempotency, Audit, Hosting, Cli
├── scripts/local-postgres.sh  # disposable local PostgreSQL (127.0.0.1:55432)
├── scripts/team-access-token.sh   # Staging team token
├── deploy/staging/runtime-grants.sql  # Staging runtime grants
├── Dockerfile, .dockerignore  # Staging image
├── dotnet-tools.json, global.json
└── tests/
    ├── Architecture/          # placeholder; the first boundary check is Integration/ArchitectureBoundaryTests.cs (2026-12-14)
    └── Integration/           # Shahm.IntegrationTests (real disposable PostgreSQL)
```

Subfolders appear when a use case needs them.

## Module ownership and current state

| Module | Owns (schemas) | State | What exists / what is planned |
|---|---|---|---|
| `Identity` | `auth.*`, `accounts.user_profiles` | **Implemented (R1; extended R2)** | Users, roles, sessions, refresh rotation, username reservations, lockout, the login/refresh/logout/me routes, Admin password reset and status, and the `bootstrap-admin` service. Port `IAccountProvisioning` (R2 adds `RenameAsync`, which keeps the old reservation and reserves the new name, and `SetFullNameAsync`). Planned: push registrations and the deletion request. No order-ownership logic |
| `Accounts` | `accounts.captains`, `accounts.merchants`, `accounts.merchant_pickup_locations`, `accounts.captain_registration_requests` | **Implemented (R1 + R2 + R3)** | R3 (D-A103): `Features/CaptainRegistration` — anonymous submission with proof + idempotency, proof-guarded status, Admin queue and atomic approve/reject that activates the pending identity through `IAccountProvisioning.CreatePendingAsync` / `ActivatePendingAsync` and provisions wallet and availability through the existing ports. Create Captain (`Features/CreateCaptain`, now only the gated operator/test path), phone normalization (R1). R2: `Features/Captains` (list, detail, profile edit without password, rating and notes, own profile), `Features/Merchants` (provisioning behind its gate, edit, pickup point as PostGIS `geography(Point,4326)`, own account). Each branch is an independent Merchant account (D-A94) |
| `Finance` | `finance.wallets`, `finance.wallet_recharges`, `finance.wallet_entries` | **Implemented (R5, R6)** | `ICaptainWalletProvisioner` creates a 0-fils wallet. Admin recharge and debit with ledger, audit and idempotency (D-A109, D-A110). Dispatch reads wallet eligibility here. Planned: commission setting, completion commission (D-A84) |
| `Tracking` | `tracking.captain_availability`, `tracking.captain_latest_locations` | **Implemented (R1, C1)** | Captain availability command and latest accepted location. Planned: Admin and Merchant tracking reads (D-A57, D-A96). The once-planned pickup route is dropped: the Captain app opens Google Maps (D-A123) |
| `Locations` | None | **Implemented (D-A124)** | Admin-only address lookup for a tapped map point: `POST /admin/point-address-lookups` through Google Geocoding v4. No table or migration; nothing is stored |
| `Orders` | `orders.*` | **Implemented in part (R4, C2, R7)** | Honored quotes, Merchant and Admin external orders, own-branch and Captain reads, first arrival, Merchant cancellation, order events. Planned: pickup and delivery transitions, Admin cancellation, scheduled commitments |
| `Catalogue` | `reference.*` | **Implemented (R2)** | Governorate → Area → Subdivision, one child level (trigger), Admin-managed (**D-A94**); the twelve Jordanian governorates seeded by R9 in the product's order (**D-A125**); seeded Merchant categories (read only); aliases/notes; sibling-scoped normalized names enforced by a unique index; area bundles with preview/commit (D-A100). `AreaNames` serializes area writes per governorate with an advisory lock |
| `Pricing` | `pricing.*` | **Implemented (R2)** | Coverage and price as independent facts, unified counters, price copy with preview/commit, the Merchant's orderable destinations (D-A95). Separate folder from `Catalogue`, same deployable |
| `Dispatch` | `dispatch.order_offers` | **Implemented in part (C1)** | Shared Admin queue, eligibility, one open two-minute private offer per order, acceptance. Planned: public rounds and worker (D-A93) |
| `Platform/` | `system.*` | **Implemented (R1 parts; later additions)** | Persistence (`ShahmDbContext`, eleven migrations through R9, reviewed SQL, `CatalogueSql`), `Hosting/RequestHelpers` (path id parsing, plan versions), Problems (catalog and exception mapping), Idempotency, Audit, Hosting (pipeline, health, OpenAPI, trusted proxies, team access), Cli. Planned: outbox, realtime transport, observability |

## Cross-module rules

### Implemented in R1

- **The scoped transaction:** a command runs in one database transaction, opened by the feature handler or by `IdempotentCommandRunner`.
  - Create Captain writes the identity, role, profile, username reservation, Captain row, wallet, availability, audit and idempotency record in it, and they commit or roll back together.
  - Ports receive the same scoped `ShahmDbContext`. None opens a second connection.
- **Other modules are reached only through `Contracts/` ports** (listed in the table above). R1 has no architecture tests enforcing this yet (`tests/Architecture/` is empty).
  - **2026-12-14:** `ArchitectureBoundaryTests` (in `tests/Integration/`, source scan, no database) fails when a module calls another module's `*Endpoints` class. Logic two modules share lives in a non-endpoint class: `Pricing/Features/MerchantOrdering` (orderability, used by Orders for quotes), `Orders/Features/CaptainOrderViews` and `MerchantOrderViews` (order views, used by Dispatch commands). Reading another module's entities through the shared `ShahmDbContext` stays allowed, as above. [Audit](../changes/2026-12-14-architecture-separation-audit.md).
- **Deny by default:** every `/api/v1` route requires an authenticated session unless it is explicitly `AllowAnonymous` (login and refresh). `/api/v1/admin` requires the Admin role.
- **Errors and logging:** `ShahmExceptionHandler` maps named constraints and PostgreSQL error codes to stable problem codes, and an unavailable database to 503. Logs never contain request bodies, passwords, tokens, cookies, `Authorization` headers or connection strings.
- **R2 additions:** the Merchant and Captain role groups (`/api/v1/merchant`, `/api/v1/captain`) with own-resource reads resolved from the session. Read queries in `Pricing` and `Accounts` read Catalogue and Identity entities through the shared `ShahmDbContext` (joins for display and checks). Since 2026-12-14 the Admin area read in `Catalogue` also counts `pricing.merchant_area_coverage` and `orders.orders` rows per area, by the same read-only convention ([task](../changes/2026-12-14-delivery-areas-governorates-live-integration.md)); account creation and renames go through the Identity port `IAccountProvisioning`. A read-only port layer between modules is not built yet. Named constraint and trigger violations from R2 map to `area_name_conflict` or `concurrent_update`.
- **Migrations never run inside the Web process.** They are applied as an operator step from reviewed SQL or `dotnet ef`.

### Planned (R4.1 design material, not implemented)

- **Read/write boundary:** display queries use a read-only `IReadDb` projection path. Commands use the write context, and private resource access, session revocation and post-write reads stay on the primary ([class design](../../backend/shahm/docs/02_CLASS_DIAGRAM_R4_1.md#code-ownership-and-deployment-shape)).
- **Order commands** use the locks and commit sets in [`03_BUSINESS_RULES_AND_TRANSACTIONS.md`](../../backend/shahm/docs/03_BUSINESS_RULES_AND_TRANSACTIONS.md#command-atomicity-and-failure-outcomes) and [`../database/BUSINESS_TRANSACTIONS.md`](../database/BUSINESS_TRANSACTIONS.md).
- **Outbox:** written in the business transaction and delivered after commit through token-fenced leases. Realtime and workers are described in [`REALTIME_AND_BACKGROUND_JOBS.md`](REALTIME_AND_BACKGROUND_JOBS.md).
- **Hosted workers** run alongside the API at first.

## HTTP method convention

D-A54 approves:
- **POST business commands** for sensitive order transitions: accept, arrive, pick up, start delivery, complete, cancel, confirm commitment, start commitment.
- **POST** for wallet recharge, which is an append-only financial command.
- **Standard GET/PATCH** for safe reads and field edits.

The server clock stamps every business time.

The earlier sentence here, that every business command including *rate* is POST, was wrong. Two sources disagree with it:

| Source | What it shows |
|---|---|
| Implemented source (R1) | Account commands are POST (`/admin/captains`, `/password-reset`, `/status`) |
| R4.1 [API catalog](../../backend/shahm/docs/reference/API_CATALOG.md) (design) | **PUT** for set-value resources: `PUT /admin/captains/{captainId}/rating`, price, coverage, availability, location and push registration. **PATCH** for profile edits. **POST** for previews that never write: area bundle preview, pricing copy preview |
| [`API_CONTRACTS.md`](API_CONTRACTS.md#proposed-business-routes-not-implemented) | `PUT /admin/captains/{captainId}/rating`, implemented in R2 |

The rating route is implemented as PUT. The final method for each remaining route is fixed when its OpenAPI operation is written.

## Design material and studies (dated; not commitments)

| Material | Status |
|---|---|
| R4.1 ERD, class diagram, 80-operation API catalog (2026-12-03) | Proposed design baseline for later slices. The implemented database is R9 ([physical diagram](../database/erd/README.md)); R3 and R4.1 are dated designs. R4.1 drift is listed in the [alignment record](../changes/2026-12-05-backend-docs-alignment.md#mismatches-for-a-future-versioned-artifact) |
| [Maintainability, scaling and cost](../../backend/shahm/docs/04_ARCHITECTURE_RESEARCH_AND_OPERATIONS.md) and the [full scaling study](../../backend/shahm/docs/studies/SCALING_RESEARCH_FULL.md) | Research. The capacity figures (about 3.3 / 16.7 / 66.7 GPS requests per second for 100 / 500 / 2,000 senders at 30 s) are **scenario inputs, not measurements**. The cost examples ($48/month for one VM plus basic managed PostgreSQL; $78/month plus realtime scale-out for two VMs) are **historical 2–3 December 2026 vendor examples**, partial and before tax and extras. A $308/month HA example was withdrawn. No vendor, region, budget or SLA has been selected |
| [Study index and reviews](../../backend/shahm/docs/07_STUDIES_AND_SOURCES.md) | Dated review history. Recommendations are superseded where the [R4.1 decision register](../../backend/shahm/docs/05_DECISIONS_AND_REVIEWS.md) says so |

## Pending decisions that this architecture does not settle

Use the current open-question index for the active queue. D-A109 closed D-P38 and D-P41. D-P39, D-P47, D-P48 and the external transfer-reference rule retain their separate scope. See [`../decisions/OPEN_QUESTIONS.md`](../decisions/OPEN_QUESTIONS.md) and the [R4.1 queue](../../backend/shahm/docs/05_DECISIONS_AND_REVIEWS.md#other-open-decisions-and-when-they-matter). The R4.1 queue remains a dated input. [D-A109 notes for the package](../../backend/shahm/docs/2026-12-09-WALLET_POLICY_UPDATE.md).
