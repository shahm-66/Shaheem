# Realtime and background jobs

**Implementation status: nothing in this file is implemented.** R1 has no SignalR hub, push adapter, outbox table, worker, dispatch, offer or location storage. The rules below are **approved product behaviour** (decision IDs) or **R4.1 design** (linked), and they are labelled as such. The proposed hub and event contract: [R4.1 API catalog → SignalR](../../backend/shahm/docs/reference/API_CATALOG.md#signalr-contract).

## Authority and hints (approved: D-A55, D-A72, D-A73, D-A68/D-P30)

- **REST/PostgreSQL are authoritative.**
  - SignalR (foreground) and FCM/APNs (mobile) only tell a client to **re-read** an authorized REST view.
  - A hint never grants a right. An old or delayed push does not authorize accepting an offer (D-A93).
  - Push delivery is never assumed (D-A55).
- **Hints carry identifiers only** (R4.1 `InvalidationHint` with a stable `EventId`).
  - Replaying a hint causes another read, never another business effect.
  - The historical D-A58 text limits a new-offer push to pickup/delivery areas and fee, with no phone. D-A72 superseded only its feed/unread clause.
- **Client refresh is event-driven, not polling** (D-A68, D-P30).
  - The Captain app re-reads the active order on confirmed acceptance, on startup after the session loads, and on foreground return.
  - Triggers are **coalesced**: a newer trigger during a read forces one fresh follow-up (D-A73).
  - A failed read is "unavailable/retry", never "no active order" and never a logout.
  - Reconnect follows the same rule, and polling would need its own product decision ([R4.1 rules](../../backend/shahm/docs/03_BUSINESS_RULES_AND_TRANSACTIONS.md#command-atomicity-and-failure-outcomes)).
- **Operational alerts stay; the Captain has no notification feed** (D-A72).
  - Retained: FCM/APNs, push permission when going Available, the foreground new-offer sheet and order-state invalidation.
  - Removed: the in-app feed, history and unread count.
  - Admin operational alerts are separate. Their detail and read state are open (**D-P52**).

## Transactional outbox and delivery (approved direction D-A55; mechanics are R4.1 design)

- **Writing:** outbox rows are written **in the same transaction** as the business change. That covers assignment/acceptance, arrival, pickup, start delivery, delivery with its commission debit, cancellation, commitment confirmation/start, recharge and Admin changes. GPS samples never go through the outbox (D-A55).
- **Delivery (design):** after commit, a worker claims events through a **token-fenced lease** (`IOutboxStore` → `OutboxLease`).
  - Recipients are resolved from **current** authorization at send time.
  - Success or retry is recorded conditionally on the lease token, so an old worker cannot overwrite another worker's outcome.
  - Retries are bounded.
  - A send-before-mark failure can repeat a hint. That is harmless, because a hint only triggers a read.
  - This is distinct from the once-only ledger effect, which is enforced by its own uniqueness, independent of any request key (D-A56).
  - [Class design](../../backend/shahm/docs/02_CLASS_DIAGRAM_R4_1.md#core-command-and-read-boundaries), [failure paths with replicas](../../backend/shahm/docs/04_ARCHITECTURE_RESEARCH_AND_OPERATIONS.md#two-replicas-change-several-failure-paths).
- **Hub authorization (design):**
  - Connect, reconnect, each invocation and each outgoing recipient set re-check the session and resource access.
  - **A group name is not a permission.** Captains cannot subscribe to other Captains, and Merchants cannot subscribe to another Merchant's order.

## Dispatch worker and offers

**Approved:**
- **Rounds** (D-A93): start at **3 km**, never beyond **10 km**, small bounded batches, then hand off to the Admin queue. Never broadcast to every Captain in the city.
  - Batch size and count, intermediate radii, windows, whether earlier offers expire, and policy history are open (**D-P46**). The web simulation values are labels, not policy.
- **Acceptance:** the first valid atomic acceptance wins, with server re-checks of session, offer, broadcast state, eligibility and one live assignment per order and per Captain (D-A93, D-A91).
- **Broadcast switch** (D-A60 retained):
  - **OFF** withdraws open public offers and stops further batches without touching accepted work.
  - **ON** does not automatically re-broadcast the Admin backlog.
- **Offer expiry** uses server time. Closing or expiring an offer is an operational event, never a cancellation or a debit (D-A91). Acceptance re-validates even if the expiry worker is behind.
- **Private one-Captain offers** last two minutes in D-A60's retained text. The handoff warns not to settle conflicting durations silently; check before implementing.
- **Scheduled orders** (D-A92) are never started by a timer.
  - The Captain's «بدء الذهاب للاستلام» command starts the commitment.
  - D-A61's conflict review about 1 h before pickup and the instant-offer stop about 30 min before still apply.
  - Early start, rescheduling, no-show and replacement are open (**D-P49**).

**Design (R4.1):**
- The worker persists attempts and batches in PostgreSQL and resumes after a restart.
- The bounded batch read path is distinct from the locked acceptance path (`ICaptainOfferEligibility`).
- Hosted workers run with the API at first; a separate worker deployment waits for measured load.

## GPS handling (approved: D-A57, D-A62; E8/C7 open)

- **Rates and thresholds:**
  - Target one sample about every **30 s** while Available or on an active delivery, subject to OS limits.
  - Offer eligibility needs a valid fix, accuracy within **100 m**, and a **server-received** sample at most **90 s** old in the current session.
  - The Admin sees the last fix and its time.
- **Late samples:** a late or duplicated old sample must not become "new". Capture-time estimation, transit delay and clock skew are open (**E8/C7**).
- **No auto-cancel:** GPS loss or failure excludes the Captain from new offers but **never cancels an active delivery**.
- **Permissions** are requested when going Available, not at startup.
- **Storage:** only the **latest valid sample** per Captain (`tracking.captain_latest_locations`). No per-second archive (D-A98).
- **Routing:** none. D-A123 (2026-12-13) replaced the in-app route and travel time with a button that opens Google Maps. Historical: Google Routes computed only the Merchant pickup leg (D-A62); bill by actual pickup-route calls, not GPS samples ([cost sensitivity](../../backend/shahm/docs/04_ARCHITECTURE_RESEARCH_AND_OPERATIONS.md#capacity-hypotheses-and-cost-reconciliation), historical 2026-12 prices).

## Tracking privacy and revocation (approved: D-A96)

- **Merchant tracking** is authorized per order and live assignment, only during the pickup leg (`accepted` / `heading_to_pickup`, including waiting at the shop before pickup). It never applies to an unstarted commitment.
- **Revocation:**
  - Triggers: `picked_up`, cancellation, completion, reassignment, suspension or session revocation, and loss of authorization.
  - Effect: the server stops sending location to that Merchant, drops queued or late frames for the old assignment, and withholds position fields in `MerchantTrackingDto`. Statuses continue without location.
- **Where it applies:** every layer, including DTOs, hub subscriptions, recipient resolution, reconnect snapshots, cached responses and history. Snapshots carry IDs/revision so clients drop stale in-flight responses.
- **Admin operational tracking** is a separate permission and continues after pickup.
- **Captain contact:** Merchant–Captain contact goes through Admin in V1.

## Scale approach

Scale on measured evidence, not anticipation ([R4.1 research](../../backend/shahm/docs/04_ARCHITECTURE_RESEARCH_AND_OPERATIONS.md)):
- Start with one API process plus in-process SignalR and hosted workers.
- Add replicas or a separate worker when outbox age, offer visibility delay, hub connections or pool waits justify it.
- A SignalR backplane or managed service is needed once there is more than one instance.
- The figures for 100 / 500 / 2,000 senders (about 3.3 / 16.7 / 66.7 location requests per second) are scenario inputs, not measurements.
