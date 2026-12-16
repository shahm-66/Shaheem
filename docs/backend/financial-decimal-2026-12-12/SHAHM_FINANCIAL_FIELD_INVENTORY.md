# SHAHM financial field inventory

**Date:** 2026-12-12. **Describes:** the working tree on `New-Omar` (HEAD `05195c3` plus uncommitted work). Only fields found in the repository are listed.

**Update 2026-12-15:** the precision values marked "Proposed" below are approved (register §1.21); nothing is implemented. Since commit `201b572` (branch `new-omar`, local/test) the two snapshot columns in section 2 exist, as `integer` basis points and `bigint` fils (R9/R10). This inventory was not re-run for that commit.

**Companion files:** [decision](SHAHM_FINANCIAL_DECIMAL_ARCHITECTURE_DECISION.md) · [migration plan](SHAHM_FINANCIAL_DECIMAL_MIGRATION_PLAN.md)

## How to read it

- **Unit today:** every amount is in whole fils and every rate in basis points (2000 = 20%). This was confirmed for each column from its constraint, its writer or its comment. No stored financial column has an unknown unit.
- **Money** = proposed C# `decimal` in dinars with three decimals. **Rate** = proposed `decimal` in percent with two. For stored columns the table gives the database type, chosen per field; the reasons are in [section 4 of the decision](SHAHM_FINANCIAL_DECIMAL_ARCHITECTURE_DECISION.md#4-precision-and-scale-proposed).
- **Convert:** `×0.001` for money, `×0.01` for rates. Both are exact.
- Backend paths are relative to `backend/shahm/Modules/`, web paths to `web_frontend/src/`, app paths to `mobile_frontend/lib/`.
- **Risk:** Low = internal. Medium = stored data or constraints. High = a client reads it.

## 1. Stored columns

| Module | Column | C# type today | Database type today | Meaning | Proposed | Convert | Risk | Evidence |
|---|---|---|---|---|---|---|---|---|
| Finance | `finance.wallets.balance_fils` | `long` | `bigint`, signed, no CHECK | Wallet balance | `numeric(19,3)` | ×0.001 | Medium: negative and very large old values must survive | `Finance/Domain/Wallet.cs:8` |
| Finance | `finance.wallet_recharges.amount_fils` | `long` | `bigint`, > 0 | Verified recharge | `numeric(19,3)` | ×0.001 | Medium | `Finance/Domain/WalletLedger.cs:14` |
| Finance | `finance.wallet_entries.delta_fils` | `long` | `bigint`, sign rules per type | Signed ledger change | `numeric(19,3)` | ×0.001 | Medium: append-only history | `Finance/Domain/WalletLedger.cs:42` |
| Finance | `finance.commission_settings.commission_rate_bps` | `int` | `integer`, 0 to 10000 | Global commission rate | `numeric(5,2)` | ×0.01 | Medium: seeded row | `Finance/Domain/Commission.cs:15` |
| Pricing | `pricing.merchant_area_prices.delivery_fee_fils` | `long` | `bigint`, > 0, multiple of 500 | Delivery price | `numeric(19,3)` | ×0.001 | Medium: step rule must be rewritten | `Pricing/Domain/PricingEntities.cs:14` |
| Orders | `orders.delivery_quotes.delivery_fee_fils` | `long` | `bigint`, > 0, multiple of 500 | Quoted fee | `numeric(19,3)` | ×0.001 | Medium: same rule | `Orders/Domain/OrderEntities.cs:22` |
| Orders | `orders.orders.delivery_fee_fils` | `long` | `bigint`, > 0, multiple of 500 | Fee fixed on the order | `numeric(19,3)` | ×0.001 | Medium: same rule | `Orders/Domain/OrderEntities.cs:69` |
| Orders | `orders.orders.goods_amount_fils` | `long?` | `bigint`, null or 0 to 99,999,999 | Goods value to collect | `numeric(8,3)`, nullable | ×0.001 | Medium: null and zero differ | `Orders/Domain/OrderEntities.cs:74` |

Eight columns in seven tables. None of them is indexed.

**Financial values inside stored JSON**

| Column | Content | Treatment |
|---|---|---|
| `system.audit_events.changes` | Amounts, balances, fees and rates under names containing `Fils` or `Bps` | Never rewritten. Readers must accept the old form |
| `system.idempotency_records.response_payload` | Saved replies, including wallet receipts | Never rewritten |

## 2. Designed columns that did not exist on 2026-12-12

*2026-12-15: the first two now exist as `integer`/`bigint` (R9, commit `201b572`) and need conversion; see the note at the top.*

| Column in the design documents | Proposed instead | Source |
|---|---|---|
| `orders.orders.commission_rate_bps_snapshot` | `commission_rate_percent_snapshot`, `numeric(5,2)` | D-A116, [dispatch design](../proposals/2026-12-12-dispatch-engine-design.md) §12.2 |
| `orders.orders.commission_amount_fils_snapshot` | `commission_amount_snapshot`, `numeric(19,3)` | Same |
| `earnings_fils` in the statistics read model | `earnings`, exact `numeric` from a query, not stored | [Data dictionary](../../database/DATA_DICTIONARY.md) |

