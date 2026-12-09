# D-A109 — Update to the R4.1 Finance design

Approved by Yousef Hamdan on 2026-12-09. This note applies the new decision to the dated R4.1 handoff. The checksummed package records design history. Use the active contracts below for future implementation.

| R4.1 reference | D-A109 interpretation |
|---|---|
| `03_BUSINESS_RULES_AND_TRANSACTIONS.md` and `05_DECISIONS_AND_REVIEWS.md` | A verified Admin recharge may exceed 5,000 fils, and the resulting balance may exceed 5,000 fils. D-P38 and D-P41 are resolved. Wallet eligibility for new work is strictly above −1,000 fils. |
| `reference/DATA_DICTIONARY_R4_1.md` and `reference/CONSTRAINTS_R4.md` | `wallets.balance_fils` is signed. The work threshold is a server business rule. Reuse the target `manual_adjustment` entry with negative delta, Admin actor and reason. Keep the entry immutable and commit it with the balance and audit. |
| `reference/API_CATALOG.md` and `reference/CLASS_CATALOG.md` | The Admin debit command is a planned addition to the Finance API. Reuse the existing Admin Captain read for current balances. Introduce the shared work-eligibility check when wiring dispatch and assignment. |

Existing R4 storage includes wallet accounts. Recharges, manual debit, the financial ledger and work enforcement are planned. [Decision and tests](../../../docs/changes/2026-12-09-captain-wallet-policy.md) · [Active API design](../../../docs/backend/API_CONTRACTS.md#captain-wallet-commands-and-work-eligibility-d-a109) · [Updated Class Diagram and ERD](../../../docs/backend/diagrams/README.md#captain-wallet-and-work-eligibility-d-a109).
