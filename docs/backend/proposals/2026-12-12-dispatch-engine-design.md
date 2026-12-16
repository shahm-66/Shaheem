# Dispatch Engine: architecture and technical design

**Status: design proposal, 2026-12-12. Nothing here is implemented and no decision is made here.**

**Updated the same day for D-A116:** the owner decided that the commission snapshot is taken when the order is created, for Merchant and Admin external orders. Section 5.6 has the new creation flow.

**Updated the same day for D-A117:** financial values will be stored as Decimal dinars instead of integer fils. Only financial values: distances, coordinates, batch sizes, durations, counts, IDs, statuses and times in this design keep the types given here. Sections 12.2, 13.4 and 14.3 name the Decimal form. Amounts in fils elsewhere in this document are the same values in today's unit (−1,000 fils = −1.000 JOD).

**Note 2026-12-15 (not a design change):** the Decimal types, percentage rate and rounding are approved in register §1.21, not implemented. The Merchant order commission snapshot now exists in basis points and fils (commit `201b572`, branch `new-omar`, local/test), so the "Missing" and "not called yet" entries in sections 4 and 6 describe 2026-12-12 and are stale for Merchant orders.

Scope: how an order moves from creation to dispatch, assignment, pickup, delivery or cancellation, and commission settlement. No code, schema, migration or client was changed for this document, and no test was run for it.

**How to read it**

- Backend paths are relative to `backend/shahm/`, web paths to `web_frontend/`, app paths to `mobile_frontend/`.
- `D-A…` (approved) and `D-P…` (pending) are entries in the approvals register, [`ARCHITECTURAL_DECISIONS.md`](../../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md). "Register line" is a line number in that file.
- **Fact** is something found in the repository. **Proposed** is a recommendation. **OWNER DECISION REQUIRED** marks a value nobody has approved.
- This design builds on the R4.1 design package (`backend/shahm/docs/`), [`BUSINESS_TRANSACTIONS.md`](../../database/BUSINESS_TRANSACTIONS.md) and the [Slice C plan](../../changes/2026-12-07-slice-c-plan.md). Where it departs from them, it says so.

**Repository at the time of reading:** branch `New-Omar`, HEAD `05195c3870f34bc4a2c899a4a3ffb9657c0aec73`, 85 modified files, 0 staged, 47 untracked. Statements about code describe that working tree, including its uncommitted changes.

---

## 1. Executive summary

**What exists.** A Merchant can get a fee quote and create an immediate order. It is saved as `pending_dispatch` and stays there. The database has an assignment table, a wallet, a ledger and a commission calculator, all usable by a dispatch engine. No code connects them.

**What is missing.** Everything between "order saved" and "order delivered": location, availability changes, offers, acceptance, assignment, every status change, cancellation and the commission debit. `Modules/Dispatch` contains only `.gitkeep`. The Admin dispatch centre and live map are demo screens running on browser data.

**What is recommended.**

1. Dispatch becomes one more module in the existing application, using the existing PostgreSQL database. No new infrastructure.
2. Orders owns the order, its status and its assignments. Dispatch owns attempts, batches and offers. Finance owns money.
3. Dispatch starts in the same transaction that saves the order, so an order can never be saved and forgotten.
4. Deadlines live in database rows. A worker may be late or restart without changing any result.
5. One fixed lock order plus partial unique indexes decide every race.
6. Build Admin private offers first. That path needs none of the open batch values.

**What blocks the work.** Section 20 lists the owner decisions. Two matter most:

- **Distances.** The register already marks the 5/10/city policy as superseded by 3 km → 10 km → Admin (D-A93). This task asks for the choice to be confirmed, so both are shown in section 8 and none is selected.
- **Batch values** (D-P46): Captains per batch, duration, number of batches.

The commission snapshot moment no longer blocks anything. It is order creation (D-A116), so every new order will have its commission before the first offer, which the Captain app requires.

---

## 2. Current implementation audit

### 2.1 Answers to the fourteen questions

| # | Question | Answer (fact) | Evidence |
|---|---|---|---|
| 1 | Merchant creates an order | The server locks the quote, re-checks eligibility and saves one order, its audit row and the replay record in one transaction | `Modules/Orders/Features/OrderEndpoints.cs`, `MerchantOrderEndpoints.CreateAsync` |
| 2 | Admin creates an external order | Not possible on the server. The live page is a review with a disabled button. The demo creates demo orders | `src/features/admin/external-delivery/ExternalDeliveryPage.tsx`; [contract proposal](2026-12-08-admin-external-order-contract.md); D-A114 |
| 3 | Initial status | `pending_dispatch` | `Modules/Orders/Domain/OrderEntities.cs`, `OrderStatuses.PendingDispatch` |
| 4 | Dispatch worker or orchestrator | None. No hosted service is registered | `Platform/Hosting/ShahmApplication.cs`; `Modules/Dispatch/.gitkeep` |
| 5 | Candidates calculated by the backend | No. Only the wallet part of eligibility exists, and nothing calls it | `Modules/Finance/Contracts/ICaptainWorkEligibility.cs` |
| 6 | Offers persisted | No. There is no `dispatch` schema | `Platform/Persistence/Migrations/` |
| 7 | Captain retrieves an offer | No route | `ShahmApplication.UseShahmApi` |
| 8 | Captain accepts or rejects | No accept route. Rejecting is not part of the product (D-A91) | Register line 219 |
| 9 | Atomic assignment | No writer. The table and its one-active-per-order index exist | `Modules/Orders/Infrastructure/OrdersConfiguration.cs`, `uq_order_assignments_active_order` |
| 10 | Admin assigns manually | No | — |
| 11 | Pickup and delivery states | The names are allowed by a check constraint; no code writes them | `ck_orders_status` |
| 12 | Cancellation | No | — |
| 13 | Delivery connected to Finance | No. The ledger accepts a commission debit and the calculator exists, but neither is called by an order | `Modules/Finance/Contracts/ICommissionTermsProvider.cs`; `uq_wallet_entries_commission_order` |
| 14 | Real and demo screens | See 2.3 | `src/app/App.tsx` |

### 2.2 Current flow

```mermaid
sequenceDiagram
    autonumber
    actor M as Merchant web
    participant O as Orders
    participant P as Pricing
    participant DB as PostgreSQL
    actor A as Admin web
    actor C as Captain app
    M->>O: POST /merchant/delivery-quotes
    O->>P: IMerchantOrdering.EvaluateAsync
    O->>DB: insert delivery quote
    M->>O: POST /merchant/orders with Idempotency-Key
    O->>DB: lock quote, insert order pending_dispatch, audit
    O-->>M: 201 SH-number
    A->>O: GET /admin/merchants/{id}/orders
    O-->>A: status pending_dispatch
    Note over O,C: The flow ends here. No offer, assignment or status change exists.
    C--xO: The app sends no order, offer, availability or location request
```

### 2.3 Feature matrix

| Feature | Classification | Evidence |
|---|---|---|
| Merchant quote and immediate order | Implemented and verified | `backend/tests/Integration/OrderTests.cs`; last full run in the [readiness record](../../changes/2026-12-12-admin-operational-readiness.md) |
| Admin list of one branch's orders | Implemented and verified | `AdminMerchantOrderEndpoints` |
| Assigned Captain reads the order | Implemented and verified by seeding an assignment in a test; unreachable in use | `CaptainOrderEndpoints.GetAsync`; `OrderTests.Only_the_assigned_Captain_reads_the_goods_amount_beside_the_delivery_fee` |
| Assignment table | Partially implemented: storage only. **No index limits a Captain to one active assignment** | `ix_order_assignments_captain_active` is not unique |
| Captain availability | Partially implemented: a row created as unavailable, plus a read port. No route changes it | `Modules/Tracking/` |
| Captain location | Missing | No table or route |
| Wallet rule for new work (> −1,000 fils) | Implemented and verified, not called | `CaptainWalletRules.AllowsNewWork`; `WalletTests` |
| Commission rate and formula | Implemented and verified, not called | `CommissionRules`, `CommissionTests` |
| Commission snapshot on an order | Missing. Approved for order creation (D-A116) | The `Order` entity has no commission fields |
| Commission debit | Missing. Storage and uniqueness are ready | `WalletEntryKinds.CommissionDebit` |
| Public rounds, offers, Admin queue | Prototype / demo only | `src/application/dispatchRounds.ts`, `src/features/admin/dispatch/DispatchPage.tsx` |
| Live map | Prototype / demo only | `src/features/admin/live-map/LiveMapPage.tsx`; D-A113 §4 |
| External order creation | Planned, approved in scope (D-A114), details open (D-P58–D-P62) | [Contract proposal](2026-12-08-admin-external-order-contract.md) |
| Scheduled orders | Planned. `scheduled` is allowed in the schema and nothing creates it | `OrderKinds.Scheduled`; D-A92, D-P49 |
| Push, SignalR, outbox | Planned (D-A55) | [Realtime and jobs](../REALTIME_AND_BACKGROUND_JOBS.md) |
| Captain app: offers, active order, workflow, availability, location | Screens and interfaces exist; the production adapters are placeholders | `lib/main.dart` (default repositories); `lib/data/repositories/*_placeholder.dart` |

### 2.4 Defects and traps found while reading

These affect the design. None was changed.

