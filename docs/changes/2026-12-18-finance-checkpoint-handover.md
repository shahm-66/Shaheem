# 2026-12-18 — Finance checkpoint and handover to Yousef

**Baseline.** Branch `New-Omar`, parent commit `bf6a6fcfa0a672e24a8226060b28417686fab70a`. That commit was the GitHub `new-omar` tip, verified with `git ls-remote` on 2026-12-18. It already contains Finance Slices 01, 02A and 02B. The commit that adds this record also contains Slice 03A (wallet balance encapsulation). Nothing here is deployed. No migration was run on Staging or Production.

Status words used below:
- **Implemented**: in the code at this commit.
- **Tested**: passed in the run recorded below.
- **Approved design**: decided by the owner, not built.
- **Proposed**: a recommendation that is not approved.
- **Open**: undecided.

Decision labels are dated (for example "2026-12-16 D2"), because the short D-labels collide between the 2026-12-15 table and the 2026-12-16 brief in register §1.21.

## 1. Finance as implemented

| Area | Status | Source |
|---|---|---|
| Admin recharge `POST /api/v1/admin/captains/{captainId}/recharges` | Implemented, tested. Exact integer fils, no 5.000 JOD ceiling (D-A109), transfer method optional (D-A110), one `recharge_credit` entry, one recharge row, one audit event, Idempotency-Key required | `backend/shahm/Modules/Finance/Features/WalletEndpoints.cs` |
| Admin manual debit `POST /api/v1/admin/captains/{captainId}/debits` | Implemented, tested. Negative `manual_adjustment` with a required reason; the balance may go negative (D-A109) | same |
| Captain wallet read `GET /api/v1/captain/wallet` | Implemented, tested. Signed exact balance and seven days of `commission_debit` history (none are written yet) | `Finance/Features/CaptainWalletEndpoint.cs` |
| Wallet provisioning | Implemented, tested. Admin "create Captain" and registration approval create the wallet at balance 0 through `ICaptainWalletProvisioner` | `Finance/Infrastructure/CaptainWalletProvisioner.cs` |
| Work-eligibility wallet rule `balance_fils > -1000` | Implemented in Finance (`CaptainWalletRules`, `ICaptainWorkEligibility`); dispatch does not call it yet | `Finance/Domain/WalletLedger.cs` |
| Global commission rate `GET/PATCH /api/v1/admin/commission`, `GET /api/v1/admin/commission/history` | Implemented, tested (migration R8) | `Finance/Features/CommissionEndpoints.cs` |
| Merchant order commission snapshot (D-A116) | Implemented, tested. `POST /api/v1/merchant/orders` stores the rate, amount and rate version in the creation transaction (R9). R10 adds a trigger that refuses any change to the snapshot. Older orders keep NULL, with no backfill | `Orders/Features/OrderCreation.cs`, `Platform/Persistence/Migrations/OrdersSql.cs` |
| Admin external order creation | **Not on this branch.** It exists only on Yousef's branch (§5), and there it takes no commission snapshot | — |

**Ledger posting.** `WalletLedgerAppender` (`Finance/Infrastructure/WalletLedgerAppender.cs`) is a small internal static helper. It:
- refuses to run without a real EF transaction on the caller's context;
- adds exactly one entry;
- moves the balance through `Wallet.TryApplyLedgerDelta`.

The caller keeps the wallet lock (`SELECT … FOR UPDATE`), the transaction (idempotency runner), `SaveChanges`, idempotency, audit, the recharge row and the response. Since Slice 03A, `Wallet.BalanceFils` has a private setter, and a source test (`ModuleBoundaryTests.Only_the_ledger_appender_moves_a_wallet_balance`) fails if any other production file writes a balance. This is a **code** control only.

**Tests that protect it:**
- `RuntimeGrantsTests`: the runtime login is refused UPDATE and DELETE on `finance.wallet_entries` and `finance.wallet_recharges`.
- `WalletTests`:
  - 8 injected failure points, including the late idempotency completion: nothing persists, and the same key then succeeds once;
  - mixed concurrent recharges and debits form one before/after chain, and the balance equals the ledger sum;
  - a reused recharge key with any changed field is a conflict;
  - appender transaction tests.

**Migrations on this branch:**
- `20261204204606_AuthIdentityR1`
- `20261205130632_CatalogueMerchantsPricingR2`
- `20261206092118_CaptainRegistrationR3`
- `20261206170449_OrdersR4`
- `20261209122231_FinanceWalletR5`
- `20261209173021_FinanceRechargeMethodOptionalR6`
- `20261212110157_FinanceCommissionSettingsR8`
- `20261215105808_OrdersCommissionSnapshotR9`
- `20261215113306_OrdersCommissionSnapshotImmutableR10`

Reviewed SQL for each is in `backend/shahm/Platform/Persistence/Migrations/sql/`.

## 2. Open integrity work (not implemented)

