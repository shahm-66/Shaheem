# 2026-12-12 — Admin-managed global commission rate

Source: owner brief *"SHAHM — Admin-Managed Global Commission Rate"* (2026-12-12). Uncommitted on `New-Omar`.

## What it does

- There is one rate for every Captain, stored in basis points. It starts at 2000 (20%).
- An Admin changes it on `/admin/settings`, or through the [API](../backend/API_CONTRACTS.md#global-commission-rate).
- The new rate and its audit event (`finance.commission_rate_changed`: old rate, new rate, Admin, session, UTC time) commit in one transaction. If the audit write fails, the rate does not change.
- Two Admins saving from the same version: one succeeds, the other gets `409 concurrent_update` and sees the new rate.
- A repeated request with the same `Idempotency-Key` returns the first answer and adds no second audit event.

## Commission snapshots

**No order stores a commission yet.** `Modules/Dispatch` is empty, `orders.orders` has no commission columns, and the snapshot moment is open (D-P47). This task did not choose one.

What exists is the Finance contract a future snapshot must use, `ICommissionTermsProvider`. It returns the fee, rate, amount and rate time from one read, and runs only inside the caller's transaction. It holds the rate row `FOR SHARE`, so a rate change waits for that transaction and never applies to it. The caller stores the terms once and never asks again for that order.

The brief's tests for stored order snapshots (immutable, created once) therefore run against this contract, not against orders. They must be repeated on orders when the snapshot is built.

## Choices

- **Formula:** delivery fee × basis points ÷ 10,000 in 128-bit integers, to the nearest fils.
- **New table:** nothing stored the rate before. `finance.commission_settings` was already in the approved design. History uses the existing audit log.
- **Version:** `updated_at` always increases, so it identifies the rate version. No extra column was needed.
- **No holds:** no hold or reservation column, endpoint or screen. A test checks the `finance` and `orders` schemas. This matches D-A74 and D-A84, so there is no conflict to record.

## Before any deployment

1. Apply the R8 migration before the new API version; without the table the commission endpoints fail.
2. Re-run `runtime-grants.sql`. It now also lets the runtime login read `system.audit_events`, which the history needs. The price-copy history already needed this.

## Owner decisions needed

| Question | Current behaviour |
|---|---|
| Minimum and maximum rate | 0–100%, the range in the schema design. No narrower limit was approved or invented |
| Exact half-fils (for example 187.5) | Rounds up, as in the prototype |
| When an order takes its commission snapshot (D-P47) | Not built |
| Which command confirms delivery and posts the debit | D-A84 sets one debit at confirmed delivery; the command does not exist |
