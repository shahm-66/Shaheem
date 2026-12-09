# Decision register and review trace · R4.1

This is a handoff ledger, not the canonical owner approval register. **Approved** marks product behavior already documented in the repository. **Included design** identifies a drawn technical shape for review, not authorization to deploy it. **Pending** identifies a choice excluded from current behavior. The diagrams use pages 11 and 06 to make that separation visible. [R4.1 review notes](reference/DESIGN_DECISIONS_R4.md)

## Revision and evidence trail

| Revision | What changed | What it proves |
|---|---|---|
| R3, 2 Dec | Existing area aliases/admin notes and Captain admin notes. R3 recorded bundle/review behavior and Captain actions with D-A100/D-A101/D-A102. The diagram and schema are in repository `docs/database/erd/`. | 32 tables, 250 stored fields, 6 projections/52 read fields, 63 FKs. |
| Original class design, 2 Dec | Added backend classes, roles, use cases, data access, REST, workers, external boundaries, dependency catalog and architecture. | First typed design with 314 types and 80 proposed REST operations. |
| R4, 3 Dec | Corrected composite constraint badges, added 3 stored design fields, introduced owner-port/feature-handler design, read boundary and an Outbox fencing token. | 32 tables, 253 stored fields, six read projections/52 fields, 63 FKs. Focused reading pages and exhaustive catalogs remain available. |
| R4.1, 3 Dec | Closed three remaining private Identity dependencies, grouped eligibility behind one Dispatch contract, specified immutable normalization and pinned the ledger amount source. | Private business-module constructor references 3 → 0 under scoped model scan; the two focused Dispatch consumers 10 → 7; 103 Node normalization fixtures pass; no new field, FK or route since R4. |

Claude's assessment scores, test counts and cherry-pick outcomes are review evidence, not reruns by this handoff. Read the [review index](07_STUDIES_AND_SOURCES.md) for the supplied records and [current design verification](evidence/design_verification.json) for measurements reproduced in Codex. A prototype pass does not prove server concurrency or production readiness.

## Disposition of Claude's 23 R4 items

| ID | Finding | R4.1 disposition |
|---|---|---|
| E1 | Normalized area key missing from schema | Included design: generated normalized key and exact sibling/root uniqueness. R4.1 supplies immutable proposed SQL and web parity fixtures. |
| E2 | Remove Arabic diacritics/tatweel | Pending owner choice. Existing spellings and comparison semantics retained. |
| E3 | Area composite parent FK | Included design: `(parent_area_id, governorate_id)` ↔ `(id, governorate_id)`. |
| E4 | Merchant-specific pickup FK | Included technical design. Order pickup cannot reference a different Merchant. |
| E5 | Readable order number | **Resolved in part 2026-12-06 (D-A106, R4):** server-generated `order_number` (sequence from 10001) and `auth.users.user_number` (from 1001, backfilled), exposed as `orderNumber` (`SH-n`) in authorized order views and `userNumber` (`U-n`) in own-account views; authorization never by number. The exact format remains provisional (owner: `SH-10001` is an example). |
| E6 | Named state, kind, time, phone and fee checks | Included design. New-order eligibility stays separate from stored historical checks. |
| E7 | Outbox lock ownership | Included design: `lease_token`, paired fields and due index. |
| E8 | Estimated capture age | Pending. `estimated_captured_at` remains absent from active storage. |
| E9 | Wallet type/sign/reference rules | Included design; existing global idempotency guarantees require an unpartitioned ledger unless an equivalent design is approved. |
| E10 | Single mobile session index | Included technical design. Rotate under a user lock; D-P44 is separate. |
| E11 | Delivered must have a snapshot | Pending D-P47; legacy missing snapshots remain explicit. |
| C1 | Remove direct cross-module write stores | Included. R4.1 removes the remaining private authentication/authorization dependencies with public contracts. |
| C2 | Break up large services | Included feature handlers. Dependency counts are a review signal, not a numeric architecture rule. |
| C3 | Finance owns posting through ILedger | Included. R4.1 contract uses the already stored snapshot and stable financial effect ID. |
| C4 | Complete replay with a new key | Pending. Same-key replay and uniqueness of commission are already defined; the new-key receipt response needs a contract decision. |
| C5 | Type signatures for Outbox lease | Included. Lease result and completion/retry carry token, and `EventId` stays stable. |
| C6 | Explicit server reconfirmation of changed price | **Superseded 2026-12-06 for an order with an applicable quote (D-A104, R4):** the server issues a quote bound to branch + destination and the order keeps the quoted fee; no `ExpectedFeeFils`. Still open: quote lifetime (15 min provisional) and post-expiry behaviour (re-quote provisional). |
| C7 | New location request/facts for capture age | Pending with E8. No new active `sentAt` requirement. Current-session filtering remains necessary. |
| C8 | Read-only boundary `IReadDb` | Included with typed projections; separate query/read context from the scoped write context. |
| C9 | Commission capture policy placement and trigger | Owned by Orders as a candidate; Finance supplies the rate. Trigger still pending D-P47. |
| C10 | Permanent username reservation table | Candidate under D-P45, absent from the active context and ERD. |
| C11 | Durable dispatch policy snapshot | Candidate under D-P46; no new column and no guessed batch/expiry values. |
| C12 | Keep vs narrow Captain SignalR | Retain the current D-A55 design. Decision depends on real-device evidence before any proposed narrowing. |

