# SHAHM backend architecture compliance report

**Date:** 2026-12-12. **Type:** read-only static audit of the working tree. Nothing was fixed, built, deployed or load tested.

**Companion files:** [remediation plan](SHAHM_ARCHITECTURE_REMEDIATION_PLAN.md) · [module ownership and dependency map](SHAHM_MODULE_OWNERSHIP_AND_DEPENDENCY_MAP.md)

## 1. Executive summary

**The modular monolith is sound for what is built, and partially compliant overall.** No module writes another module's tables, no API response exposes an EF entity, and raw SQL stays inside its own module's schema. There is no critical boundary violation.

Four things need attention before Dispatch is built:

1. **The boundary test is not a working guard yet.** It is not in Git, no CI runs it, and it cannot see two kinds of cross-module access that exist today (AF-01).
2. **Two core operations live inside HTTP endpoints.** Ledger posting and order creation are private endpoint code, and both will soon need a second caller (AF-05).
3. **Five modules form one dependency cycle through their contracts.** The current rule allows it. Dispatch will add to it (AF-07).
4. **Approved parts are missing:** Dispatch, the commission snapshot at order creation, and the outbox (AF-02 to AF-04).

| Severity | Count | Findings |
|---|---|---|
| Critical | 0 | — |
| High | 5 | AF-01 to AF-05. Three of them are missing functionality, not broken boundaries |
| Medium | 6 | AF-06 to AF-09, AF-11, AF-12 |
| Low | 10 | AF-10, AF-13 to AF-21 |

Severity here measures architectural risk. The [operational readiness record](../../changes/2026-12-12-admin-operational-readiness.md) rates missing Dispatch and order lifecycle as Critical for operations (R-01, R-02). Both ratings hold.

## 2. Basis of the audit

| Item | Value |
|---|---|
| Branch and HEAD | `New-Omar`, `05195c3870f34bc4a2c899a4a3ffb9657c0aec73` |
| Working tree | 94 modified, 0 staged, 49 untracked files before this audit. **The audit describes the working tree, not the last commit** |
| Backend size | 85 C# files in modules; about 8,200 lines with Platform, excluding migrations |
| Stack | `net10.0`, ASP.NET Core packages 10.0.16, EF Core Design 10.0.16, Npgsql EF provider 10.0.4 ([shahm.csproj](../../../backend/shahm/shahm.csproj)) |

**How dependencies were found.** Four methods were combined, because each misses something:

- `using` lines and fully qualified names.
- Every type declared in one module and used in another, which catches relative names.
- `db.Set<T>()`, `db.Users` and raw SQL.
- Foreign keys in the EF configurations.

**Tools**

| Tool | Contribution |
|---|---|
| Graphify | Not used. It is not installed, and installing needs approval |
| Context7 | Two facts in this report: ASP.NET Core rate limiter counters are per instance, and log scopes need `IncludeScopes` to be printed. It had no 10.0 index and served the current documentation |
| ABP guidance | Principles only: module isolation, contracts, dependency direction. SHAHM does not use ABP |
| Skills and agents | Not used |

**Evidence limits.** No test was run. The five rules of `ModuleBoundaryTests` were replayed by a script on the current source, and they report no violation. Test results quoted from elsewhere come from the readiness record.

## 3. Module inventory

| Business area | Where it is | State |
|---|---|---|
| Identity | `Modules/Identity` | Implemented |
| Accounts | `Modules/Accounts` | Implemented |
| Merchants | Inside `Accounts`; no separate module | Implemented. One branch is one Merchant account (D-A94) |
| Catalogue | `Modules/Catalogue` | Implemented, with no public contract |
| Pricing | `Modules/Pricing` | Implemented |
| Orders | `Modules/Orders` | Creation and reads implemented. Lifecycle **NOT IMPLEMENTED** |
| Finance | `Modules/Finance` | Wallet, ledger, commission rate implemented. Snapshot and completion debit **NOT IMPLEMENTED** |
| Tracking | `Modules/Tracking` | One availability row per Captain. Availability command and location **NOT IMPLEMENTED** |
| Dispatch | `Modules/Dispatch` holds only `.gitkeep` | **NOT IMPLEMENTED** |
| Notifications | None | **NOT IMPLEMENTED** |
| Platform | `Platform/` | Persistence, audit, idempotency, problems, hosting, CLI |

