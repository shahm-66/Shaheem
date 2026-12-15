# Decisions — where to find them

There is **one approvals register**: [`mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md`](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md). Despite its location it covers SHAHM as a whole (Flutter, web portals and server interfaces). This folder only indexes it and tracks implementation.

| Need | Go to |
|---|---|
| Is a rule approved, pending or rejected? | Register §1 (Approved, latest first: §1.25 = D-A125 the twelve governorates in the database, §1.24 = D-A124 address of a tapped point, §1.23 = D-A123 external navigation, §1.22 = D-A120 Captain number, D-A121 status order, D-A122 password fields, §1.21 = D-A119 server pagination (Captain and Merchant lists by name then ID since 2026-12-13), §1.20 = 2026-12-12 (D-P53 password policy, symbol changed to `_` on 2026-12-13; D-A118 password confidentiality), §1.19 = 2026-12-11 (D-A116 R7 and D-A117 Slice C), §1.18–§1.12 = 2026-12-09 (§1.18 D-A115 demo parity, §1.17 D-A114 external captain request), §1.11/§1.10 = 2026-12-08, §1.9/§1.8 = 2026-12-06, §1.7/§1.6 = 2026-12-02), §2 (Rejected), §3 (resolution ledger) |
| What the 2026-12-02 and 2026-12-06 decisions changed in code | [`IMPLEMENTATION_ALIGNMENT.md`](IMPLEMENTATION_ALIGNMENT.md) |
| What is still undecided and what it blocks | [`OPEN_QUESTIONS.md`](OPEN_QUESTIONS.md) |
| Current business rules in prose | [`mobile_frontend/docs/project/PRODUCT_OVERVIEW.md`](../../mobile_frontend/docs/project/PRODUCT_OVERVIEW.md) |
| Web prototype's own rule list | [`web_frontend/CLAUDE.md`](../../web_frontend/CLAUDE.md) (updated to 2026-12-02) |
| Physical ERD (R8) and earlier designs | [`../database/erd/`](../database/erd/README.md) |
| R2 database decisions (baseline input) | [`../database/baseline-R2-2026-12-01/DECISIONS_AND_SCOPE_R2.txt`](../database/baseline-R2-2026-12-01/DECISIONS_AND_SCOPE_R2.txt) |

## Precedence

1. The latest explicit owner decision, within its stated scope (D-A125 seeded governorates → §1.25, D-A124 server address lookup → §1.24, D-A123 external-only Captain navigation → §1.23, D-P53 and D-A118 → §1.20, D-A116 and D-A117 → §1.19, D-A115 demo parity for every new feature → §1.18, D-A114 «طلب كابتن خارجي» → §1.17, D-A113 for the 2026-12-09 Omar remaining items (Captain simulator link, live-map deferral, demo money, Google pickup map) → §1.16, D-A112 for the 2026-12-09 Admin sidebar «الكباتن» group → §1.15, D-A111 for the 2026-12-09 demo Distribution Center layout → §1.14, D-A110 for the 2026-12-09 recharge input and wallet controls → §1.13, D-A109 for the 2026-12-09 wallet rules → §1.12, the 2026-12-08 UI decisions → §1.11/§1.10, the 2026-12-06 Merchant Slice B decisions → register §1.9 and the 2026-12-06 Captain self-registration decision → §1.8, then the 2026-12-02 assignments → §1.7, §1.6).
2. Earlier approvals that it did not supersede (register §1.5 back to §1).
3. Code and screenshots show what exists; they never cancel a newer decision.
4. Proposals, prototype assumptions and R2 technical details are not approvals.

A file's modification date alone never decides precedence. Superseded rows keep their text with a **Superseded** prefix; nothing is deleted.

## Decisions of 2026-12-11

