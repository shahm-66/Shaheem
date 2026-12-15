---
name: "data-intensive-design-review"
description: "Design or review backend data work (transactions, concurrency, idempotency, schema/API changes, distributed failures) using DDIA principles, applied to SHAHM's .NET/PostgreSQL backend."
---

# Data-Intensive Design Review

A way of thinking drawn from *Designing Data-Intensive Applications* (Martin Kleppmann). It is written here in our own words as principles and checklists; it is not a copy of the book. Each section points to the chapter to read for depth.

Use it when:
- designing or reviewing a backend command, endpoint, migration or background job;
- a rule must stay true under concurrency (money, assignment, "only one active X");
- an API or schema changes while older clients (web, Flutter) still run;
- something involves retries, timeouts, clocks, caches, events or replicas;
- the user asks to study or be taught a DDIA topic.

Reply in the user's language (Arabic for this team), keeping technical terms in English. Reference real file paths when reviewing code. Do not write implementation code unless asked.

## Workflow

1. **State the invariant.** Write the rule that must always hold, in one sentence ("a manual debit never makes the balance negative", "a Captain has at most one active delivery"). No invariant, no review.
2. **List what reads and what writes.** For each operation: which rows it reads to decide, which rows it inserts or updates, and in which transaction.
3. **Run the concurrency test.** Imagine two copies of the operation (and every other operation that touches the same data) interleaving step by step. Classify any anomaly (table below).
4. **Pick the enforcement mechanism**, strongest first: database constraint, then a single conditional atomic write, then explicit row lock with the check after the lock, then Serializable with retry. Prefer the database as the last line of defence even when code also checks.
5. **Make it safe to retry.** Every command that changes state must have an end-to-end idempotency key from the client, and a timeout must be treated as "unknown outcome", never as failure or success.
6. **Check evolution.** Can old and new code, and old and new data, coexist during rollout? Is every field addition backward and forward compatible?
7. **Name the failure modes.** Crash mid-way, lost reply, duplicate delivery, slow node, clock jump, stale read. Say what happens in each.
8. **Decide what to test.** Concurrency tests, replay tests, rollback-on-failure tests, migration tests, and the boundary values of every rule.

Output of a review: invariant, findings (each with anomaly, file path, failure scenario, recommended mechanism), open decisions, tests to add.

## Anomaly reference (Ch. 7, Transactions)

| Anomaly | Shape | Typical fix |
|---|---|---|
| Dirty read / write | Seeing or overwriting uncommitted data | Prevented by Read Committed (PostgreSQL default) |
| Read skew | One transaction sees parts of data from different moments | Snapshot isolation (Repeatable Read) for long reads, reports, backups |
| Lost update | Two read-modify-write cycles; one overwrites the other | Atomic `UPDATE ... SET x = x + d`, `SELECT ... FOR UPDATE`, or compare-and-set |
| Write skew | Both read the same condition, each writes a *different* row, together they break the rule | Lock a shared row before checking (materialize the conflict), a unique/partial constraint, or Serializable |
| Phantom | The condition is "no row exists yet"; nothing to lock | Unique or partial unique index; lock a parent row; Serializable |

Rules of thumb:
- PostgreSQL Read Committed does **not** prevent lost updates or write skew.
- A check is only valid if it runs **after** acquiring the lock, inside the same transaction that writes.
- Use one lock order everywhere (e.g., order row, then wallet row) to avoid deadlocks.
- Serializable is correct but needs a retry loop on serialization failures; keep such transactions short.
- Client-side checks are convenience only; the server and the database decide.

## Idempotency and exactly-once effects (Ch. 11-12)

- Networks lose replies. The client cannot know whether a timed-out command ran. Treat it as unconfirmed and reconcile by reading, or retry with the **same** key and **same** body.
- "Exactly once" means the *effect* happens once, not that the message arrives once. Achieve it with an idempotency key stored in the same transaction as the effect, and a fingerprint of the request so a reused key with another payload is a conflict.
- Derive deterministic keys for system effects (e.g., one commission debit per order) and back them with a unique index.
- When a state change must also publish an event, write the event to an outbox table in the same transaction and publish it afterwards; never "write DB then call broker" without it.