1. **Suspension can race with acceptance.** `AdminAccountEndpoints.SetStatusAsync` locks the Captain's user row, then checks for an active delivery. It is correct only if acceptance locks the same row. Section 10 requires that.
2. **The existing account lock must not be reused for acceptance.** `IAccountProvisioning.LockAsync` takes `FOR UPDATE`. Every command starts by inserting an idempotency row whose foreign key holds `FOR KEY SHARE` on the actor's user row, and PostgreSQL makes those two modes conflict. Two acceptances by one Captain could then deadlock. A recharge (wallet first, then an audit row that references the Captain) could deadlock with an acceptance (Captain first, then wallet). `FOR NO KEY UPDATE` avoids both.
3. **The runtime database login cannot run dispatch yet.** `backend/deploy/staging/runtime-grants.sql` gives no `UPDATE` on `orders.orders`, only `SELECT` on `orders.order_assignments`, and no `UPDATE` on `tracking.captain_availability`.
4. **A comment in the web prototype is wrong.** `src/domain/location.ts` says a 60 s interval with a 90 s limit means "one missed report does not hide a Captain". After one missed report the position reaches 120 s before the next one, so the Captain is ineligible for about 30 s.

---

## 3. Current architecture

Arrows are the references found in the code today, without entity-configuration foreign keys. Solid: through `Contracts`. Dashed: allowed reads of another module's `Domain`. Every module also reads the signed-in session through `Identity.Security`; that is left out.

```mermaid
flowchart LR
    subgraph current["CURRENT: one ASP.NET Core application, one ShahmDbContext, one PostgreSQL"]
        Accounts --> Finance
        Accounts --> Tracking
        Accounts --> Orders
        Accounts --> Identity
        Accounts -.-> Catalogue
        Orders --> Accounts
        Orders --> Pricing
        Pricing --> Accounts
        Pricing -.-> Catalogue
        Finance --> Orders
        Finance --> Identity
        Identity --> Orders
        Dispatch["Dispatch (empty folder)"]
    end
```

- Merchants are not a separate module. Branches and pickup points belong to Accounts and are reached through `IMerchantBranches`.
- Notifications is not a module and no notification code exists.
- All modules share one scoped `ShahmDbContext`. "No direct cross-module access" here means a module never queries another module's tables or entities; it does not mean separate contexts. `backend/tests/Unit/ModuleBoundaryTests.cs` enforces this, including raw SQL.
- **Cycles through contracts already exist:** Accounts ⇄ Orders, and longer ones through Identity and Finance (for example Accounts → Finance → Orders → Accounts). The tests allow cycles through contracts and forbid any other kind.

---

## 4. Proposed architecture

```mermaid
flowchart TB
    subgraph proposed["PROPOSED: Dispatch sits above the other modules; nothing depends on it"]
        Dispatch["Dispatch (PROPOSED)<br/>attempts, batches, offers, worker"]
        Dispatch -->|"IOrderDispatch: lock, change status, assign"| Orders
        Dispatch -->|"ICaptainWorkEligibility, ICaptainWalletReader"| Finance
        Orders -->|"ICommissionTermsProvider, at order creation"| Finance
        Dispatch -->|"ICaptainProximity, ICaptainAvailabilityReader"| Tracking
        Dispatch -->|"ICaptainAccountGate"| Identity
        Dispatch -.->|"implements IOrderPlacedEffect, IOrderClosedEffect"| Orders
        Finance -.->|"implements IDeliveryCompletedEffect"| Orders
        Outbox["Platform outbox (PROPOSED)"]
        Dispatch --> Outbox
        Orders --> Outbox
    end
```

**Why the dashed arrows.** Orders must tell Dispatch "an order was placed" and "this order closed", and tell Finance "this order was delivered". If Orders called their contracts, two new cycles would appear. Instead Orders declares small interfaces in its own `Contracts`, and Dispatch and Finance implement them. The composition root connects them. The calls run inside the same transaction.

This departs from R4.1, where Orders calls `IDispatchOfferControl` and `ILedger` directly. The behaviour is the same; only the direction of the reference changes.

**One new direct reference: Orders → Finance.** Order creation calls the existing `ICommissionTermsProvider`. Finance already refers to Orders through `IOrderLabelReader`, so the two now refer to each other. They were already in one cycle through Accounts (section 3), and the boundary tests allow cycles through contracts. The dispatch effects add no other cycle.

### 4.1 Cross-module interactions

Every call uses the caller's transaction unless stated. If one fails, the whole command rolls back.

| Caller → owner | Contract | State | Purpose | On failure |
|---|---|---|---|---|
| Orders → Dispatch | `IOrderPlacedEffect` (declared by Orders) | Proposed | Create the dispatch attempt with the order | The order is not created |
| Orders → Dispatch | `IOrderClosedEffect` (declared by Orders) | Proposed | Withdraw offers and end the attempt on cancellation | Cancellation fails |
| Dispatch → Orders | `IOrderDispatch` | Proposed; replaces R4.1 `IOrderDispatchReader` and `IOrderAssignmentWriter` | Lock an order, read dispatch facts, change its status, create an assignment | `409`; nothing written |
| Dispatch → Orders | `ICaptainActiveDeliveryReader` | Exists for one Captain; a list version is proposed | Exclude busy Captains | No offer sent |
| Dispatch → Tracking | `ICaptainProximity` | Proposed (R4.1 `ICaptainSpatialCandidateReader`) | Nearest available Captains with a valid position | Attempt stays due; the worker retries |
| Dispatch → Identity | `ICaptainAccountGate` | Proposed | Read active accounts and sessions for a list; lock one Captain | `409 not_eligible` |
| Dispatch → Finance | `ICaptainWalletReader`, `ICaptainWorkEligibility` | Exist | Wallet rule: a list without locks, then one Captain with a lock | `409 not_eligible` |
| Orders → Finance | `ICommissionTermsProvider` | Exists, not called yet | Rate and amount for the snapshot at order creation (D-A116). Dispatch never calls it | The order is not created |
| Orders → Finance | `IDeliveryCompletedEffect` (declared by Orders) | Proposed | Post the single commission debit | Completion fails |
| Any → Platform | Outbox writer | Proposed | Record a hint in the same transaction | Command fails |
| Outbox worker → push or SignalR | Transport adapter | Proposed | Tell a client to re-read. Runs after commit, outside any transaction | Retried; no business effect |

---

## 5. Order lifecycle

### 5.1 States

The ten status names are already in the database constraint. **No new status is proposed.** Orders owns all of them.

| Status | Meaning | Shown to Admin as |
|---|---|---|
| `pending_dispatch` | Not offered to anyone now. Either the worker has not opened the first batch, or it waits for Admin after Broadcast OFF or an ended private offer | Queue, unless an attempt is running |
| `awaiting_captain` | Public offers are open | Being offered |
| `offered_privately` | One private offer is open | Being offered |
| `dispatch_expired` | Automatic batches ended without acceptance. Not a cancellation | Queue, with a reason |
| `accepted` | A Captain accepted and holds the active assignment | Active |
| `heading_to_pickup` | A Captain started a confirmed scheduled commitment | Active |
| `picked_up` | The Captain has the goods | Active |
| `on_the_way` | Delivery started | Active |
| `delivered` | Final | History |
| `cancelled` | Final | History |

Items from the task list that should **not** become statuses:

| Item | How it is represented |
|---|---|
| Arrival at the shop | A time, `pickup_arrived_at`, set once (D-A90) |
| Reassigned | The old assignment ends and a new one starts; the order keeps its status |
| Post-pickup incident | An Admin event. Its contract is open (D-P48, D-P49) |
| "Captain heading to pickup" on an immediate order | `accepted` already covers it. The app treats both statuses as one pickup leg and never sends a transition between them (`lib/domain/entities/active_order.dart`) |

### 5.2 Transitions

Each transition locks the order row, writes one `order_events` row with actor and server time, and writes one outbox row. Commands by people use `Idempotency-Key`: the same key returns the first result. A lost race returns `409` and changes nothing. Admin commands also write an audit row.

| # | From → to | Actor | Preconditions | Other effects |
|---|---|---|---|---|
| T1 | none → `pending_dispatch` | Merchant (exists), Admin for an external order (planned) | Valid quote, branch can order | Commission snapshot saved with the order (D-A116); dispatch attempt created |
| T2 | `pending_dispatch` → `awaiting_captain` | Worker | Immediate order, attempt running, Broadcast ON, at least one eligible Captain | Batch and offers |
| T3 | `pending_dispatch` or `awaiting_captain` → `dispatch_expired` | Worker | No batch left, or nobody eligible | Attempt handed to Admin with a reason |
| T4 | `awaiting_captain` → `pending_dispatch` | Admin turns Broadcast OFF | Order not accepted | Public offers withdrawn; attempt handed to Admin |
| T5 | `pending_dispatch` or `dispatch_expired` → `offered_privately` | Admin | Immediate order in the queue, Captain eligible | One private offer |
| T6 | `offered_privately` → `pending_dispatch` | Worker on expiry, Admin on withdrawal | Offer not accepted | Back to the queue; no automatic next Captain |
| T7 | `dispatch_expired` → `pending_dispatch` | Admin sends it back to public dispatch | Broadcast ON | New attempt. From `pending_dispatch` the status does not change |
| T8 | `awaiting_captain` or `offered_privately` → `accepted` | Captain | Section 9 | Assignment; other offers withdrawn |
| T9 | `pending_dispatch` → `heading_to_pickup` | Captain starts a scheduled commitment | Own current commitment, no active delivery, wallet rule | Assignment. Not in the first release |
| T10 | Arrival; status unchanged | Assigned Captain | `accepted` or `heading_to_pickup` | First `pickup_arrived_at`; a repeat returns the same time |
| T11 | `accepted` or `heading_to_pickup` → `picked_up` | Assigned Captain | Arrival recorded | Merchant stops receiving location |
| T12 | `picked_up` → `on_the_way` | Assigned Captain | — | — |
| T13 | `on_the_way` → `delivered` | Assigned Captain | — | Assignment ends; one commission debit |
| T14 | Any status before arrival → `cancelled` | Merchant, own branch | `pickup_arrived_at` is empty and the order is not final | Offers withdrawn, assignment ended, no debit |
| T15 | Any non-final status → `cancelled` | Admin, with a reason | Not `delivered` (D-P48) | As T14 |
| T16 | Reassignment; status unchanged | Admin | **OWNER DECISION REQUIRED** for the details | Old assignment ended, new one created, arrival kept |

