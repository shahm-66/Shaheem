# Shared domain contracts (web)

| Rule | Module | Notes |
|---|---|---|
| Money in integer fils | `domain/money.ts` | `formatMoney` for display |
| Commission = % of fee, snapshot, one debit at delivery, **no hold** | `domain/commission.ts`, `application/walletLedger.ts` | Approved moment: order creation (D-A116). The demo still snapshots at acceptance, or at Admin confirmation for scheduled orders |
| Recharge ceiling on the resulting balance | `domain/wallet.ts` (`rechargeAmountError`, `rechargeHeadroom`) | Same function in dialog and store |
| Lifetime net earnings | `domain/wallet.ts` (`captainDeliveryStats`) | `earnings = null` when a snapshot is missing |
| Eligibility | `domain/eligibility.ts`, `application/captainQueries.ts` | Reasons: inactive, offline, busy, no location — no wallet reason |
| Cancellation rights | `domain/cancellation.ts` | Merchant before arrival; Admin except delivered |
| Delivery stages | `domain/orderStatus.ts` (`CAPTAIN_NEXT_STATUS`) + store `arriveAtPickup` | Arrival is a field (`pickupArrivedAt`), required before pickup |
| Scheduled commitments | store `confirmScheduledCommitment`, `startScheduledPickup`; type `ScheduledCommitment` | No offer, no second acceptance, button start, busy check |
| Dispatch policy | `domain/dispatch.ts` | 3 km → 10 km, bounded batches; simulation values labelled |
| Merchant privacy | `domain/merchantPrivacy.ts` | First name; location only pre-pickup |
| Audit | `AdminAuditEntry` (`commission_rate`, `password_reset`, `captain_rating`) | Never stores passwords or notes |