- **D-A116** fixes R7 input limits, the quote issuer check, Merchant scope, origin labels and post-pickup destination visibility. The external delivery-fee payer and recipient remain open under D-P59.
- **D-A125** seeds the twelve Jordanian governorates in the database (migration R9) and replaces only the "entered by Admin" part of D-A94 for them. [Task record](../changes/2026-12-14-delivery-areas-governorates-live-integration.md).
- **D-A124** moves the address lookup of a tapped map point from the browser to the SHAHM API. [Task record](../changes/2026-12-13-point-address-lookup.md).
- **D-A120** gives each Captain a permanent number, `KP-0001`, at approval. **D-A121** shows operational status before account status. **D-A122** removes the symbol insertion buttons from password forms. [Task record](../changes/2026-12-13-admin-merchant-captain-number-password-ui.md).
- **D-A119** requires up to ten database rows per live table request, and explicit returned and filtered counts. Captain lists sort by full name then user ID, and Merchant lists by store name then branch ID (approved 2026-12-13, [record](../changes/2026-12-13-directory-name-order.md)). This replaced registration order and resolved D-P63. [Decision and rollout](../changes/2026-12-13-server-table-pagination.md).
- **D-P53** (resolved) sets one policy for new passwords and **D-A118** says how a password is carried and kept. [Task record](../changes/2026-12-12-password-policy-and-confidentiality.md). Since 2026-12-13 the required symbol is `_`, not `ـ` ([record](../changes/2026-12-13-password-underscore-correction.md)).
- **D-A117** approves local C1 private offers, locked eligibility checks and effective expiry on reads, followed by C2 arrival and Merchant cancellation. [Task record](../changes/2026-12-11-r7-slice-c-decisions.md)

## Main supersessions of 2026-12-09

| Old | New |
|---|---|
| 5.000 JOD ceiling after recharge (D-A75/D-A84), with over-cap handling open (D-P38) | Recharge and resulting balance may exceed 5.000 JOD. Keep signed historical balances as recorded (D-A109). |
| Negative balance eligibility open (D-P41) | Server checks actual balance > −1.000 JOD for new work. Admin manual debit can cross this threshold (D-A109). |
| R5 recharge requires `transferMethod`; live wallet page read-only; Omar's 5 JOD per-operation cap and balance-capped debit | Recharge is amount only, `transferMethod` optional and stored NULL when absent (migration R6); live recharge/debit controls from Omar's dialog without caps, warning at ≤ −1.000 JOD (D-A110). |

## Main supersessions of 2026-12-06

| Old | New |
|---|---|
| Login «ليس لديك حساب؟ — تواصل مع الإدارة» popup; no public registration (D-A39) | «ليس لدي حساب» → four-field Captain registration form → waiting screen; no access until Admin approval (D-A103) |
| Admin creates Captain accounts; no public sign-up (D-A53, D-A65, D-A97 clauses) | Captain self-registration + Admin review «طلبات تسجيل الكباتن»; approval creates the Captain once (D-A103). Merchants stay Admin-created |
| Web Admin «إضافة كابتن» / `CaptainFormDialog` create mode | Removed; edit, detail, status, reset and rating kept (D-A103) |
| C6 proposal: Merchant reconfirms the fee when the price changed before submission (`expectedFeeFils` / `fee_changed`) | Server quote bound to branch + destination; the quoted fee is honored on the order while the quote applies; eligibility re-checked at submission (D-A104). Lifetime 15 min and re-quote after expiry are provisional |
| Goods total never shown to the Captain (D-A98 clause) | Stored exactly in fils; shown to the **assigned** Captain as the amount to collect; no commission/wallet/payment effect (D-A105) |
| Orders and users named by UUID only | Server display numbers `SH-…` / `U-…` (format provisional); authorization never by number (D-A106) |

## Main supersessions of 2026-12-02

