# SHAHM financial Decimal migration plan

**Date:** 2026-12-12. **Status: PROPOSED.** Nothing has been run or created. Each phase needs its own approval. The type rule itself is approved ([D-A117](SHAHM_FINANCIAL_DECIMAL_ARCHITECTURE_DECISION.md)).

**Update 2026-12-15 (register §1.21):** the precision values, the percentage rate, rounding halves away from zero, the API form and the gradual API transition are approved. **The migration strategy in this plan is not approved:** it is open and conditional on operational evidence; a destructive rollback is never allowed, and one migration across all modules is not required. This plan stays a proposal. Nothing was run.

**Companion file:** [field inventory](SHAHM_FINANCIAL_FIELD_INVENTORY.md)

## 1. Summary

- Eight stored columns change type and name. Each converts exactly, in both directions.
- The database and the server change together, in one short stop. The API then offers old and new fields side by side, so the web and the app can move at their own pace.
- Only these columns change. Every non-financial column keeps its type (D-A117).
- No amount, balance or past commission is recalculated.
- **Recommended order:** do this before the D-A116 commission snapshot columns are added, so they are created as Decimal once. *Overtaken 2026-12-15:* migrations R9/R10 (commit `201b572`, branch `new-omar`, local/test) created `commission_rate_bps_snapshot` (`integer`) and `commission_amount_fils_snapshot` (`bigint`), so these columns must be converted too.

## 2. What could go wrong

These points come from the current code. Each has a required answer.

| # | Danger | Where | Required answer |
|---|---|---|---|
| 1 | Dinars under a name that says fils: wrong by 1,000 | Columns, properties, API | New names everywhere. No `Fils` or `Bps` name may hold a new-style value |
| 2 | Different rounding of an exact half | `Math.Round` default is "to even"; the code rounds up | Pass `MidpointRounding.AwayFromZero` explicitly and test 0.0625 |
| 3 | Silent rounding by the database | A `numeric` column rounds decimals beyond its scale | Refuse extra decimals before saving |
| 4 | The same amount looks different: `2.5` and `2.500` are equal in C# but produce different text | `CommandFingerprint` and the price-copy `PlanVersion` use text | Build both from one fixed form |
| 5 | A retry across the release is seen as a new request | Idempotency fingerprint | Keep whole fils as the fingerprint's internal form. Old and new requests then match |
| 6 | History becomes unreadable | `CommissionEndpoints.HistoryAsync` reads `commissionRateBps` from audit JSON | Read both forms. Never rewrite audit rows |
| 7 | "One more fils" becomes "one more dinar" | `AmountNeededForWork` adds `1` | Use `0.001`; test −1.000 and −0.999 |
| 8 | The multiple-of-500 rule fails on 2.500 | Three CHECK constraints | Drop before the change, recreate as multiple of 0.500 |
| 9 | `NaN` in a `numeric` column counts as greater than zero | PostgreSQL | Add a check against `NaN` where no upper limit already excludes it |

## 3. Conversion

| Column today | New column | New type | Rule |
|---|---|---|---|
| `finance.wallets.balance_fils` | `balance` | `numeric(19,3)` | × 0.001 |
| `finance.wallet_recharges.amount_fils` | `amount` | `numeric(19,3)` | × 0.001 |
| `finance.wallet_entries.delta_fils` | `delta` | `numeric(19,3)` | × 0.001, sign kept |
| `finance.commission_settings.commission_rate_bps` | `commission_rate_percent` | `numeric(5,2)` | × 0.01 |
| `pricing.merchant_area_prices.delivery_fee_fils` | `delivery_fee` | `numeric(19,3)` | × 0.001 |
| `orders.delivery_quotes.delivery_fee_fils` | `delivery_fee` | `numeric(19,3)` | × 0.001 |
| `orders.orders.delivery_fee_fils` | `delivery_fee` | `numeric(19,3)` | × 0.001 |
| `orders.orders.goods_amount_fils` | `goods_amount` | `numeric(8,3)` | × 0.001, null stays null |

Precision and scale follow each field's own needs; see [section 4 of the decision](SHAHM_FINANCIAL_DECIMAL_ARCHITECTURE_DECISION.md#4-precision-and-scale-proposed). `numeric(8,3)` fits every stored goods amount, because the present CHECK already limits it to 99,999,999 fils.

| Before | After |
|---|---|
| 2500 | 2.500 |
| 0 | 0.000 |
| −1001 | −1.001 |
| 1 | 0.001 |
| 9223372036854775807 | 9223372036854775.807 |
| 2000 basis points | 20.00 |

