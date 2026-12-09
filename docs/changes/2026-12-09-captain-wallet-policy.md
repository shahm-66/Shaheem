# 2026-12-09 — Captain wallet recharge, manual debit and work eligibility

**Status** — Yousef Hamdan approved D-A109 on 2026-12-09. Claude Code implemented the local/test Finance API, migration `FinanceWalletR5` and the read-only Admin wallet screen on `merge/yousef-omar`. Codex verified the two precision fixes and closed the local Finance review. Admin wallet write controls and dispatch enforcement are separate follow-ups.

## Approved rules

| Subject | Rule |
|---|---|
| Recharge | An Admin may record a positive recharge after verifying the external payment. A single recharge and the resulting balance may each exceed 5.000 JOD. Valid signed historical balances stay as recorded. |
| Manual debit | An Admin may record a positive debit amount independent of current balance. The resulting balance may go below zero and below −1.000 JOD. This is an audited wallet adjustment, distinct from a delivery commission and excluded from SHAHM revenue and Captain delivery earnings. |
| Work threshold | The Captain passes the wallet part of work eligibility only when `balance_fils > -1000`. At −1.000 JOD or lower, the Captain remains blocked. On a signed authoritative balance of −2.000 JOD, a recharge of 1.000 JOD is insufficient and 1.001 JOD clears the wallet blocker. Clearing this blocker does not bypass other eligibility checks. |

This supersedes the recharge cap clauses of D-A75 and D-A84 and resolves D-P38 and the wallet eligibility question in D-P41. The new threshold uses actual balance and keeps D-A74’s no-hold rule. The commission debit still posts once on completion from the stored snapshot. D-P47 (snapshot timing), D-P48 (delivered-order corrections) and external transfer reference uniqueness remain open.

## Implementation design for review

1. **Scope of the threshold.** Enforce on offering or exposing new eligible work and again on acceptance and manual assignment. Apply it before an unstarted scheduled commitment becomes an active trip. Keep a confirmed commitment visible. Its lateness or replacement is handled under D-P49. An active trip can finish through the usual transitions. A financial adjustment does not cancel or reassign a trip, suspend the account, or set a Captain available. The active-trip and scheduled handling here are design interpretations for safe delivery continuity.
2. **Server owns the balance.** The existing `GET /api/v1/admin/captains` read is the first frontend scope. Implement wallet writes in Finance with the existing Admin policy, Problem Details and `IdempotentCommandRunner`. Keep integer fils throughout. Check representability and overflow under the wallet lock. A technical representation range is separate from the approved business limits.
3. **One transaction.** Lock the wallet row, read the current balance, append the ledger event, update the balance and write the audit and replay receipt in the same transaction. A top-up also writes its recharge record. A manual debit uses the existing target `manual_adjustment` ledger kind with negative `delta_fils`, the Admin actor and a reason per the current target constraint. Reason is an implementation choice inherited from that constraint. An ordinary manual debit has no order or recharge reference. Keep corrections and reversals append-only. Audit the amount, actor, time and balances before and after.
4. **Concurrency and exact retries.** Re-read eligibility under the same wallet lock when committing a new assignment. Respect the shared order-then-wallet lock order in flows that need both. A committed assignment can finish if a later debit blocks future work. After an ambiguous reply, preserve target, operation, exact body and key across retry. A definitive response defines the next attempt. A retry of a completed financial command returns its existing receipt. An external payment reference, if approved later, addresses duplicate payments submitted with different keys.
5. **UI.** Place the live balance read behind `RequireBackendAdmin`. Display signed balances to three decimals using the authoritative read. After real write contracts ship, add separate recharge and debit controls with explicit confirmation, amounts in fils on the wire, and an accurate wallet-block message. Show any before/after preview as an estimate and the server receipt as authoritative. The Captain reads the blocker and amount needed from the server and keeps access to their current order, profile and wallet. Merchants receive no balance, financial operation or wallet blocker details.

## Verification required for implementation

