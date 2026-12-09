# 2026-12-09 — Live wallet recharge and debit controls (D-A110)

**Status:** implemented in local/test, uncommitted, on `merge/yousef-omar`. Verification below.

## Source and approval

- Omar's branch `Omar-Shaheem`: `WalletOperationDialog` / wallet screen (recharge and debit with steps, review and idempotency key; 5 JOD per-operation cap, debit capped at the balance, controls disabled at zero, amount-only debit).
- Owner rules relayed by Yousef in chat (2026-12-09, Asia/Amman): (1) a recharge may exceed 5 JOD; (2) new orders reach a Captain only while the balance stays above −1 JOD (D-A109 `balance_fils > -1000`); (3) how money is collected is the business owner's responsibility and is not requested in the system yet.
- Yousef: "نفذ بأخذ النسخة من عمر أنت بشكل مباشر" (take Omar's version and implement it directly).
- Register entry: [D-A110](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md) (§1.13). Omar's own decision numbers are not imported.

## Rule change

| Before | After |
|---|---|
| R5: `transferMethod` required on every recharge, `transfer_method` NOT NULL | Optional; absent/blank stored as NULL; known values still validated (`transfer_method_invalid`); `transfer_method_required` removed |
| Live `/admin/wallets` read-only | Per-row «شحن المحفظة» and «خصم من المحفظة» |
| Omar: ≤ 5 JOD per operation, debit ≤ balance, disabled at 0 | No cap, debit may pass zero, enabled on zero/negative rows, warning when expected ≤ −1.000 JOD |
| Omar: debit = amount only | Debit keeps a required reason (≤ 500, server audit rule) |

## Implementation

Backend (`backend/shahm`):
- `Modules/Finance/Domain/WalletLedger.cs` — `WalletRecharge.TransferMethod` is `string?`.
- `Modules/Finance/Infrastructure/WalletLedgerConfiguration.cs` — check `transfer_method IS NULL OR transfer_method IN (...)`.
- `Modules/Finance/Features/WalletEndpoints.cs` — method optional; fingerprint and audit carry `null` when absent.
- Migration `FinanceRechargeMethodOptionalR6` + reviewed `Platform/Persistence/Migrations/sql/FinanceRechargeMethodOptionalR6.idempotent.sql` (R5 → R6).
- Tests: `WalletTests.Recharge_without_a_transfer_method_is_recorded_with_none_D_A110` (amount only → 201, NULL stored, same-key replay, blank → NULL, known method kept); `MigrationTests` updated for R6.

Web (`web_frontend`):
- `application/adminCaptainWallets.ts` — `RechargeDraft {amountFils}`, `DebitDraft {amountFils, reason}`, `WalletReceiptView`, `checkWalletAmount`, `expectedBalanceExact` (BigInt), `wouldBlockNewWork` (≤ −1000 fils).
- `infrastructure/.../adminCaptainsApi.ts` — `recharge`/`debit` POSTs with `Idempotency-Key`, strict `parseWalletReceipt`.
- `infrastructure/.../adminCaptainWalletsRepository.ts` — receipt mapping, replay flag, `adminWriteFailureOf`.
- `features/admin/live/wallets/LiveWalletOperationDialog.tsx` — Omar's dialog adapted (amount; reason for debit; review current → amount → expected; −1.000 JOD warning; same-key retry; Arabic field errors).
- `features/admin/live/wallets/LiveCaptainWalletsPage.tsx` — row actions, legend, list re-read after success.
- Tests: `tests/unit/features/admin-captain-wallets.test.tsx` (7 new cases), `tests/unit/infrastructure/data/api/admin-captains-api.test.ts` (receipt, request shape, repository mapping).

Not taken from Omar: his docker-compose (hardcoded passwords, port 5432), `web_frontend - Copy`, `.vite/deps`, backend Order classes and his D-A106–D-A109 numbers.

## Verification

See the section appended after the run, and [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

## Verification results

Run 2026-12-09 by Claude Code on macOS (Darwin 25.6), .NET 10 with `dotnet-ef` 10.0.15, Node 24, PostGIS container `shahm-pg-postgis-test` on 127.0.0.1:55433. Nothing committed or pushed.

Migration `20261209173021_FinanceRechargeMethodOptionalR6`, generated from `backend/shahm` with `dotnet ef migrations add FinanceRechargeMethodOptionalR6 --output-dir Platform/Persistence/Migrations`. No unrelated model drift: the snapshot diff is only `TransferMethod` losing `IsRequired()` and the new check text.
- **Up:** drop `ck_wallet_recharges_transfer_method`; `ALTER COLUMN transfer_method DROP NOT NULL`; add `ck_wallet_recharges_transfer_method CHECK (transfer_method IS NULL OR transfer_method IN ('cliq', 'bank_transfer', 'e_wallet'))`.
- **Down:** drop the check; set `transfer_method` NOT NULL again (fails while any NULL row exists, by design); restore `CHECK (transfer_method IN ('cliq', 'bank_transfer', 'e_wallet'))`.
- Reviewed SQL: `dotnet ef migrations script 20261209122231_FinanceWalletR5 20261209173021_FinanceRechargeMethodOptionalR6 --idempotent -o Platform/Persistence/Migrations/sql/FinanceRechargeMethodOptionalR6.idempotent.sql` (saved with a BOM like R3–R5; the test strips it).

`MigrationTests`: R6 constant; R6 in the full-migration applied list; R6 reviewed SQL equal to the EF script; new `Upgrade_from_R5_keeps_recharge_methods_and_makes_the_transfer_method_optional` (two R5 recharges keep `cliq` / `bank_transfer`; column nullable after R6; NULL insert accepted; `cash` refused by `ck_wallet_recharges_transfer_method` (23514); down to R5 refused while a NULL row exists and R6 stays applied; after deleting it, down to R5 restores NOT NULL, keeps the methods and refuses a NULL insert (23502)).

| Check | Command | Result |
|---|---|---|
| Migration tests | From `backend/`: `SHAHM_TEST_POSTGRES="Host=127.0.0.1;Port=55433;Username=shahm_test;Database=postgres" dotnet test --project tests/Integration/Shahm.IntegrationTests.csproj --filter-class "*MigrationTests"` | **7 total, 7 passed, 0 failed** |
| Full backend suite | Same, without the filter (run three times) | **178 total: 176 passed, 2 failed**; then 177/1 and 176/2. Failures, none in Finance or migrations: the known flaky `Copy_modes_are_bound_to_the_preview…` (2 of 3 runs), and `Directory_filters_counts_and_pages_are_stable_and_validated` (3 of 3 runs, see below) |
| Directory test alone | `… --filter-method "*Directory_filters_counts_and_pages_are_stable_and_validated"` (three times) | **1 passed, 0 failed** each time |
| Web typecheck | From `web_frontend/`: `npm run typecheck` | Exit 0, no errors |
| Web tests | `npm test` | **938 total: 933 passed, 0 failed, 5 skipped** (55 files passed, 3 skipped) |
| Web coverage | `npm run coverage` | Same counts; statements 92.48 / branches 91.53 / functions 94.13 / lines 93.89 |
| Web build | `npm run build` | OK (`tsc --noEmit` + Vite); only the existing > 500 kB chunk warning |

No code fixes were needed for the wallet change. The directory-test failure is order-dependent and outside this change: its search tag is `"فلتر" + 6 hex chars`, and the directory search also matches phone numbers on the digits in `q` (`PhoneNumbers.Digits`), so in the shared class database it also finds other merchants whose phone contains those digits (expected 3, got 18). Not fixed here; recorded for a separate task.

## Demo wallets (2026-12-09)

Yousef asked to see the same wallet changes in the demo («النسخة التجريبية الي موجودة في النظام»). The demo `/demo/admin/wallets` now follows the same rules over the browser ledger. Same constraints: only Omar's older work was used (nothing after `ee52226`), nothing committed or pushed.

| Before (demo) | After (demo) |
|---|---|
| `RechargeDialog`: amount, receipt checkbox, refused when the resulting balance > 5.000 JOD (D-A75/D-A84) | `wallets/WalletOperationDialog` (shape of `LiveWalletOperationDialog`): recharge = amount only, no cap |
| No debit | «خصم من المحفظة»: amount + required reason (≤ 500); may go below zero; enabled on zero/negative rows |
| «المتبقي حتى حد الرصيد» column, cap paragraph, open-decision note on the negative limit | «شرط الرصيد» column (warning when ≤ −1.000 JOD), D-A109 note: the server enforces the threshold, the demo does not block offers |
| — | Review warns when the expected balance is ≤ −1.000 JOD |

Implementation (`web_frontend`):
- `domain/wallet.ts`: removed `MAX_WALLET_BALANCE_FILS`, `RECHARGE_LIMIT_ERROR`, `rechargeHeadroom`, `rechargeAmountError`; added `walletAmountError` (positive whole fils, no limit), `debitReasonError`, `MAX_DEBIT_REASON_LENGTH`, `WORK_THRESHOLD_FILS`, `blocksNewWork`, `debitKey`.
- `domain/types.ts`: `WalletTxType` adds `manual_debit` (negative, carries its reason).
- `application/walletLedger.ts`: recharge without the cap; new `debitCaptainWallet` (one entry per `debit:{operationId}`, Admin actor, time, trimmed reason; retry-safe; reused id with another amount refused). Store action `debitWallet`.
- Revenue (`realizedCommission`, `commissionRevenue`) counts `commission_debit` only, and delivery earnings read orders only, so a manual debit is never revenue or earnings. Demo commission and revenue simulation unchanged.
- `features/admin/wallets/WalletOperationDialog.tsx` (new; replaces `RechargeDialog.tsx`, deleted in the working tree, restorable with `git checkout HEAD -- web_frontend/src/features/admin/wallets/RechargeDialog.tsx`); `WalletsPage.tsx` (debit action, legend, «شرط الرصيد», «خصم يدوي — السبب» in the history); `captains/CaptainsPage.tsx` uses the new dialog for recharge.
- Tests (cap assertions superseded by D-A109, cited in place): `tests/unit/domain/owner-rules-2026-11-25.test.ts` (no-cap amounts, reason rule, −1.000 threshold, manual debit not revenue), `tests/unit/application/store-accounts.test.ts` (recharge above 5 JOD; new manual-debit suite: validation, negative balance, idempotency), `tests/unit/features/owner-ui-2026-11-25.test.tsx` §7 (recharge 7.250 JOD with no reason/checkbox, debit with reason past zero + warning + history row, over-cap balance still takes a top-up, no ceiling text).

Verification (2026-12-09, macOS, Node 24, from `web_frontend/`):

| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | Exit 0 |
| Targeted | `npx vitest run` on the three updated test files | **97 passed** |
| Web tests | `npm test` | **951 total: 946 passed, 0 failed, 5 skipped** (after D-A111: 944/939) |
| Coverage | `npm run coverage` | 92.58 / 91.59 / 94.29 / 93.94 |
| Build | `npm run build` | OK (existing chunk-size warning) |