**Multiply, do not divide.** In SQL, `balance_fils / 1000` on a `bigint` drops the fraction, so 2500 would become 2. Illustration only, not a migration to run:

```sql
ALTER TABLE finance.wallets
  ALTER COLUMN balance_fils TYPE numeric(19,3) USING balance_fils::numeric * 0.001;
ALTER TABLE finance.wallets RENAME COLUMN balance_fils TO balance;
```

**Constraints**

| Today | After |
|---|---|
| Fee > 0 and multiple of 500 (three tables) | Fee > 0 and `delivery_fee % 0.500 = 0` |
| Goods amount null or 0 to 99,999,999 | Null or 0 to 99,999.999 |
| Rate 0 to 10,000 | 0 to 100 |
| Recharge > 0; ledger sign rules | Same rules, plus a `NaN` check |
| No CHECK on the balance | Still no range limit (D-A109), only a `NaN` check |

No index uses these columns. Foreign keys do not change. Runtime permissions are granted per table and stay valid; `RuntimeGrantsTests` must confirm it.

## 4. Database step

**Recommended: change the type in place during a short stop.**

| Option | For | Against |
|---|---|---|
| **Change in place** | One migration. The ledger is never updated row by row. One version of the truth | Locks each table while it is rewritten. The old server cannot run afterwards |
| Add new columns, copy, switch later | No stop | Two copies of every balance that must always agree. Needs updates on the append-only ledger |

The first option fits the present state: one server instance and, as far as the documents say, no production database. If a live service with no allowed stop exists by then, review this choice.

1. Take and test a backup.
2. Stop the API, so nothing writes.
3. Save the "before" figures (section 7).
4. Run the new migration as the operator login, in one transaction. Never edit R1 to R8.
5. Compare the "after" figures. Any difference means rollback.
6. Refresh the table statistics (`ANALYZE`). PostgreSQL drops a column's statistics when its type changes.
7. Start the new server and check the health routes and one read per financial screen.

The reviewed SQL file, the EF migration and `runtime-grants.sql` are prepared together, as for earlier migrations. The migration number is chosen when it is written; R7 stays reserved for D-A114.

## 5. API rollout

| Stage | Responses | Requests | Clients |
|---|---|---|---|
| A, with the new server | Old fields plus new decimal strings | Either the old or the new field. Both together are refused | Unchanged web and app keep working |
| B | Same | Same | Web moves, then the app |
| C, after approval | Old fields removed | Only the new field | Everyone has moved |

- The current readers pick fields by name and ignore unknown ones, so adding fields does not break them: web API modules and `captain_wallet_api.dart`.
- In stages A and B the server calculates old fields from the decimal value, exactly. The present limit of ±9,007,199,254,740.991 JOD stays until stage C.
- Stage C depends on installed copies of the Captain app. **The length of stage B is an owner decision.**
- A separate `/api/v2` is not needed for this.
- `ContractTests`, the API contract document and OpenAPI descriptions change in stage A.

## 6. Clients

**Web**

- Keep the server's text as text. For the few local steps (input check, expected balance, fee step), an exact integer built from the digits is enough, as `BigInt` is used today. No new package is needed.
- Display does not change: «2.500 د.أ».
- The demo shares `Money` with the live screens. Change it in the same phase and give the saved browser data a new version.

**Captain app**

- The wallet is the only live financial read, so it is a small first step.
- Choose between a small own type over `BigInt` and a decimal package. A package needs approval.
- This part belongs to the Captain app's owner and needs their agreement on timing.

## 7. Checks before and after

Run on a copy first, then in the stop. Illustration of the main ones:

| Check | Before | After |
|---|---|---|
| Row count per table | `count(*)` | Same |
| Total per column | `sum(balance_fils)` | `sum(balance) * 1000` gives the same number |
| Each row | Checksum over id and fils | Same checksum over id and value × 1000 |
| Other columns | Type of every non-financial column | Unchanged |
| Sign counts | Negative, zero, positive | Same |
| Null goods amounts | Count | Same |
| Wallet against ledger | `balance − sum(entries)` per wallet | Same difference, × 0.001 |
| Work rule | Wallets with `balance_fils > -1000` | Same wallets with `balance > -1.000` |

**The wallet-against-ledger difference need not be zero.** Balances older than the ledger (R5) have no opening entry. The check is that the difference did not change.

## 8. Backup and rollback

