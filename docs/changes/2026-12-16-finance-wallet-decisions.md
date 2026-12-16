# 2026-12-16 — Owner Finance wallet decisions recorded

**Type:** documentation only.
**Source:** owner brief "SHAHM — Record Confirmed Finance Decisions and Commit Documentation Only" (2026-12-16).
**Branch:** `New-Omar`. Base HEAD `201b5725c5708ec50eaff6b3e6d13e878214aeec`.
**Working tree at start:** 13 modified documents and 1 untracked document from the [2026-12-15 reconciliation](2026-12-15-finance-decision-reconciliation.md). Nothing was staged, and no code had changed.

## Owner-confirmed decisions

1. **Commit the 2026-12-15 decision documentation.** Approved as a documentation-only commit on `New-Omar`, with no push. That work is included in this task's commit.
2. **Legacy wallet opening balance (brief label D2):**
   - Each legacy opening balance is one immutable `opening_balance` ledger entry per wallet.
   - Its amount is the wallet balance minus the sum of the wallet's existing entries. It may be negative.
   - It is system-generated: no human actor is invented, and the run identity, timestamp and reason are kept as metadata.
   - It is excluded from revenue and earnings.
   - Existing entries are never changed.
3. **Commission reversal (brief label D3):**
   - The MVP allows **full reversal only**, through a distinct `commission_reversal` entry linked to the debit and its order. It credits the wallet.
   - It needs an authorized Admin financial permission, a reason, audit and idempotency.
   - A duplicate reversal, or one larger than the debit, is refused.
   - The order status does not change.
   - No automatic trigger and no refund-eligibility rule are defined.

Both rules are recorded in register §1.21 as a dated addition. **No new decision IDs** were created: numbering is not yet agreed with the other branch, and the labels are the brief's.

## What changed

- **Register:** [`../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md`](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md), §1.21 "Addition of 2026-12-16". Two rows, both approved design and not implemented, with their dependencies and the points still open.
- **Open questions:** [`../decisions/OPEN_QUESTIONS.md`](../decisions/OPEN_QUESTIONS.md)
  - "Opening balance" moved to *Resolved on 2026-12-16*.
  - "Refunds and negative amounts" narrowed to eligibility.
  - D-P48 records the correction mechanism. Its eligibility, incidents and compensations stay open.
  - D-P47's current handling now states that the Merchant snapshot is implemented in local/test (commit `201b572`).
- **Stale text corrected** (made stale by the committed snapshot work):
  - [`../database/BUSINESS_TRANSACTIONS.md`](../database/BUSINESS_TRANSACTIONS.md), the CreateOrder row.
  - [`../decisions/IMPLEMENTATION_ALIGNMENT.md`](../decisions/IMPLEMENTATION_ALIGNMENT.md), row 3.
- **Index and status:**
  - [`../decisions/INDEX.md`](../decisions/INDEX.md).
  - [`CHANGELOG.md`](CHANGELOG.md).
  - [`../../mobile_frontend/docs/project/PROJECT_STATUS.md`](../../mobile_frontend/docs/project/PROJECT_STATUS.md).

## Not approved (proposals awaiting the owner)

None of these were recorded as approved:
- **Commission rate bounds:** 0.00–100.00%.
- **Duplicate transfer reference:** a warning only, keeping D-A110.
- **Currency:** implicit JOD with no currency column.
- **Rounding:** round once at the money persistence boundary, plus a rate-input precision rule.
- **Decision IDs:** preserve historical IDs, with a mapping table for conflicts.
- **Decimal migration:** no planning or execution until Staging state and a backup/restore rehearsal are verified.

The matching open questions stay open.

## Not done

- No code, schema, migration, test, SQL, configuration, API, Web or Flutter change.
- No database, Staging or Production access.
- No push.
- The old Finance class diagram was not touched.
- `Commission.cs:40` still describes the tie-break as awaiting approval. It is a code comment, so it is out of scope here.