They should be created as Decimal from the start.

## 3. Server rules and constants

| Symbol | Value today | Proposed | Note | Evidence |
|---|---|---|---|---|
| `CommissionRules.AmountFils` | `(fee × bps + 5000) / 10000` in `Int128` | `decimal`, explicit rounding mode | The only financial rounding on the server | `Finance/Domain/Commission.cs:42` |
| `DefaultRateBps`, `FullRateBps` | 2000, 10000 | 20.00, 100.00 | — | `Commission.cs:28-30` |
| `CaptainWalletRules.WorkThresholdFils` | −1000 | −1.000 | New work needs a balance strictly above it | `WalletLedger.cs:89` |
| `AmountNeededForWork` | `threshold + 1 − balance` | The `1` becomes `0.001` | Easy to miss: a left-over `1` would mean one dinar | `WalletLedger.cs:104` |
| `MaxExactFils` | 2^53 − 1 | Keep while old fields exist | Technical limit | `WalletLedger.cs:95` |
| `TryApply` | Checked `long` addition | `decimal` addition with a range check | — | `WalletLedger.cs:111` |
| `FeeRules.StepFils` | 500 | 0.500 | — | `PricingEntities.cs:40` |
| `OrderRules.MaxGoodsAmountFils` | 99,999,999 | 99,999.999 | — | `OrderEntities.cs:168` |
| `ExactFilsAmount` and its converter | Accepts only a positive JSON integer | Replaced by a decimal-string reader | Refuses fractions and strings today | `Finance/Features/ExactFilsAmount.cs` |

## 4. Module contracts (inside the server)

| Contract | Financial members today | Proposed | Risk |
|---|---|---|---|
| `ICaptainWalletReader` → `CaptainWalletSummary` | `BalanceFils long`, `BalanceFilsExact string` | Money | Low |
| `ICaptainWorkEligibility` → `WalletWorkEligibility` | `BalanceFils`, `AmountNeededFils` | Money | Low; no caller yet |
| `ICommissionTermsProvider` → `CommissionTerms` | `DeliveryFeeFils`, `CommissionRateBps`, `CommissionAmountFils` | Money, Rate, Money | Low; no caller yet |
| `IMerchantOrdering` → `OrderableDestination` | `DeliveryFeeFils` | Money | Low |
| `IMerchantOrderReader` → `MerchantOrderSummary` | `DeliveryFeeFils` | Money | Low |

Two raw SQL reads also depend on the column: `CaptainWorkEligibility.cs:15` selects `balance_fils` as a `long`, and `CaptainWalletEndpoint.cs` converts `delta_fils` to `decimal` before changing its sign.

## 5. API fields

All are JSON integers today unless marked "string". Every one is read by a client or published in OpenAPI, so the risk is **High** for each row. Conversion is at the edge only: the same value in a new field.

| Response or request | Fields | Meaning | Proposed |
|---|---|---|---|
| `AdminCaptainDto`, `AdminCaptainDetailDto`, `CaptainProfileDto` | `walletBalanceFils`, `walletBalanceFilsExact` (string) | Balance | Money string |
| `RechargeWalletRequest`, `DebitWalletRequest` | `amountFils` | Amount typed by the Admin | Money string |
| Wallet receipt | `amountFils`, `deltaFils`, `balanceBeforeFils`, `balanceAfterFils`, both `…Exact` (string), `amountNeededForWorkFils` | Result of a recharge or debit | Money strings |
| `CaptainWalletDto` | `balanceFils`, `balanceFilsExact` (string) | Captain's own balance | Money string |
| `CaptainCommissionDebitDto` | `commissionFils`, `commissionFilsExact` (string) | Debited commission | Money string |
| `CommissionRateDto`, rate change request | `commissionRateBps` | Global rate | Rate string |
| Rate history | `previousRateBps`, `newRateBps` | Rate change | Rate strings |
| `PriceRequest`, `PricingRowDto`, `DestinationDto` | `deliveryFeeFils` | Price | Money string |
| `PricingCopyRow` | `sourceFeeFils`, `targetFeeFils` | Price copy review | Money strings |
| `DeliveryQuoteDto`, `MerchantOrderDto`, `AdminMerchantOrderDto`, `CaptainOrderDto` | `deliveryFeeFils` | Fee | Money string |
| `CreateOrderRequest`, `MerchantOrderDto`, `CaptainOrderDto` | `goodsAmountFils`, nullable | Goods value | Money string or null |

Evidence: `Accounts/Features/Captains/CaptainEndpoints.cs`, `Accounts/Features/CreateCaptain/CreateCaptainEndpoint.cs`, `Finance/Features/*.cs`, `Pricing/Features/PricingEndpoints.cs`, `Orders/Features/*.cs`.

