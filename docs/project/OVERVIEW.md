# SHAHM | شهم — overview

SHAHM is a B2B delivery-operations platform in Jordan (Arabic, RTL, JOD in integer fils today, exact Decimal approved in D-A117). Merchants (each branch is an independent account) request delivery Captains for orders to a customer **area**; an Admin runs accounts, the area catalogue, coverage and prices, dispatch, wallets and exceptions. Customers have no account or app.

| Role | Client | Main capabilities |
|---|---|---|
| Admin | Web (`/admin`) | Accounts, catalogue (Governorate → Area → Subdivision), coverage and Merchant+area prices, dispatch (3 km → 10 km, then manual), scheduled commitments, cancellation at any stage, recharges (resulting balance ≤ 5 JOD), commission %, Captain rating |
| Merchant | Web (`/merchant`) | Create instant/scheduled orders (area required; name/phone/notes optional), follow own orders, cancel before the Captain arrives, sees the Captain's first name only |
| Captain | Flutter app | Availability, accept offers (no reject), arrive → pick up → start → deliver, wallet (one balance, lifetime count and net earnings, 7-day commission debits), rating on account |

Planned Admin feature: «طلب كابتن خارجي» (D-A114, design approved 2026-12-09, server not built). An Admin creates an order on behalf of a Merchant branch; see [`features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md`](features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md).

Money: one global commission % (20% initial) of the delivery fee, snapshotted per order and debited once at delivery; no holds. Detailed rules: [`mobile_frontend/docs/project/PRODUCT_OVERVIEW.md`](../../mobile_frontend/docs/project/PRODUCT_OVERVIEW.md). Decisions: [`../decisions/INDEX.md`](../decisions/INDEX.md). V1 excludes cash/CliQ collection, merchant wallets and payment gateways.