R4 additionally fixes the misleading scalar `UQ` badges for `dispatch.batches.batch_number` and `system.idempotency_records.operation_key`. The full [constraint register](reference/CONSTRAINTS_R4.md) includes the explicit composite keys.

## Other open decisions and when they matter

| Item | What remains open | Needed by |
|---|---|---|
| D-P44 | Fixed/sliding one-month session and expiry semantics. | Before real sign-in or an externally usable auth slice. |
| D-P45 | Permanent history reservation mechanism and backfill. | Before real account creation, rename or deletion. Seed-only test flows can be isolated. |
| D-P53 | Common service-side password policy, initial/reset generation and lockout. Existing UI rules are inconsistent. | Before real credential operations. |
| E2 / E8 / C7 | Arabic equivalence change and freshness/capture-age decisions. | Before any normalization change; GPS change before affected tracking/offer use cases. |
| C4 / C6 / E5 exposure | Status/body and actor handling after a distinct completion key; ~~price reconfirmation contract; public order-number format/exposure~~ (C6 and E5 addressed 2026-12-06 by D-A104/D-A106; quote lifetime and number format still provisional). | C4 with delivery. |
| D-P46 | Batch sizes/count, intermediate radii, timing windows, expiry/history policy. | Before production dispatch worker. |
| D-P47 | Instant/scheduled commission capture point and handling a missing snapshot. | Before the first command that freezes a commission rate and before financial completion. |
| D-P38 / D-P41 | Older over-cap handling and whether a wallet floor should affect eligibility. | Before the affected balance/eligibility behavior. Keep current state honest and add no demo threshold. |
| D-P48 / D-P49 / D-P54 | Corrections after charged delivery, scheduled exceptions and active-trip account deactivation policy. | Before those capabilities. Isolate them behind current refusal/approved behavior. |
| D-P39 / D-P50 | Deletion/retention/anonymization and cleanup of idempotency/audit links. | Before enabling irreversible deletion or scheduled purges of referenced rows. |
| D-P51 / D-P52 | Admin levels and alert read state. | Before introducing those features; alerts may remain derived. |
| SignalR devices / hosting / legacy screens | Captain foreground transport comparison, location of real data, HA budget/RPO/RTO, and fate of support contacts, legacy area routes or goods total. | When the relevant pilot, offering, data or prototype feature enters scope. No reserved new decision ID assumed. |

The literal threshold for a password and the 30-day fixed session idea are proposals from review, not defaults. A single-factor password discussion may use NIST as security guidance and should also account for throttling and generation. For transport, 50 offers per device condition are an initial smoke check; a single missed offer in 50 moves the observed rate by two percentage points, so it cannot establish a one-point difference. [NIST password guidance](https://pages.nist.gov/800-63-4/sp800-63b.html#passwords) · [FCM delivery evidence](https://firebase.google.com/docs/cloud-messaging/understand-delivery)