```mermaid
stateDiagram-v2
    state "PROPOSED transitions over the existing status names" as S {
        [*] --> pending_dispatch: T1 exists today
        pending_dispatch --> awaiting_captain: T2 batch opened
        pending_dispatch --> dispatch_expired: T3 nobody eligible
        awaiting_captain --> dispatch_expired: T3 batches ended
        awaiting_captain --> pending_dispatch: T4 Broadcast OFF
        pending_dispatch --> offered_privately: T5 Admin
        dispatch_expired --> offered_privately: T5 Admin
        offered_privately --> pending_dispatch: T6 expired or withdrawn
        dispatch_expired --> pending_dispatch: T7 Admin release
        awaiting_captain --> accepted: T8
        offered_privately --> accepted: T8
        pending_dispatch --> heading_to_pickup: T9 scheduled only
        accepted --> picked_up: T11 after arrival
        heading_to_pickup --> picked_up: T11 after arrival
        picked_up --> on_the_way: T12
        on_the_way --> delivered: T13
        pending_dispatch --> cancelled: T14, T15
        awaiting_captain --> cancelled: T14, T15
        offered_privately --> cancelled: T14, T15
        dispatch_expired --> cancelled: T14, T15
        accepted --> cancelled: T14, T15
        heading_to_pickup --> cancelled: T14, T15
        picked_up --> cancelled: T15 Admin only
        on_the_way --> cancelled: T15 Admin only
        delivered --> [*]
        cancelled --> [*]
    }
```

### 5.3 Authorization

| Action | Merchant | Admin | Captain | Worker |
|---|---|---|---|---|
| Create an order | Own branch | External order only (D-A114) | No | No |
| Open a batch, expire an offer, hand over to Admin | No | No | No | Yes |
| Turn Broadcast ON or OFF, release to public dispatch, send a private offer | No | Yes | No | No |
| Accept an offer | No | No | Only an offer addressed to them | No |
| Arrive, pick up, start, complete | No | No | Only the holder of the active assignment | No |
| Cancel | Own branch, before arrival | Any non-final status | **Never** | No |
| Reassign | No | Yes, contract open | No | No |

### 5.4 Transitions that must be refused

- Anything out of `delivered` or `cancelled`.
- `picked_up` before arrival, and `delivered` from anything but `on_the_way`.
- Accepting an expired, withdrawn, already accepted or foreign offer.
- A stage command carrying an assignment that has ended.
- Merchant cancellation after arrival.
- A private offer while public offers are open, or the reverse.
- A scheduled order entering public dispatch, even after its time.
- A client sending a target status. Each command names an action.

### 5.5 Merchant and external orders

| | Merchant order (exists) | External order (planned, D-A114) |
|---|---|---|
| Creator | Merchant account | Admin, for one registered branch |
| Destination | Area only, no customer point (D-A88) | Area plus a required exact point and an address or building text |
| Fee | Server quote (D-A104) | Server quote |
| Pickup | Branch pickup snapshot | Same, loaded by the server |
| Dispatch | This engine | Same engine, same rules |
| Commission | Snapshot at creation (D-A116) | Same rule (D-A116). Who pays and collects the fee: **OWNER DECISION REQUIRED** (D-P59) |
| Merchant may see and cancel | Yes | **OWNER DECISION REQUIRED** (D-P60) |
| What the Captain sees of the exact point | Not applicable | **OWNER DECISION REQUIRED** (D-P61) |

Dispatch needs no knowledge of the origin. It reads the pickup point, the status, the fee and the stored commission.

### 5.6 Order creation with the commission snapshot (D-A116)

**PROPOSED.** Today's creation saves the order without a snapshot and without a dispatch attempt. The flow is the same for a Merchant order and an Admin external order.

```mermaid
flowchart TD
    A["Merchant or Admin creates an order"] --> B["Orders checks actor, branch, pickup, destination and quote"]
    B --> C["Finance reads the active rate once and calculates the commission"]
    C --> D["Orders saves order + snapshot + dispatch attempt + audit"]
    D --> E{"Committed?"}
    E -- No --> F["Nothing is saved: no order, snapshot or attempt"]
    E -- Yes --> G["Order is pending_dispatch with a fixed commission"]
    G --> H["Dispatch sends public or private offers using the stored values"]
    H --> I["Captain accepts; delivery continues"]
    I --> J["Delivered: Finance debits the stored amount once"]
```

One transaction, in this order:

1. Claim the `Idempotency-Key`. A repeat returns the first result.
2. Lock the quote. Check that it is valid and unused, and that the branch can order.
3. Call `ICommissionTermsProvider.GetForSnapshotAsync` with the quoted fee. It holds the rate row `FOR SHARE` until commit.
4. Save the order as `pending_dispatch` with rate, amount and snapshot time. Read the clock after step 3, so the time is never earlier than the rate it records.
5. Create the dispatch attempt through `IOrderPlacedEffect`.
6. Write the event, audit and receipt, then commit.

- **The quote fixes the fee, not the rate.** If the rate changes between the quote and the order, the order keeps the quoted fee (D-A104) and takes the rate active at creation.
- **The attempt row is the durable start record.** It does the job of an "order created" outbox event without a second mechanism, because Dispatch shares the database.
- **Rate version.** `CommissionTerms.RateEffectiveFrom` identifies it. Proposed: record it in the order's creation audit. No extra column is needed.
- **Scheduled orders** created by a Merchant follow the same rule. Confirming a commitment takes no snapshot.
- **No hold.** Creating, offering, viewing, accepting and assigning do not touch the wallet.

---

## 6. Captain eligibility

The backend decides, twice: when choosing candidates, without locks, and again at acceptance, with locks. The first result never grants a right. A client never sends an eligibility answer.

| Rule | Source and owner | Approved by | Configurable | Missing or stale |
|---|---|---|---|---|
| Account active, role Captain | `auth.users`, Identity | D-A87 | No | Not eligible |
| Current device session (signed in, not revoked or expired) | `auth.user_sessions`, Identity | D-A97 | No | Not eligible |
| Available | `tracking.captain_availability`, Tracking | D-A87 | No | Missing row means not available |
| No active assignment | `orders.order_assignments`, Orders | D-A93, D-A91 | No | Not applicable |
| Position received within 90 s, server time | Proposed `tracking.captain_latest_locations`, Tracking | D-A48, D-A57 | Yes, on the server | Not eligible |
| Reported accuracy within 100 m | Same | D-A57 | Yes, on the server | Not eligible |
| Within the batch radius of the pickup | Same, and the order's pickup snapshot | Section 8 | Yes | Not a candidate. Distance is **not** re-checked at acceptance (proposed) |
| Wallet balance strictly above −1,000 fils | `finance.wallets`, Finance | **D-A109, approved 2026-12-09** | No | No wallet means not eligible |
| Not near a confirmed scheduled pickup (about 30 min) | Proposed commitments, Orders | D-A61, details D-P49 | — | Applies only once scheduled orders exist |
| Push permission granted | No server record today | D-A57, D-A72 | — | **OWNER DECISION REQUIRED**: enforce on the server, or only in the app |

Notes:

- **The wallet threshold is not an open question.** D-A109 is an explicit approval. It reserves nothing and is not a commission hold.
- **No city or service-area rule exists.** D-A94 removed mandatory polygons, and the planned `work_governorate_id` was never added to `Captain`. Only the radius limits candidates. The "whole city" option in section 8 would need a new rule and new data.
- **No recalculation job is needed.** Candidates are computed when a batch opens. A later change of status, position or balance is caught at acceptance. A Captain who becomes unavailable keeps seeing an open offer until it ends, and accepting it returns `409 not_eligible`. Proposed: `GET /captain/offers` returns nothing for a Captain who is unavailable or busy.
- Admin sees computed reasons, never stored text: `account_inactive`, `no_session`, `unavailable`, `busy`, `location_missing`, `location_stale`, `location_inaccurate`, `wallet_below_threshold`, `out_of_range`.

---

## 7. Dispatch engine

### 7.1 Principles

- **The database is the clock's memory.** `dispatch.attempts.next_action_at` says when work is due. The worker only looks for due rows.
- **Correct without the worker.** An offer past `expires_at` cannot be accepted, whether or not the worker has marked it.
- **One attempt per transaction.** A failure affects one order.

### 7.2 Operations

| Operation | Trigger | Writes | Protection against repeats |
|---|---|---|---|
| **Start** | Order created | With Broadcast ON: attempt `running`, due now. With OFF: attempt `handed_off`, reason `broadcast_off` | Same transaction as the order; one running attempt per order |
| **Open a batch** | Attempt due, batch values available | Batch, offers, next due time, T2 on the first one | Order lock, then re-read the attempt; unique `(attempt, batch number)` |
| **Skip an empty batch** | Nobody new in range | Batch with 0 offers; the next one is tried at once in the same transaction | Same |
| **Finish** | Last window passed, or nobody left | T3; offers expired; attempt `handed_off` with a reason | Same |
| **Private offer** | Admin command | T5, one offer | `Idempotency-Key`; one open private offer per order |
| **Private offer ends** | `expires_at` passed | T6 | Order lock, offer must still be open |
| **Broadcast OFF** | Admin command | Switch, T4 for every affected order, offers withdrawn | Settings row lock |
| **Broadcast ON** | Admin command | Switch only | Same |
| **Release to public** | Admin command | T7, new attempt | `Idempotency-Key` |
| **Accept** | Captain command | Section 9 | Section 10 |

**Captain rejection.** There is none: D-A91 removed decline everywhere. An ignored offer expires. The stored value `declined` is not proposed.

**No response.** The same as expiry. It costs the Captain nothing.

