# Read models and screen data sources (proposed)

Read models are **queries**, not stored facts. Counts, eligibility and period statistics are computed when read, never stored as editable columns.

| Read model | Definition | Rules |
|---|---|---|
| `captain_rating_summary` | `admin_rating`, `rated_at` from `accounts.captains` | One Admin value (D-A86); NULL = not rated; no count/average; Admin identity not exposed to the Captain |
| `captain_delivery_statistics` | Over orders `delivered` whose **completing** assignment belongs to the Captain: `count(*)`, `sum(delivery_fee_fils − commission_amount_fils_snapshot)` | Lifetime, independent of the 7-day debit window; if any counted order lacks a snapshot → `earnings_fils = NULL` (never treat as 0); recharges/goods value never included (D-A84) |
| `captain_completed_deliveries` | Same set with order snapshots and optional customer fields | Keyset paging; details from the Captain's own record only; no per-row detail calls |
| `merchant_account_status` | Merchant × its single user | `merchant_is_active` and `login_is_active` shown separately. **Implemented (R2)**: `GET /api/v1/merchant/account` and the Admin merchant reads |
| `merchant_order_history` | Orders of the session's merchant + current assignment + Captain **first name** | No phone, ids or GPS (D-A96); keyset by `(created_at, order_id)`; the completing Captain for past orders comes from the final assignment |
| `merchant_current_order_tracking` | Order × live assignment × latest location | Location fields non-NULL only while `accepted`/`heading_to_pickup` with a live assignment; NULL from `picked_up` on; no location for an unstarted commitment; re-checked on reconnect |

Also implemented in R2 (2026-12-05): the Merchant's orderable destinations, `GET /api/v1/merchant/destinations` = coverage ∧ active price ∧ active area chain, with blockers (`merchant_inactive`, `pickup_missing`, `pickup_inactive`, `no_orderable_destination`), and the Admin pricing counters (destinations, active, covered, priced, orderable), all computed when read. The Captain's own profile, `GET /api/v1/captain/profile`, returns the rating and `rated_at` without notes or the rating Admin's identity.

Also implemented in R3 (2026-12-06, D-A103): the Admin review queue `GET /api/v1/admin/captain-registration-requests?status=pending` (default; `approved`/`rejected` allowed) — review fields only (request id, full name, phone, username, status, submitted/decided time), pending oldest first via `ix_captain_registration_pending_queue`, decided newest first, at most 200 rows, `Cache-Control: no-store`; and the applicant's own status `GET /api/v1/captain/registration-requests/{id}/status`, readable only with the proof whose digest is stored.

## Screen → source map (current web screens)

| Screen | Data | Source (proposed) | Prototype source today |
|---|---|---|---|
| Admin › Captains list/details | balance, eligibility reasons, rating, today/yesterday/day-before deliveries | `finance.wallets`, computed eligibility, `captains.admin_rating`, delivered orders by Amman day | `application/captainQueries.ts`, `CaptainTripHistory` |
| Admin › Wallets | balance, headroom to 5,000, recharge history | `finance.wallets`, `wallet_recharges`, `wallet_entries` | `domain/wallet.ts` (`ledgerBalance`, `rechargeHeadroom`) |
| Admin › Dispatch | queues, offers, batches | `orders`, `dispatch.*` | `application/dispatchQueues.ts`, `dispatchRounds.ts` |
| Admin › Areas / Import | catalogue, aliases, notes | `reference.areas` (+ proposed `aliases`, `admin_notes`) | `domain/regions.ts`, store `importAreas` |
| Admin › Merchant pricing / Copy | coverage, prices, counters | `pricing.*`, audit | `application/queries.ts`, `pricingCopy.ts` |
| Admin › Settings | commission %, broadcast | `finance.commission_settings`, `dispatch.settings` | `settings` in the store |
| Merchant › Request | orderable areas + fee | coverage ∧ active price ∧ active area | `merchantZoneOptions`, `resolveZoneFee` |
| Merchant › Active/History | statuses, Captain first name, cancel eligibility | `merchant_order_history`, `domain` cancel rule | `merchantOrderOverview`, `domain/merchantPrivacy.ts`, `domain/cancellation.ts` |
| Captain › Wallet | balance, lifetime count/earnings, 7-day debits | `finance.wallets`, `captain_delivery_statistics`, `wallet_entries` | web sim `OtherTabs.tsx`; Flutter `WalletRepository` (placeholder) |
| Captain › Current order | stage, arrival, optional customer data | active assignment read | Flutter `ActiveOrderRepository` (placeholder); web sim store |