`Location`, error codes and the other fields do not change. Three error codes describe the old form and need successors: `amount_not_integer`, `amount_must_be_number` and the 2^53 limit in `amount_out_of_range`.

## 6. Admin and Merchant web

| Place | Type today | Use | Proposed | Risk |
|---|---|---|---|---|
| `domain/types.ts:11`, `Money` | `number`, whole fils | Every amount, live and demo | Decimal string at the API; exact value type inside | High: used across the app |
| `domain/money.ts` | `number` and digit text | Parse and format | Parse and format decimal text | High |
| `jodToFils` | `Math.round(jod * 1000)` | Demo seed only | Remove with the demo change | Low |
| `filsToJod`, `formatMoney` | Division to a `number` | Display; also fills the demo fee field (`FeeDialog.tsx:21`) | Format from text | Medium |
| `formatExactFils` | Digit text | Wallet balances | Format from decimal text | Medium |
| `domain/commission.ts`, `commissionFils` | `number`, whole values | **Demo only** (store, preview) | Exact type, same result | Medium |
| `parsePercentToBp`, `formatPercentBp` | `number` | Rate field, live and demo | Percentage text | Medium |
| `application/adminCaptainWallets.ts` | `number` amount, `BigInt` balance | Expected balance shown before confirming | Same, from decimal text | Medium |
| `FEE_STEP_FILS`, `MAX_ORDER_TOTAL_FILS` | 500; 99,999,999 | Early field checks; the server decides | 0.500; 99,999.999 | Low |
| `domain/wallet.ts`, `application/walletLedger.ts` | `number` | **Demo** ledger and earnings | Exact type | Medium |
| API modules `adminCaptains`, `adminCommission`, `adminMerchants`, `merchant` | Check for integer `number` | Reading replies | Check the decimal text pattern | High |

- `CommissionPreview.tsx` repeats the formula for an example on the demo settings page. No live page calculates commission.
- Whole-fils arithmetic in `number` is exact up to 2^53 − 1, so this is not an error today.
- Browser demo data stores whole fils in `localStorage`. It needs a version change or a reset.

## 7. Captain app

| Place | Type today | Proposed | Risk |
|---|---|---|---|
| `domain/entities/wallet.dart`: `balanceFils`, `earningsFils` | `int`, `int?` | Decimal-safe type | High |
| `domain/entities/wallet.dart`: `commissionFils` | `BigInt` | Decimal-safe type | High |
| `domain/entities/order_offer.dart`: `deliveryFeeFils`, `amountFils`, `netEarningsFils` | `int` | Decimal-safe type | Medium; offers are not connected |
| `domain/entities/order_offer.dart`: `rateBasisPoints` | `int?` | Percentage | Medium |
| `domain/entities/active_order.dart`, `order_workflow.dart`: `deliveryFeeFils` | `int?` | Decimal-safe type | Medium; not connected |
| `data/api/modules/captain_wallet/captain_wallet_api.dart` | Reads the `…Exact` strings | Read decimal text | High; the only live financial read |
| `helper/money/jod_format.dart` | `int` and `BigInt` | Format decimal text | Medium |
| `demo/demo_state.dart`, `demo/model/demo_fixtures.dart` and fixture keys ending in `_fils` | `int` | Follow the entities | Low |

No amount passes through `double`. `netEarningsFils` subtracts commission from fee on the phone, as a checked estimate that is never sent to the server.

## 8. Fields that are not financial

D-A117 changes none of these. Each keeps the type that fits its meaning.

| Field | Type | Why it stays |
|---|---|---|
| `accounts.captains.admin_rating` | `numeric(3,2)` | A score out of five. The app reads it as `double`, which is outside this rule |
| `orders.orders.order_number`, `auth.users.user_number` | `bigint` | Identifiers |
| Coordinates and distances | `geography`, `double` | Geography |
| Paging, counters, plan version, map zoom | `int`, text | Counts and technical values |
| Order status, order kind, ledger entry type | `string` constants, `varchar` with a CHECK | Categories |
| Active, available, price active | `bool` | Yes or no |
| Created, updated, confirmed, expiry times | `DateTimeOffset`, `timestamptz` | Moments in time |
| Phone numbers | `string` | Digits that are never calculated with |
| `commission_settings.id` | `smallint` | Identifier of the single settings row |
| `offerTimeoutSec`, `staleAfterSec`, dispatch rounds | `number` | Time and counts |
| `wallet_entries.id`, `financial_effect_id`, and all other record IDs | `Guid`, `uuid` | Identifiers, even when the record is financial |

## 9. Documents that still describe fils

The R4.1 package in `backend/shahm/docs/`, the ERD files, dated task records and older proposals describe the integer-fils design or today's code. They were not edited. D-A117 takes precedence for future work.

## 10. Not verified

- Which databases outside this machine hold data, and their contents. Staging and Production were not accessed.
- Whether any real balance exceeds 2^53 − 1 fils. The code and tests allow for it.
- Reports or spreadsheets outside the repository that may use fils.