**Candidate exclusion.** The prototype never offers one order twice to the same Captain in a cycle. Whether a later batch or a new attempt may repeat a Captain is **OWNER DECISION REQUIRED** (D-P46). The design supports both, because offers keep the attempt and batch they came from.

**Manual assignment.** Approved today: a private offer that the Captain accepts (D-A60), and an Admin-confirmed commitment for scheduled orders (D-A92). Assigning an **immediate** order without the Captain's acceptance has no approval. **OWNER DECISION REQUIRED.** It is not in the proposed API.

**Reassignment.** Admin reassignment is approved in principle, and only the Captain who completes is charged (D-A51, D-A67, D-A74). Not defined: allowed stages, whether the new Captain must accept, and goods handover after pickup (D-P49, D-P54). The table in section 12 already keeps the history it needs.

### 7.3 Public dispatch

```mermaid
sequenceDiagram
    autonumber
    participant O as Orders
    participant D as Dispatch worker (PROPOSED)
    participant T as Tracking (PROPOSED port)
    participant DB as PostgreSQL
    actor C as Captains
    O->>DB: order with commission snapshot + attempt due now, one commit
    D->>DB: find due attempts
    loop until accepted or no batch left
        D->>DB: begin, settings FOR SHARE, lock order, re-read attempt
        D->>T: nearest available Captains within the radius
        D->>D: remove busy, signed out, below wallet threshold, already offered
        D->>DB: batch + offers + next due time + outbox, commit
        DB-->>C: hint after commit: re-read your offers
        C->>D: GET /captain/offers
    end
    alt a Captain accepts first
        C->>D: POST /captain/offers/{id}/accept
        D->>DB: assignment, other offers withdrawn, one commit
    else nobody accepts
        D->>DB: dispatch_expired, reason, one commit
        Note over D,DB: The order is now in the Admin queue
    end
```

### 7.4 Private offer

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin
    participant D as Dispatch (PROPOSED)
    participant DB as PostgreSQL
    actor C as Captain
    A->>D: GET offer candidates
    D-->>A: Captains with reasons and last position time
    A->>D: POST private-offer {captainId} with Idempotency-Key
    D->>DB: lock order, check it is in the queue and the Captain is eligible
    D->>DB: one open offer, order offered_privately, commit
    C->>D: GET /captain/offers
    alt accepted in time
        C->>D: POST accept
        D->>DB: assignment, order accepted
    else time passed
        D->>DB: offer expired, order pending_dispatch
        Note over A,D: Back to the queue. Admin chooses again.
    end
```

### 7.5 Broadcast switch

Recorded in D-A60 (that clause is still in force) and `mobile_frontend/docs/project/PRODUCT_OVERVIEW.md` §3.4.

| Question | Recorded rule |
|---|---|
| What OFF withdraws | Every unaccepted **public** offer, at once. Accepting one afterwards is refused, even from an old push |
| Accepted orders | Unchanged |
| Private offers | Continue in both positions |
| Scheduled orders | Outside the switch |
| Unassigned orders | Go to the Admin queue. Proposed status: `pending_dispatch`, as the prototype does |
| Turning ON again | Queued orders stay manual. Admin releases each one explicitly |
| Initial position | **OWNER DECISION REQUIRED.** Recommended: OFF until the batch values are approved |

The behaviour on re-enabling is therefore already decided; section 20 only asks for confirmation.

---

## 8. Round policy: alternatives

### 8.1 The records

| Policy | Where | Date | State in the register |
|---|---|---|---|
| **A.** 3 nearest within 5 km for 60 s, 3 new within 10 km for 60 s, then all remaining eligible Captains in the city for 60 s | D-A46 (line 97), D-A60 (line 118), D-P33 (line 443) | 2026-11-12; consolidated through 2026-11-14 | Rounds clause marked **superseded 2026-12-02 by D-A93** |
| Intermediate: 5 km, 10 km, 10 km, then Admin | `web_frontend/docs/owner-requirements-2026-11-25.md` §2 | 2026-11-25 | Replaced in the web by the next row |
| **B.** Start at 3 km, never beyond 10 km, small batches, then Admin | D-A93 (line 221) | 2026-12-02 | Approved, newest entry |

Two documents still show policy A without a note: `mobile_frontend/docs/project/PROJECT_STATUS.md` line 311, and `mobile_frontend/docs/quality/reports/2026-11-22-post-fix/03_SYSTEM_DATA_REQUIREMENTS.md` line 111.

**Implemented in code:** neither on the server. The web demo simulates B with 3 Captains, three batches and 60 s, which `src/domain/dispatch.ts` labels as simulation values.

### 8.2 Comparison

| | A: 5 → 10 → city | B: 3 → 10 → Admin |
|---|---|---|
| First reach | Wider, so more Captains at once | Nearer Captains first |
| Last step | Everybody remaining gets the offer | Admin decides |
| Longest automatic pickup trip | No limit | 10 km |
| Admin workload | Lower | Higher when few Captains are near |
| Notification load | High in the last round | Bounded |
| Extra work | Needs a "city" for each Captain and order. D-A94 removed the City level, so this data does not exist | None |
| Owner | **OWNER DECISION REQUIRED: confirm A or B** | |

Both fit the same engine. A policy is a list of steps, each with a radius, a Captain limit and a duration. The choice changes data, except that A also needs the city rule.

### 8.3 Values nobody has approved

| Value | What is recorded | State |
|---|---|---|
| Captains per batch | 3 in A; "small batches" in B; 3 in the demo | OWNER DECISION REQUIRED |
| Batch duration | 60 s in A; not stated in B; 60 s in the demo | OWNER DECISION REQUIRED |
| Number of batches and radii between 3 and 10 km | Not stated | OWNER DECISION REQUIRED |
| Does an earlier offer stay open when the next batch opens | Yes in D-A46, whose rounds were superseded; reopened by D-P46 | OWNER DECISION REQUIRED |
| May a Captain receive the same order again | Not stated | OWNER DECISION REQUIRED |
| Is "3 km" straight-line or by road | Not stated; the demo uses straight-line and notes it as open | OWNER DECISION REQUIRED |
| Private offer duration | 2 minutes (D-A60). The demo uses 60 s | Recorded; please confirm |
| After the last batch | Admin queue (A and B agree, after different rounds) | Decided |

**Proposed safeguard:** the settings row may leave these values empty, and the database refuses to turn Broadcast ON while any is empty. The private path can then go live first without anyone inventing a number.

---

## 9. Offer lifecycle

An offer is an invitation. It is separate from the order, and it never assigns anything by itself.

```mermaid
stateDiagram-v2
    state "PROPOSED offer lifecycle" as F {
        [*] --> open: batch or private offer
        open --> accepted: first valid acceptance
        open --> expired: time passed or attempt finished
        open --> withdrawn: Broadcast OFF, cancelled, another Captain accepted, Admin withdrew
        accepted --> [*]
        expired --> [*]
        withdrawn --> [*]
    }