## Encoding, schema and API evolution (Ch. 4)

- Assume old and new versions run at once: during deploys, and for months on phones that are not updated.
- Additive changes only on live contracts: new optional fields, never renamed or repurposed ones. Readers must ignore unknown fields.
- Migrations: expand, migrate data, then contract, in separate releases. Never drop or tighten a column in the same release that stops writing it.
- Numbers in JSON: integers above 2^53 lose precision in JavaScript and some JSON parsers. Send such values as strings, or keep them inside the safe range. Money stays integer minor units (fils), never floating point.
- Document every error code a client must handle; clients branch on codes, not on messages.

## Unreliable networks, clocks and leadership (Ch. 8-9)

- A timeout tells you nothing about whether the other side acted.
- Wall clocks jump and differ between machines. Use the database server time or a single clock source for ordering business events; use monotonic time for durations.
- A lock or lease holder can pause (GC, sleep) and resume after the lease expired. Protect shared resources with fencing tokens or by letting the database be the arbiter.
- "Only one worker does X" (dispatch ticks, schedulers) needs a real coordination mechanism: a database advisory lock, a lease row with fencing, or a single scheduled job. Browser localStorage leader election is a demo only.
- Linearizability ("everyone sees the latest value") is expensive; ask which reads actually need it (money, assignment) and which can be slightly stale (dashboards, maps).

## Replication and read consistency (Ch. 5)

- Once reads go to replicas, users may not see their own writes. For actions followed immediately by a read (Admin recharge then balance view), read from the primary or wait for the replica to catch up.
- Monotonic reads: one user should not see data go backwards between refreshes.
- Do not run correctness checks (eligibility, balance) on a replica.

## Storage and indexes (Ch. 3)

- Every query on a hot path needs an index matching its filter and sort; check with `EXPLAIN ANALYZE`.
- Partial indexes enforce rules on a subset ("one active row per Captain") and keep indexes small.
- Spatial queries (PostGIS) need GiST indexes; distance checks with `ST_DWithin` use them, raw distance math does not.
- Append-only tables (ledgers, audit) grow forever: plan retention, partitioning or archiving early.

## Reliability, scalability, maintainability (Ch. 1)

- Reliability: name the faults you tolerate (bad input, crash, duplicate request) and test them deliberately.
- Scalability: describe load with concrete parameters (orders per minute, Captains online, location reports per second) and measure percentiles (p95, p99), not averages.
- Maintainability: keep rules in one place (one domain function per rule), make operations observable (audit, structured logs), and keep the system simple enough for the next developer.

## SHAHM specifics (verify against the repo before relying on them)

- Backend: ASP.NET Core minimal APIs, EF Core, PostgreSQL/PostGIS, modules under `backend/shahm/Modules/`. Active branch is `Omar-Shaheem`; never work on `main`.
- Money is integer fils (`long`). Exact amounts are read from the raw JSON token (`ExactFilsAmount`); balances beyond 2^53 are also sent as exact strings.
- Wallet writes lock the row (`LockWalletAsync`, `FOR UPDATE`), write one ledger entry plus audit in one transaction, and run through `IdempotentCommandRunner`.
- Wallet work-eligibility lives in `CaptainWalletRules` and `ICaptainWorkEligibility`; dispatch, acceptance and manual assignment must call it with `lockWallet: true` after locking the order (order-then-wallet lock order).
- The current wallet floor and threshold rules are owner decisions; read the latest entry in `mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md` before applying them.
- "At most one active delivery per Captain" bounds wallet debt; enforce it with a partial unique index on active assignments, not only with a code check.
- Commission debit on delivery must be once per order: deterministic effect key plus unique index.

## Study mode

When the user wants to learn a topic: explain the idea in plain words, give a SHAHM example, show the failure scenario step by step, point to the chapter and section to read, then offer a short quiz (use the quiz widget if available) and one practical exercise on real files. Do not reproduce passages from the book; paraphrase.