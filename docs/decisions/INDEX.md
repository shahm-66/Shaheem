# Decisions — where to find them

There is **one approvals register**: [`mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md`](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md). Despite its location it covers SHAHM as a whole (Flutter, web portals and server interfaces). This folder only indexes it and tracks implementation.

| Need | Go to |
|---|---|
| Is a rule approved, pending or rejected? | Register §1 (Approved, latest first: §1.9/§1.8 = 2026-12-06, §1.7/§1.6 = 2026-12-02), §2 (Rejected), §3 (resolution ledger) |
| What the 2026-12-02 and 2026-12-06 decisions changed in code | [`IMPLEMENTATION_ALIGNMENT.md`](IMPLEMENTATION_ALIGNMENT.md) |
| What is still undecided and what it blocks | [`OPEN_QUESTIONS.md`](OPEN_QUESTIONS.md) |
| Current business rules in prose | [`mobile_frontend/docs/project/PRODUCT_OVERVIEW.md`](../../mobile_frontend/docs/project/PRODUCT_OVERVIEW.md) |
| Web prototype's own rule list | [`web_frontend/CLAUDE.md`](../../web_frontend/CLAUDE.md) (updated to 2026-12-02) |
| Current editable ERD (R3) | [`../database/erd/`](../database/erd/README.md) |
| R2 database decisions (baseline input) | [`../database/baseline-R2-2026-12-01/DECISIONS_AND_SCOPE_R2.txt`](../database/baseline-R2-2026-12-01/DECISIONS_AND_SCOPE_R2.txt) |

## Precedence

1. The latest explicit owner decision, within its stated scope (currently the 2026-12-06 wallet, live-map and web-Captain decisions → register §1.9, then the 2026-12-06 Captain self-registration decision → §1.8, then the 2026-12-02 assignments → §1.7, §1.6).
2. Earlier approvals that it did not supersede (register §1.5 back to §1).
3. Code and screenshots show what exists; they never cancel a newer decision.
4. Proposals, prototype assumptions and R2 technical details are not approvals.

A file's modification date alone never decides precedence. Superseded rows keep their text with a **Superseded** prefix; nothing is deleted.

## Main supersessions of 2026-12-06

| Old | New |
|---|---|
| Login «ليس لديك حساب؟ — تواصل مع الإدارة» popup; no public registration (D-A39) | «ليس لدي حساب» → four-field Captain registration form → waiting screen; no access until Admin approval (D-A103) |
| Admin creates Captain accounts; no public sign-up (D-A53, D-A65, D-A97 clauses) | Captain self-registration + Admin review «طلبات تسجيل الكباتن»; approval creates the Captain once (D-A103). Merchants stay Admin-created |
| Web Admin «إضافة كابتن» / `CaptainFormDialog` create mode | Removed; edit, detail, status, reset and rating kept (D-A103) |
| Recharge limit = resulting balance ≤ 5,000 fils (D-A84 clause); web demo wallet ledger | ≤ 5,000 fils **per recharge**; Admin manual debit ≤ balance (not revenue); all money server-side only (D-A104) |
| Web live map: Available + delivering Captains from browser-simulated reports | Available Captains without an active order, server positions only; Google Maps when a key is set (D-A105) |
| Web Captain simulator `/captain` | Removed; Captains use the Flutter app (D-A106) |
| Orders created only by the Merchant portal | Admin may also create a delivery on behalf of a registered Merchant; the Admin alone reviews the delivery area (D-A107, 2026-12-07) |
| External delivery destination as text (D-A107); no customer pin (D-A88); OSM fallback (D-A105) | Admin external orders: exact Google Maps point, Google only, no fallback (D-A108, 2026-12-08). Merchant form and other maps unchanged |
| Distribution Center: KPI cards + rounds banner; queues stacked right, offers left; separate «بانتظار التوزيع» list | Three equal columns (offers · postponed · needs Admin, with not-yet-offered orders in the last), no KPI cards or explanations (D-A109, 2026-12-08). Dispatch logic unchanged |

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
| Web: recharge ≤ 5 JOD per transaction | Resulting balance ≤ 5 JOD (D-A75, D-A84 note) |
| Web: no customer-name field | Optional name and delivery notes (D-A88) |
| 90-day refresh inactivity (D-A53) | "One month", fixed vs sliding open (D-P44) |
| Textarea / «منطقة / تقسيم» area import (D-A95 clause) | «إضافة حزمة مناطق» with review before writing (D-A100) |
| Captain edit form pre-filled the password | Profile-only edit + separate «إعادة تعيين كلمة المرور» (D-A101) |
| D-A99 documentation duty | Standing workflow: read docs first, record rule changes, one dated task record per task (D-A102) |
