# SHAHM financial data types: Decimal decision (D-A117)

**Date:** 2026-12-12. **The type rule is approved by the owner. Nothing is implemented:** code, database, API, Admin Web and the Captain app still use integer fils.

**Update 2026-12-15:** the owner approved the precision values (section 4), the percentage rate, rounding halves away from zero (section 5), the API form, input validation and a gradual API transition (section 6). They are recorded as dated amendments of D-A117 in register §1.21. They are **not implemented**. The migration strategy stays open (section 9). Earlier wording below is kept and marked where it was replaced.

**Companion files:** [field inventory](SHAHM_FINANCIAL_FIELD_INVENTORY.md) · [migration plan](SHAHM_FINANCIAL_DECIMAL_MIGRATION_PLAN.md)

The binding entry is [D-A117 in the approvals register](../../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md), §1.20. This file explains it.

## 1. The decision

> Every data field uses the type that best fits its business meaning. Decimal is only for financial data. Precision and scale are chosen for each financial field.

The owner confirmed this wording on 2026-12-12 as a clarification of D-A117. Being a number is never a reason to use Decimal.

Money is held in **dinars as an exact decimal** (2.500), no longer in integer fils (2500). This is a change of storage and transport. No price, balance, rate, rule or commission changes.

| Status | Content |
|---|---|
| **Approved** | The type rule (section 2), the types per layer (section 3), precision and scale chosen per field, the replacement of the integer-fils rule (section 8) |
| **Approved 2026-12-15 (register §1.21)** | The precision and scale values (section 4), the rounding mode (section 5), the API form, input validation and transition (section 6) |
| **Open, conditional on operational evidence** | The migration strategy and order ([plan](SHAHM_FINANCIAL_DECIMAL_MIGRATION_PLAN.md)) |
| *Earlier status (2026-12-12)* | *"Proposed, needs technical review: the precision and scale values (section 4), API shape (section 6), migration order"* |
| **Owner decision required** | Section 9 |

## 2. What is financial

| Financial, uses Decimal | Not financial, unchanged |
|---|---|
| Wallet balance, recharge amount, ledger change | IDs, order number, user number |
| Delivery fee: price, quote, order | Counts, page numbers, batch numbers |
| Goods amount the Captain collects | Order status, flags, timestamps |
| Commission rate, commission amount, commission snapshot | Coordinates, distances |
| Net earnings | Captain rating. It is already `numeric(3,2)`, but it is not money |

**Types of the non-financial fields.** They stay as they are in the code:

| Meaning | C# | PostgreSQL | Example |
|---|---|---|---|
| Identifier | `Guid` | `uuid` | Order, Captain, wallet ID |
| Display number | `long` | `bigint` | Order number, user number |
| Count, page, limit | `int` | `integer`, or not stored | Page size, new and updated rows in a price copy |
| Name, phone, notes | `string` | `varchar` or `text` | Customer phone. It is digits, but not a number |
| Status, kind | `string` with fixed constants | `varchar` with a CHECK | Order status, ledger entry type |
| Yes or no | `bool` | `boolean` | Active, available |
| Moment in time | `DateTimeOffset` | `timestamptz` | Created at |
| Location | `Point`; `double` for latitude and longitude in the API | `geography(Point,4326)` | Pickup point |
| Rating | `decimal` | `numeric(3,2)` | Captain rating |

- **Statuses** are stored as text, not as a C# `enum`. That is a suitable existing type and is not changed by this decision.
- **The rating** already used `decimal` before this decision, because it is a score with two decimals. Whether to change it is a separate question; it is not money, so D-A117 gives no reason to touch it. See section 9.

The [inventory](SHAHM_FINANCIAL_FIELD_INVENTORY.md) lists every field found. Available, held and pending balances, refunds and settlement amounts do not exist in the server code.

## 3. Types per layer

| Layer | Today | Approved target |
|---|---|---|
| C# | `long` fils; `int` basis points | `decimal` |
| PostgreSQL | `bigint`; `integer` | `numeric(precision, scale)` |
| EF Core | Default mapping | `.HasPrecision(p, s)` on every stored financial property |
| API | JSON integers, plus some exact integer strings | Exact decimal strings |
| Admin Web | `Money = number` holding whole fils; `BigInt` for balance previews | Decimal strings. No `Number` arithmetic on money |
| Captain app | `int` and `BigInt` fils | Decimal strings and a decimal-safe type. No `double` |

