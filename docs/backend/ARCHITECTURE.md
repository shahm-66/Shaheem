# Backend architecture

Status labels used here: **approved** (owner register), **implemented** (source in `backend/shahm/`), **placeholder** (folder only), **planned/design** (R4.1 package or this documentation; not code).

## Approved direction

D-A53–D-A56 and D-A97 (register §1.1, §1.6) approve:
- ASP.NET Core Web API with ASP.NET Identity.
- PostgreSQL through EF Core Npgsql (PostGIS for points when location storage arrives).
- REST under `/api/v1`, described by an authoritative OpenAPI document, with generated, vetted Dart and TypeScript clients.
- RFC 9457 Problem Details with stable codes.
- SignalR in the foreground and FCM/APNs as "re-read" hints, with REST/PostgreSQL authoritative.
- A lightweight PostgreSQL transactional outbox and idempotent business commands.

Neither full CQRS nor microservices is required.

## One deployable: a modular monolith (implemented)

- **The backend is one ASP.NET Core Web project**, [`backend/shahm/shahm.csproj`](../../backend/shahm/shahm.csproj): `Microsoft.NET.Sdk.Web`, `net10.0`. EF Core 10.0.15 / Npgsql 10.0.4 per the [R1 record](../changes/2026-12-04-auth-identity.md).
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
│   ├── appsettings.Staging.json       # staging profile (uncommitted Staging work)
│   ├── docs/                  # R4.1 design handoff package (reference only; checksummed)
│   ├── Modules/<Module>/{Contracts,Domain,Features/<UseCase>,Infrastructure,Queries}/
│   └── Platform/              # Persistence, Problems, Idempotency, Audit, Hosting, Cli
├── scripts/local-postgres.sh  # disposable local PostgreSQL (127.0.0.1:55432)
├── scripts/team-access-token.sh   # Staging team token (uncommitted)
├── deploy/staging/runtime-grants.sql  # Staging runtime grants (uncommitted)
├── Dockerfile, .dockerignore  # Staging image (uncommitted)
├── dotnet-tools.json, global.json
└── tests/
    ├── Architecture/          # empty; boundary tests are in Unit/ModuleBoundaryTests.cs
    └── Integration/           # Shahm.IntegrationTests (real disposable PostgreSQL)
