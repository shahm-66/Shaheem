# SHAHM Admin External Delivery and Production Readiness Review

Status: Proposed implementation and review plan. Runtime tests and deployment are pending.

## Admin workflow

1. Add **External Delivery** to the Admin Web dashboard. The Admin selects an authorized restaurant and, where supported, its pickup branch from the existing directory.
2. Populate the pickup address and coordinates from the server. Enter the customer's phone, delivery address and map pin. Allow the Admin to confirm a location received over WhatsApp. Delivery notes and the merchant's reference are optional.
3. Save the delivery to the Admin queue. Offer it privately to an eligible Captain from the same screen. If the offer fails, retain the saved order and let the Admin retry the assignment from its details page.
4. The Captain accepts, picks up, and delivers through the mobile app. Declined or expired offers return the order to the Admin queue. After pickup, use the existing incident workflow.

## Modular Monolith and implementation

| Module | Responsibility |
| --- | --- |
| Identity and Accounts | Admin authorization and access to registered merchant pickup locations through a contract. |
| Orders | External origin, pickup and drop-off snapshots, order status, and authoritative assignment and completion state. |
| Dispatch | Candidate selection, search rounds, offer expiry, and Admin escalation. |
| Tracking | Captain availability and location freshness through a contract. |
| Pricing | Approved delivery fee and commission inputs. |
| Finance | Captain wallet, ledger, settlements, platform earnings, and reconciliation. |
| Platform | Shared persistence, migrations, transactional outbox, and dependency registration. |

Use module contracts or durable events across boundaries. Keep domain entities and repositories owned by their modules. A shared ShahmDbContext can coordinate transactions. Review the existing architecture audit for Accounts reads into Finance and Tracking and the Accounts reference to Identity infrastructure. Replace direct dependencies with published read contracts, a documented read projection, or a session revocation contract as appropriate. Add architecture tests for cross-module imports and cycles.

Implement the Web feature through the existing API adapter. A proposed POST /admin/orders/external endpoint accepts a pickup reference and customer destination details. Use a request DTO, an authorization-aware pickup reader, an Orders creation handler and the shared private-offer handler. Validate the pickup on the server and snapshot the address and coordinates. Record the creating Admin, external origin, and creation timestamp. Replace OrdersNotYetStoredActiveDeliveryReader when real assignment storage lands, and verify the account suspension guard. Restrict customer information to authorized Admins and the assigned Captain.

## Captain wallet and platform earnings

- Follow D-A104. Recharge is capped at 5,000 fils per transaction, with no cap on the resulting balance. Manual debit must be positive and at most the current balance and is recorded as an Admin adjustment.
- Use integer fils. Apply commission on confirmed completion under the approved policy and confirm its applicability to external deliveries. Keep merchant cash collection separate from platform commission revenue.
- In one database transaction, serialize updates for the wallet, verify the expected balance where applicable, write the immutable ledger entry, update the balance and persist any required outbox event. Record the actor, posting type, amount and reference. Use compensating entries for corrections.
- Scope the Admin idempotency key and store the normalized request and response. Identical retries reuse the result. Reject a reused key with different content. Enforce a unique business reference for each commission posting per order.
- If completion and posting are separate transactions, commit the completion event with the order state. The Finance consumer commits deduplication and posting together, acknowledges after commit, and retries failures. Monitor aged events and reconcile every eligible completion to its commission, wallet balances to ledger movements, and reported platform earnings to commission postings and reversals.
- Verify the actual Finance endpoints and migrations. A stored wallet balance alone does not prove ledger integrity or retry safety.

## Dispatch and escalation

Start external deliveries in the Admin queue. Use the approved private offer window of two minutes and recheck eligibility on acceptance. If automatic dispatch is enabled later, apply D-A93: start at 3 km, expand up to 10 km in small batches, then escalate to Admin. Intermediate radii, batch counts and public offer windows are open under D-P46. Check Captain availability and GPS freshness, use server-side UTC deadlines, persist round progress across restarts, and reject expired offers even if old push messages arrive. One valid acceptance wins atomically. Verify that Broadcast OFF withdraws unaccepted public offers and routes unassigned work to Admin, and that re-enabling leaves those orders queued.

## PostgreSQL and concurrency

- Review order and assignment relationships against docs/database/SCHEMA.md and BUSINESS_TRANSACTIONS.md. Add the external-origin discriminator and required delivery details where applicable. Preserve historical pickup and drop-off snapshots. Verify coordinates, foreign keys, required fields and monetary bounds.
- Use a database uniqueness invariant for at most one active assignment per order, plus conditional state transitions for acceptance, expiration and completion. If policy limits a Captain to one active delivery, enforce that invariant as well. Review lock ordering and safe retries after transient conflicts.
- Evaluate indexes for the Admin queue ordered by creation, Captain active deliveries, overdue offers, outbox polling and wallet ledger history. Check location filtering, pagination, N+1 queries, execution plans, lock contention and connection-pool usage with staging-like data.
- Test migrations on a fresh PostgreSQL database and on a representative current database snapshot. Check historical records, backfills, uniqueness conflicts and migration locks.

## Tests and release criteria

| Test | Expected evidence |
| --- | --- |
| Unit | External order validation, state transitions, GPS freshness, expiry and radius limits with a controlled clock, commission rounding, and financial classification. |
| PostgreSQL integration | Unauthorized pickup rejected, duplicate create returns one order, two concurrent accepts yield one winner, and concurrent wallet writes preserve the ledger and balance. |
| Recovery | Retry after a lost HTTP response, restart after completion commits, redeliver posting events, and interrupt outbox delivery. Committed work is recovered and each required posting occurs once. |
| End to end | Admin selects the right branch and customer destination, privately assigns a Captain, and observes delivery. Also verify decline, expiry, reassignment, and mobile reconnection. |
| Load | Mix order creation, competing accepts, Admin queue reads, GPS updates and wallet postings. Measure throughput, p95/p99 latency, errors, database locks, pool usage, and queue age. Reconcile the final state after queues drain. |

Release after zero duplicate assignments or financial postings and zero missing required postings after retries. Set performance targets using expected traffic before load testing. Verify the approved financial and dispatch settings before enabling them.