**No financial calculation uses `float` or `double` on the server today**, and the Captain app has none either. The web divides by 1,000 only to display. So this decision does not repair a known money error. It makes one representation the standard.

## 4. Precision and scale (approved 2026-12-15; proposed 2026-12-12)

Facts used:

- The currency is the Jordanian Dinar: [product overview](../../../mobile_frontend/docs/project/PRODUCT_OVERVIEW.md), `domain/money.ts`, `jod_format.dart`. The server has no currency setting.
- 1 dinar = 1,000 fils, so money needs exactly three decimals.
- No business maximum exists for a wallet balance, a recharge (D-A109) or a delivery fee.
- The API limits amounts and new balances to ±(2^53 − 1) fils. That is a technical limit, not a business rule.
- Older balances may be any `bigint`. A test covers such rows.

Each field was considered on its own. Three decimals are one fils.

| Field | Type | Largest value needed | Reason |
|---|---|---|---|
| Wallet balance | **`numeric(19,3)`** | 9,223,372,036,854,775.807 | No business maximum (D-A109). Any old `bigint` balance must fit |
| Recharge amount | **`numeric(19,3)`** | 9,007,199,254,740.991 through the API | No business maximum (D-A109). Same type as the balance it is added to, so no valid amount can fail in the ledger |
| Ledger change | **`numeric(19,3)`**, signed | Same as the balance | The sum of entries must be comparable with the balance |
| Delivery fee: price, quote, order | **`numeric(19,3)`** | Not limited today | No maximum fee is approved. A smaller type would invent one, and could refuse a stored price. All three columns share one type because the value is copied between them |
| Goods amount | **`numeric(8,3)`** | 99,999.999 | The limit exists in `OrderRules` and in a CHECK. Eight digits hold exactly that |
| Commission amount, snapshot | **`numeric(19,3)`** | The delivery fee | Never larger than the fee, so it follows the fee's type |
| Commission rate, as a percentage | **`numeric(5,2)`** | 100.00 | One basis point is 0.01%. Every current rate converts exactly (2000 → 20.00) |
| Net earnings | Not stored | Sum of many orders | Calculated by a query as exact `numeric`. No column, so no precision to choose |
| Intermediate result | C# `decimal`, never stored | 28 to 29 digits | The largest fee (19 digits) times a rate (5 digits) needs at most 24 |

Several fields share `numeric(19,3)` because their requirements lead to it, not as a default for money. If the owner approves a maximum delivery fee, the fee and commission columns can become smaller. Business limits stay as CHECK constraints in every case.

A percentage was chosen over a fraction (0.2000) because the Admin types and reads a percentage.

## 5. Calculation and rounding

```text
commission = round(delivery_fee × rate_percent / 100, 3 decimals, half away from zero)
```

- **Only one place rounds:** Finance's `CommissionRules`, when the commission amount is produced. Everything else adds, subtracts or compares exact values.
- **The rounding rule does not change.** "Nearest fils" is approved. **Exact halves: away from zero, approved 2026-12-15** (register §1.21): 1.2345 → 1.235, −1.2345 → −1.235. For positive values this matches what the code does now. *Earlier text (2026-12-12): "Rounding an exact half up is what the code does now and still awaits owner approval."*
- **The mode must be written explicitly.** `Math.Round` on a `decimal` rounds a half to the even digit by default: 0.0625 gives 0.062. The current code gives 0.063.
- **PostgreSQL must not do the rounding.** A column with three decimals silently rounds extra decimals. The application refuses them first.

**Check made for this document.** A throwaway program outside the repository compared the current integer formula with the decimal formula, for every fee from 0.500 to 100.000 JOD and every rate from 0.00% to 100.00%. All 2,000,200 results were equal. An exact half occurred in 180,000 of them, and never at a whole percentage. This checks the arithmetic, not an implementation.

## 6. API representation (approved 2026-12-15; not implemented)

| Rule | Value |
|---|---|
| Form | JSON string |
| Money in responses | Always three decimals: `"2.500"`, `"-1.001"`, `"0.000"` |
| Rate in responses | Always two decimals: `"20.00"` |
| Separator | `.` in every culture. No thousands separator, exponent, `+`, spaces or currency symbol |
| Requests | At most three meaningful decimals (two for a rate). Trailing zeros beyond that are accepted (`"1.2500"` = 1.250). A non-zero digit beyond them is refused, never rounded. *Replaces the 2026-12-12 proposal "More are refused".* |
| Both forms in one request | Refused during the transition |
| Negative values | Only where the field is signed, such as a balance. Never `-0.000` (detail kept from the 2026-12-12 proposal; not in the 2026-12-15 owner brief) |