```

Subfolders appear when a use case needs them.

## Module ownership and current state

| Module | Owns (schemas) | State | What exists / what is planned |
|---|---|---|---|
| `Identity` | `auth.*`, `accounts.user_profiles` | **Implemented (R1; extended R2)** | Users, roles, sessions, refresh rotation, username reservations, lockout, the login/refresh/logout/me routes, Admin password reset and status, and the `bootstrap-admin` service. Port `IAccountProvisioning` (R2 adds `RenameAsync`, which keeps the old reservation and reserves the new name, and `SetFullNameAsync`). Planned: push registrations and the deletion request. No order-ownership logic |
| `Accounts` | `accounts.captains`, `accounts.merchants`, `accounts.merchant_pickup_locations`, `accounts.captain_registration_requests` | **Implemented (R1 + R2 + R3)** | R3 (D-A103): `Features/CaptainRegistration` — anonymous submission with proof + idempotency, proof-guarded status, Admin queue and atomic approve/reject that activates the pending identity through `IAccountProvisioning.CreatePendingAsync` / `ActivatePendingAsync` and provisions wallet and availability through the existing ports. Create Captain (`Features/CreateCaptain`, now only the gated operator/test path), phone normalization (R1). R2: `Features/Captains` (list, detail, profile edit without password, rating and notes, own profile), `Features/Merchants` (provisioning behind its gate, edit, pickup point as PostGIS `geography(Point,4326)`, own account). Each branch is an independent Merchant account (D-A94) |
| `Finance` | `finance.wallets`, `finance.wallet_recharges`, `finance.wallet_entries`, `finance.commission_settings` | **Wallet provisioning, Admin writes, Captain read and the global commission rate implemented** | Finance owns wallet writes, the append-only ledger, the Captain wallet projection, and the lockable eligibility contract for future Dispatch wiring. Finance owns the one global commission rate and the only commission formula (`CommissionRules`). Orders must take the commission through `ICommissionTermsProvider`, inside the transaction that creates the order (D-A116). Since commit `201b572` on branch `new-omar` (local/test, not deployed), Merchant order creation (`OrderCreation`) calls it and stores the snapshot in basis points and fils; Admin external orders do not exist yet. Dispatch only reads the stored snapshot. Posting a completion debit remains planned. Admin names in the rate history come from the Identity port `IAccountNameReader`. Order names in the Captain read come from the Orders port `IOrderLabelReader` |
| `Tracking` | `tracking.captain_availability`; planned latest location | **Port only (R1)** | `ICaptainAvailabilityProvisioner` creates an unavailable row (D-A87). Planned: availability command, latest valid sample, pickup route (D-A57, D-A96) |
| `Orders` | planned `orders.*` | **Port only (R1)** | `ICaptainActiveDeliveryReader` reports "no active delivery" only while no orders tables exist, and throws (fails closed) if they appear without a real implementation. Planned: state machine, arrival, cancellation, scheduled commitments |
| `Catalogue` | `reference.*` | **Implemented (R2)** | Governorate → Area → Subdivision, one child level (trigger), Admin-managed (**D-A94**); seeded Merchant categories (read only); aliases/notes; sibling-scoped normalized names enforced by a unique index; area bundles with preview/commit (D-A100). `AreaNames` serializes area writes per governorate with an advisory lock |
| `Pricing` | `pricing.*` | **Implemented (R2)** | Coverage and price as independent facts, unified counters, price copy with preview/commit, the Merchant's orderable destinations (D-A95). Separate folder from `Catalogue`, same deployable |
| `Dispatch` | planned `dispatch.*` | **Placeholder** | Offers, attempts, batches, Admin hand-off, worker (D-A93) |
| `Platform/` | `system.*` | **Implemented (R1 parts; R2 additions)** | Persistence (`ShahmDbContext`, migrations R1 and R2, reviewed SQL, `CatalogueSql`), `Hosting/RequestHelpers` (path id parsing, plan versions), Problems (catalog and exception mapping), Idempotency, Audit, Hosting (pipeline, health, OpenAPI, trusted proxies, team access), Cli. Planned: outbox, realtime transport, observability |

## Cross-module rules

### Implemented in R1

- **The scoped transaction:** a command runs in one database transaction, opened by the feature handler or by `IdempotentCommandRunner`.
  - Create Captain writes the identity, role, profile, username reservation, Captain row, wallet, availability, audit and idempotency record in it, and they commit or roll back together.
  - Ports receive the same scoped `ShahmDbContext`. None opens a second connection.
- **Other modules are reached only through `Contracts/` ports** (listed in the table above). `tests/Unit/ModuleBoundaryTests.cs` enforces it (2026-12-12) and lists the allowed exceptions.
- **Deny by default:** every `/api/v1` route requires an authenticated session unless it is explicitly `AllowAnonymous` (login and refresh). `/api/v1/admin` requires the Admin role.
- **Errors and logging:** `ShahmExceptionHandler` maps named constraints and PostgreSQL error codes to stable problem codes, and an unavailable database to 503. Logs never contain request bodies, passwords, tokens, cookies, `Authorization` headers or connection strings.
- **R2 additions:** the Merchant and Captain role groups (`/api/v1/merchant`, `/api/v1/captain`) with own-resource reads resolved from the session. Read queries in `Pricing` and `Accounts` read Catalogue and Identity entities through the shared `ShahmDbContext` (joins for display and checks); account creation and renames go through the Identity port `IAccountProvisioning`. Wallet balances and availability come through the read ports `ICaptainWalletReader` and `ICaptainAvailabilityReader` (2026-12-12). `Orders` and `Pricing` read and lock branches through `IMerchantBranches`, and `Orders` uses the ordering rule through `IMerchantOrdering`. A read-only port layer for Catalogue and Identity reads is not built yet. Named constraint and trigger violations from R2 map to `area_name_conflict` or `concurrent_update`.
- **Migrations never run inside the Web process.** They are applied as an operator step from reviewed SQL or `dotnet ef`.

### Planned (R4.1 design material, not implemented)

- **Read/write boundary:** display queries use a read-only `IReadDb` projection path. Commands use the write context, and private resource access, session revocation and post-write reads stay on the primary ([class design](../../backend/shahm/docs/02_CLASS_DIAGRAM_R4_1.md#code-ownership-and-deployment-shape)).
- **Order commands** use the locks and commit sets in [`03_BUSINESS_RULES_AND_TRANSACTIONS.md`](../../backend/shahm/docs/03_BUSINESS_RULES_AND_TRANSACTIONS.md#command-atomicity-and-failure-outcomes) and [`../database/BUSINESS_TRANSACTIONS.md`](../database/BUSINESS_TRANSACTIONS.md).
- **Outbox:** written in the business transaction and delivered after commit through token-fenced leases. Realtime and workers are described in [`REALTIME_AND_BACKGROUND_JOBS.md`](REALTIME_AND_BACKGROUND_JOBS.md).
- **Hosted workers** run alongside the API at first.

## Data types and financial data (D-A117)

**Approved 2026-12-12; values, rate form, rounding and API form approved 2026-12-15 (register §1.21). Not implemented.** The code still uses `long` fils and `int` basis points.

| Item | Approved design | Current implementation | Future work |
|---|---|---|---|
| Money | `numeric(19,3)` JOD (balance, ledger, recharge, fee, commission amount); goods amount `numeric(8,3)`, max 99,999.999 | `bigint` fils | Migration, strategy open |
| Rate | Percentage `numeric(5,2)`; `amount = fee × rate / 100` | `int` basis points | Rate limits open |
| Rounding | 0.001 JOD, halves away from zero | Integer half-up for positive values (`CommissionRules`) | Same change in the one formula |
| API | Decimal strings (3 decimals money, 2 decimals rate), strict input validation, gradual transition | `…Fils` integers, `commissionRateBps` | Removal criteria for old fields open |

- **Every field uses the type that fits its business meaning.** A numeric field is not converted to Decimal just because it is a number.
- **Only financial data uses Decimal:** balances, recharges, ledger changes, delivery fees, goods amounts, commission rate and amounts, earnings. IDs (`Guid`), display numbers (`long`), counts (`int`), text, statuses, flags (`bool`), times (`DateTimeOffset`), locations (`Point`) and the Captain rating keep their types.
- **Target:** C# `decimal`; PostgreSQL `numeric` with `HasPrecision` on every stored financial property. Precision and scale are chosen per field, as in the table above (approved 2026-12-15). No `float` or `double`.
- **Migration strategy is open**, conditional on operational evidence; never a destructive rollback, and one migration across all modules is not required. A later read-only Staging schema inspection is allowed only with separate authorization (register §1.21, D12).
- **Ownership does not move.** Finance owns the wallet, ledger, rate, commission formula and its only rounding step. Pricing owns the fee. Orders stores the order's fee and commission snapshot (D-A116). Dispatch reads them. A shared helper may parse and format decimals, with no financial rule in it.
- **Names change with the unit.** A column, property or API field named `…Fils` or `…Bps` never holds dinars or a percentage.
- [Decision](financial-decimal-2026-12-12/SHAHM_FINANCIAL_DECIMAL_ARCHITECTURE_DECISION.md), [inventory](financial-decimal-2026-12-12/SHAHM_FINANCIAL_FIELD_INVENTORY.md), [migration plan](financial-decimal-2026-12-12/SHAHM_FINANCIAL_DECIMAL_MIGRATION_PLAN.md).

## Finance feature slices (approved 2026-12-15)

**Approved design** (register §1.21, D1): Finance is organized as feature slices inside the existing Finance module of the modular monolith. A separate Application project is not required. Module boundaries, `Contracts/` ports and the shared `ShahmDbContext` are unchanged.

**Current implementation gap:** posting and rate-version rules still sit in the endpoint code, and the domain types carry little behaviour. Moving them into slices is future work and needs its own task.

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
| [`API_CONTRACTS.md`](API_CONTRACTS.md#proposed-business-routes-not-implemented) | Already proposes `PUT …/rating` |

The rating route stays a proposed PUT. The final method for each route is fixed when its OpenAPI operation is written.

## Design material and studies (dated; not commitments)

| Material | Status |
|---|---|
| R4.1 ERD, class diagram, 80-operation API catalog (2026-12-03) | Proposed design baseline for later slices. For Finance, the 2026-12-15 feature-slice decision applies: a separate Application project is not required. The repository's canonical ERD is still R3 (`../database/erd/`). R4.1 drift is listed in the [alignment record](../changes/2026-12-05-backend-docs-alignment.md#mismatches-for-a-future-versioned-artifact) |
| [Maintainability, scaling and cost](../../backend/shahm/docs/04_ARCHITECTURE_RESEARCH_AND_OPERATIONS.md) and the [full scaling study](../../backend/shahm/docs/studies/SCALING_RESEARCH_FULL.md) | Research. The capacity figures (about 3.3 / 16.7 / 66.7 GPS requests per second for 100 / 500 / 2,000 senders at 30 s) are **scenario inputs, not measurements**. The cost examples ($48/month for one VM plus basic managed PostgreSQL; $78/month plus realtime scale-out for two VMs) are **historical 2–3 December 2026 vendor examples**, partial and before tax and extras. A $308/month HA example was withdrawn. No vendor, region, budget or SLA has been selected |
| [Study index and reviews](../../backend/shahm/docs/07_STUDIES_AND_SOURCES.md) | Dated review history. Recommendations are superseded where the [R4.1 decision register](../../backend/shahm/docs/05_DECISIONS_AND_REVIEWS.md) says so |

## Pending decisions that this architecture does not settle

Use the current open-question index for the active queue. D-A109 closed D-P38 and D-P41. D-A116 closed D-P47. D-P39, D-P48 and the external transfer-reference rule retain their separate scope. See [`../decisions/OPEN_QUESTIONS.md`](../decisions/OPEN_QUESTIONS.md) and the [R4.1 queue](../../backend/shahm/docs/05_DECISIONS_AND_REVIEWS.md#other-open-decisions-and-when-they-matter). The R4.1 queue remains a dated input. [D-A109 notes for the package](../../backend/shahm/docs/2026-12-09-WALLET_POLICY_UPDATE.md).
