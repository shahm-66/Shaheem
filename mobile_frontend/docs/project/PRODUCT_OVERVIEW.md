# SHAHM — Product Overview (for the Flutter app)

**Latest revision (2026-12-02, D-A84–D-A99, decisions §1.6):** no pickup PIN; «وصلت للمتجر» precedes «تم الاستلام»; Merchant cancels only before the first arrival, Admin across stages, the captain never cancels or rejects (no Decline anywhere); scheduled commitments start only with the captain's «بدء الذهاب للاستلام»; dispatch starts at 3 km, max 10 km, small batches; net lifetime earnings; Admin current rating shown to the captain; Governorate → Area → Subdivision with no mandatory polygons. Project-wide docs: [`../../../docs/README.md`](../../../docs/README.md). Implementation per decision: [`../../../docs/decisions/IMPLEMENTATION_ALIGNMENT.md`](../../../docs/decisions/IMPLEMENTATION_ALIGNMENT.md).

**Earlier focused revision (2026-11-24, D-A82/D-A83):** Home uses its new emblem and first-name greeting with no wallet shortcut; Home offer cards are accept-only. Current delivery and each own completed-order detail page show the approved customer/delivery fields. These are approved targets; source implementation remains pending in `PROJECT_STATUS.md` §0.3.

The product context and business rules the Flutter app must respect. Each
rule names its **source** and **status**. Nothing here is implemented in
Flutter unless `PROJECT_STATUS.md` says so.

**Canonical decision precedence:** The 2026-11-20 client revision (D-A69–D-A79) supersedes conflicting earlier rules; owner approvals through 2026-11-14 supersede contradictory 2026-11-10/12 prototype notes. These requirements describe intended behavior, **not implemented code**; verify actual implementation in `PROJECT_STATUS.md`.

**Sources:**
- The Flutter project guidelines (the `CLAUDE.md` versions supplied on
  2026-11-10; see `../archive/OLD_REQUIREMENTS/`).
- The web prototype's approved rules (`../../../web_frontend/CLAUDE.md` and
  `../../../web_frontend/docs/SHAHM-PROJECT.md`, built from SHAHM-SRS-001 v1.0,
  Feature Updates v1.2, CR v1.3 and CR v1.4).

---

## 1. Identity

| | |
|---|---|
| Name | SHAHM (Arabic: شهم) |
| Purpose | B2B delivery operations: merchants request delivery captains; an Admin runs dispatch, merchants, captains and wallets |
| UI language and direction | Arabic, RTL |
| Default geography | Amman, Jordan |
| Currency | Jordanian Dinar (JOD, د.أ); 1 JOD = 1,000 fils. Approved storage: exact Decimal dinars (D-A117). JOD only; whether the currency is stored per record is open (2026-12-15, register §1.21). The current code still stores integer fils |

## 2. Roles

| Role | Responsibilities |
|---|---|
| Admin | Manages merchants, captains, orders, wallets, dispatch, zones and pricing |
| Merchant | Creates delivery requests and tracks them |
| Captain | Receives offers, accepts and completes deliveries, manages availability, sees wallet and history |

**Flutter app scope (Approved, D-A42):** the Flutter mobile app serves
**captains only**. Admin and Merchant remain roles in the wider SHAHM system,
but their interfaces are outside this app's scope. Do not add Admin or
Merchant routes, navigation destinations or screens to this Flutter app.
This does not define the backend profile schema. ASP.NET Identity is the
approved identity direction (D-A53, ledger D-P02), but the concrete
authentication/profile DTOs are not yet written; retain the existing optional
`AppUser.role` field and adapt it when that OpenAPI contract is specified
(D-A42).

**Backend architecture (owner-approved 2026-11-14):** ASP.NET Core Web API,
ASP.NET Identity, PostgreSQL/EF Core (Npgsql), REST `/api/v1`, OpenAPI, typed
Dart/TypeScript clients after generator verification, and task-oriented
commands for sensitive order transitions. The two web portals are separate;
Flutter is for captains only. All apps share the same authoritative backend.
SignalR carries foreground realtime updates; FCM/APNs deliver mobile push;
PostgreSQL is the system of record. A lightweight transactional outbox protects
critical business-event emission. These are **future implementation contracts**;
there is no implemented backend in the supplied Flutter snapshot.

## 3. Business rules

