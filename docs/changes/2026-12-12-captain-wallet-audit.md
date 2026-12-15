# 2026-12-12 — Captain wallet audit and repair

Source: owner brief *"Captain Wallet: Complete Audit, Repair & Integration"* (2026-12-12). It asks for the latest approved decision to win wherever it repeats an older rule.

## Fixed

| Severity | Problem | Fix | Test |
|---|---|---|---|
| High | Flutter showed a missing wallet (`404 not_found`), an ended session and a refused account as a generic "try again" failure | Separate typed outcomes, states and Arabic/English messages. Only the API's own `not_found` code means a missing wallet. A proxy 404 and the Staging gate's 403 stay service failures | `wallet_repository_api_test.dart`, `wallet_test.dart` |
| Medium | Finance's Captain wallet read queried the Orders entity directly, against the rule that modules meet only through `Contracts/` | New Orders port `IOrderLabelReader`. Balance and debits still come from one statement. The labels are fixed at order creation, so reading them second cannot contradict the ledger | Unit tests and the existing PostGIS wallet test |
| Medium | The Wallet tab had no pull-to-refresh | Pulling re-reads the balance and statistics through the same `WalletCubit` | `wallet_test.dart` |
| Low | The −1,000-fils rule and balance overflow had no database-free tests | Unit tests for −2,000, −1,001, −1,000, −999 and 0 fils, and for the exact range limits | `CaptainWalletTests.cs` |

No schema, migration or API shape changed.

## Brief clauses not built, because a newer decision replaced them

| Brief | Current decision |
|---|---|
| Commission holds, held and available balances, hold release and transfer (D-A50, D-A51, D-A59) | D-A74 and D-A84: no hold at any stage, one balance |
| Available balance after the hold ≥ −1,000 fils | D-A109: current balance strictly above −1,000 fils, with no hold or debit on acceptance |
| Full ledger with recharges and adjustments in the Captain app, with pagination | D-A76 and D-A84: commission debits from the last seven days only. Credits stay in the server ledger |
| Balance in the app bar | D-A82: the balance appears on the Wallet tab only |

If the owner wants any of these back, register a new decision first. The full ledger needs no schema change; holds do.

## Blocked

- **Dispatch integration.** `Modules/Dispatch` is empty. There is no offer, acceptance, assignment, completion, cancellation or reassignment command to connect. Finance already offers the lockable check (`ICaptainWorkEligibility`). Batch values are open (D-P46).
- **Commission debit on delivery.** It needs the completion command and the approved snapshot moment (D-P47). The ledger already allows only one commission debit per order.
- **Lifetime statistics.** They depend on both items above.

## Wallet lifecycle

The wallet table was created in the same migration as the Captain table (R1). Both ways of creating a Captain add the wallet in the same transaction, and a unique index prevents a second one. Every Captain therefore has a wallet, no backfill is needed in code, and a 404 means damaged account data. It is never shown as zero.

## Concerns

- The ledger is append-only in application code; the database does not block `UPDATE` or `DELETE` on `finance.wallet_entries`. A forward migration with a trigger would close this.
- `Modules/Accounts` reads Finance's `Wallet` entity directly in `CaptainEndpoints.cs`. This predates the audit and was left unchanged.
- The machine's default Flutter is 3.32.8 with Dart 3.8.1; the app needs Dart 3.12.2 or newer. The tests used an isolated copy in the temp folder.

[Verification](../quality/VERIFICATION.md#2026-12-12--captain-wallet-audit).
