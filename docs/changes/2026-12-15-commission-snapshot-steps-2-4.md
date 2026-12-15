# 2026-12-15 — Commission snapshot at order creation (D-A116, steps 2–4)

**Status: local, for owner review.** Not committed, not pushed, not migrated anywhere but disposable test databases. Base: `699ad63` on `New-Omar` (remote `new-omar`).

## What changed

Every Merchant order created by the server now stores its commission in the order-creation transaction. A later rate change never changes it.

| Column on `orders.orders` | Type | Source |
|---|---|---|
| `commission_rate_bps_snapshot` | `integer`, nullable | `CommissionTerms.CommissionRateBps` |
| `commission_amount_fils_snapshot` | `bigint`, nullable | `CommissionTerms.CommissionAmountFils`, computed and rounded by Finance |
| `commission_rate_effective_from_snapshot` | `timestamptz`, nullable | `CommissionTerms.RateEffectiveFrom` = `finance.commission_settings.updated_at` |

- **Types:** integer fils and basis points, the current runtime representation. D-A117 is **not** implemented by this change.
- **Rate version included:** Finance already keeps an authoritative version. `updated_at` strictly increases and `Commission.cs` documents it as the rate version, and D-A116 asks for "the rate version where the Finance model supports it". It is not the order's creation time.
- **Delivery fee not duplicated:** the existing `delivery_fee_fils` is the fee the commission is computed from.

**Migration `20261215105808_OrdersCommissionSnapshotR9`** (reviewed script: `Migrations/sql/OrdersCommissionSnapshotR9.idempotent.sql`):

- Adds three nullable columns and three CHECK constraints. No backfill, no index, no other table touched.
- `ck_orders_commission_snapshot_complete`: all three columns are NULL, or all three are set.
- `ck_orders_commission_rate_non_negative` and `ck_orders_commission_amount_non_negative`.
- **No maximum rate:** limits are an open owner decision.
- **`Down` is destructive.** It drops every stored snapshot. Use it for development rollback only.
- **Runtime grants:** no change needed. Orders only INSERTs; `FOR SHARE` on `finance.commission_settings` is already covered by the R8 grant.

**Order creation sequence** (`Modules/Orders/Features/OrderCreation.cs`) inside the existing `IdempotentCommandRunner` transaction:

1. Endpoint validation.
2. Idempotency claim.
3. Branch lookup.
4. Quote locked `FOR UPDATE` and checked.
5. Eligibility re-check.
6. **`ICommissionTermsProvider.GetForSnapshotAsync(quote fee)`**, which holds the rate row `FOR SHARE`.
7. **`CommissionSnapshot.Accept`** refuses mismatched fee, negative values or a missing version.
8. Order insert with the snapshot.
9. Audit entry, which now includes the three values.
10. Commit.

**Failure handling:**

- **Refused or failing Finance call:** throws, so the client gets `500 internal_error`. The order, the audit entry and the idempotency claim all roll back, so a same-key retry runs again.
- **Same-key replay:** returns the stored response without asking Finance again.
- **Concurrent rate change:** waits for the order's commit, or the order waits for the change's commit. Either way the order stores one coherent version.

**API:** unchanged. No commission field is exposed; the tests assert this.

**Other code:** `ICommissionTermsProvider` comment updated (D-P47 is resolved); `DATA_DICTIONARY.md` rows updated.

## Verification (2026-12-15, local, `postgis/postgis:18-3.6`)

- **Build:** `dotnet build Shahm.slnx`: 0 warnings, 0 errors.
- **Unit:** 59/59 passed (47 before). New tests:
  - `CommissionSnapshotTests` (11)
  - `ModuleBoundaryTests.Only_Finance_computes_a_commission` (1)
- **Integration:** 228/228 passed (217 before). New tests:
  - `OrderCommissionSnapshotTests` (10):
    - snapshot from the locked quote fee
    - rate change applies only to later orders
    - same-key replay
    - concurrent same-key
    - four Finance failure modes with a successful same-key retry
    - refusals before Finance
    - order created while a rate change is open
  - `MigrationTests.Upgrade_from_R8_keeps_existing_orders_with_no_commission_snapshot` (1):
    - existing row unchanged by one check: an MD5 of the text values of the order's 19 pre-R9 columns (`concat_ws`, which skips NULLs), compared before and after. This is not a byte-for-byte comparison of the stored row
    - snapshot NULL
    - no backfill after a rate change
    - readable through the API
    - partial and negative snapshots refused
    - destructive Down
  - The reviewed R9 SQL matches the migration.
- **Repeat runs:** the Orders, Commission, Migration and RuntimeGrants classes passed 64/64 twice more.

## Not covered

- **Admin external orders (`admin_external`):** no server route creates them yet, so there is nothing to integrate or test. When that route arrives it must call `OrderCreation` or the same snapshot step.
- **Origin column:** there is no origin column on `orders.orders`. All current server orders are Merchant orders.

## Legacy orders still open

**NOT VERIFIED for any real environment.** This task may not connect to Staging or Production. The query to run there, read-only:

```sql
SELECT status, count(*) FROM orders.orders
WHERE commission_rate_bps_snapshot IS NULL AND status NOT IN ('delivered', 'cancelled')
GROUP BY status ORDER BY status;
```

**Terminal states:**

- **From code:** `OrderStatuses.Terminal` lists only `delivered` and `cancelled`.
- **`dispatch_expired` is not terminal.** The code does not list it in `OrderStatuses.Terminal`, and `IMerchantOrderReader` counts it as open ("still needs Admin attention"). The proposed dispatch design also treats it as non-terminal: an Admin can send it back to `pending_dispatch` (T7) or offer it privately (T5). The query therefore counts it as open. The dispatch design is still a proposal.

| Status | Today on the server | Dispatchable? | Completable? | Settlement trigger? | Owner decision needed? |
|---|---|---|---|---|---|
| `pending_dispatch` | the only status the server sets | no dispatch exists yet | no route | no settlement exists yet | **yes**, before dispatch or settlement is enabled for these orders |
| any other non-terminal status | no server route sets them | — | — | — | yes, if any appear |

**Recommendation:** do not settle a legacy order from the current rate. Before dispatch or settlement goes live, choose one of these:

- cancel or close the remaining legacy orders operationally, or
- let them complete with no commission debit, or
- have the owner set an explicit historical rate for them, as an audited Admin decision.

## Follow-ups

- **D-A117 inventory:** the future Decimal migration must add these three columns to its inventory and conversion plan. The rate converts as bps ÷ 100 to percent and the amount as fils ÷ 1000 to dinars; the timestamp is not financial.
- **Decision registers:** they still say "approved; not implemented" for D-A116, and `OPEN_QUESTIONS.md` still lists the legacy-order policy as open. The owner approved NULL for legacy orders in the step 2–4 brief. The registers were not edited here; update them when this change is accepted.
- **Still open:** rate limits, the half-fils tie-break (Finance rounds an exact half up), D-P48.