```

| Item in the task list | Treatment |
|---|---|
| Created, available to the Captain | `open`. The offer is available when `GET /captain/offers` returns it |
| Rejected | Not used (D-A91) |
| Superseded by another round | `expired`, only if the owner decides that a new batch closes earlier offers |
| Notification failed | Not an offer state. It is recorded on the outbox row; the offer stays valid and readable |

**Fields:** offer, order, Captain, mode (`public` or `admin_private`), batch (public only), distance at selection, creating Admin (private only), status, created, expires, closed and close reason, all times UTC. The batch number gives the round. Section 12 has the table.

**Delivery.** Push and SignalR only say "read again" (D-A55, D-A72). The list read and the accept command are authoritative. The offer shows store name, pickup label, destination **area**, fee, the stored commission rate and amount, and expiry. Dispatch copies these from the order and never calculates them. It never shows customer name, phone, notes or the goods amount; those belong to the assigned Captain (D-A105).

### Acceptance transaction

1. Claim the `Idempotency-Key`. A repeat returns the stored receipt.
2. Read the offer. If it is missing or belongs to another Captain, answer `404`.
3. Lock the dispatch settings `FOR SHARE`. A public offer needs Broadcast ON.
4. Lock the order. It must be `awaiting_captain` or `offered_privately`.
5. Lock the offer. It must be `open`, and `expires_at` must be later than the server clock **read now, after the locks were obtained**.
6. Lock the Captain's account. Check that the account is active and the session has not been revoked.
7. Check availability, position and no active assignment.
8. Check the wallet with its lock.
9. Write: offer accepted, the order's other offers withdrawn, attempt finished, assignment, order `accepted`, event, outbox. The commission on the order is not touched.
10. Commit. Return offer, order, assignment and status only.

The receipt carries no customer data, because idempotency rows store the response. The client then reads `GET /captain/orders/active`. This matches the app, whose `acceptOffer` returns nothing and re-reads (`lib/domain/repositories/order_offer_repository.dart`). It departs from the R4.1 catalog, which returns the full order.

---

## 10. Concurrency and idempotency

### 10.1 One lock order

Every command that needs several of these takes them in this order:

> quote → commission settings → dispatch settings → order → attempt → offer → Captain account → wallet

- Only order creation takes the first two, and a rate change takes only the commission settings. Acceptance and completion never read the rate.
- Several rows of one kind are locked in id order.
- The Captain account uses `FOR NO KEY UPDATE` (section 2.4, item 2). It still blocks suspension, sign-in on another device and a second acceptance.
- Orders locks orders, Identity locks accounts, Finance locks wallets: each through its contract, so the raw-SQL boundary test keeps passing.
- Three commands meeting on one Captain can still deadlock in rare cases. PostgreSQL cancels one, and `ShahmExceptionHandler` already answers `409 concurrent_update`.

### 10.2 Races

"Test" names a proposed PostgreSQL integration test.

| # | Race | Invariant | Mechanism | Loser gets | Test |
|---|---|---|---|---|---|
| 1 | Two Captains accept one order | One active assignment per order | Order lock; existing `uq_order_assignments_active_order` | `409 offer_unavailable` | `Two_captains_accept_one_order` |
| 2 | One Captain accepts two orders | One active assignment per Captain | Captain lock; **new** unique index on the Captain where the assignment is active | `409 already_assigned` | `One_captain_accepts_two_orders` |
| 3 | Two workers process one attempt | One batch per number, no duplicate offer | Order lock, re-read the attempt, two unique indexes | Finds nothing due | `Two_workers_open_one_batch` |
| 4 | Accept at the moment of expiry | No acceptance at or after `expires_at` | Clock read after the locks | `409 offer_unavailable` | `Accept_waits_past_expiry` |
| 5 | Admin sends a private offer while a Captain accepts | One outcome | Order lock and required status | `409 order_not_in_queue` | `Private_offer_races_acceptance` |
| 6 | Old Captain acts after reassignment | Only the active assignment can act | Order lock; the command carries the assignment id | `409 not_assigned` | `Stale_assignment_is_refused` |
| 7 | Delivery completed twice | One completion | Order lock, status; same key replays | Same key: same receipt. New key: open (R4.1 item C4) | `Completion_is_applied_once` |
| 8 | Debit posted twice | One debit per order | Same transaction; existing `uq_wallet_entries_commission_order` and `uq_wallet_entries_financial_effect` | Rolled back | `Debit_is_posted_once` |
| 9 | Broadcast OFF while a Captain accepts | After OFF commits, no public acceptance | Settings `FOR SHARE` against `FOR UPDATE` | `409 offer_unavailable` | `Broadcast_off_races_acceptance` |
| 10 | Merchant cancels while the Captain arrives | Exactly one wins | Order lock | `captain_arrived` or `order_cancelled` | `Arrival_races_cancel` |
| 11 | Suspension while accepting | No suspended Captain with a new delivery | Captain account lock | `account_has_active_delivery` or `not_eligible` | `Suspension_races_acceptance` |
| 12 | Debit crosses the threshold while accepting | The balance checked is the balance committed | Wallet lock | `409 not_eligible`, if the debit was first | `Debit_races_acceptance` |
| 13 | Admin changes the rate while an order is created | The order uses exactly one complete rate version | Rate row: `FOR SHARE` by creation, `FOR UPDATE` by the change. Whoever gets the row first goes first | Nobody. Creation first: old rate, and the change waits. Change first: creation waits, then reads the new rate | `Rate_change_races_order_creation` |

### 10.3 Choice of mechanism

| Mechanism | Use |
|---|---|
| Row locks | Primary. The code already works this way |
| Partial unique indexes | Final protection if code is wrong. New constraint names must be added to `ShahmExceptionHandler`, or they return `500` |
| `IdempotentCommandRunner` | Reused unchanged for people's commands. The worker has no actor, so it relies on locks and unique indexes |
| Conditional updates, concurrency tokens | Not needed on top of row locks |
| Outbox | Needed as soon as hints are sent, because a hint must not be lost when the process stops after commit |
| Inbox | Not needed. No external message causes a business change |

```mermaid
sequenceDiagram
    autonumber
    actor A as Captain A
    actor B as Captain B
    participant D as Dispatch (PROPOSED)
    participant DB as PostgreSQL
    par
        A->>D: accept offer 1
        D->>DB: lock order: granted
    and
        B->>D: accept offer 2
        D->>DB: lock order: waits
    end
    D->>DB: A: offer 1 accepted, offer 2 withdrawn, assignment, commit
    D-->>A: 200 accepted
    DB-->>D: B: lock granted, order is accepted
    D->>DB: B: roll back
    D-->>B: 409 offer_unavailable