| Item | Status |
|---|---|
| Runtime `UPDATE` on all of `finance.wallets` (`backend/deploy/staging/runtime-grants.sql` L37): raw SQL can change a balance without an entry, or change `captain_user_id`; `INSERT` allows a non-zero new wallet | Open (planned 03B: column-level grants, owner immutability, non-zero initialization) |
| `INSERT` on `finance.wallet_entries`: an entry can be added without a balance move | Open |
| Database enforcement of balance = ledger | **Proposed only.** A deferred reconciliation trigger was proposed. The cost of a full-history SUM and its correctness under concurrency need evaluation against bounded-work alternatives. A matching ledger and balance still would not prove an authorized, audited posting. That bypass is unresolved |
| Opening balance (register §1.21, 2026-12-16 D2) | Approved design, not implemented: one system-generated immutable `opening_balance` entry per legacy wallet, with **no second balance movement**. The origin of each legacy difference must be established before any backfill. Migration or maintenance command: owner decision |
| Commission reversal (2026-12-16 D3) | Approved design, not implemented: full reversal only, a separate `commission_reversal` entry. Eligibility and permission name are open |
| Commission debit | Not implemented. Needs authoritative delivery completion (Orders/Dispatch) and the stored order snapshot; no holds |
| Decimal (D-A117) | Approved target `numeric(19,3)` JOD. **Not migrated**: columns are still `bigint` fils. Migration strategy and Staging evidence are open |
| Known limits | The audit reason is cut to 200 characters while the ledger keeps 500. `external_reference` is not unique (duplicate-transfer rules are open). Transfer method stays optional (D-A110) |

## 3. Verification at this commit (2026-12-18, Windows 11, .NET 10)

Disposable container `postgis/postgis:18-3.6` (PostgreSQL 18.6, PostGIS 3.6.4), bound to `127.0.0.1:55433`, user `shahm_test`, removed afterwards. From `backend/`:

```bash
dotnet build Shahm.slnx                                                         # 0 warnings, 0 errors
dotnet test --project tests/Unit/Shahm.UnitTests.csproj --no-build              # 68/68
export SHAHM_TEST_POSTGRES="Host=127.0.0.1;Port=55433;Username=shahm_test;Database=postgres"
dotnet test --project tests/Integration/Shahm.IntegrationTests.csproj --no-build \
  --filter-class "*WalletTests" --filter-class "*RuntimeGrantsTests" --filter-class "*OrderTests" \
  --filter-class "*CaptainRegistrationTests" --filter-class "*AdminAccountTests" \
  --filter-class "*CommissionTests" --filter-class "*OrderCommissionSnapshotTests"   # 138/138
```

Per class: WalletTests 50, RuntimeGrantsTests 17, OrderTests 10, CaptainRegistrationTests 9, AdminAccountTests 13, CommissionTests 26, OrderCommissionSnapshotTests 13.

`dotnet ef migrations has-pending-model-changes` reported no model change for 03A. The full integration suite was not run for this checkpoint.

## 4. Working together

- **Do not merge** `merge/yousef-omar` into `New-Omar` (or the reverse) until the conflicts in §5 are resolved together.
- **Agree on ownership before parallel changes** to Finance, Orders/Dispatch, `ShahmDbContext`, the model snapshot, migrations or `runtime-grants.sql`.
- **Proposed split, subject to mutual agreement:**
  - Omar: Finance core and integrity (03B onwards, opening balance, commission debit and reversal).
  - Yousef: the Admin Portal and integration.
- **Yousef can safely start now:**
  - web Admin screens against the routes in §1, which are unchanged by this checkpoint;
  - reading this record and the register;
  - planning the migration renumbering.
- **Wait for agreement before starting:**
  - new migrations;
  - changes to `Finance/*`;
  - `OrderCreation`;
  - `runtime-grants.sql`.

## 5. Known conflicts with `merge/yousef-omar`

**Evidence and its limits.** This section compares this branch with the **local** tracking ref `origin/merge/yousef-omar` at `149f698` (2026-12-15). That ref is a snapshot from the last fetch and was **not** refreshed. The real remote may differ, so recheck before integrating.

Shape of the divergence:
- The common base is `05195c3`.
- That ref is 4 commits ahead of it.
- This branch was 7 ahead before this commit.

Conflicts:
1. **Migration numbering collision.**
   - Yousef's branch adds `DispatchPrivateOfferC1`, `OrderArrivalCancellationC2`, `OrdersAdminExternalR7`, `CaptainNumberR8`, `GovernorateCatalogueR9`, `PickupSourceR10` and `OrderWriteGuardR11` (2026-12-11 to 2026-12-15).
   - This branch has `FinanceCommissionSettingsR8`, `OrdersCommissionSnapshotR9` and `OrdersCommissionSnapshotImmutableR10`.
   - R8, R9 and R10 mean different migrations on each side. The timestamps interleave, so the combined order and the model snapshot must be rebuilt deliberately.
2. **Shared files changed on both sides:**
   - `ShahmDbContextModelSnapshot.cs`, `ShahmDbContext.cs`;
   - the reviewed SQL for R1–R6;
   - `runtime-grants.sql`;
   - `Orders/Domain/OrderEntities.cs`, `Orders/Infrastructure/OrdersConfiguration.cs`, `Orders/Features/OrderEndpoints.cs`;
   - `ShahmApplication.cs`, `AuditWriter.cs`;
   - several integration tests (`RuntimeGrantsTests`, `WalletTests`, `MigrationTests`, …).
3. **Commission snapshot contract.** `AdminExternalOrderEndpoints` on Yousef's branch creates orders with no commission snapshot. On this branch, D-A116 requires every new order to take one from Finance (`ICommissionTermsProvider`) in its creation transaction, and R10 makes it immutable. External orders must use the same path before they can share the commission debit.
4. **Register labels.** Another branch already uses D-A118 and later. Use dated labels, and agree any new IDs before adding them.

[Previous Finance handoff](2026-12-15-finance-handoff.md) · [Owner wallet decisions](2026-12-16-finance-wallet-decisions.md) · [API contracts](../backend/API_CONTRACTS.md) · [Open questions](../decisions/OPEN_QUESTIONS.md) · [Verification log](../quality/VERIFICATION.md)