| Old | New |
|---|---|
| Pickup PIN (D-A67, D-A81 verification, D-A83 mention) | No PIN (D-A89) |
| New-offer sheet keeps Decline (D-A82 exception) | No Captain decline/reject anywhere (D-A91) |
| Dispatch 5 km → 10 km → whole city (D-A60, D-P33) | 3 km start, 10 km max, small batches, then Admin (D-A93) |
| Admin geofence for merchant pickup (D-A62, D-P31) | No mandatory polygons/geofences; pickup must be valid and ≠ (0,0) (D-A94) |
| Governorate → City → Area (web CR v1.4 §1) | Governorate → Area → Subdivision (D-A94) |
| Earnings formula open (D-P36) | Net = fees − locked commissions (D-A84) |
| Rating source open; web "rating internal" (D-P37, O-033) | Admin current rating, shown to Captain; notes internal (D-A86) |
| Web: Admin cancels pre-acceptance only (O-029) | Merchant before first arrival; Admin any stage (D-A91) |
| Web: recharge ≤ 5 JOD per transaction | Historical result ceiling under D-A75/D-A84. D-A109 superseded both 5 JOD limits on 2026-12-09. |
| Web: no customer-name field | Optional name and delivery notes (D-A88) |
| 90-day refresh inactivity (D-A53) | "One month", fixed vs sliding open (D-P44) |
| Textarea / «منطقة / تقسيم» area import (D-A95 clause) | «إضافة حزمة مناطق» with review before writing (D-A100) |
| Captain edit form pre-filled the password | Profile-only edit + separate «إعادة تعيين كلمة المرور» (D-A101) |
| Login title «شهم درايف» / `Shaheem Delivery` | «DELIVERY» under the SHAHM logo, tagline below, forest colour (D-A108, 2026-12-08) |
| Demo Distribution Center: five KPI cards, rounds banner (D-A93 OpenDecision note), descriptions, queues stacked beside offers; dashboard «توزيع يدوي» | Three columns «العروض القائمة» / «الطلبات المؤجلة» / «بحاجة لتدخل الإدارة» (waiting orders in the third), no KPI cards, banner or descriptions; no «توزيع يدوي» quick action. D-A93 rule unchanged (D-A111, 2026-12-09) |
| Flat Admin sidebars (real: registrations and wallets as separate links; demo: Captains list and wallets) | One collapsible «الكباتن» group per shell, real routes only in the real shell and demo routes only in the demo (D-A112, 2026-12-09) |
| `/demo/login` panel listed a «الدخول كـكابتن» row per Captain | Admin and Merchant sign-ins only; Captains via one presenter link «محاكي الكابتن (للعرض)»; simulator kept (D-A113 §3, 2026-12-09) |
| «طلب كابتن خارجي» not in scope; review-only preview with sending disabled | Approved feature: Admin creates an immediate order for one Merchant branch via a server quote, exact customer point, origin `admin_external`, normal dispatch; design documented (D-A114, 2026-12-09). Implemented locally on 2026-12-11 (R7, D-A116); only D-P59 stays open |
| Demo got new features case by case; demo dashboard had no registration link | Every new or ported feature is also added to the demo at its `/demo/admin/…` route; demo «طلب كابتن خارجي» creates and dispatches demo orders; demo registration queue (D-A115, 2026-12-09) |
| Captain app: embedded pickup map, route and travel time (D-A52, D-A62, D-A81) | A button that opens the Google Maps app; no map in the app (D-A123, 2026-12-13) |
| Merchant pickup map: OpenStreetMap + Photon only | Google Maps + Places when a key is configured, OSM/Photon otherwise; coordinates only (D-A113 §6, 2026-12-09). The address of a tap comes from our API (D-A124, 2026-12-13) |
| Areas page header «منطقة جديدة» beside the bundle | One header action, «إضافة حزمة مناطق»; row edit and «إضافة تفرع إلى …» stay (D-A107, 2026-12-08) |
| D-A99 documentation duty | Standing workflow: read docs first, record rule changes, one dated task record per task (D-A102) |