```

---

## 11. Module ownership

| Module | Owns | New work |
|---|---|---|
| **Orders** | Order with its commission snapshot, status, assignments, events, cancellation, stage commands | Snapshot at creation; status rules in `Domain`; `IOrderDispatch`; three effect interfaces; stage and cancel commands; Admin order reads |
| **Dispatch** | Settings, attempts, batches, offers, acceptance, Admin queue | Everything. Reads the stored commission only. Acceptance lives here because it starts from an offer; Orders still writes the order and the assignment |
| **Tracking** | Availability, latest position | Availability command, position intake, proximity query |
| **Identity** | Accounts, sessions | `ICaptainAccountGate` |
| **Accounts** | Captains, branches, pickup points | Nothing for the first release |
| **Pricing** | Coverage, prices, ordering rule | Nothing. Dispatch never calculates a fee |
| **Finance** | Wallet, ledger, rate, commission formula | `IDeliveryCompletedEffect` implementation. The snapshot contract already exists |
| **Platform** | Idempotency, audit, hosting | Outbox table, worker, transport adapter |

Notifications does not need to be a module while it holds no business rule. The outbox and its adapters belong to Platform.

`ModuleBoundaryTests` needs `["dispatch"] = "Dispatch"` in its schema list when the first file appears; its module scan fails until then. `docs/backend/ARCHITECTURE.md` still describes Orders as "Port only (R1)" and should be corrected in the implementation task.

---

## 12. Database proposal

PostgreSQL with PostGIS, all times `timestamptz`, all ids `uuid`, all foreign keys `RESTRICT`. The tables start from the [existing design](../../database/DATA_DICTIONARY.md); differences are marked. R7 is reserved for external orders and R8 exists, so a new migration would be R9 or later.

```mermaid
erDiagram
    ORDERS ||--o{ ORDER_ASSIGNMENTS : "has history"
    ORDERS ||--o{ ORDER_EVENTS_PROPOSED : records
    ORDERS ||--o{ DISPATCH_ATTEMPTS_PROPOSED : "tried by"
    DISPATCH_ATTEMPTS_PROPOSED ||--o{ DISPATCH_BATCHES_PROPOSED : opens
    DISPATCH_BATCHES_PROPOSED |o--o{ ORDER_OFFERS_PROPOSED : sends
    ORDERS ||--o{ ORDER_OFFERS_PROPOSED : "offered as"
    CAPTAINS ||--o{ ORDER_OFFERS_PROPOSED : receives
    CAPTAINS ||--o{ ORDER_ASSIGNMENTS : holds
    ORDER_OFFERS_PROPOSED |o--o| ORDER_ASSIGNMENTS : "accepted into"
    CAPTAINS ||--|| CAPTAIN_AVAILABILITY : has
    CAPTAINS ||--o| CAPTAIN_LATEST_LOCATIONS_PROPOSED : reports
    CAPTAINS ||--|| WALLETS : owns
    WALLETS ||--o{ WALLET_ENTRIES : records
    ORDERS |o--o| WALLET_ENTRIES : "one commission debit"
```

### 12.1 New tables

**`dispatch.settings`** (Dispatch). One row.

| Field | Type | Rule |
|---|---|---|
| `id` | smallint | PK, always 1 |
| `public_dispatch_enabled` | boolean | Check: cannot be true while a policy value is empty |
| `policy` | jsonb, nullable | Ordered steps: radius, Captain limit, duration. **Differs** from the design, whose fixed columns cannot express unequal steps |
| `private_offer_seconds` | integer, nullable | > 0 |
| `policy_revision` | bigint | Increases with each change |
| `updated_at`, `updated_by_user_id` | timestamptz, uuid | Changes audited with old and new values |

**`dispatch.attempts`** (Dispatch). One automatic try for an order, or its place in the Admin queue.

| Field | Type | Rule |
|---|---|---|
| `id`, `order_id` | uuid | PK; FK to orders |
| `status` | varchar(20) | `running`, `accepted`, `handed_off`, `cancelled` |
| `policy_snapshot` | jsonb, nullable | The steps in force at the start, so a settings change does not alter a running attempt |
| `next_action_at` | timestamptz, nullable | Set only while `running`. **New** |
| `started_at`, `ended_at` | timestamptz | `ended_at` set when not running |
| `end_reason` | varchar(40), nullable | `accepted`, `no_eligible_captain`, `none_in_range`, `batches_exhausted`, `broadcast_off`, `order_cancelled` |

Indexes: unique `(order_id)` where `status = 'running'`; `(next_action_at)` where `status = 'running'`, for the worker; `(order_id, started_at)`, for history.

**`dispatch.batches`** (Dispatch). `id`, `attempt_id`, `batch_number`, `radius_m`, `offer_count`, `opened_at`, `window_ends_at`. Unique `(attempt_id, batch_number)`. `window_ends_at` equals `opened_at` for a skipped batch.

**`dispatch.order_offers`** (Dispatch).

| Field | Type | Rule |
|---|---|---|
| `id`, `order_id`, `captain_user_id` | uuid | PK; FKs |
| `batch_id` | uuid, nullable | Present exactly when the mode is `public` |
| `offer_mode` | varchar(20) | `public`, `admin_private` |
| `status` | varchar(20) | `open`, `accepted`, `expired`, `withdrawn` |
| `distance_m` | integer, nullable | At selection; explains the choice later |
| `created_by_user_id` | uuid, nullable | Admin, private offers only |
| `created_at`, `expires_at` | timestamptz | `expires_at > created_at` |
| `closed_at`, `close_reason` | timestamptz, varchar(40) | Both set when not `open` |

Indexes: unique `(order_id, captain_user_id)` where open; unique `(order_id)` where open and private; unique `(batch_id, captain_user_id)`; `(captain_user_id, expires_at)` where open, for the Captain's list; `(expires_at)` where open and private, for the worker; `(order_id, created_at)`, for history.

**`orders.order_events`** (Orders). Append-only: `id`, `order_id`, `assignment_id` (nullable), `actor_user_id` (empty for the worker), `event_type`, `from_status`, `to_status`, `reason`, `occurred_at`. Index `(order_id, occurred_at)`. No customer data.

**`tracking.captain_latest_locations`** (Tracking). One row per Captain: `captain_user_id` PK, `session_id`, `position geography(Point,4326)`, `accuracy_m`, `captured_at`, `received_at`, `sequence_number`. GiST index on `position`. No history is kept (D-A98).

**`system.outbox_messages`** (Platform). As designed, with the R4.1 lease token. Payload holds identifiers only.

### 12.2 Changes to existing tables

| Table | Change |
|---|---|
| `orders.orders` | Add `pickup_arrived_at`, `delivered_at`, `cancelled_at`, `commission_rate_percent_snapshot` and `commission_amount_snapshot` (Decimal, D-A117; proposed `numeric(5,2)` and `numeric(19,3)`), `commission_snapshot_at`. The three commission fields are written together with the order and never updated (D-A116). They are empty only on orders created before this is built. There is no second copy in Finance or Dispatch. Partial index on open statuses by `created_at`, for Admin lists |
| `orders.order_assignments` | Add `offer_id` (nullable, unique), `start_reason`, `end_reason`, `actor_user_id`. **Add unique `(captain_user_id)` where `ended_at IS NULL`** |
| `runtime-grants.sql` | New schema and tables; `UPDATE` on orders, assignments and availability. `FOR SHARE` also needs `UPDATE`. Update in the same change and cover with `RuntimeGrantsTests` |

### 12.3 What is deliberately left out

- A dispatch session table: an attempt is one.
- A separate idempotency table: `system.idempotency_records` is enough.
- A `captain_id` on the order: the active assignment is the only source.
- Scheduled commitments: they come with scheduled orders.

**History after reassignment.** Rows are closed, never overwritten. The old assignment keeps its Captain, start, end and reason, and the new one is another row. Offers and batches stay linked to their attempt.

**Retention.** No policy exists (D-P50). Until one does, nothing is deleted.

---

## 13. API proposal

All routes are under `/api/v1`. Common to every row: role checked by the existing route groups; foreign resources answer `404`; errors use Problem Details with a stable code; `401`, `403` and `503` as today. "Key" means `Idempotency-Key` is required. Paths follow the R4.1 catalog unless marked **new**.

### 13.1 Admin

| Method and route | State | Request → response | Validation and errors | Key |
|---|---|---|---|---|
| GET `/admin/orders?status=&page=` | Proposed | → page of orders with branch, area, fee, status, Captain name | Invalid filter `400` | — |
| GET `/admin/dispatch/queue` | Proposed | → immediate orders waiting for Admin: reason, waiting since, number of attempts | — | — |
| GET `/admin/orders/{ref}/dispatch` | Proposed, **new** | → attempts, batches, offers, outcomes, assignments, events | — | — |
| GET `/admin/orders/{ref}/offer-candidates` | Proposed (Slice C) | → Captains: eligible or not, reasons, distance, last position time | — | — |
| GET `/admin/dispatch/settings` | Proposed | → switch, policy, revision | — | — |
| PATCH `/admin/dispatch/settings` | Proposed | policy, expected revision → settings | Limits `400`; `concurrent_update` | Key |
| POST `/admin/dispatch/broadcast` | Proposed | `{enabled}` → switch, number of orders moved to the queue | `dispatch_policy_incomplete` | Key |
| POST `/admin/orders/{ref}/dispatch` | Proposed | none → receipt | `order_not_in_queue`, `broadcast_off`, `scheduled_order` | Key |
| POST `/admin/orders/{ref}/private-offer` | Proposed | `{captainId}` → offer id, expiry | `order_not_in_queue`, `not_eligible` with reasons, `scheduled_order` | Key |
| POST `/admin/offers/{offerId}/withdraw` | Proposed, **new**, private offers only. Owner to confirm it is wanted | none → receipt | `offer_unavailable` | Key |
| POST `/admin/orders/{ref}/cancel` | Proposed | `{reason}` → receipt | `order_final`, `delivered_settlement_undecided` | Key |
| Reassign | Blocked by an owner decision | — | — | — |
| POST `/admin/orders/external` | Proposed, separate feature | [Its own contract](2026-12-08-admin-external-order-contract.md). The response adds the stored commission fields (section 13.4) | If the snapshot cannot be taken, no order is created | Key |

Admin has no command to pull one order out of public dispatch. `PRODUCT_OVERVIEW.md` §3.4 says it is not required in the first version.

### 13.2 Captain

| Method and route | State | Request → response | Validation and errors | Key |
|---|---|---|---|---|
| GET and PUT `/captain/availability` | Proposed; storage exists | `{available}` → `{available, changedAt}` | PUT: `not_eligible` with reasons | PUT |
| PUT `/captain/location` | Proposed | latitude, longitude, accuracy, capture time, sequence → `204` | Range, (0,0), accuracy ≥ 0. An older sample is ignored without an error | — |
| GET `/captain/offers` | Proposed | → open offers of this Captain, with `serverTime` for the countdown | — | — |
| GET `/captain/offers/{offerId}` | Not proposed: the list already has every field | — | — | — |
| POST `/captain/offers/{offerId}/accept` | Proposed | none → offer, order, assignment, status | `offer_unavailable`, `not_eligible`, `already_assigned` | Key |
| Reject offer | **Not proposed** (D-A91) | — | — | — |
| GET `/captain/orders/active` | Proposed | → active order, or `204` when there is none | — | — |
| GET `/captain/orders/{ref}` | **Exists**, incomplete: no assignment id and no arrival time | → `CaptainOrderDto` | `404` | — |
| GET `/captain/orders/{ref}/outcome` | Proposed | → active, delivered, cancelled or reassigned | — | — |
| POST `/captain/orders/{ref}/arrival` | Proposed | `{assignmentId}` → status, `pickupArrivedAt` | `not_assigned`, `order_cancelled`, `invalid_stage` | Key |
| POST `/captain/orders/{ref}/pickup` | Proposed | same → status | `arrival_required`, `invalid_stage` | Key |
| POST `/captain/orders/{ref}/start-delivery` | Proposed | same → status | `invalid_stage` | Key |
| POST `/captain/orders/{ref}/complete` | Proposed | same → order, `deliveredAt` | `invalid_stage`, `commission_snapshot_missing` | Key |

### 13.3 Merchant

| Method and route | State | Note |
|---|---|---|
| POST `/merchant/orders` | **Exists**, incomplete: no snapshot | Must save the snapshot with the order (section 5.6). Response fields: section 13.4 |
| GET `/merchant/orders`, `/merchant/orders/{ref}` | **Exist** | Later additions: Captain first name after acceptance, and whether cancelling is possible. Nothing else about the Captain (D-A96) |
| POST `/merchant/orders/{ref}/cancel` | Proposed | `captain_arrived`, `order_final`. Key |

### 13.4 Commission fields in responses

All proposed. Every value is read from the order; no client calculates it.

| Field | Meaning | Create order | Captain offer |
|---|---|---|---|
| `deliveryFee` | Fee the commission was calculated from, as a decimal string (D-A117) | Returned today as `deliveryFeeFils` | Yes |
| `commissionRatePercent` | Rate used, as a decimal string | Yes | Yes |
| `commissionAmount` | Commission in dinars, a whole number of fils, as a decimal string | Yes | Yes |
| `commissionSnapshotAtUtc` | When it was fixed | Yes | Not needed |

- The field names come from the owner's decision package. The existing rate API and the Captain app both use basis points (`commissionRateBps`; 2000 = 20%). D-A117 proposes the percentage as a decimal string; the new fields here need only that form. The API shape still needs approval.
- **The Merchant's view is not settled.** Merchant responses carry no commission today, and no recorded rule allows or forbids it. Until the owner answers item W in section 20, return the commission fields to Admin and Captains only.

**How a Captain learns about an offer.** D-A68 rules out frequent polling, and the app has neither a push nor a SignalR package (`pubspec.yaml`). Public batches measured in seconds need one of the two transports approved in D-A55. Private offers can be tried first with re-reading on start, resume and manual refresh.

---

## 14. Finance

### 14.1 What is decided

| Rule | Source |
|---|---|
| No commission hold at any stage | D-A74, D-A84 |
| One global rate; a change affects later orders only | D-A84; `CommissionEndpoints` |
| The rate and amount are fixed when the order is created, for Merchant and Admin external orders, and never change | D-A116 |
| Rate changes are audited | Implemented, `AuditTypes.CommissionRateChanged` |
| One debit, at confirmed delivery by the Captain | D-A74, D-A84 |
| Accepting or cancelling before delivery moves no money | D-A74 |
| After reassignment only the completing Captain is charged | D-A74 |

### 14.2 Hand-off at delivery

```mermaid
sequenceDiagram
    autonumber
    actor C as Captain
    participant O as Orders (PROPOSED command)
    participant F as Finance (PROPOSED effect)
    participant DB as PostgreSQL
    C->>O: POST complete with Idempotency-Key
    O->>DB: begin, lock order, check assignment and on_the_way
    O->>DB: delivered, end assignment, event
    O->>F: IDeliveryCompletedEffect(order, captain, stored amount, effect id)
    F->>DB: lock wallet
    F->>DB: one commission_debit, new balance
    O->>DB: outbox row, receipt, commit
    O-->>C: 200 delivered
    Note over O,DB: Any failure rolls back delivery and debit together
```

- **Same transaction, not an event.** Both modules share one database. A delivered order without its debit, or the reverse, cannot exist. An outbox here would create a gap that then needs repair.
- The amount is the one stored on the order. Finance never reads the current rate at this point.
- The effect id is derived from the order, so a new request key cannot create a second debit.
- A 0% rate still posts one entry of 0. The ledger allows it.
- If the snapshot is missing, which can only be an order created before D-A116 is built, completion is refused with `commission_snapshot_missing`. It is never treated as zero. Admin sees the order as blocked.
- A debit may take the wallet below −1,000 fils. The delivery still completes, and the rule then applies to the next offer.

### 14.3 Unresolved items

**Snapshot moment: resolved by D-A116.** It is order creation. This replaces the moments in D-A59, D-A47 and D-A61 and the recommendation of this document's first version (the first offer).

| Event | Active rate | Result |
|---|---|---|
| Merchant creates order A | 10% | A stores 10% |
| Admin changes the rate | 12% | A stays at 10%, even if it has not been offered yet |
| Admin creates external order B | 12% | B stores 12% |
| Merchant creates order C | 12% | C stores 12% |

The Captain app already fits. `offerAcceptBlock` (`lib/view/navigation/new_offer_sheet_host.dart`) refuses an offer without a snapshot, and under D-A116 every new order will have one before its first offer. The web prototype still snapshots at acceptance, or at Admin confirmation for scheduled orders; it is a demo and does not define the rule.

**Orders created before this is built** have no snapshot. D-A116 forbids recalculating orders retroactively and does not say how to treat these. Proposed: Dispatch sends no offer for such an order, and Admin sees the reason. What happens to them after that is item X in section 20.

| Item | Latest record | Effect on the work |
|---|---|---|
| Minimum and maximum rate | None. The code accepts 0–100% (`CommissionRules.IsSupportedRate`) | One validation rule. **OWNER DECISION REQUIRED** |
| Half-fils rounding | "Nearest fils" (D-A84). The code rounds a half up and says this awaits approval. D-A117 changes the stored type, not this rule | See below. **OWNER DECISION REQUIRED** |
| Debit event | D-A74, D-A84: confirmed delivery | Decided; please confirm it means the Captain's «تم التسليم» |
| Cancellation before delivery | No debit, no fine (D-A74) | Decided |
| Cancellation after delivery | D-P48; Admin cancellation refused meanwhile | **OWNER DECISION REQUIRED** |
| Refund, failed delivery, incident after pickup | Admin-only and separately audited; amounts undefined (D-P48) | **OWNER DECISION REQUIRED**. No route is proposed |
| External orders | Commission as for Merchant orders (D-A116). Who pays and collects the fee: D-P59 | **OWNER DECISION REQUIRED** for the open part |

**When rounding matters.** Fees are multiples of 500 fils, so every rate that is a multiple of 0.2% gives whole fils, and that includes every whole percentage. A half can appear only with other rates: 22.5% of 500 fils is 112.5. Allowing only whole percentages would make the rounding question disappear.

---

## 15. Location and distance

**Today:** there is no Captain position on the server, and the app's location repository is a placeholder. Google is used in the browser to choose points, and in the app to show the pickup map. The backend calls no Google service.

| Topic | Design |
|---|---|
| Storage | Latest valid sample per Captain, owned by Tracking |
| Time | `received_at` comes from the server and decides freshness. `captured_at` is kept to reject older samples |
| Session | A sample counts only for the Captain's current session |
| Stale | `received_at` older than 90 s: no new offers. An active delivery is never cancelled (D-A57) |
| Invalid | Outside coordinate ranges or (0,0): `400`. Accuracy above 100 m: stored for Admin, not eligible. Proposed |
| Access | `ICaptainProximity` returns Captain, distance, accuracy and time. Positions do not leave Tracking otherwise |
| Distance | Straight line from the order's pickup snapshot, with PostGIS `ST_DWithin` and the nearest-first operator |
| Merchant | Sees the position only during the pickup leg of its own order (D-A96) |

**Straight line or road.** Straight line is recommended for choosing candidates: PostGIS is already installed, it needs no external call, and it cannot fail during a batch. Road distance would cost one external request per candidate group and make dispatch depend on Google. D-A52 and D-A62 approve Google Routes only for the assigned Captain's pickup leg. Revisit this only if measurements show that straight-line order often picks a Captain with a clearly longer drive.

**Two conflicting intervals are recorded:**

| State | D-A48, D-A57, `PRODUCT_OVERVIEW.md` §3.6 (2026-11-12) | Owner requirement in the web documents (2026-11-25) |
|---|---|---|
| Available, idle | 30 s | **60 s** |
| Active delivery | 30 s | 30 s |
| Freshness limit | 90 s | 90 s |

**OWNER DECISION REQUIRED.** The later text was never entered in the register. With 30 s, a Captain stays eligible after one missed report. With 60 s, one missed report makes the Captain ineligible until the next one. If 60 s is chosen for battery reasons, the 90 s limit should be reviewed with it.

How to handle samples delayed in transit or sent by a phone with a wrong clock is also open (R4.1 items E8 and C7). The proposal above is the cautious version: server receipt time decides, and a lower sequence number never replaces a higher one.

---

## 16. Failure and recovery

| Scenario | Saved state before | Detection | Recovery | Admin needed | Repeats prevented by | Visible as |
|---|---|---|---|---|---|---|
| Worker stops | Attempt `running` with a due time | Due rows get older | The next run continues from the row | No | Order lock, unique indexes | "Delayed" when a row is overdue; health check |
| Restart during a batch | Batch and offers | Same | Nothing is lost. Offers still expire at their time | No | Same | Same |
| Database down | Last commit | `/health/ready` | Commands return `503`; the client retries with the same key | No | Idempotency record | Service unavailable |
| Push provider down | Offer `open`, outbox row unsent | Failure count | Retry with increasing delay. The offer stays readable | No | A repeated hint only causes a read | Hint failures in diagnostics |
| Captain offline | Old position | 90 s limit | Excluded from the next batch | Only if nobody is left | — | Last position time |
| Stale position at acceptance | Offer `open` | Check at acceptance | `409 not_eligible`; another Captain may accept | No | Rollback | Reason in candidates |
| Accept at expiry | Offer `open` | Clock after locks | One result | No | Order lock | Offer history |
| Broadcast OFF during a batch | Offers `open` | Command | Withdrawn in the same commit | Yes, to handle the queue | Settings lock | Queue with the reason |
| Reassignment while the old Captain acts | Old assignment ended | Assignment id in the command | `409 not_assigned`; the app re-reads | Already involved | Order lock | Assignment history |
| Hint sent twice | Outbox row | — | None needed | No | Stable hint id | — |
| Order saved, dispatch not started | Impossible: one transaction | Diagnostic query for an order without an attempt | Admin releases it | Only for orders created before dispatch existed | One running attempt per order | Queue |

**Orders that already exist.** Orders created before dispatch is released have no attempt. Recommended: show them in the Admin queue and dispatch none of them automatically. Those without a commission snapshot cannot be offered at all until item X in section 20 is answered.

Broadcast OFF locks every affected order in one transaction. That is right while the number of simultaneous offers is small. If it ever becomes slow, the switch can commit first and the orders follow in groups, because acceptance already checks the switch.

---

## 17. Testing and acceptance

These are proposals. None has been written or run. Integration tests use the existing disposable PostgreSQL and the `FakeTimeProvider` in `backend/tests/Integration/Infrastructure/ShahmApiFactory.cs`.

| Level | Cases |
|---|---|
| **Unit** | Every allowed transition and every refused one in 5.4. Eligibility, one reason at a time and at the limits: 90 s, 100 m, −1,000 and −999 fils. Ranking with equal distances. Batch progression, including empty batches. Offer states |
| **Commission snapshot** | The cases in 17.1 |
| **PostgreSQL** | Every race in 10.2. Rollback after a failure between the assignment and the event. History after reassignment. Proximity with points just inside and outside the radius. The API running as the restricted login |
| **API** | Every new route added to `AuthorizationMatrixTests`. Another Captain's offer gives `404`. Same key, same body; same key, different body. Offer responses contain no customer data |
| **Worker** | Two workers on one attempt. Stop after commit and before the hint. Continue after restart |
| **End to end** | Create → batch → accept → arrive → pick up → start → deliver → one debit. Private offer. Nobody eligible. Broadcast OFF, then ON with the queue unchanged. Lost reply, then retry |
| **Architecture** | Dispatch added to `ModuleBoundaryTests`; no module refers to Dispatch |

### 17.1 Commission snapshot cases (D-A116)

| Area | Case | Expected |
|---|---|---|
| Merchant order | Create at 10%, change the rate to 12%, create another | The first stays at 10%; the second stores 12% |
| Merchant order | Dispatch late, through several batches | The snapshot is unchanged after every batch |
| External order | Create, then change the rate before the first private offer | The original snapshot is kept and shown in the offer |
| External order | Create after the change | The new rate |
| Quote | Change the rate between quote and order | Quoted fee, new rate |
| Atomic | Make the snapshot fail | No order, snapshot or attempt |
| Atomic | Make the transaction fail after the calculation | Same |
| Retry | Same key twice | One order, one snapshot, same response |
| Immutable | Try to change a snapshot through any contract; retry dispatch | Not possible; unchanged |
| Settlement | Complete after the rate changed | The debit equals the stored amount |
| Settlement | Retry completion | One debit |
| Wallet | Create, offer, accept, assign | Balance and ledger unchanged |

Cancellation and reassignment apply only the approved rules in section 14.

### 17.2 How to run them

**Time without waiting.** The worker exposes one method, "process what is due", which tests call directly. Tests move the clock, never sleep, and do not start the background loop. Races use two connections and a controlled pause: the first transaction holds its lock until the second is seen waiting in `pg_locks`.

**The EF in-memory provider is not used.** It has no locks, partial indexes or PostGIS.

**Acceptance for a release:** all rows above pass on PostgreSQL; the race tests pass repeatedly; one full delivery is completed on a real device against an isolated database; the ledger balance equals the sum of its entries afterwards.

---

## 18. Observability and Admin operations

**Admin sees for each order:** status, current batch and its end, offered Captains and outcomes, why others were excluded, last position time, assignment history, manual actions and who made them.

**Operators see:** due attempts and the age of the oldest, unsent hints and the age of the oldest, worker's last successful run, acceptance conflicts by code, time from creation to acceptance.

**Correlation.** Logs carry the existing `traceId` plus order, attempt and offer ids.

**Audit required:** Broadcast switch, policy change, release to public, private offer, withdrawal, cancellation, reassignment, with Admin, time, reason and old and new values. Worker actions go to `order_events`, not to the audit table.

**Never shown or logged:** customer name, phone, notes or exact point in logs, hints, offers or audit; a Captain's position to another Captain; a Captain's phone or wallet to a Merchant; tokens.

| Situation | Procedure |
|---|---|
| Nobody eligible | Read the reasons in the candidate list. Send a private offer when someone becomes eligible, or cancel |
| Order stays `pending_dispatch` | Check the Broadcast switch, then the worker's last run. Release the order or send a private offer |
| "I got no offer" | Open the order's dispatch history. If the Captain is listed, the hint failed. If not, read the exclusion reason |
| Accepted, but the screen did not change | Refresh. The server's answer is final; do not assign again |
| Conflict message when acting | Someone was first. Refresh and read the history |
| Worker stopped | Acceptance still works, and so do private offers. Turn Broadcast OFF to move public orders to the queue |
| Change of Captain after pickup | No command until the owner decides. Contact the Captain; do not cancel to work around it |

---

## 19. Performance

No throughput is claimed. Nothing was measured.

| Point | Assessment |
|---|---|
| Candidate search | One indexed PostGIS query, limited to a small page, then three list checks. Fetch the next page only if too few remain |
| Wallet, session and assignment checks | One query each for the whole list, never one per Captain |
| Worker search | A partial index holds only running attempts |
| Position writes | One row updated per report. No history, no outbox |
| Offers sent | Limited by the batch size. The city round of policy A is the only unbounded case |
| Position of one Captain under heavy updates | Expect dead rows; watch autovacuum on that table |
| History | Read per order through an index. Page the lists |
| Admin Captain list | `GET /admin/captains` has no paging today (R-12 in the readiness record). Do not reuse it for candidates |

PostgreSQL is sufficient to start, with the worker inside the API process. No microservices, Kafka or Redis.

| Add | Only when measured |
|---|---|
| A separate worker process | Batches open late although the database is not busy |
| A SignalR backplane | The API needs more than one instance |
| A cache for positions | Position writes measurably slow other commands |
| Partitioned history | Order history queries stay slow with correct indexes |

---

## 20. Owner decision register

The letters are local to this document and are not register ids. "Blocks" says what cannot be finished without an answer.

### Needed first

| | Decision | What is recorded | Question | Blocks |
|---|---|---|---|---|
| A | Dispatch distances | D-A93 (2026-12-02): 3 km → 10 km → Admin, replacing 5 → 10 → city | Confirm 3 → 10 → Admin, or return to 5 → 10 → city? | Public dispatch |
| B | Captains per batch | Open (D-P46) | How many? | Public dispatch |
| C | Batch duration and number | Open (D-P46) | How long is each, how many, and which radii between 3 and 10 km? | Public dispatch |
| D | Earlier offers | Open (D-P46) | Does an offer stay open when the next batch starts? | Public dispatch |
| E | Re-offer | Open (D-P46) | Can one Captain receive the same order again? | Public dispatch |
| F | Commission snapshot | **Decided 2026-12-12: order creation (D-A116, resolves D-P47)** | None | Nothing |

### Confirm an existing record

| | Decision | What is recorded | Question |
|---|---|---|---|
| G | Rejection | D-A91: no reject button | Keep it that way? If so, no exclusion rule is needed |
| H | Private offer | D-A60: 2 minutes; the demo shows 60 s | Confirm 2 minutes? |
| I | Broadcast ON again | D-A60: queued orders stay manual | Confirm? |
| J | Position limit | D-A57: 90 s and 100 m | Confirm? |
| K | Debit event | D-A74, D-A84: delivery confirmed by the Captain | Confirm? |
| L | Wallet rule | D-A109: balance above −1,000 fils | No question; listed because this task treated it as possibly open |

### Needed later

| | Decision | What is recorded | Question | Blocks |
|---|---|---|---|---|
| M | Position interval | 30 s in the register; 60 s when idle in the later web text | Which one when idle? | App location work |
| N | Rate limits | None | Lowest and highest rate? | Validation only |
| O | Half fils | "Nearest"; the code rounds up | Confirm, or allow whole percentages only? | Nothing at whole percentages |
| P | Cancellation money | None before delivery; after it open (D-P48) | What happens after delivery, on failed delivery, refund or an incident? | Those commands |
| Q | Direct assignment | Not approved for immediate orders | May Admin assign without the Captain accepting? | That command |
| R | Reassignment | Approved in principle (D-P49, D-P54 open) | At which stages, and must the new Captain accept? | Reassignment |
| S | Straight line or road | Open | Accept straight line? | Meaning of A |
| T | Push permission | D-A57 requires it for availability | Enforced by the server or only by the app? | Eligibility detail |
| U | First position of the switch | None | Recommended: OFF | Release |
| V | External orders | D-P58–D-P62; commission decided (D-A116) | Who pays and collects the fee, visibility, cancellation, what the Captain sees | External orders |
| W | Merchant sees the commission | No rule | May the Merchant see the commission on its own orders? | Merchant response fields only |
| X | Orders without a snapshot | Nothing recalculated retroactively (D-A116) | What happens to orders created before snapshots exist? | Offering those orders |

---

## 21. Implementation plan

One person owns each contract. The backend publishes an agreed OpenAPI description before a client starts.

| Phase | Content | Owner | Needs | Risk | Done when |
|---|---|---|---|---|---|
| 0 | Review and commit the current uncommitted work; answer the first group of decisions | Owner | — | New work mixed with 132 uncommitted files | Clean starting point |
| 1 | **Commission snapshot at order creation**, transition rules, effect interfaces, API description | Backend (Orders) | 0 | Every order created before this ships has no snapshot | Snapshot cases in 17.1 up to settlement; race 13; unit tests for every transition; description agreed |
| 2 | Availability, position, proximity | Backend (Tracking) | 1 | Interval open (M) | Freshness and radius tests |
| 3 | Attempts, offers, private offer, acceptance, Admin queue reads | Backend (Dispatch, Orders, Identity) | 1, 2 | Locking | Races 1, 2, 4, 5, 6, 11, 12 |
| 4 | Arrival, pickup, start, cancellation | Backend (Orders) | 3 | — | Race 10; refused transitions |
| 5 | Completion and debit | Backend (Orders, Finance) | 4 | Money | Races 7, 8; ledger equals balance |
| 6 | Live Admin screens: orders, queue, private offer, history | Admin Web | Description from 1; server from 3 | Reusing demo state by mistake | Browser test against the real API |
| 7 | App adapters: availability, position, offers, active order, stages | Yousef | Server from 3 to 5 | Background position on real devices | One delivery on a device |
| 8 | Outbox and one transport | Backend (Platform), then Yousef | 3 | Provider accounts and keys | A repeated hint is harmless |
| 9 | Public batches, worker, Broadcast switch | Backend (Dispatch), then Admin Web | 8 and A to E | Wrong values | Races 3 and 9; restart test |
| 10 | Diagnostics, runbook, trial on Staging | All | Tested restore; owner approval | — | Acceptance in section 17 |

Phases 1 to 7 give a complete working path with private offers, without any batch value. Phases 6 and 7 can run at the same time, because they share only the published description.

**Expected areas**

| Phase | Areas |
|---|---|
| 1, 4, 5 | `Modules/Orders/`, `Modules/Finance/Contracts` and `Infrastructure` |
| 2 | `Modules/Tracking/` |
| 3, 9 | `Modules/Dispatch/`, `Modules/Identity/Contracts` |
| 8 | `Platform/` |
| Every backend phase | `ShahmDbContext` configurations, one migration with its SQL, `runtime-grants.sql`, `ShahmApplication.cs`, `ShahmExceptionHandler.cs`, tests, documentation |
| 6 | `src/features/admin/live/`, `src/application/`, `src/infrastructure/data/`, `src/app/backend.ts`. Under D-A115 the demo screens stay separate |
| 7 | `lib/data/`, `lib/main.dart`. Only Yousef |

**Hand-off to Yousef:** the OpenAPI description, example responses, error codes mapped to the app's existing exceptions (`offer_unavailable` → no longer available, `not_eligible` → refused, stage conflicts → state conflict), the commission fields in section 13.4, and the answer to M. The app's interfaces already fit this design. It needs no reject command and no new status.

**Files only one person should touch at a time:** `ShahmApplication.cs`, the model snapshot and `runtime-grants.sql`.

---

## 22. Risks and non-goals

| Risk | Reduced by |
|---|---|
| Demo values adopted as policy | Empty settings and a database check that blocks public dispatch |
| Deadlocks | One lock order, short transactions, race tests |
| Phones stop sending positions in the background | Device tests before public batches; Admin sees the last time |
| No transport for hints | Private offers first |
| Orders pile up without a snapshot before phase 1 ships | Ship the snapshot first; it does not need Dispatch |
| Few Captains, so a large Admin queue | Queue reasons and measured time to acceptance |
| Two people editing one contract | One owner per phase |

**Not part of this design:** customer accounts or payments, holds, route optimisation, several orders per Captain at once, scheduled orders beyond keeping room for them, automatic penalties, microservices.

### Not verified

- No test, build or application was run for this document. "Verified" in section 2 refers to the run recorded on 2026-12-12 in the readiness record.
- Lock conflicts in section 2.4 follow from the code and PostgreSQL's documented lock modes. They were not reproduced.
- Staging and production were not inspected.
- The register was updated last on 2026-12-12 (D-A116). A later decision made outside the repository would not appear here.
