# 2026-12-15 — Finance decision registry reconciliation

**Type:** documentation only. **Source:** owner brief "SHAHM — Finance Decision Registry Reconciliation" (2026-12-15).
**Branch:** `New-Omar` (tracks `origin/new-omar`), HEAD `201b5725c5708ec50eaff6b3e6d13e878214aeec`. Worktree clean at start. Nothing staged or committed.

## What changed

The owner's Finance decisions D1–D12 (labels from the brief) were missing from the approvals register. They are now recorded there.

- **Register §1.21** (new): D2–D12 as dated amendments of D-A117 and of the D-A116 units. D1 (Finance feature slices) is an architecture clarification whose ID waits for a numbering agreement. Every row is marked approved design and not implemented, except D11, which is open and conditional on operational evidence, and D12, a limited read-only Staging permission that was not used.
- **Register D-A29, D-A116, D-A117:** dated status updates. The earlier text is kept and quoted.
  - D-A116 now separates the Merchant snapshot, implemented in local/test as basis points and fils in commit `201b572`, from Admin external orders, which are not implemented.
- **Indexes and open questions:**
  - [`../decisions/INDEX.md`](../decisions/INDEX.md): §1.21 and a 2026-12-15 supersession table.
  - [`../decisions/OPEN_QUESTIONS.md`](../decisions/OPEN_QUESTIONS.md):
    - Resolved: the half-fils tie-break and the Decimal API shape.
    - New open rows: legacy field removal criteria, rate limits, opening balance, refunds and negative amounts, and currency storage.
    - The migration strategy row was narrowed. The transfer-reference row gained the scope question.
    - D-P48 and D-P59 are unchanged.
- **Backend docs:**
  - [`../backend/ARCHITECTURE.md`](../backend/ARCHITECTURE.md): a table of approved design, current implementation and future work, plus Finance feature slices and the current gap.
  - [`../backend/API_CONTRACTS.md`](../backend/API_CONTRACTS.md): the wire target is approved; D7 validation and the D10 transition are added.
  - Decimal [decision](../backend/financial-decimal-2026-12-12/SHAHM_FINANCIAL_DECIMAL_ARCHITECTURE_DECISION.md), [migration plan](../backend/financial-decimal-2026-12-12/SHAHM_FINANCIAL_DECIMAL_MIGRATION_PLAN.md) and [inventory](../backend/financial-decimal-2026-12-12/SHAHM_FINANCIAL_FIELD_INVENTORY.md): dated update notes.
  - [Dispatch design](../backend/proposals/2026-12-12-dispatch-engine-design.md): a dated stale-status note.
- **Database:** [`../database/DATA_DICTIONARY.md`](../database/DATA_DICTIONARY.md). Types are approved and names are proposed. The R9 snapshot columns are listed as existing.
- **Product:** [`PRODUCT_OVERVIEW.md`](../../mobile_frontend/docs/project/PRODUCT_OVERVIEW.md) (currency, rounding, snapshot units) and [`PROJECT_STATUS.md`](../../mobile_frontend/docs/project/PROJECT_STATUS.md).

## Conflicts recorded, not resolved here

1. **Decision ID collision:** another developer branch uses D-A118 and later, and D-P63 and later, with different meanings. No new IDs were created. Numbering needs an owner agreement before any of these rows gets its own ID.
2. **Input validation:** the 2026-12-12 proposal said "extra decimals refused". It is replaced by D7, under which trailing zeros are accepted. The proposal detail "never `-0.000`" is kept and marked as not part of the brief.
3. **Migration plan order:** the plan recommended converting to Decimal before the snapshot columns were added. R9 has since created them as `integer`/`bigint`, so they will need conversion too.

## Not done

There were no code, SQL, migration, test, configuration, API, Web or Flutter changes. No database or Staging access took place. No build, test or formatter ran. No Git state was changed.