| Scenario | Expected result |
|---|---|
| Recharge 6.000 JOD onto +4.000 | Receipt and balance are +10.000 JOD. |
| Debit 3.000 JOD from +1.000 | Balance becomes −2.000 JOD. One manual adjustment and one audit exist. No commission or revenue effect. |
| Debit starting at 0 or a negative balance | Admin command can succeed, subject to validation and transactional integrity. |
| Balances in fils −1,001 / −1,000 / −999 | Work eligibility fails / fails / passes the wallet check. |
| Recover from −2.000 with 1.000 then 0.001 JOD | Block remains at −1.000. It clears at −0.999, subject to other eligibility rules. |
| Active assignment while blocked | It can progress and complete once. New work remains blocked. An existing offered job is rechecked on acceptance. |
| Concurrent writes, retry, failure after partial work | Serial results, exact replay and full rollback. No double adjustment or second credit. No change to availability or past balances outside the posted ledger event. |
| Authorization and Swagger on isolated PostgreSQL | Admin success; Captain, Merchant and anonymous wallet writes refused. Signed exact balances and typed errors match OpenAPI. Confirm separate reads and writes, and run web and Flutter suites for affected behavior. |

## Earlier Omar interfaces

The [Omar integration record](2026-12-08-omar-web-interface-integration.md#review-outcomes-on-mergeyousef-omar) links the verified price-copy, delivery-areas and login decisions and the external delivery preview scope. D-A109 incorporates the administrative wallet actions with Yousef’s revised balance rules. It does not adopt the source’s 5.000 JOD per-operation limit or its rule capping debit at current balance. Commission, wallet writes and live tracking stay planned until their relevant contracts ship.

## References and status

- [Approvals register](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md#112-captain-wallet-and-work-eligibility)
- [Proposed API](../backend/API_CONTRACTS.md#captain-wallet-commands-and-work-eligibility-d-a109)
- [Transactions](../database/BUSINESS_TRANSACTIONS.md) · [Diagram index](../backend/diagrams/README.md#captain-wallet-and-work-eligibility-d-a109)
- [Verification log](../quality/VERIFICATION.md#2026-12-09--captain-wallet-policy-d-a109)

## Implementation result (2026-12-09, Claude; uncommitted, for Codex review)

### Backend

| Part | What was built |
|---|---|
| Rule | `Finance/Domain/WalletLedger.cs` → `CaptainWalletRules`: `AllowsNewWork(b) = b > -1000`, `AmountNeededForWork(b)` (to reach −999; 1,001 from −2,000), `TryApply(balance, delta)` (checked add, refuses results outside ±(2^53 − 1); never rounds). Entities `WalletRecharge`, `WalletEntry`; constants `WalletEntryKinds`, `TransferMethods` (`cliq`, `bank_transfer`, `e_wallet` — implementation choice) |
| Eligibility port | `Finance/Contracts/ICaptainWorkEligibility.cs` + `Infrastructure/CaptainWorkEligibility.cs`: `CheckWalletAsync(captainUserId, lockWallet)` returns `(Allowed, BalanceFils, AmountNeededFils)` or null; with `lockWallet` it reads the wallet `FOR UPDATE`. Registered in DI. No caller yet: there is no offer, acceptance or assignment route |
| Commands | `Finance/Features/WalletEndpoints.cs`: `POST /admin/captains/{captainId}/recharges` and `/debits` through `IdempotentCommandRunner` with one command type (`admin.wallet.operation`) so the fingerprint covers kind, Captain, amount and method/reference or reason. Wallet row `FOR UPDATE`, one entry (+ recharge row), balance and `updated_at`, one audit event (`wallet.recharged` / `wallet.debited`), `201` receipt. Contract: [API_CONTRACTS](../backend/API_CONTRACTS.md#captain-wallet-commands-and-work-eligibility-d-a109) |
| Reads | `AdminCaptainDto` and `AdminCaptainDetailDto` gained `walletAllowsNewWork` (computed in the query from the same constant) |
| Schema | Migration `20261209122231_FinanceWalletR5` + reviewed `FinanceWalletR5.idempotent.sql`: `finance.wallet_recharges`, `finance.wallet_entries` ([EVOLUTION](../database/EVOLUTION.md)); Staging grants extended (`UPDATE` on wallets; `SELECT, INSERT` on the ledger) |
| Tests | New `WalletTests` (21 cases incl. theory rows), new R4 → R5 upgrade test, R5 SQL equality, OpenAPI path list. Mutation checks: making the rule `>=` fails 2 tests; removing `FOR UPDATE` fails the concurrency test |

### Web (read-only)

`/admin/wallets` «محافظ الكباتن» behind `RequireBackendAdmin`, in the real sidebar: `features/admin/live/wallets/LiveCaptainWalletsPage.tsx` over `application/adminCaptainWallets.ts` → `infrastructure/data/repositories/adminCaptainWalletsRepository.ts` → `api/modules/adminCaptains/adminCaptainsApi.ts`, wired as `BackendWiring.adminCaptainWallets`. Signed balances via the new `formatSignedFils` (digits only, three decimals, no float; refuses non-safe integers), the server's `walletAllowsNewWork` badge («مسموح» / «موقوف بسبب الرصيد»), «تحديث» re-reads the server, failure + retry, empty state. The parser refuses a fractional, unsafe or textual balance and a missing flag. **No recharge or debit control**, no cap, hold or demo money. The demo `/demo/admin/wallets` is unchanged (still models the historical 5.000 JOD limit).

### Verification summary

Backend 157 integration tests: 156 passed, 1 failed — the pre-existing, intermittent `Copy_modes_are_bound_to_the_preview…` (see below); all 24 wallet and migration tests pass. Live HTTP on an isolated API (port 5151, scratch DB, synthetic accounts): 24/24 scenario checks. Swagger UI rendered both operations. Web 914 passed / 5 skipped, build green, coverage 92.44/91.45/94.02/93.87. Browser (headless Chrome, Vite 5199 → API 5151): real `/login`, nav to `/admin/wallets`, four live rows matching the server, no write buttons, nothing in local or session storage. Flutter (no change): analyze clean, 1,141 passed / 2 skipped. Details: [VERIFICATION](../quality/VERIFICATION.md#2026-12-09--captain-wallet-finance-slice-d-a109).

### Not done, and why

- **Stale-offer acceptance and active-trip continuity** cannot be exercised: no dispatch, offer, acceptance or assignment route exists. The check those flows must call (`ICaptainWorkEligibility`, locked) exists and is tested at the boundaries; no flow calls it yet.
- **Swagger "Try it out" clicks** were not performed by hand. The same requests were sent by script to the same API, and the Swagger UI render was checked headlessly.
- **Web write controls** stay off until Codex accepts the Finance slice (brief point 1).
- **Captain app**: no wallet endpoint is consumed yet (`GET /captain/wallet` is still proposed).

### Class and schema drift to report to Codex

- New classes: `WalletRecharge`, `WalletEntry`, `WalletEntryKinds`, `TransferMethods`, `CaptainWalletRules`, `ICaptainWorkEligibility` / `WalletWorkEligibility`, `CaptainWorkEligibility`, `WalletRechargeConfiguration` / `WalletEntryConfiguration`, `WalletEndpoints` with `RechargeWalletRequest`, `DebitWalletRequest` and `WalletOperationReceipt`. New audit types `wallet.recharged`, `wallet.debited`.
- Changed DTOs: `AdminCaptainDto`, `AdminCaptainDetailDto` + `walletAllowsNewWork` (positional record; JSON is additive).
- Receipt is wider than planned: + `captainUserId`, `deltaFils`, `walletAllowsNewWork`, `amountNeededForWorkFils`, `rechargeId`.
- Tables: the designed `finance.wallet_recharges` and `finance.wallet_entries`, without before/after balance columns; `transfer_method` value set chosen here. The R4.1 class diagram and target ERD `.drawio` files in `docs/backend/diagrams/` were **not** edited; the regenerated catalog diagram is `docs/database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-09_R5-finance-wallet.drawio`.
- Pre-existing, outside this slice: (1) `AdminMerchantManagementTests.Copy_modes_are_bound_to_the_preview…` is flaky (1 of 4 isolated runs): the copy history orders by `OccurredAt DESC, Id` and the test's fake clock is frozen, so the two copies tie and the random Guid decides. (2) `runtime-grants.sql` has no grants for the R3/R4 tables (`accounts.captain_registration_requests`, schema `orders` is not even in the USAGE list); only the Finance lines were added here.

## Codex implementation review (2026-12-09)

| Finding | Reproduced result | Follow-up for Claude Code |
|---|---|---|
| Fractional amounts can be accepted after JSON binding | Loaded both request DTOs and `WalletEndpoints.ValidateAmount` from the compiled API. With `JsonSerializerOptions.Web`, the fractional `1000.00000000000000000000000001` binds to `decimal` 1000 and passes validation on both operations. The quoted form behaves the same. Ordinary `1000.5` is correctly refused. This check exercised binding and validation only. | Check the original JSON value for exact whole fils before converting to the supported numeric representation. Exercise raw fractional tokens, quoted forms if retained, valid integers and safe-range boundaries on both actual endpoints. Assert balance, ledger, audit and idempotency are untouched on rejection. |
| A preserved bigint outside JavaScript’s safe range makes the whole wallet list unavailable | Ran the actual frontend parser and API adapter against a two-row response containing one valid balance and one signed bigint outside the safe range. The adapter rejects the entire response. The server projection emits a signed `long`, and R5 preserves existing balances with no range constraint. A write that brings a legacy balance into range can also return its unsafe initial balance as a numeric receipt field. | Define a backward-compatible exact representation for preserved balances and receipt fields beyond the safe integer range. Keep other rows visible and preserve values without rounding. Test positive and negative legacy balances in a mixed response. If support is split across slices, carry explicit exact-value availability per row. |

Keep the wallet badge scoped to the balance check. Dispatch and assignment integration is planned. Exercise active-trip and stale-offer cases when those routes exist.

Codex independently ran TypeScript and the full web suite (**914 passed, 5 skipped**). Applied the checked-in R1–R5 SQL to a disposable PostGIS database and checked **29 tables, 202 columns, 53 FKs, all `RESTRICT`**. The independent authenticated HTTP and integration runs did not complete. The former stopped at synthetic Admin bootstrap, and the xUnit host timed out before running the cases. The isolated container was removed. Swagger clicks were not performed in this review. Claude’s earlier API and browser run remains recorded above.

The working Class Diagram and ERD now describe the R5 implementation, the read-only web page and the future eligibility integration. XML, navigation, card bounds and connector references were checked. [Diagram index](../backend/diagrams/README.md#captain-wallet-and-work-eligibility-d-a109).

## Review fixes (2026-12-09, Claude; uncommitted)

Answers the [Codex implementation review](#codex-implementation-review-2026-12-09). The live wallet page stays read-only.

| Finding | Fix |
|---|---|
| Fractional amounts accepted after binding | `Finance/Features/ExactFilsAmount.cs`: the request property is an `ExactFilsAmount` read by its own converter from the **original JSON token**, before any numeric conversion. Accepted: a plain integer literal 1 … 2^53 − 1. A fraction or exponent → `amount_not_integer`; a quoted value, boolean, array or object → new `amount_must_be_number`; `0`, `-0`, negative → `amount_must_be_positive`; larger → `amount_out_of_range`; absent or `null` → `amount_required`. The property is non-nullable on purpose: with a `Nullable<T>` wrapper a streamed array or object failed as `invalid_request`, and `TrySkip()` is used because the read-ahead reader is not final. OpenAPI: schema transformer `ExactFilsAmountSchema` → `integer`, `int64`, `minimum 1`, `maximum 9007199254740991`, no object properties |
| Unsafe legacy bigint made the whole list unavailable | Server: additive `walletBalanceFilsExact` (signed base-10 text of the stored value, produced in SQL) on `AdminCaptainDto`, `AdminCaptainDetailDto` and `CaptainProfileDto`; the receipt gains `balanceBeforeFilsExact` and `balanceAfterFilsExact`. Numeric fields unchanged. Web: the adapter keeps every row and reads the exact text (`walletBalanceExact`); without it (older server) a safe integer is used, otherwise only that row shows «غير متاح». `formatExactFils` formats any signed bigint text from its digits. Nothing is rounded, clamped or rewritten; writes whose result stays outside ±(2^53 − 1) are still refused |
| Badge scope | Column «شرط الرصيد», badges «الرصيد يحقق الشرط» / «الرصيد دون الحد»; the page says the check alone neither assigns orders nor activates an account. The strict `> -1000` rule, active-trip handling and future dispatch integration stay as recorded above |

**Regression tests.** `WalletTests`: a theory of 16 raw literals sent as exact request text to **both** real endpoints, each asserting the field code and an unchanged (balance, ledger count, wallet audit count, idempotency records for that key); integer bounds 1 and 2^53 − 1 accepted exactly; legacy balances +9,007,199,254,741,000, `long.MinValue` and `long.MaxValue` beside an ordinary −1,500 row (exact strings in list and detail; numeric JSON text unchanged); a 1,009 debit bringing the legacy positive balance back to 9,007,199,254,739,991 with the exact before-balance in the receipt; recharge and debit on the extremes refused with the value kept; an OpenAPI test for the integer amount schema and the four exact string fields. Mutation: restoring decimal narrowing of whole-valued fractions/exponents fails 4 theory rows. Web: parser, repository, formatter and page tests for mixed signed legacy rows, one unavailable row, and the badge wording.

**Swagger UI.** On an isolated API (5151, scratch DB, synthetic Admin and Captains), headless Chrome drove the real UI: Authorize modal, «Try it out», parameters, body, «Execute». Committed receipts and refusals:

| Operation (Swagger UI) | Status | Receipt / error |
|---|---|---|
| Recharge 4,000 (`cliq`, `SW-1`) | 201 | `recharge_credit`, `"0"` → `"4000"` |
| Recharge 6,000 (`bank_transfer`), key K | 201 | `"4000"` → `"10000"` |
| Same key K, same body | 201, `Idempotent-Replayed: true` | same `entryId` |
| Recharge `1000.00000000000000000000000001` | 400 | `amount_not_integer` |
| Recharge `"1000"` | 400 | `amount_must_be_number` |
| Debit 3,000 from 0 | 201 | `manual_adjustment`, `"0"` → `"-3000"`, `walletAllowsNewWork: false`, needs 2,001 |
| Debit `1000.00000000000000000000000001` / `1e3` | 400 / 400 | `amount_not_integer` |
| Debit 1,009 on legacy 9,007,199,254,741,000 | 201 | `"9007199254741000"` → `"9007199254739991"` |

Database afterwards: the recharge wallet is 10,000 with 2 entries, 2 recharge rows and 2 audits; the debit wallet −3,000 with 1 entry and 1 audit; the legacy wallet 9,007,199,254,739,991 with 1 entry and 1 audit; no idempotency record from any refused request. A first scripted pass of the same clicks had a reading bug, but its requests still executed on a separate set of Captains; those rows are not counted above. Browser: `/admin/wallets` showed all six rows, including a −2^63 legacy row as `-9,223,372,036,854,775.808 د.أ`, with no write buttons.

**Unchanged, documented separately:** the flaky pricing copy-history test and the R3/R4 Staging grant gap.


## Codex final verification (2026-12-09)

- Replayed 32 binding and validation cases against the compiled API request types and validator, 16 each for recharge and debit. The cases covered streamed JSON, accepted integer bounds, fractions, exponent notation, wrong token types and missing amounts. The compiled work rule blocked −1,001 and −1,000 fils and allowed −999 fils.
- Reviewed the server's exact signed balance fields and the web adapter's handling of mixed rows. The page formats available exact balances and scopes its badge to the balance check. TypeScript passed. The full web test run at the reviewed snapshot had **918 passed, 5 skipped, 0 failed**.
- Claude Code's isolated PostgreSQL integration run passed **54/54** focused tests. Its full backend run passed **175/176**, with the existing price-copy history ordering failure. Its isolated Swagger UI and browser runs are recorded above. Codex did not repeat those runs.
- The Class Diagram now includes the exact amount converter, OpenAPI schema and additive exact balance fields. The precision fixes required no schema change. [Diagram index](../backend/diagrams/README.md#captain-wallet-and-work-eligibility-d-a109).

The local Finance review is closed. The Admin wallet page is read-only. Assignment and active-trip checks still depend on the dispatch implementation. The R3/R4 Staging grants gap remains open.