| Moment | Action |
|---|---|
| Migration fails | The transaction rolls back by itself. Start the old server |
| Figures differ | Do not start the new server. Roll back or restore |
| Problem found after new writes | Reverse migration: money × 1000, rate × 100. It is exact, because the columns hold only three and two decimals |
| Reverse is impossible | Restore the backup. Writes made since then must be re-entered by hand |

- The reverse works only while every value fits a `bigint`. The server's range check ensures this until stage C.
- The old server does not understand requests that only use new fields, so roll back the clients first.
- The restore must be practised before the real run. Backup settings outside the repository are **NOT VERIFIED**.

## 9. Required tests

None exists yet.

| Level | Must prove |
|---|---|
| Unit | Commission equals the current formula over all fees and rates; an exact half gives the current result; work rule at −1.000, −0.999 and −1.001; amount needed from −2.000 is 1.001; extra decimals refused; `2.5` and `2.500` give one fingerprint and one plan version |
| PostgreSQL | Exact write and read at each column's own limits, including a goods amount of 99,999.999; signs kept; each new constraint refuses a bad row, including `NaN`; concurrent debits stay correct; a failure leaves wallet and ledger unchanged |
| Migration | Upgrade from R8 with negative, zero, one-fils and largest `bigint` values; reverse and upgrade again; reviewed SQL equals the migration; least-privilege login still works |
| API | Text pattern of every field; old and new fields agree; both together refused; decimal point under an Arabic culture; no exponent; retry with the old body after the release replays and does not write twice |
| History | Rate history and price-copy history show old and new audit rows |
| Web and app | Show server values without recalculating; no `Number`, `parseFloat` or `double` on money; largest value displayed exactly |
| Snapshot (with D-A116) | Saved with the order, unchanged after a rate change |

Existing suites to extend: `WalletTests`, `CommissionTests`, `PricingTests`, `OrderTests`, `MigrationTests`, `RuntimeGrantsTests`, `CommissionRulesTests`, `CaptainWalletTests`, and the web and Flutter wallet tests.

## 10. Phases

| Phase | Work | Owner | Needs first | Done when |
|---|---|---|---|---|
| 0 | Confirm precision per field, names and API shape; agree the stop | Owner, backend lead | This document | Recorded |
| 1 | Server types, rules, entities and migration | Finance, then Pricing and Orders | 0, and the current work committed | Unit, PostgreSQL and migration tests pass |
| 2 | API stage A | Same | 1; released together with it | Old clients work unchanged |
| 3 | D-A116 snapshot columns, created as Decimal | Orders, Finance | 1 | D-A116 tests pass |
| 4 | Web, live and demo | Web | 2 | No use of old fields |
| 5 | Captain app | App owner | 2 | Same |
| 6 | API stage C | Backend lead | 4, 5 and owner approval | Old fields and the 2^53 limit removed |

**If the snapshot cannot wait,** build D-A116 first in fils. The migration then converts two more columns. The cost is small; the loss from orders without a snapshot is not recoverable.

Dispatch should start after phase 3, so that it never sees the old form.

## 11. Open points

| Point | Status |
|---|---|
| Exact-half rounding | **Resolved 2026-12-15:** away from zero (register §1.21). Not implemented |
| Rate limits | **OWNER DECISION REQUIRED** |
| Migration strategy | **OPEN — CONDITIONAL ON OPERATIONAL EVIDENCE** (2026-12-15). A later read-only Staging schema inspection needs separate authorization |
| Length of API stage B | **OWNER DECISION REQUIRED** (criteria for removing the old fields) |
| Length of the stop | **OWNER DECISION REQUIRED**. Duration not measured |
| Data in Staging or Production | **NOT VERIFIED** |
| Other systems that read the database | **NOT VERIFIED**. None is recorded |

## 12. Sources for platform behaviour

Looked up through Context7 on 2026-12-12:

- PostgreSQL, [numeric types](https://www.postgresql.org/docs/current/datatype-numeric.html): extra decimals are rounded on storage, ties go away from zero, `NaN` sorts above every number.
- PostgreSQL, [ALTER TABLE](https://www.postgresql.org/docs/current/sql-altertable.html): `USING` conversion, automatic handling of simple constraints, lost statistics.
- .NET documentation: `Math.Round` uses banker's rounding by default. No index for version 10 was available, so the result was also checked by running it on the installed SDK.
- Npgsql: no matching page was found. That `HasPrecision(3, 2)` becomes `numeric(3,2)` is shown by this repository's own rating column.
