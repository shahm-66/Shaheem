# SHAHM | شهم — overview

SHAHM is a B2B delivery-operations platform in Jordan (Arabic, RTL, JOD in integer fils). Merchants (each branch is an independent account) request delivery Captains for orders to a customer **area**; an Admin runs accounts, the area catalogue, coverage and prices, dispatch, wallets and exceptions. Customers have no account or app.

| Role | Client | Main capabilities |
|---|---|---|
| Admin | Web (`/admin`) | Accounts, catalogue (Governorate → Area → Subdivision), coverage and Merchant+area prices, dispatch (3 km → 10 km, then manual), scheduled commitments, cancellation at any stage, wallet recharges and debits (no 5 JOD cap, D-A109), commission %, Captain rating |
| Merchant | Web (`/merchant`) | Create instant/scheduled orders (area required; name/phone/notes optional), follow own orders, cancel before the Captain arrives, sees the Captain's first name only |
| Captain | Flutter app | Availability, accept offers (no reject), arrive → pick up → start → deliver, wallet (one balance, lifetime count and net earnings, 7-day commission debits), rating on account |

Admin feature «طلب كابتن خارجي» (D-A114, D-A116): implemented locally on 2026-12-11, server and web. An Admin creates an order on behalf of a Merchant branch; see [`features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md`](features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md).

Money: one global commission % (20% initial) of the delivery fee, snapshotted per order and debited once at delivery; no holds. Detailed rules: [`mobile_frontend/docs/project/PRODUCT_OVERVIEW.md`](../../mobile_frontend/docs/project/PRODUCT_OVERVIEW.md). Decisions: [`../decisions/INDEX.md`](../decisions/INDEX.md). V1 excludes cash/CliQ collection, merchant wallets and payment gateways.
