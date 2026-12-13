# SHAHM (شهم)

> **Project documentation:** [`docs/README.md`](docs/README.md) — project status, decisions index and implementation alignment (owner decisions of 2026-12-02), database design, backend status and contracts, and web/mobile docs. The Captain app's canonical docs and the single approvals register live in [`mobile_frontend/docs/`](mobile_frontend/docs/README.md). The tables below describe the web prototype; where they conflict with `docs/`, `docs/` is current.

> **Current state (2026-12-13):** the web portals, the Flutter Captain app and the ASP.NET Core API work together on a local machine. Nothing is deployed. See [project status](docs/project/STATUS.md) and the [local runbook](docs/backend/LOCAL_DEVELOPMENT.md). The rest of this page describes the original web **demo**, now under `/demo/*`, `/merchant` and `/captain`; its details are dated.

Client-facing prototype of the SHAHM B2B delivery operations platform, built from
**SHAHM-SRS-001 v1.0** (§19 Prototype Requirements). Arabic-first, RTL, using the
official SHAHM logo and brand palette.

> **Prototype, not production.** All data, coordinates, place-search results and
> wallet transactions are simulated and labelled as such in the UI.

## Run

The React web project lives in `web_frontend/`; the Flutter captain app lives in
`mobile_frontend/`. Run web commands from `web_frontend/`.

The web test tools require Node.js 22.22.2+, 24.15.0+, or 26+ (supported release lines).

```bash
cd web_frontend
npm install
npm run dev        # http://localhost:5173
npm test           # Vitest business-rule and component tests
npm run coverage   # tests with coverage thresholds
npm run build      # type-check (src + tests) + production build
```

## What it demonstrates

| Surface | Route | Highlights |
|---|---|---|
| Login | `/demo/login` | Username/password sign-in with a labelled demo-accounts panel for presenters. `/login` is the real Admin sign-in |
| Admin Web | `/demo/admin/*` | Dashboard (Overview: 8 KPI cards, latest orders with View details / Cancel, then alerts), Dispatch Center (60 s × 3 public rounds → Admin queue, private assignment), Captain-only Live Map with Captain details, Orders, Merchants, Captains, Delivery Zones (Governorate → Area polygons + origin → destination routes), Merchant Pricing (merchant cards → that merchant's zone prices), Wallet recharge + ledger, Support contacts, **Settings** (`/admin/settings`) |
| Merchant Portal | `/merchant` | Single screen: Request Captain (searchable destination list + map pin → detected zone → fixed, read-only fee; required order value; optional customer name and phone), active orders, history |
| Merchant Settings | `/merchant/settings` | Read-only profile, business category, pickup location, zone prices, account, SHAHM support |
| Captain App (simulated phone) | `/captain` | Availability, eligible offers with countdown, accept (no reject), scheduled commitments with «بدء الذهاب للاستلام», staged delivery with «وصلت للمتجر», simulated trip GPS, history, wallet, support |

Demo accounts are opened from the panel «أدوات وحسابات العرض» on `/demo/login`. Passwords are never saved: one typed for a demo account works until the page reloads.
Each browser tab keeps its own sign-in (sessionStorage), so Admin, Merchant and Captain can be open side by side.

### Pricing model (Merchant Zone-Based Pricing Spec)

Admin maintains one central list of delivery zones (with aliases, no duplicates) and,
per merchant, enables zones with a fixed full delivery fee. The merchant searches for
the customer's place (OpenStreetMap) or taps the map; the zone is detected from the pin
using the zone boundaries, and the fee is shown read-only and locked onto the order at
confirmation (`pricingSnapshotAt`). Pricing is never distance-based.
If the fee changes while the form is open, the merchant must re-confirm the new fee.

The floating **أدوات العرض** (demo tools) button holds presenter-only controls:
reset data, offer policy, wallet threshold, GPS loss/reconnect, moving a Captain,
and the demo scenarios.

Open Admin, Merchant and Captain in **separate tabs of the same browser** — state
syncs between them via `localStorage`. It does not sync across devices.

## Architecture (SRS §13)

```
src/
  domain/          Pure entities & rules: types, geo (point-in-polygon, haversine),
                   money (integer fils), order state machine, eligibility, dispatch ranking
  application/     Use cases (Zustand + Immer store standing in for the backend),
                   queries (merchant + zone → fixed fee), session, hooks
  infrastructure/  Seed data
  shared/          UI primitives (one per file in components/ui/), logo & watermark, map components, formatting
  features/        auth / admin / merchant / merchants (category) / captain / support / demo
  app/             Routing and shell
```

UI components never own pricing, dispatch, wallet or transition rules — they call
use cases that return `Result` values. In production each use case becomes an
authenticated, server-validated API call (shared DB, PostGIS, realtime, push).

## Demo assumptions for open decisions

Each is labelled in the UI with its SRS decision ID and none is an approved rule:

| Decision | Prototype behaviour |
|---|---|
| O-001 pre-trip Captain location | Seeded/presenter-set "demo" positions, never shown as live |
| O-004 distance method | Straight-line (haversine) to the Merchant pickup |
| Dispatch (D-A93, 2026-12-02) | Starts at 3 km, never beyond 10 km, bounded batches, then the Admin queue. Batch size (3), three batches and 60 s are simulation values (open, D-P46) |
| O-006 private offer timeout | Configurable, default 60 s |
| FU §14.5–14.7 routes & area catalogue | Routes are records only (no pricing effect); governorates = Jordan's 12 |
| O-009 concurrent deliveries | One active delivery per Captain |
| Customer location | Place search (OpenStreetMap/Photon, O-018 provider open) or map tap; exact pin saved on the order; zone detected from the pin |
| Wallet eligibility | No wallet condition and no demo threshold (D-A85, 2026-12-02); negative floor open (D-P41) |
| Captain commission (D-A84) | 20% (Admin-editable) of the delivery fee, snapshotted per order, **no hold**, debited once at delivery in the browser demo ledger; no recharge cap (D-A109). Production needs the server ([`docs/database/BUSINESS_TRANSACTIONS.md`](docs/database/BUSINESS_TRANSACTIONS.md)) |
| Cancellation (D-A91) | Merchant before the Captain's first arrival; Admin at any stage except delivered; never the Captain; no financial effect |
| O-032 broadcast disabled | Outstanding public offers withdrawn, orders return to queue |
| Rating (D-A86) | Admin's current rating /5, shown to the Captain, audited; notes internal |
| Delivery stages (D-A90) | Heading to pickup → «وصلت للمتجر» → «تم الاستلام» (no PIN) → «بدء التوصيل» → «تم التسليم»; the Captain has no reject/cancel |
| OPEN-FE-07 business categories | Proposed list (restaurant, café, retail, grocery, pharmacy, bakery, other); classification only; legacy records show «غير مصنّف» |
| OPEN-FE-03 / 05 / 06 | Admin resets Merchant and Captain passwords (no self-service); Merchant settings are read-only; only Admin sets a Merchant's category |

Support contacts start **empty**: official details are pending from the Product Owner.
Typography uses Tajawal as a placeholder until the brand typography is supplied.