Status values:
- **Approved:** confirmed in a requirement source.
- **Prototype assumption:** used for demos; not a final policy.
- **Pending:** awaiting a Product Owner decision.

### 3.1 Order states (owner-approved)

Exact delivery state values:
`pending_dispatch`, `awaiting_captain`, `offered_privately`, `accepted`,
`heading_to_pickup`, `picked_up`, `on_the_way`, `delivered`, `cancelled`,
`dispatch_expired`.

- Valid active-delivery sequence: `accepted` → `heading_to_pickup` →
  «وصلت للمتجر» (server records the first `pickup_arrived_at`; a field and
  event, not a status; idempotent; D-A90) → `picked_up` (**no PIN**, D-A89
  supersedes the former four-digit PIN) → `on_the_way` (**separate Start
  Delivery action**, explicitly retained, D-A81) → `delivered` (explicit
  captain completion command). The customer phone is **optional**: when the
  merchant supplies one the captain may call it outside SHAHM, but no call is
  required and a missing phone never blocks Start Delivery or completion
  (D-A81, 2026-11-22; supersedes the earlier "after the captain calls the
  customer" wording).
- Backend alone verifies permissions, guards, and state transitions. Task-based
  POST commands are used for accept, arrival, pickup (no PIN), start
  delivery, completion, Merchant/Admin cancellation and reassignment.
  **Cancellation (D-A91):** the Merchant only for its own order before the
  captain's first arrival (arrival ends the right even before pickup;
  reassignment never clears arrival); Admin across stages (a delivered,
  debited order's correction is open, D-P48); the captain never cancels and
  has no reject/decline anywhere; PATCH applies only to ordinary editable data.
- Each order has at most one assigned captain at any moment. Admin can reassign
  the *same* order in auditable exceptional flows without simultaneous owners.
- Each captain has at most one **active delivery**: `accepted`,
  `heading_to_pickup`, `picked_up`, or `on_the_way`. A confirmed future
  scheduled commitment is separate from this active-delivery count; its
  detailed storage/read-model transition must be made explicit in the backend
  contract to avoid accidentally blocking instant orders days in advance.
- Only the captain currently responsible can mark an order delivered. There
  is no customer OTP, photo or signature for delivery.
- Customer is not a registered SHAHM user and has **no** app, account,
  GPS point, precise street address or customer-facing route. The merchant
  supplies the destination **area** (required), optional customer **name**,
  optional phone and optional **delivery notes** (D-A83). The full delivery
  fee is authoritative order data, not derived by Flutter. Delivery notes
  and merchant pickup instructions are different fields.

### 3.2 Captain eligibility (owner-approved)

- Account is active; profile is complete as required for dispatch.
- The captain is **Available** with required location **and push** permissions.
  Android uses a foreground location service while tracking; iOS uses its
  authorized background location mode, subject to OS restrictions. If either
  required permission is missing or revoked, availability/offer eligibility is
  withdrawn. Permission requests occur when enabling Available, not startup.
- Location reports target **every 30 seconds** when Available; a fix must
  have reported accuracy **within 100 metres**. A server-
  received valid fix is dispatch-fresh for **90 seconds**, using the backend
  clock, not the phone clock alone. After 90 seconds without a valid report,
  the captain is excluded from new offers; the active delivery is unaffected.
  The last known location/time and staleness warning remain visible to Admin.
  Durations are configurable on the server. The OS may delay background fixes.
- One active delivery maximum. Scheduled future commitments are independent;
  new instant offers stop **approximately 30 minutes** before a scheduled
  pickup. Admin receives a possible conflict warning **one hour** beforehand;
  no fixed gap is imposed between future commitments.
- **No commission hold exists (D-A74).** Accepting an offer or confirming a
  scheduled assignment reserves nothing and debits nothing. The former
  "available balance after the proposed hold ≥ -1,000 fils" check is
  obsolete. D-A109 gates new work on actual wallet balance > −1,000 fils.
  The server rechecks at acceptance and assignment. An accepted trip keeps
  its normal transitions.
- A private offer is visible only to the targeted captain. The backend checks
  all eligibility conditions again at acceptance. Valid offers may expire or
  be withdrawn; an old push is not permission to accept.

### 3.3 Wallet and commission (D-A74–D-A76, D-A84, D-A109 and D-A116)

This table is the **single current** wallet contract. Hold/reservation rules
of D-A29, D-A49, D-A51, D-A59, D-A61 and D-A67 are superseded and kept only
as history in the decisions registry.

| Rule | Current business contract |
|---|---|
| Data types (D-A117) | Every field uses the type that fits its business meaning. **Decimal is only for financial data:** money and the commission rate, exact, never binary float. Amounts are in dinars with three decimals; database precision is chosen per field (approved 2026-12-15, register §1.21: money `numeric(19,3)`, goods amount `numeric(8,3)`, rate `numeric(5,2)` percent). The API carries money as decimal strings with three decimals and the rate with two. IDs, counts, statuses, flags, times, coordinates and ratings keep their types. Not implemented: the current code uses integer fils. [Details](../../../docs/backend/financial-decimal-2026-12-12/SHAHM_FINANCIAL_DECIMAL_ARCHITECTURE_DECISION.md) |
| Delivery fee | Fixed at order creation for the chosen destination area, in **0.500 JOD** increments; not derived from map distance. Orders and offers show the **full delivery fee** |
| Global rate | **20%** initially; one Admin-adjustable rate for all captains, no captain-specific percentages; existing orders keep their snapshot |
| Commission | Percentage of **delivery fee only**, calculated with exact Decimal arithmetic and **rounded to nearest fils** (0.001 JOD), **halves away from zero** (approved 2026-12-15, register §1.21; not implemented). Formula: fee × rate percent / 100. Rate limits are open |
| Snapshot moment (D-A116) | **Successful order creation**, for Merchant orders and Admin external orders, at the global rate active at that moment. The order and its snapshot are saved together or not at all |
| Snapshot content | Rate, delivery fee, commission amount (a whole number of fils, stored per D-A117; target: rate as a percentage and amount in JOD, register §1.21). Merchant orders store it in basis points and fils since commit `201b572` (local/test); Admin external orders are not implemented and UTC time, plus the rate version where supported |
| Snapshot use | Never changes after creation. A new rate applies only to orders created after it becomes effective. Dispatch reads the snapshot and never creates or recalculates it. The completion debit uses it, never the current rate |
| Reservation | **None at any stage** — not on the snapshot, an offer, instant acceptance, scheduled assignment, cancellation or reassignment |
| Balance | **One** wallet balance: confirmed recharge credits − commission debits (plus audited explicit adjustments). There is no held or hold-derived available balance |
| Delivery completed | The server posts **one** idempotent `commission_debit` for the order's snapshot amount, under authorization, an atomic transaction and a stable financial-effect identity |
| Accept / dismiss / decline | Never debits the wallet |
| Cancel before completion | No completion debit; no automatic fine |
| Cancel/reassign after pickup | Admin-only exception, marked pending settlement while unresolved. On a confirmed handover only the **completing replacement captain** is charged on delivery. Any compensation/correction is a separate audited manual adjustment |
| Recharge amount and resulting balance (D-A109) | Admin records a positive credit after external verification. Either the credit or the resulting signed balance may exceed 5,000 fils. Preserve existing balances as recorded. |
| New-work eligibility (D-A109) | Effective balance must be **strictly above −1,000 fils**. Admin debit can lower the balance below the threshold. The current trip can complete and the wallet and account remain readable. Normal eligibility checks still apply. |
| Recharge | Captain arranges an external transfer (CliQ, e-wallet, bank) outside the app; Admin verifies receipt and records the credit. No in-app recharge action, request, payment or contact popup (D-A76). A credit offsets a negative balance first |
| Admin manual debit (D-A109) | A positive debit amount becomes a negative, audited manual adjustment. The resulting balance may go below zero. This adjustment is excluded from company revenue and Captain delivery earnings. |
| Ledger | Immutable append-only journal; credits, debits and historical reservation records are financial evidence and are never deleted or rewritten. Unique operation identities prevent duplicate credits or debits |

Business changes and wallet operations require atomic PostgreSQL transactions,
server-side authorization, idempotency keys on retriable mutations, and an
immutable financial audit trail. Pending post-pickup settlement cases remain
visible to Admin.

**Captain Wallet UI (D-A76):** the single balance (authoritative value shown
faithfully, including negative balances and balances above 5,000 fils), two metric cards —
**delivered-order count** and **earnings**, both **lifetime totals since the
captain started work** (all successfully completed deliveries, independent of
the 7-day debit window; no period selector) — and the commission-debit
history (7-day display window; merchant, area, time, commission debited,
never the fee). **Earnings = net (D-A84, resolving D-P36):** Σ(full
delivery fee − the commission snapshot locked on that order) over the
deliveries this captain completed; never recharges, goods value or fuel. A
missing historical snapshot makes the server return "unavailable", never 0.
Credits are not listed in the captain UI but remain in the ledger.

**Implementation boundary:** The earlier web file
`web_frontend/docs/wallet-commission-backend-contract.md` predates this
revision, has not been reviewed line by line and describes holds; it is
**not** authoritative. Concrete DTOs/endpoints and ledger constraints must be
written against the rules above. The ASP.NET/PostgreSQL service is not built.

### 3.4 Dispatch (owner-approved)

**Global Broadcast switch is the Admin's primary manual-control tool.**
- **ON:** new instant requests enter public automatic broadcast.
- **OFF:** atomically stop new public dispatch, withdraw **all unaccepted
  public offers**, reject subsequent attempts to accept those offers even if
  a push remains on a phone, and return unassigned orders to the Admin manual
  queue. Accepted/in-progress orders are unaffected. Admin's private offers
  continue in both switch states. Scheduled orders are outside this switch.
- After re-enabling broadcast, previously queued manual orders **remain
  manual** unless Admin explicitly sends them back to public dispatch.
- No separate per-order "withdraw from broadcast" UI is required in MVP.

**Public dispatch (D-A93, 2026-12-02 — supersedes the rounds below):**
start at **3 km**, never beyond **10 km**, small batches, then the Admin
queue; never every captain in the city. Batch size/count, intermediate radii
and windows are open (D-P46). Historical rounds (superseded):

**Superseded public dispatch rounds (per immediate order):**
1. Round 1: simultaneous offer to the nearest **three new eligible captains
   within 5 km**, for **60 seconds**.
2. Round 2: simultaneous offer to the next **three new eligible captains
   within 10 km**, for **60 seconds**.
3. Round 3: offer to **all remaining eligible captains in the city** for **60
   seconds**, not merely three captains.

Offers from earlier rounds remain eligible until the third round ends (unless
rejected, accepted by someone else, or withdrawn globally); do not notify the
same captain twice for one offer. Skip empty candidates promptly; when only
one or two qualify in an early round, offer to those and run that round. The
first valid **atomic backend acceptance** wins and invalidates all other
outstanding offers. After the third round the order enters Admin's queue with
`dispatch_expired`. Initial distance tiers are approved; future configuration
may be introduced via server/Admin settings, without client hardcoding.

**Private offers:** one targeted captain at a time, valid **two minutes**.
A refusal/expiry returns the order to Admin without automatic cascade or
public rebroadcast. Server validation at accept time is mandatory.

**Scheduled orders:** Always manual via Admin's WhatsApp group. Admin records
one volunteer as confirmed assignment (no second in-app acceptance), shown as
a future commitment, not an active delivery. The order already carries its
commission snapshot from creation (D-A116; no hold, D-A74). **The captain starts it only with
«بدء الذهاب للاستلام» (D-A92):** the server checks there is no active trip,
creates the assignment and moves the order to `heading_to_pickup` in one
transaction; the scheduled time never starts it. Multiple commitments can coexist; Admin
checks schedules manually. New instant offers stop around 30 minutes before
pickup; Admin receives a conflict warning one hour beforehand. No automatic
WhatsApp integration, automated volunteer deadline or scheduled broadcast is
approved for MVP. The exact manual response deadline remains **unspecified**;
Admin can explicitly close a WhatsApp request.

### 3.5 Pricing, geographies and merchant pickup coordinates

- **Superseded 2026-12-02 by D-A94:** Admin manages **Governorate → Area →
  Subdivision** (no mandatory City layer; areas and subdivisions share one
  table with a parent; no inheritance of coverage or price). Every branch is
  an independent Merchant account. Historical text: Admin manages hierarchy: Governorate → City → Area → optional subdivision.
  Each enabled destination zone has an explicitly configured delivery fee,
  in **0.500 JOD increments**. Snap the fee onto each order at creation.
- Merchant pickup latitude/longitude must be finite, geographically valid
  and **not (0,0)**. **No polygon/geofence requirement in V1 (D-A94,
  superseding the former geofence clause).** No Jordan-only boundaries hardcoded into Flutter or API.
- Admin sets/repairs the merchant's pickup map pin. Merchant cannot create
  an order if pickup coordinates are invalid or outside the enabled service
  area. If coordinates become invalid for an **already-active** order, keep
  the order visible, show an explicit location error, and disable only the
  pickup map rather than substituting fake coordinates.
- Customer location is an **area**, never a GPS point or route.

### 3.6 GPS, maps and push

- Target location upload cadence 30 seconds, accuracy within 100 metres,
  and dispatch validity 90 seconds;
  check location freshness server-side. Admin sees last reported fix/time.
  Background tracking continues best-effort while Available or on active
  delivery; stop when neither applies. GPS failure never cancels active work.
- App requests precise/required background location and push permissions when
  captain switches to Available, not at startup. Availability is refused or
  revoked when permissions are missing; permissions may be requested in stages
  consistent with Android/iOS policy. Confirm real device behavior.
- `location` + `permission_handler` behind `LocationRepository`, so the
  provider remains swappable. Android foreground service notification and
  proper iOS background mode/configuration are required.
- Google Maps in Flutter shows **captain → merchant pickup** only; Google
  Routes API Essentials DRIVE supplies road distance/ETA (without live
  traffic). Provide a separate **Open in Google Maps** native-navigation
  action for heading to pickup. Never draw a route to the customer.
- FCM (plus APNs on iOS) transports **operational order alerts** (D-A72).
  A push is only a hint to re-read the authoritative offer/order from the
  backend. New-offer push shows pickup area, destination area and delivery
  fee only; never customer phone or identity. There is **no in-app
  notification feed, history screen or unread count**.

### 3.7 Identity, credentials and sessions

- Username + password; no email login and no self-registration. Admin creates
  accounts, completes missing profiles, resets passwords and handles support.
- Username: **4–30 ASCII** letters, digits, underscore or dot; case-
  insensitive on Backend. The optional normalized ten-digit phone number may
  serve as username: when it is typed with Arabic-Indic or Extended
  Arabic-Indic digits (in any mix with Latin digits), convert them to Latin
  digits before validation and submission, keeping the leading zero; never
  strip a country code or accept new separator formats (D-A65 supplement).
  Trim only **leading/trailing username whitespace** on
  submission; do not change interior characters/case or **ever trim password**.
- Password: **8–128 characters**, spaces permitted, without arbitrary
  composition rules. Common/weak passwords are rejected by the **backend when
  an Admin creates or resets a password**, not at sign-in (D-A65 supplement;
  the backend policy/list is still to be specified). Do not log/store
  plaintext password in state, diagnostics or error messages.
- Exact Arabic field messages for the length and character rules are
  recorded in the D-A65 supplement.
- ASP.NET Identity handles accounts/roles/password hashing. Access JWT life:
  **15 minutes**; rotated hashed refresh tokens with **90-day inactivity
  expiry** (reset on authenticated use); access token in memory and refresh
  token in `flutter_secure_storage`. Only **one device session per captain**;
  a new sign-in revokes the older session but does not cancel active work.
- Suspended/blocked users lose API and refresh access immediately; client
  ends their session and returns to Login. Admin handles in-progress delivery.
  Treat unknown connection errors as transient, not as logout.
- Phone numbers normalized to 10 local digits (Arabic-Indic digits to Latin,
  leading zero preserved) as required by the existing product rule.
- Login wrong credentials use a generic message. Forgot password directs
  the user to contact Admin; no automatic reset in MVP.
- **Captain self-registration (D-A103, 2026-12-06):** «ليس لدي حساب» on
  Login opens a form with exactly full name, phone, username and password
  («إنشاء حساب جديد»). After the backend confirms, a waiting screen shows
  pending / approved / rejected and survives a restart. The applicant has no
  Captain access until an Admin approves in the web portal; approval creates
  the Captain (unavailable, zero balance), rejection is final and keeps the
  username reserved. No documents, vehicle, ID number, email or OTP.

### 3.8 Captain app navigation (D-A70–D-A73, 2026-11-20)

- Exactly **four** bottom destinations in RTL reading order: «الرئيسية»
  Home, «طلباتي» My Orders (existing Order History feature), «المحفظة»
  Wallet, «حسابي» My Account (Profile). Black/gray tab states (D-A69).
- No Notifications destination, feed, badge or unread count (D-A72).
- **Home AppBar** (D-A82, superseding D-A71's chip/no-logo layout):
  first-name greeting, the owner-provided Home emblem referenced through
  `AppImages.homeLogo`, and the controlled availability switch/status.
  Remove the wallet shortcut completely; Wallet remains its bottom tab.
  Keep the full name in the session/Profile. With the current display-name
  model use the first non-empty whitespace-delimited token for Home only;
  blank/unknown name keeps the generic localized greeting.
- **Home pending-offer cards (D-A82):** merchant/pickup/area/full fee and one
  full-width Accept action. Remove the secondary Decline/Cancel control and
  its card-only wiring, not the merchant order itself. The separate
  new-offer sheet retains its explicit Decline command and history flow;
  dismissing/ignoring an offer is never a decline.
- **Current Order** (D-A73) is a protected standalone page (`/current-order`)
  outside the tabs, with Back to Home. It opens after a confirmed instant
  acceptance for the matching `orderId`, and recovery re-reads the server's
  active order on startup and foreground return. Failure is never treated as
  "no order"; no polling.
- Current Order never creates an order or displays a customer's route.
- Device display name: Android/iOS **«شهم»**; web title **«SHAHM | شهم»**;
  internal package identifiers need not be renamed.

### 3.9 Current Order and pickup map

- `GET` from Backend returns the **one** current active delivery or no active
  delivery. The client never infers an order from stale push/local state.
  Exact DTO names/endpoints must be verified in OpenAPI before implementation.
- The active response includes authoritative order id/status, merchant name,
  pickup coordinates, optional pickup instructions and relevant stage actions.
  Scheduled future commitments appear separately until activated for delivery.
- Render merchant pickup map as soon as an active delivery is assigned/
  accepted. Missing/invalid pickup coordinates do **not** hide an active
  order, only disable the map and show an explicit explanation.
- **No pickup PIN (D-A89, 2026-12-02).** The former order PIN, attempts and
  regeneration rules are superseded. «وصلت للمتجر» (D-A90) is a separate,
  server-confirmed step before «تم الاستلام»; no GPS proximity check.
- A separate **Start Delivery** action advances `picked_up` → `on_the_way`.
  No call is required or recorded. Captain alone marks delivered when permitted.
- Google Maps and Routes API DRIVE route **only to merchant**; separate
  native Google Maps navigation action is available on pickup leg.
- **Screen sequence (D-A81, D-A90):** pickup leg (merchant, map, Open in
  Google Maps, «وصلت للمتجر», then «تم الاستلام» — no PIN) → after confirmed pickup the delivery view
  **without a map** (Order details: optional name/phone/delivery notes,
  required destination area and full fee, D-A83) with
  «بدء التوصيل» → after confirmed start «تم تسليم الطلب» → after confirmed
  completion the history and wallet are re-read and «طلباتي» opens. The stage
  shown always comes from the server; the app never advances it on a tap, a
  timeout, opening Maps, GPS proximity or elapsed time.

#### 3.9.1 Delivery and completed-order details (D-A83, 2026-11-24)

Both delivery stages (`picked_up`, `on_the_way`) show a localized Order
details section: customer name (optional), phone (optional), destination
area (required), delivery notes (optional), and full delivery fee (required,
integer fils). Null/blank optional values omit their rows. Missing required
area/fee in an incomplete or legacy response shows an explicit unavailable
state; never invent values, use zero for unknown money or promote absence
to a new workflow block. Existing server stage rules remain authoritative.

Each completed-delivery item opens its own protected read-only details
page, retaining the same supplied fields from the historical order record,
its merchant, order identity and server completion time. Existing records
may lack newly optional data. Prefer the complete record already loaded
for that session; any required detail read is on demand, never per list row
or via polling. History is not reconstructed from the current active order
or current editable customer/merchant data. Server authorization follows the
captain's own delivery record, and retention/redaction remains to specify.
No customer data is added to public offers, push or diagnostic payloads.

### 3.9a Admin external captain request (D-A114, 2026-12-09; design approved, server not built)

An Admin can create an immediate order on behalf of one registered Merchant branch («طلب كابتن خارجي»), for example after a WhatsApp request.
- **Pickup:** the branch's own pickup.
- **Area and fee:** a required orderable area; the fee comes from a server quote (D-A104).
- **Customer:** an exact customer point from search or a map tap, with address or building details. Phone and notes are optional.
- **Order:** origin `admin_external`. It goes through the same dispatch, commission and wallet rules as any order.
- **Open:** D-P58–D-P62. [Feature spec](../../../docs/project/features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md).

### 3.10 Deliberately excluded (Product Owner decisions, web)

- No customer account or customer-facing app. The former no-name-field
  exclusion is superseded by D-A83: an optional order-level name is allowed.
- No goods value on new orders.
- No merchant contact person.
- No captain vehicle data.
- No invented support phone numbers, emails or WhatsApp links.


### 3.11 Post-pickup incidents (Admin only)

- After merchant pickup, captain cannot cancel independently; the captain
  immediately contacts Admin for danger, accident or inability to complete.
- Admin may cancel, settle or reassign **the same order** to a replacement
  captain after coordinating a real-world goods handover; keep full actor,
  timestamp and assignment history.
- Never automatically release/charge commission merely because an incident
  was reported after pickup. Mark unresolved cases **pending settlement**.
- On confirmed transfer, charge **only the replacement captain** on final
  delivery (no hold release/transfer exists, D-A74). Any outgoing-captain
  compensation or correction is separate manual audited accounting.
- Goods/cash exchange and claims remain Admin-managed outside MVP app.

### 3.13 Profile, Settings and account deletion (D-A77, D-A78, 2026-11-20)

- «حسابي» shows the captain's name and phone from the authenticated user
  (honest fallbacks; phone digits LTR), a rating card from an explicit read
  model (unknown and "not rated yet" are distinct; **source = the Admin's
  current rating out of 5, shown as-is, D-A86 resolving D-P37**; Admin notes
  never shown), and entries **Settings**, **Terms & Conditions** (same legal
  link/launcher as Login) and **About** (app identity; real version only).
  No Wallet entry, no profile editing, no avatar upload. Logout stays.
- Settings contains a discoverable destructive «حذف الحساب» entry. Deletion
  requires explicit confirmation (separate Cancel/Confirm), is submitted once
  through the deletion use case, and reports typed outcomes: not sent,
  backend not configured, offline/failure, reauthentication required,
  accepted/pending (not yet deleted), completed. Completed deletion clears the
  session and per-user state and returns to Login without a protected Back
  path. The deletion contract (erasure/anonymization, retention, timing,
  session revocation, active delivery, non-zero balance, incidents) is
  **open (D-P39)**; nothing is invented.

### 3.12 Vehicles and routing

- Deliveries use **cars only**. Google Maps pickup map and Google Routes API
  Essentials DRIVE estimate merchant-road distance/ETA without live traffic.
- No customer coordinates, street-level destination, or turn-by-turn in-app
  navigation to customers. Native Google Maps is available only as a
  separate action **to merchant pickup**.

## 4. Remaining technical specifications / verification (not new owner approvals)

The major owner decisions are approved. These tasks remain to be **specified
or verified**, not silently implemented as unapproved behavior:

1. Write and validate the detailed `/api/v1` OpenAPI DTOs/authorization/error
   contracts; use Problem Details RFC 9457 with stable business codes,
   type-safe clients, contract tests, and a separate SignalR event catalog.
2. Model the **scheduled future commitment versus active delivery** explicitly
   without inventing a new order state or causing duplicate active orders.
3. Implement the server-side idempotent completion commission debit, the
   atomic Admin recharges and debits, the D-A109 threshold for new work, unique ledger
   operation keys, post-pickup pending settlement work queue, idempotency
   rules and PostgreSQL transactional outbox for critical events. Specify
   lifetime delivery statistics, rating and account-deletion read/command
   contracts (D-P36, D-P37, D-P39).
4. Specify the Admin-controlled closing time for manual WhatsApp volunteer
   requests if a fixed automated deadline is ever needed; none is approved.
5. Validate platform GPS/notification behavior on physical Android/iOS, map
   billing/API restrictions, security tests, and complete dependency audit.
6. Use the [D-A109 Finance design](../../../docs/changes/2026-12-09-captain-wallet-policy.md) for the current wallet rules. Older web handoff examples are historical.

**Source-of-truth rule:** older `D-Axx` or prototype implementation notes
remain historical where superseded by the latest explicit owner approval. `PROJECT_STATUS.md` records what is actually present in code.