## 4. Dependency graph

**Compile-time project references** are trivial: there is one application project, and both test projects reference it. Module boundaries are folders and namespaces, so the compiler does not enforce them.

```mermaid
flowchart LR
    UT["Shahm.UnitTests"] --> APP["shahm.csproj (single deployable)"]
    IT["Shahm.IntegrationTests"] --> APP
```

**Actual module dependencies.** Solid arrows are calls through contracts. Dashed arrows bypass a contract. Foreign keys are in the [ownership map](SHAHM_MODULE_OWNERSHIP_AND_DEPENDENCY_MAP.md#4-foreign-keys-between-modules).

```mermaid
flowchart TB
    ORD["Orders"] --> ACC["Accounts"]
    ORD --> PRC["Pricing"]
    PRC --> ACC
    ACC --> IDN["Identity"]
    ACC --> FIN["Finance"]
    ACC --> TRK["Tracking"]
    ACC --> ORD
    FIN --> ORD
    FIN --> IDN
    IDN --> ORD
    ACC -.->|"entity reads"| CAT["Catalogue"]
    ACC -.->|"entity reads"| IDN
    PRC -.->|"entity reads"| CAT
    PRC -.->|"db.Users, AF-10"| IDN
    ORD -.->|"PhoneNumbers, AF-06"| ACC
    PLT["Platform"] -.->|"AF-11"| IDN
    PLT -.->|"AF-11"| ACC
    DSP["Dispatch: NOT IMPLEMENTED"]
    classDef missing stroke-dasharray: 5 5
    class DSP missing
```

Left out for readability: every module uses Platform, and every module with endpoints reads the signed-in session from `Identity.Security`. The composition root `ShahmApplication.cs` references all modules, as it should.

**Circular dependencies**

| Level | Result |
|---|---|
| Projects | None |
| Foreign keys | None at module level |
| Constructor injection | None. Each contract implementation takes only the context, except `MerchantOrdering`, which also takes `IMerchantBranches` |
| Modules, through contracts | **One group of five:** Accounts, Finance, Identity, Orders, Pricing (AF-07) |
| Modules, outside contracts | Orders → Accounts (AF-06) points against Accounts → Orders, which uses a contract |
| Platform and modules | Platform ⇄ Identity, Platform ⇄ Accounts (AF-11) |

## 5. Clean Architecture assessment

Each module has `Contracts`, `Domain`, `Features` and `Infrastructure`. There is no separate Application layer: `Features` holds both the endpoint and the use case. The [backend architecture](../ARCHITECTURE.md) approves feature folders, so this is not a violation in itself.

```mermaid
flowchart TB
    subgraph module["Inside one module (actual)"]
        F["Features: endpoint and use case together"]
        I["Infrastructure: EF configuration and contract implementations"]
        C["Contracts"]
        D["Domain: entities and rule classes"]
    end
    F --> D
    F --> I
    I --> D
    I --> C
    F --> DB["Platform: ShahmDbContext, audit, idempotency"]
    I --> DB
    F --> OC["Other modules: Contracts"]
```

| Check | Result | Evidence |
|---|---|---|
| Domain is free of EF Core, ASP.NET Core and Infrastructure | **Compliant** | Boundary rule replay: the only match is ASP.NET Identity's base class in `IdentityEntities.cs`, a documented exception |
| Domain is free of other modules | **Violation** | AF-06 |
| Endpoints hold no business rules | **Partially compliant** | Value rules are in Domain (`CaptainWalletRules`, `CommissionRules`, `FeeRules`, `OrderRules`). Operations are in endpoints (AF-05) |
| API responses do not expose entities | **Compliant** | No `Produces<T>` names an entity. Endpoints map to DTO records |
| Contracts expose no entity or Infrastructure type | **Partially compliant** | No entity leaks. Two outer types do (AF-14) |
| No direct use of another module's implementation | **Compliant between modules** | No reference to another module's `Infrastructure` or `Features`. Platform does reference them (AF-11) |
| Service locator | **Compliant** | Only framework callbacks, start-up and CLI resolve services by hand, e.g. `SessionAuthentication.cs:77` |
| Generic shared repositories | **Compliant** | None exist |
| Duplicate business rules | **Partially compliant** | AF-08, AF-18 |

## 6. Database ownership

One PostgreSQL database and one `ShahmDbContext` are the approved design, not a violation. Rule 3 of the audit ("no module accesses another module's DbContext") therefore becomes "no module uses another module's entity sets". The full table list is in the [ownership map](SHAHM_MODULE_OWNERSHIP_AND_DEPENDENCY_MAP.md#3-tables).

| Owner | Schema | Written by others | Read by others without a contract |
|---|---|---|---|
| Identity | `auth`, plus `accounts.user_profiles` | No | Accounts, Pricing |
| Accounts | `accounts`, without `user_profiles` | No | No |
| Catalogue | `reference` | No | Accounts, Pricing |
| Pricing | `pricing` | No | No |
| Orders | `orders` | No | No |
| Finance | `finance` | No | No |
| Tracking | `tracking` | No | No |
| Platform | `system` | Through `AuditWriter` and `IdempotentCommandRunner` | Finance and Pricing read `audit_events` (AF-13) |

- **Foreign keys:** 34 cross a module boundary, all with `Restrict`. They are deliberate and protect references. They also mean a module cannot move to another database without a redesign.
- **Migrations:** one central history in `Platform/Persistence/Migrations` (R1 to R6, R8). This follows from one context.
- **Runtime permissions:** [runtime-grants.sql](../../../backend/deploy/staging/runtime-grants.sql) limits the application login per table and keeps the ledger and audit append-only. It is one login for the whole process, so it does not enforce ownership between modules.

## 7. Cross-module access without a contract

| From → to | Access | Evidence | Status |
|---|---|---|---|
| Orders → Accounts | Calls a Domain rule class | `Orders/Domain/OrderEntities.cs:190`, `OrderRules.NormalizeCustomerPhone` → `PhoneNumbers.Normalize` | **Violation**, AF-06 |
| Accounts → Catalogue | Reads `Area`, `Governorate`, `MerchantCategory` | `MerchantEndpoints.cs:136-151, 396, 405-412, 460-469` | Documented exception, AF-08 |
| Pricing → Catalogue | Reads `Area`, `Governorate` | `PricingEndpoints.cs:180-182, 219, 270` | Documented exception, AF-08 |
| Accounts → Identity | Reads `db.Users` in 7 places and `UserProfile` in 1 | `MerchantEndpoints.cs:204, 434, 457`; `CaptainEndpoints.cs:104, 185, 213, 214`; `AdminCaptainRegistrationEndpoints.cs:76` | Documented exception, AF-09 |
| Pricing → Identity | Reads `db.Users` | `PricingEndpoints.cs:417` | Partly documented, AF-10 |

All of these are reads. No cross-module insert, update or delete was found outside a contract.

## 8. Contracts and integration events

### Interactions

Every row below runs in the same process on the same scoped context. "Command" means the caller's transaction: if any step fails, everything rolls back. "Read" means no shared transaction.

| Caller | Owner and contract | Data | Boundary | On failure | In the cycle |
|---|---|---|---|---|---|
| Accounts | Identity `IAccountProvisioning` (create, rename, pending, lock, activate) | Username, password, role, name → user id, time | Command | Expected refusals are returned as `ApiFailure`; broken state throws | Yes |
| Accounts | Finance `ICaptainWalletProvisioner` | Captain id → zero wallet | Command | Rolls back | Yes |
| Accounts | Tracking `ICaptainAvailabilityProvisioner` | Captain id, actor | Command | Rolls back | No |
| Accounts | Finance `ICaptainWalletReader`; Tracking `ICaptainAvailabilityReader` | Ids → balance, availability | Read | A Captain missing either row is **left out of the list** and answers "not found"; after an edit it throws | Finance only |
| Accounts | Orders `IMerchantOrderReader.CountsAsync` | Merchant ids → totals | Read, or inside a command | The request fails | Yes |
| Identity | Orders `ICaptainActiveDeliveryReader` | Captain id → yes or no | Command, after locking the user row | Suspension is refused or rolls back | Yes |
| Finance | Orders `IOrderLabelReader` | Order ids → stored names | Read | The request fails; a missing order gives empty names | Yes |
| Finance | Identity `IAccountNameReader` | User ids → names | Read | The request fails; a missing user gives empty names | Yes |
| Orders | Accounts `IMerchantBranches` | User or branch id → branch, pickup | Read and command | `not_found` | Yes |
| Orders | Pricing `IMerchantOrdering` | Branch id → blockers, destinations, fees | Read and command | `ordering_unavailable` | Yes |
| Pricing | Accounts `IMerchantBranches`, including the row lock | Branch id | Read and command | `not_found` | Yes |
| **Nobody** | Finance `ICaptainWorkEligibility` | Captain id → wallet rule | Meant for a command | — | Prepared for Dispatch |
| **Nobody** | Finance `ICommissionTermsProvider` | Fee → rate, amount | Refuses to run without a transaction | — | Prepared for D-A116 |

```mermaid
sequenceDiagram
    autonumber
    actor M as Merchant
    participant O as Orders
    participant A as Accounts
    participant P as Pricing
    participant DB as PostgreSQL
    M->>O: POST /merchant/orders with Idempotency-Key
    O->>DB: begin, claim the key
    O->>A: IMerchantBranches.FindIdByUserAsync
    O->>DB: lock the quote
    O->>P: IMerchantOrdering.EvaluateAsync
    P->>A: IMerchantBranches.FindAsync
    O->>DB: insert order (pending_dispatch) and audit row
    O->>DB: store the reply, commit
    O-->>M: 201
    Note over O,DB: No commission snapshot, event or outbox row. No consumer exists.
```

### Events

| Item | State |
|---|---|
| Domain events, integration events, handlers | **NOT IMPLEMENTED** |
| Outbox, inbox, retries | **NOT IMPLEMENTED.** D-A55 approves an outbox; no table or code exists |
| Background workers, SignalR, push | **NOT IMPLEMENTED.** No hosted service is registered |

**Can a committed change lose an event another module needs?** Not today: there are no events and all cross-module work shares one transaction. The gap opens with the first notification or worker. From then on, an outbox row must be written in the same transaction as the change.

## 9. Dispatch status

| Question | Answer |
|---|---|
| Real module | **NOT IMPLEMENTED.** The folder holds `.gitkeep`; there is no `dispatch` schema |
| Offers, rounds, acceptance, Admin queue | **NOT IMPLEMENTED** |
| Orders owns lifecycle and assignment | Partially compliant. Orders owns `orders.orders` and `orders.order_assignments`. No code changes a status or inserts an assignment |
| Availability and location through contracts | `ICaptainAvailabilityReader` exists. Location is **NOT IMPLEMENTED** |
| Finance owns wallet and commission | Compliant. The formula exists once on the server, in `CommissionRules` |
| Admin screens | **Demo only.** `App.tsx:110-111` mounts the dispatch page and the map under the demo area. `DispatchPage.tsx` reads browser state. The real `/admin` has neither |
| Captain API for offers and order stages | **NOT IMPLEMENTED.** The one order route, `GET /captain/orders/{orderRef}`, needs an assignment that no route creates |
| Captain app | Offers, availability, location and stages use placeholder repositories (`mobile_frontend/lib/main.dart:176-190`) |
| Durable processing | Planned only |

Three preparations are still needed in existing code: permissions (the runtime login has no `UPDATE` on `orders.orders` and only `SELECT` on `orders.order_assignments`), a limit of one active delivery per Captain (the current index is not unique), and a row lock shared by suspension and acceptance. The [dispatch design](../proposals/2026-12-12-dispatch-engine-design.md) covers all three.

## 10. Architecture test coverage

| Risk | Existing test | Gap |
|---|---|---|
| Access outside contracts | `ModuleBoundaryTests.Modules_reach_each_other_only_through_contracts` | Misses relative names, `db.Users` and everything in Platform |
| Cycles | `Dependencies_outside_contracts_have_no_cycle` | Cycles through contracts are allowed by design |
| Cross-module SQL | `Raw_sql_touches_only_the_modules_own_schema` | Assigns all of `accounts` to Accounts (AF-15); LINQ is not covered |
| Domain purity | `Domain_does_not_know_the_database_the_web_or_outer_layers` | Sees `using` lines only |
| New module noticed | `The_scan_finds_the_modules` | Works: the first Dispatch file fails it until the list is extended |
| Unauthorised API access | `AuthorizationMatrixTests` | Strong: routes come from the running host |
| Runtime permissions | `RuntimeGrantsTests` | Covers registration, ordering and finance routes |
| Migration drift | `MigrationTests.Reviewed_idempotent_sql_matches_the_migrations` | Strong |
| API drift | `ContractTests.OpenApi_publishes_the_error_matrix_and_only_the_enabled_routes` | Checks paths, errors and headers; request and response fields are not compared as a whole |
| Contract shape, rules in endpoints | None | Missing |

`tests/Architecture/` is empty.

## 11. Findings

Paths are relative to `backend/shahm/` unless they start with another top-level folder.

### High

**AF-01 · The boundary guard is not enforced and has blind spots · Partially compliant**
- `backend/tests/Unit/` is untracked, so the test exists only in this working tree. No CI workflow file is in the repository.
- Its pattern needs the text `Shahm.Modules.X.Y`. It misses `Accounts.Domain.PhoneNumbers` (AF-06) and `db.Users` (AF-10). It scans `Modules/` only (AF-11).
- Effect: the rules hold today mostly by discipline.

**AF-02 · Dispatch and order lifecycle · Not implemented**
- `Modules/Dispatch/.gitkeep`. The only status ever written is `PendingDispatch` (`Orders/Features/OrderEndpoints.cs:147`).
- Effect: every order stops at `pending_dispatch`.

**AF-03 · Commission snapshot at order creation · Not implemented**
- D-A116 requires it. `Order` has no commission fields, and nothing calls `ICommissionTermsProvider`.
- Effect: every order created before this ships has no snapshot, and what to do with those orders is undecided.

**AF-04 · Durable events · Not implemented**
- D-A55 approves a transactional outbox. See section 8. High because Dispatch notifications depend on it, not because something is lost today.

**AF-05 · Core operations exist only inside HTTP endpoints · Partially compliant**
- Ledger posting is the private method `WalletEndpoints.Post` (`Finance/Features/WalletEndpoints.cs:166`). The completion debit will need the same balance and entry change.
- Order creation is a lambda inside `MerchantOrderEndpoints.CreateAsync` (`OrderEndpoints.cs:125-163`). Admin external orders (D-A114) will need the same steps.
- `IdempotentCommandRunner.RunAsync` takes `HttpContext` and returns `IResult`, so a worker cannot use it.
- Effect: the second caller would copy financial or order logic.

### Medium

**AF-06 · Orders' Domain calls Accounts' Domain · Violation**
- `Orders/Domain/OrderEntities.cs:190`. Orders otherwise reaches Accounts only through `IMerchantBranches` and foreign keys.
- `PhoneNumbers` has no Accounts-specific rule. It converts digits and checks length.

**AF-07 · Five modules form one cycle through contracts · Partially compliant; architecture decision required**
- Three edges close every loop: Accounts → Orders (`IMerchantOrderReader`), Identity → Orders (`ICaptainActiveDeliveryReader`), Finance → Orders (`IOrderLabelReader`).
- D-A116 adds Orders → Finance, which makes a direct pair with Finance → Orders.
- The readiness record already lists Accounts ⇄ Orders as R-15, "accept, or invert one contract later". The full group is larger than that entry.

**AF-08 · Catalogue has no contract, and its rules are repeated · Partially compliant**
- `Catalogue/Contracts/` is empty. `ARCHITECTURE.md` says the read port "is not built yet".
- "An area is usable when it, its parent and its governorate are active" is written in `MerchantEndpoints.PickupAreaErrorAsync` (lines 403-417) and in `PricingEndpoints.Destinations` (line 191).
- The label «area › subdivision» is built in both modules too (`MerchantEndpoints.cs:479`, `PricingEndpoints.cs:190`).

**AF-09 · Accounts depends on Identity internals · Partially compliant**
- The eight reads are in section 7. Accounts also uses `UsernameRules` and `ShahmRoles` from `Identity.Domain`.
- Writes are clean: they all go through `IAccountProvisioning`.
- `IAccountNameReader` covers only some reads. It lacks the active flag and the user number.

**AF-11 · Platform depends on modules · Partially compliant**

| Platform file | Depends on |
|---|---|
| `Idempotency/CommandFingerprint.cs`, `Hosting/TeamAccess.cs` | `Identity.Security.AuthOptions` |
| `Hosting/OpenApiSecurityAndHeaders.cs` | `Accounts.Features.CaptainRegistration.RegistrationProof` |
| `Cli/BootstrapAdminCommand.cs` | Identity `Features`, `Infrastructure`, `Security` |
| `Persistence/ShahmDbContext.cs`, `PlatformConfiguration.cs` | `Identity.Domain` |

- The last row follows from using ASP.NET Identity in one shared context and is acceptable. The first two are avoidable.

**AF-12 · API clients are not generated from the contract · Partially compliant**
- D-A54 approves generated, reviewed Dart and TypeScript clients. Both clients are hand-written, for example `web_frontend/src/infrastructure/data/api/modules/`. No OpenAPI file is stored in the repository.
- Effect: a renamed response field passes the backend contract test and is found only by a client.

### Low

| ID | Finding | Class | Evidence |
|---|---|---|---|
| AF-10 | Pricing reads usernames from `auth.users` although `IAccountNameReader` exists and Finance uses it. `ARCHITECTURE.md` mentions Pricing display reads of Identity; the test's exception list does not. Already R-16 | Partially compliant | `PricingEndpoints.cs:417` |
| AF-13 | Two screens use the audit log as their data source and parse its JSON. Changing audit content or retention would break them | Partially compliant | `CommissionEndpoints.cs:116-123`, `PricingEndpoints.cs:407-438` |
| AF-14 | Contracts carry outer types: `MerchantBranchPickup` exposes a NetTopologySuite `Point`, and `IAccountProvisioning` returns `ApiFailure`, which holds an HTTP status. Pricing's contract also returns Accounts' `MerchantBranch` | Partially compliant | `IMerchantBranches.cs:6`, `IAccountProvisioning.cs`, `IMerchantOrdering.cs:12` |
| AF-15 | `user_profiles` sits in the `accounts` schema but Identity owns it. The boundary test assigns it to Accounts | Partially compliant | `IdentityModelConfiguration.cs:158`, `ModuleBoundaryTests.cs:19` |
| AF-16 | Platform lists every module's audit types, problem codes and constraint names, so each feature edits shared files | Partially compliant | `AuditWriter.cs`, `ApiProblems.cs`, `ShahmExceptionHandler.KnownConstraints` |
| AF-17 | Lock contracts differ in safety. `CommissionTermsProvider` refuses to run without a transaction. `MerchantBranches.LockAsync`, `CaptainWorkEligibility.CheckWalletAsync` and `AccountProvisioning.LockAsync` do not check, and a lock taken outside one is released at once. Every current caller has a transaction | Partially compliant | Those files |
| AF-18 | Small duplicates: `MaxFullNameLength` three times, `Microseconds` twice, page parsing twice | Partially compliant | `CaptainRegistrationEndpoints.cs:50`, `CaptainEndpoints.cs:48`, `CreateCaptainEndpoint.cs:30`, `MerchantEndpoints.cs:164, 329`, `CommissionEndpoints.cs:129`, `AdminMerchantOrderEndpoints.cs:59` |
| AF-19 | Error replies carry a `traceId`, but the error log message does not include it and no setting turns on log scopes. Matching a user's report to a log line is hard | Partially compliant | `ShahmExceptionHandler.cs:50`, `appsettings.json` |
| AF-20 | Sign-in, registration and per-address limits are held in memory per process. Correct for one instance | Compliant now; limit noted | `LoginThrottle.cs`, `RegistrationHashGate`, `ShahmApplication.cs:150-164` |
| AF-21 | Documents and comments are behind the code: `ARCHITECTURE.md` still says Orders is "Port only (R1)" and gives EF Core 10.0.15; the comment in `ICommissionTermsProvider.cs` says the snapshot moment is open | Partially compliant | Those files |

### What is compliant

- One owner per table, and no cross-module writes outside contracts.
- No `Infrastructure` or `Features` reference between modules. Most implementations are `internal`.
- Explicit registration and endpoint mapping in one place, `ShahmApplication.cs`, with no assembly scanning for services.
- Cross-module commands commit or roll back as one unit.
- Deny-by-default routes, with the matrix test behind them.
- Start-up fails on invalid options. Migrations never run in the web process.

## 12. Static scalability and maintainability review

No load was applied and no capacity is estimated.

| Topic | Assessment |
|---|---|
| Cohesion | Good in Identity, Finance, Catalogue, Tracking. Accounts covers Captains, registration and Merchants, and has the most dependencies (five other modules) |
| Graph complexity | Seven modules, ten contract edges, one cycle group |
| Transactions | Clear: one per command, through `IdempotentCommandRunner` or the handler. Any contract call joins it, so contract code must stay short |
| Workers and event durability | Not implemented. Approved owner: Platform for delivery, Dispatch for its own timing |
| API stability | Stable error codes and versioned routes. Field changes are weakly protected (AF-12) |
| Configuration | Validated options; a missing policy profile stops start-up |
| Logging and correlation | Minimal: two log statements in the backend's own code (AF-19) |
| Health | `/health/live` has no dependency; `/health/ready` checks PostgreSQL |
| Error handling | Consistent, central, RFC 9457 |
| Testability | Good through HTTP with a real database. Use cases inside endpoints cannot be tested alone |
| Single host | All modules deploy and fail together. Accepted by the approved design |

**No extra infrastructure is recommended.** Triggers to reconsider: a second API instance needs shared limits (AF-20) and a SignalR backplane or managed service once SignalR exists. Splitting a worker or a module needs measured evidence first.

## 13. Facts, recommendations, decisions, unknowns

**Verified facts:** sections 3 to 11, from source in the working tree.

**Recommendations:** in the [remediation plan](SHAHM_ARCHITECTURE_REMEDIATION_PLAN.md). Suggested order: AF-01, then AF-06 and AF-10, then order creation (AF-05) together with AF-03, then AF-07 and AF-08 before Dispatch, then AF-04 before the first notification.

**Owner decisions:** listed in [section 6 of the plan](SHAHM_ARCHITECTURE_REMEDIATION_PLAN.md#6-work-that-must-wait-for-a-decision).

**Not verifiable here**

| Item | Why |
|---|---|
| Staging and Production schema, grants and version | Not accessed, by instruction |
| Test results on the exact current tree | No test was run. The last recorded full backend run is 35/35 unit and 217/217 integration, in the readiness record |
| Runtime behaviour under concurrency | Static audit. Lock statements come from reading the code |
| Capacity | Load testing is deferred |
| Dependencies created only at run time by reflection | None was seen, but a static scan cannot prove absence |
