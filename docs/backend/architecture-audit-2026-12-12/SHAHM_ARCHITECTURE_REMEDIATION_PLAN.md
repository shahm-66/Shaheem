# SHAHM architecture remediation plan

**Date:** 2026-12-12. **Status: PROPOSED.** Nothing here is implemented or approved. Finding numbers refer to the [compliance report](SHAHM_BACKEND_ARCHITECTURE_COMPLIANCE_REPORT.md#11-findings).

## 1. Summary

There is no critical violation, so no emergency work. The plan avoids new projects, new infrastructure and large moves: most fixes are a few files each.

| Step | Work | Findings | Why at this point |
|---|---|---|---|
| 1 | Make the boundary guard real | AF-01 | Everything after it relies on it |
| 2 | Close the two leaks the guard would then report | AF-06, AF-10 | Small; keeps the guard green |
| 3 | Move order creation out of the endpoint and add the commission snapshot (P-2) | AF-05, AF-03 | Each new order without a snapshot adds to an undecided group |
| 4 | Point contracts in one direction; add the Catalogue contract | AF-07, AF-08, AF-09 | Before Dispatch adds more edges |
| 5 | Outbox | AF-04 | Before the first notification or worker |
| 6 | Dispatch; ledger posting moves with the completion debit (P-3) | AF-02, AF-05 | Dispatch has its own [design](../proposals/2026-12-12-dispatch-engine-design.md) |
| Any time | Medium and low items | AF-11 to AF-21 | Do them when the file is next changed |

## 2. Critical

None.

## 3. High priority

### P-1 · Enforce module boundaries (AF-01)

- **Owner:** Platform / backend lead.
- **Minimal fix:**
  - Commit `backend/tests/Unit/` with the code it protects, after the owner's approval to commit.
  - Extend the scan: match `<Module>.<Layer>` without the `Shahm.Modules.` prefix; treat `db.Users`, `db.Roles` and `db.UserRoles` as Identity access; scan `Platform/` against a short written exception list.
  - Assign `accounts.user_profiles` to Identity by table name (AF-15).
  - Run the unit tests automatically on each push, once a CI service is chosen.
- **Depends on:** commit approval; a CI choice.
- **Accepted when:** adding a temporary `Accounts.Domain` reference in Orders, or a `db.Users` read in Pricing, makes the test fail.
- **Regression tests:** the scanner is tested with small sample texts, one per blind spot.
- **Note:** the stricter scan reports AF-06 and AF-10 at once, so deliver P-1 and P-4 together.

### P-2 · One place for order creation, with the commission snapshot (AF-03, AF-05)

- **Owner:** Orders. Finance owns the contract it calls.
- **Minimal fix:**
  - Move the body of `MerchantOrderEndpoints.CreateAsync` into an internal Orders service. The endpoint keeps reading the request and writing the reply.
  - In that service, call `ICommissionTermsProvider.GetForSnapshotAsync` and store its result on the order, in the same transaction (D-A116).
  - Add the columns with a new migration. Never edit an applied one.
- **Depends on:** a decision about orders that already exist without a snapshot. It affects whether the columns can be required.
- **Accepted when:** the order and its snapshot are saved together or not at all; a later rate change leaves existing orders unchanged; the Merchant route's request and response are unchanged.
- **Regression tests:** rollback when the snapshot fails; rate change during creation; idempotent replay returns the first result; current `OrderTests` and `CommissionTests`; migration upgrade from R8.

### P-3 · One place for ledger posting (AF-05)

- **Owner:** Finance.
- **Minimal fix:** move `WalletEndpoints.Post` and `LockWalletAsync` into an internal Finance service that changes the balance and adds its entry together. Do it when the completion debit is built, not earlier.
- **Depends on:** the completion command in Orders.
- **Accepted when:** one method in the code base writes `wallet_entries` and moves a balance.
- **Regression tests:** balance equals the sum of entries; one commission per order; current `WalletTests`.

Commands started by a worker also need idempotency without `HttpContext`. Split `IdempotentCommandRunner` into a core and an HTTP wrapper only when the first worker command exists.

### P-5 · Transactional outbox (AF-04)

- **Owner:** Platform for storage and delivery; each module for its own events.
- **Minimal fix:** one `system` table, a row written in the business transaction, one hosted worker with retries and a limit. PostgreSQL is enough. Rules are in [realtime and background jobs](../REALTIME_AND_BACKGROUND_JOBS.md).
- **Depends on:** the first real consumer. Do not build it earlier.
- **Accepted when:** a rolled-back command leaves no event; a process stop between commit and delivery loses nothing; a repeated delivery is harmless.
- **Regression tests:** one per criterion above.

### P-6 · Dispatch (AF-02)

- **Owner:** Dispatch, with Orders, Tracking, Identity and Finance contracts.
- **Plan:** the [dispatch design](../proposals/2026-12-12-dispatch-engine-design.md), sections 11 and 21. It follows the ownership in this audit.
- **Architecture conditions:** Dispatch reaches Orders, Tracking, Identity and Finance only through contracts; no module depends on Dispatch internals; Orders alone changes order status and assignments; Dispatch reads the stored commission and never calculates it.

## 4. Medium priority

### P-4 · Close the two direct accesses (AF-06, AF-10)

- **Owner:** Orders for the phone rule, Pricing for the usernames.
- **Minimal fix:**
  - Put the pure digit and length normalisation in a small neutral type in `Platform`, used by Accounts and Orders. Each module keeps its own rule; the `07` prefix stays in Orders.
  - In `PricingEndpoints.CopyHistoryAsync`, replace `db.Users` with `IAccountNameReader`.
- **Depends on:** nothing.
- **Accepted when:** the stricter P-1 scan passes with no new exception.
- **Regression tests:** Arabic and Latin digits, wrong length and missing prefix; copy history still shows the Admin's username.

### P-7 · Point contracts in one direction (AF-07)

- **Owner:** Orders, with Accounts, Identity and Finance.
- **Minimal fix:** move three interfaces into the module that asks, and let Orders implement them. No query and no API changes.

| Today, owned by Orders | PROPOSED owner | Orders' role |
|---|---|---|
| `IMerchantOrderReader.CountsAsync` | Accounts | Implements it |
| `ICaptainActiveDeliveryReader` | Identity | Implements it |
| `IOrderLabelReader` | Finance | Implements it |

`IMerchantOrderReader.PageAsync` stays in Orders, which is its only user.

```mermaid
flowchart TB
    DSP["Dispatch: PROPOSED, not implemented"] --> ORD["Orders"]
    DSP --> TRK["Tracking"]
    DSP --> FIN["Finance"]
    DSP --> IDN["Identity"]
    ORD --> PRC["Pricing"]
    ORD --> ACC["Accounts"]
    ORD --> FIN
    ORD --> IDN
    PRC --> ACC
    PRC --> IDN
    PRC --> CAT["Catalogue with a contract: PROPOSED"]
    ACC --> IDN
    ACC --> FIN
    ACC --> TRK
    ACC --> CAT
    FIN --> IDN
```

*PROPOSED target for contract dependencies. Every arrow points down and there is no cycle. It includes Orders → Finance from P-2 and Pricing → Identity from P-4.*

- **Depends on:** the decision in section 6 to accept or remove contract cycles. It does not block P-2.
- **Accepted when:** the contract graph has no cycle, and a test checks it.
- **Regression tests:** suspension refused during an active delivery; Merchant totals; Captain wallet names.

### P-8 · Catalogue contract (AF-08)

- **Owner:** Catalogue.
- **Minimal fix:** one read contract with destinations (id, parent, governorate, label, usable or not) and category lookup. The "usable" rule and the label are then written once. Keep the Merchant directory search on its current joined query until there is a clear replacement, and record it as the one remaining exception.
- **Accepted when:** the rule and the label each appear once; `Pricing → Catalogue` leaves the exception list.
- **Regression tests:** inactive area, inactive parent and inactive governorate, for both pickup and destination.

### P-9 · Accounts reads of Identity (AF-09)

- **Owner:** Identity.
- **Minimal fix:** extend `IAccountNameReader` with the active flag and user number. Move single lookups to it first. Keep list joins as a documented exception if splitting them makes sorting or paging worse.
- **Accepted when:** each remaining direct read is named in the exception list with its reason.

### P-10 · Platform without module dependencies (AF-11)

- **Owner:** Platform.
- **Minimal fix:** give the fingerprint key its own options type; let the registration route carry its header name as metadata instead of Platform importing it; keep `ShahmDbContext → Identity.Domain` as a written exception.
- **Caution:** keep the configuration key names, or update every environment at the same time.
- **Accepted when:** the Platform scan in P-1 passes with the written exceptions only.

### P-11 · Protect API fields (AF-12)

- **Owner:** backend lead, with the Web and Captain app owners.
- **Minimal fix:** store the generated OpenAPI document and fail a test when it changes without review. Generated clients can follow separately.
- **Accepted when:** renaming a response field fails a backend test.

## 5. Low priority

| Finding | Minimal fix | Owner | When |
|---|---|---|---|
| AF-13 | Give the audit history one typed reader in Platform, or a table of its own if retention rules arrive | Platform | Before any audit retention policy |
| AF-14 | Replace `Point` with latitude and longitude. Return a small result type instead of `ApiFailure` | Accounts, Identity | When the contract next changes |
| AF-15 | Fix the test mapping only. Do not move the table | Identity | With P-1 |
| AF-16 | Leave as is. Split by module only if it causes real merge conflicts | Platform | On evidence |
| AF-17 | Add the same transaction check to every lock method | Each owner | Before Dispatch uses them |
| AF-18 | One constant or helper each | Accounts, Platform | When next touched |
| AF-19 | Log the `traceId` returned to the client, or turn on log scopes | Platform | Before the first real trial |
| AF-20 | Nothing now | Platform | Before running a second API instance |
| AF-21 | Correct `ARCHITECTURE.md` and the outdated comment | Backend lead | With the next backend change |

## 6. Work that must wait for a decision

| Decision | Recorded as | Blocks |
|---|---|---|
| Accept contract cycles, or remove them as in P-7 | R-15 in the readiness record. **Recommendation: remove them before Dispatch** | P-7 |
| What happens to orders created without a commission snapshot | D-A116, open item | Final form of P-2 |
| Batch size, duration, radii, earlier offers | D-P46 | Public dispatch. Private offers do not depend on it |
| Cancellation money, reassignment, scheduled-order details, a busy Captain | D-P48, D-P49, D-P54 | Those commands |
| External order details | D-P58 to D-P62 | Admin external orders. P-2 can go first |
| Rounding of an exact half fils, and rate limits | Open; the code rounds a half up | Nothing at whole percentages |
| CI service | None recorded | The automatic part of P-1 |
| Permission to commit the current work | Standing rule | Delivery of every step |

## 7. Order of dependencies

```mermaid
flowchart LR
    D0["Owner: permission to commit"] --> P1["P-1 guard"]
    P4["P-4 two leaks"] --> P1
    P1 --> P2["P-2 order service and snapshot"]
    P1 --> P8["P-8 Catalogue contract"]
    D1["Owner: contract cycles"] --> P7["P-7 contract direction"]
    P1 --> P7
    P2 --> P6["P-6 Dispatch"]
    P7 --> P6
    P6 --> P3["P-3 ledger service, with the completion debit"]
    P5["P-5 outbox"] --> N["First notification or worker"]
```

*PROPOSED order. P-9, P-10 and P-11 can be done any time after P-1.*

## 8. Not recommended

- Splitting modules into class libraries now. A correct test gives most of the benefit at far lower cost. Reconsider if the guard keeps being bypassed.
- A DbContext per module. It would break the single transaction that Captain creation and approval rely on.
- MediatR, Redis, Kafka or microservices. Nothing in the code shows a need.
- Load testing. It is deferred until the core flows exist and are verified.