**Why strings.** JavaScript reads the JSON number 9999999999999999.999 as 10000000000000000. A number would also lose its trailing zeros.

**New names, never new units under old names.** `deliveryFeeFils: 2500` becomes `deliveryFee: "2.500"`. A field whose name ends in `Fils` must never carry dinars, because a client would be wrong by a factor of 1,000. The same applies to columns, C# properties and `Bps` fields.

Nothing changes in the current API until it is implemented in its own task. **Approved transition (2026-12-15):** new fields beside the old ones, both served, either form accepted in a request, both forms in one request refused, old fields removed only when the open removal criteria are met. Field names are proposals until the OpenAPI operation is written. The [migration plan](SHAHM_FINANCIAL_DECIMAL_MIGRATION_PLAN.md#5-api-rollout) describes a period with both forms.

## 7. Module ownership

| Module | Owns | Must not |
|---|---|---|
| Finance | Wallet, ledger, rate, commission formula and its rounding | — |
| Pricing | Delivery fee and its 0.500 JOD step | Calculate commission |
| Orders | The order's fee, goods amount and commission snapshot | Recalculate the snapshot |
| Dispatch (not implemented) | Nothing financial; reads the snapshot | Calculate commission or touch wallets |
| Accounts | Merchant data; shows the balance it gets from Finance | Change the balance |
| Admin Web, Captain app | Display and input | Produce an authoritative result |

This matches the code today. A small shared helper may parse and format decimal text. It must contain no fee, wallet or commission rule, otherwise it becomes a second owner of Finance's rules.

One existing gap matters here: the method that moves a balance is private to an endpoint (`WalletEndpoints.Post`). See AF-05 in the [architecture audit](../architecture-audit-2026-12-12/SHAHM_BACKEND_ARCHITECTURE_COMPLIANCE_REPORT.md#11-findings).

## 8. Relation to earlier decisions

**The snapshot decision is D-A116 in this repository.** The request calls it D-A111. In the register, D-A111 is the demo Distribution Center layout. D-A116 stays fully in force: snapshot at successful creation, for Merchant and Admin external orders, immutable, read-only for Dispatch, no hold. Only its stored form follows the new types.

**Replaced, for representation only:**

| Decision | Replaced words | Still valid |
|---|---|---|
| D-A25 | "Integer minor units (fils)" | Never `double`; wallet changes only on the server |
| D-A49, D-A59, D-A74 | "Commission in integer fils", "integer fils" | Nearest-fils rounding, no hold, one debit |
| D-A83 | "Full delivery fee (integer fils)" | Everything about order details |
| D-A105 | "Stored exactly as integer fils" | Stored exactly; omitted and zero stay different; no effect on wallet or commission |
| D-A116 | "Commission amount in whole fils", as a storage format | The amount is still a whole number of fils, stored as `0.500` |

**Unchanged:** D-A104 (quoted fee honoured), D-A109 (no recharge ceiling, new work needs a balance above −1.000 JOD), D-A110, settlement and cancellation rules, and how a rate change applies.

## 9. Owner decisions still open

| Question | Today | Blocks |
|---|---|---|
| ~~Is an exact half fils rounded up?~~ **Resolved 2026-12-15:** away from zero (register §1.21) | The code rounds up for positive values | Nothing |
| Lowest and highest commission rate | 0 to 100% accepted | Nothing here |
| Are two decimals enough for a rate? | The current limit is 0.01% | Only if finer rates are wanted |
| Is there a maximum delivery fee? | None | Nothing. A smaller column type becomes possible |
| ~~Approve the API change~~ **Approved 2026-12-15** (register §1.21). Still open: criteria for removing the old fields | Not decided | Removal of old fields |
| Currency stored per record or implicit JOD | Implicit | Nothing today |
| Migration strategy, including whether a short stop is acceptable | Open, conditional on operational evidence (2026-12-15) | Database phase |
| ~~Should the Captain rating keep `numeric(3,2)`?~~ **Settled 2026-12-15:** it keeps `numeric(3,2)` as a non-financial exception | It does | Nothing |
| Orders already created without a snapshot | Open since D-A116 | Not caused by this change; stays empty, never zero |

## 10. Not part of this decision

- Converting numbers that are not money, or changing any non-financial type.
- A new rounding, pricing, commission or wallet rule.
- Recalculating any past order or ledger entry.
- A second currency.
- Code, tests, migrations, packages, deployment.
