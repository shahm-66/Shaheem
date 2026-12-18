# Changelog

## 2026-12-18 — Wallet balance encapsulation (Finance Slice 03A) and checkpoint handover

- `Wallet.BalanceFils` has a private setter. The balance moves only through `Wallet.TryApplyLedgerDelta`, called by `WalletLedgerAppender`, and a source test guards this. This is a code control, not database enforcement; the runtime grants are unchanged. No schema, migration, grant or API change. Unit 68/68, focused integration 138/138 on `postgis/postgis:18-3.6`. The handover for Yousef records the Finance state, open integrity work and known conflicts with `merge/yousef-omar`. [Task record](2026-12-18-finance-checkpoint-handover.md).

## 2026-12-16 — Owner Finance wallet decisions recorded (documentation only)

- Register §1.21 gains a dated addition (no new IDs): a legacy wallet opening balance is one immutable `opening_balance` ledger entry per wallet (balance minus existing entries, system-generated, excluded from revenue and earnings), and a commission debit may be reversed in full only by a `commission_reversal` entry (authorized Admin, reason, audit, idempotency; order status unchanged). Open questions updated (opening balance resolved; refunds and D-P48 narrowed to eligibility). Stale snapshot status text corrected. Committed together with the 2026-12-15 reconciliation, documentation only, not pushed. No code, schema, migration or test change. [Task record](2026-12-16-finance-wallet-decisions.md).

## 2026-12-15 — Finance decision registry reconciliation (documentation only)

- The owner's 2026-12-15 Finance decisions are recorded in register §1.21 as dated amendments of D-A117 and the D-A116 units, with no new IDs (another branch uses D-A118 and later). Superseded and proposed wording kept and marked. Open questions updated; the half-fils tie-break and the Decimal API form are resolved. No code, schema, migration, test, configuration, API, Web or Flutter change; no database accessed. [Task record](2026-12-15-finance-decision-reconciliation.md).

## 2026-12-15 — Commission snapshot at order creation (D-A116, steps 2–4)

- New Merchant orders store the commission rate, amount and rate version from Finance in the creation transaction. Existing orders keep NULL, with no backfill. New migration `OrdersCommissionSnapshotR9`. No API change. D-A117 is not implemented. Unit 59/59, integration 228/228 on `postgis/postgis:18-3.6`. Local, for owner review. [Task record](2026-12-15-commission-snapshot-steps-2-4.md).

## 2026-12-15 — Order creation in one Orders service (P-2, step 1)

- Merchant order creation moved from the endpoint into the internal `OrderCreation` service, so a later external-order route and the commission snapshot share one path. Same checks in the same order, same transaction, Idempotency-Key and audit entry. No API, schema or behaviour change. Unit tests: 47 passed. Integration tests on `postgis/postgis:18-3.6`: 217 passed. [Plan](../backend/proposals/2026-12-15-commission-snapshot-implementation-ar.md).

## 2026-12-15 — Finance handoff

- Strengthened the local module-boundary tests and closed the direct Orders and Pricing dependencies covered by them. [Finance handoff](2026-12-15-finance-handoff.md).

## 2026-12-12 — Decision: Decimal for financial data (D-A117)

- Documentation only. Money and the commission rate will use exact Decimal types; every other field keeps the type that fits its meaning. Clarified the same day: precision and scale are chosen per financial field. This replaces the integer-fils representation and changes no financial rule. Code, schema, API and apps still use fils. [Task record](2026-12-12-financial-decimal-standard.md).

## 2026-12-12 — Decision: commission snapshot at order creation (D-A116)

- Documentation only. The commission is fixed when a Merchant or Admin external order is created, and later rate changes affect later orders only. This resolves D-P47. The decision package expected D-A111, which was already used. No code, schema or app change. [Task record](2026-12-12-commission-snapshot-at-order-creation.md).

## 2026-12-12 — Admin operational readiness

- Result: **NO-GO** for real operations, because the server has no dispatch or order lifecycle. Risk register, browser evidence and runbook are in the record. Remaining direct module access was replaced by contracts, with boundary and authorization tests. [Task record](2026-12-12-admin-operational-readiness.md).

## 2026-12-12 — Backend and Web problems audit

- The Staging grants now cover Captain registration, orders and the number sequences; without them the runtime login could not create accounts. A new test runs the API as that login. `Accounts` reads wallets and availability through Finance and Tracking contracts. No API or schema change. [Task record](2026-12-12-backend-web-problems-audit.md).

## 2026-12-12 — Admin-managed global commission rate

- An Admin can read and change the one global commission rate on `/admin/settings`, with audited history. New migration `FinanceCommissionSettingsR8`. A change applies only to commissions taken after it; no order takes one yet because the snapshot moment is open (D-P47). No holds. [Task record](2026-12-12-admin-global-commission-rate.md).

## 2026-12-12 — Captain wallet audit

- The Captain app now tells a missing wallet, an ended session and a refused account apart from a server failure, and the Wallet tab supports pull-to-refresh. Finance reads order labels through an Orders contract. The brief's hold and full-ledger clauses were not built because D-A74, D-A76, D-A84 and D-A109 replaced them. [Task record](2026-12-12-captain-wallet-audit.md).

## 2026-12-12 — Backend restore and C# workspace

- Updated the .NET security patch and configured VS Code to load a solution with one entry per backend project. [Task record](2026-12-12-backend-restore.md).

## 2026-12-12 — Captain wallet read

- Finance serves the Captain's own signed balance and seven-day commission history. [Task record](2026-12-12-captain-wallet-read.md).
- Flutter connects the Wallet tab to the live read when the API origin is configured. [Task record](2026-12-12-captain-wallet-mobile.md).
- Added wallet unit tests in .NET and Flutter, including exact rendering of the largest possible debit magnitude. [Task record](2026-12-12-captain-wallet-tests.md).

## 2026-12-09 — «طلب كابتن خارجي» design (D-A114), demo version and demo parity (D-A115), registration shortcut

- **D-A114**, a new client request: an Admin creates an immediate order on behalf of one Merchant branch. Documented in the register §1.17, the feature spec, the planned API (`POST /admin/merchants/{id}/delivery-quotes`, `POST /admin/orders/external`), the planned R7 schema (origin, exact destination and zone-review columns on `orders.orders`; no new table) and new ERD and class-diagram pages. Open D-P58–D-P62. Server not implemented, and the live screen stays review only.
- **D-A115** (standing): every new feature goes to the demo too.
  - Demo `/demo/admin/orders/external/new` creates the order and sends it to demo dispatch.
  - New demo «طلبات تسجيل الكباتن» queue, with a presenter registration tool.
  - Omar's quick actions «طلب كابتن خارجي» and «طلبات تسجيل الكباتن» on both dashboards (own routes only), and «إنشاء توصيل خارجي» on demo Orders.
- Web: **987 total: 982 passed, 0 failed, 5 skipped**, coverage 94.62 / 92.76 / 95.86 / 96.61, build OK. [Task record](2026-12-09-external-captain-request-design.md#demo-version-2026-12-09).

## 2026-12-09 — «طلب كابتن خارجي» entry points (from Omar)

- The review-only `/admin/orders/external/new` is now reachable from a live sidebar item «طلب كابتن خارجي» and the renamed live dashboard button. The page is titled «طلب كابتن خارجي» and marked «معاينة فقط»; sending stays disabled because the server has no external-order service. Omar's `ee52226` version never created an order, and his demo links went to the live route, so no demo route was added. Web: **973 total: 968 passed, 0 failed, 5 skipped**, build OK. [Task record](2026-12-09-omar-remaining-features.md).

## 2026-12-09 — Omar's remaining features (D-A113)

- Approved recommendations for Omar's remaining items (≤ `ee52226`). The demo login panel shows Admin and Merchant only, plus a presenter link «محاكي الكابتن (للعرض)», and the simulator is kept. The Merchant pickup map on live `/admin/merchants` and the demo form is Google Maps + Places when a key is set, OSM + Photon otherwise, coordinates only (`GooglePickupMap` ported, `PickupPointPicker`). Report-Only CSP gains Google origins. Live map deferred until `GET /admin/tracking`, with Omar's proposal kept as reference only. Demo money unchanged. Skipped items are listed with reasons. Web: **972 total: 967 passed, 0 failed, 5 skipped**, coverage 94.55 / 92.76 / 95.81 / 96.43, build OK. [Task record](2026-12-09-omar-remaining-features.md).

## 2026-12-09 — Admin sidebar «الكباتن» group (D-A112, from Omar)

- Ported Omar's `ba0687e` `NavGroup` and the `AppShell` group item. Real `/admin`: «الكباتن» → «طلبات تسجيل الكباتن», «محافظ الكباتن». Demo `/demo/admin`: «الكباتن» → «قائمة الكباتن», «محافظ الكباتن». No real/demo mixing. Web: **956 total: 951 passed, 0 failed, 5 skipped**, coverage 92.63 / 91.64 / 94.35 / 93.99, build OK. [Task record](2026-12-09-omar-captains-nav-group.md).

## 2026-12-09 — Demo wallets: recharge and debit like the live page (D-A109/D-A110)

- `/demo/admin/wallets` uses the live dialog shape over the demo ledger: recharge amount only with no 5.000 JOD limit, debit with a required reason that may go below zero (`manual_debit`, never revenue or earnings), warning at ≤ −1.000 JOD, «شرط الرصيد» column (warning only). Superseded cap tests updated. Web: **951 total: 946 passed, 0 failed, 5 skipped**, coverage 92.58 / 91.59 / 94.29 / 93.94, build OK. [Task record](2026-12-09-admin-wallet-write-controls.md#demo-wallets-2026-12-09).

## 2026-12-09 — Demo Distribution Center: three columns (D-A111, from Omar)

- Ported Omar's `c2871ef` layout into `/demo/admin/dispatch`: three columns «العروض القائمة» / «الطلبات المؤجلة» / «بحاجة لتدخل الإدارة» (waiting orders listed in the third), no KPI cards, rounds banner or descriptions; new `DispatchSection`, `DispatchSummary` deleted, compact `EmptyState` shows an icon. From `56655d8` only the removal of the demo dashboard's «توزيع يدوي». Web: typecheck clean, **944 total: 939 passed, 0 failed, 5 skipped**, coverage 92.52 / 91.53 / 94.25 / 93.89, build OK. [Task record](2026-12-09-omar-dispatch-layout.md).

## 2026-12-09 — Live wallet recharge and debit controls (D-A110)

- Owner rules: recharge above 5 JOD allowed, new work only above −1 JOD (D-A109), money collection outside the system. Backend: migration `FinanceRechargeMethodOptionalR6` makes `transfer_method` optional (NULL when absent; known values still validated). Web: `/admin/wallets` gains «شحن المحفظة» and «خصم من المحفظة» from Omar's dialog without his caps, with review, −1.000 JOD warning and idempotent retry. [Task record](2026-12-09-admin-wallet-write-controls.md).

## 2026-12-09 — Real Admin settings: read-only commission card

- `/admin/settings` gains «إعدادات العمولة»: «تعديل العمولة غير متاح بعد» and one fixed, illustrative example at the default rate (2.500 د.أ × 20% = 0.500 د.أ); no input, no write, not the server's rate. Demo settings, dispatch, wallets and revenue unchanged; D-P47 stays open. The `commissionFils` / `formatMoneyExact` precision issue near 2^53 is reproduced and recorded, not fixed. [Task record](2026-12-09-admin-commission-settings.md)

## 2026-12-09 — Captain wallet review fixes (D-A109)

- Wallet amounts are validated from the original JSON token (plain integer 1 … 2^53 − 1; fractions, exponents and quoted values refused, never rounded; new code `amount_must_be_number`) and documented as `integer/int64` in OpenAPI. Preserved legacy balances stay exact: additive `walletBalanceFilsExact` and `balanceBefore/AfterFilsExact` strings; the web keeps every row and shows any signed bigint exactly. The badge reads as a balance criterion only. Verified on both endpoints with raw bodies and through Swagger UI. [Review fixes](2026-12-09-captain-wallet-policy.md#review-fixes-2026-12-09-claude-uncommitted)

## 2026-12-09 — Captain wallet Finance slice (D-A109), for review

- Backend (local/test, uncommitted): migration `FinanceWalletR5` (`finance.wallet_recharges`, `finance.wallet_entries`), `POST /admin/captains/{id}/recharges` and `/debits` (idempotent, wallet row lock, one ledger entry and one audit per write, exact fils, no 5.000 JOD limit, debits may go negative), one server rule `balance_fils > -1000` with a lockable eligibility check, and `walletAllowsNewWork` on the Admin Captain reads. Web: read-only live `/admin/wallets` «محافظ الكباتن» with exact signed balances and the server's work badge; no write controls yet. Dispatch scenarios not testable (no dispatch). [Task record](2026-12-09-captain-wallet-policy.md#implementation-result-2026-12-09-claude-uncommitted-for-codex-review)

## 2026-12-09 — Captain wallet policy (D-A109)

- Yousef approved recharges above 5.000 JOD, Admin debits into negative balances and a strict threshold above −1.000 JOD for new work. Updated the active contracts, decision register and editable diagrams. Finance operations are planned. [Task record](2026-12-09-captain-wallet-policy.md).

## 2026-12-08 — Login brand: «DELIVERY» under the logo

- Yousef approved D-A108. `/login` and `/demo/login` show the SHAHM logo, «DELIVERY» beneath it and the tagline, both lines in the forest colour, on desktop and phone. The brand test now asserts this on both entries, which resolves the long-standing «شهم درايف» failure; the full web suite passes. [Task record](2026-12-08-login-brand-delivery.md)

## 2026-12-08 — Delivery areas: one header action

- Yousef approved D-A107. The demo `/demo/admin/areas` header now has one primary «إضافة حزمة مناطق» button; «منطقة جديدة» is removed and `ZoneDialog` keeps only its edit and subdivision modes. Row edit, status and «إضافة تفرع إلى …» are unchanged. Live route, API and schema untouched. [Task record](2026-12-08-delivery-areas-top-level-add.md)

## 2026-12-08 — Price-copy late commit responses

- A late answer to an older copy no longer clears a newer retry key (`useWriteAttempt` clears only the attempt it owns) and can no longer close or refresh a newer copy dialog: each dialog lifecycle has an identity, renewed on target change and unmount. [Change record](2026-12-08-merchant-price-copy-design.md)

## 2026-12-08 — Price-copy review fixes

- The copy dialog binds the target branch to the reviewed preview, the command and the retry. A same-route switch to another branch ends the dialog and ignores late answers for the old one. The ordering warning now states only the definite inactive-price effect, plus a qualified snapshot hint, and no longer claims the branch accepts orders now. [Review fixes](2026-12-08-merchant-price-copy-design.md)

## 2026-12-08 — Merchant price-copy review UI implemented

- The live Admin copy dialog now shows a compact review (source, target, mode, server counts) with a keyboard-operable «تفاصيل المعاينة» of fee and active-flag changes. A copied inactive price that stops new orders on a currently orderable destination is flagged on its row. Previews are bound to their selection; uncertain commits freeze the inputs and retry with the same key. Same API, modes and storage. [Task record](2026-12-08-merchant-price-copy-design.md)

## 2026-12-08 — Approved Merchant price-copy UI design

- Compared the current confirmed price-copy workflow with Omar's replace-all design. Yousef approved keeping the current modes, target-only prices and coverage, with a compact review before confirmation. The [design record](2026-12-08-merchant-price-copy-design.md) and editable diagrams describe the approved scope. Web implementation is pending.


## 2026-12-08 — Selective web integration from Omar

- Ported Omar's external delivery interface as a protected real Admin preview. It reuses the existing Merchant directory and pricing reads. Optional Google Maps and Places support is limited to this preview.
- Reviewed conflicting or unsupported incoming work against the current approval register and API. The [task record](2026-12-08-omar-web-interface-integration.md) lists the outcomes and links to the editable diagrams and verification.


## 2026-12-08 — Admin Merchant management design review

- Compared the five Admin Merchant screenshots with the prototype, active contracts, R4 database schema and design documentation. Existing provisioning, editing, catalogue and pricing endpoints were confirmed in local Swagger; real Admin web integration, branch-order reads, counters and copy-history behavior are mapped for implementation.
- Added one focused editable ERD page and two Class Diagram views. See the [design review and verification record](2026-12-08-admin-merchant-design-review.md).

Every change records: what changed, the decision (if any), the owning document, implementation status and verification. Database changes also update [`../database/EVOLUTION.md`](../database/EVOLUTION.md).

## 2026-12-08 — Live Admin Merchant management

Task record: **[`2026-12-08-admin-merchant-management.md`](2026-12-08-admin-merchant-management.md)** (design review [`2026-12-08-admin-merchant-design-review.md`](2026-12-08-admin-merchant-design-review.md)). Backend and web. No migration. Not committed.

- **API:**
  - New: a paged Merchant directory, a Merchant username change (gated like creation), Admin branch order reads, and price-copy history.
  - `AdminMerchantDto` gains labels and order totals.
  - The profile edit takes an optional stale-save guard.
  - The pickup edit creates a missing pickup.
  - Price copy takes a `mode` (`overwrite` default, `fill_missing`). [Contract](../backend/API_CONTRACTS.md#implemented--admin-merchant-management-2026-12-08).
- **Web:**
  - New real Admin pages: «التجار» (`/admin/merchants`), branch orders and per-branch areas and prices.
  - Write behaviour: create, separate business and pickup saves, separate commercial and sign-in statuses, rename, password reset, coverage, price and copy, all with same-key retries.
- **Conflicts recorded:** the Captain rename vs the D-P45 gate; the "open orders" definition; the audit index not added.
- **Verification:**
  - Backend 138/138.
  - Web: `npm test` 878 passed, 1 failed (pre-existing brand test), 5 skipped; typecheck and build pass; coverage 96.08 / 93.77 / 96.58 / 98.07.
  - Swagger UI and browser runs on an isolated database passed.

## 2026-12-08 — Live Merchant «دعم شهم» no longer shows demo contacts

Task record: **[`2026-12-08-live-merchant-support.md`](2026-12-08-live-merchant-support.md)**. Web only. Not committed.

- The live portal's «تواصل مع شهم» dialog shows the neutral «قنوات التواصل مع شهم غير متاحة بعد» state until the API serves verified contacts (`SupportContactsUnavailable`).
- The demo portal still shows the demo's configured contacts.
- **Verification:**
  - Related suites: 77 passed.
  - `npm test`: 838 passed, 1 failed (pre-existing brand test), 5 skipped.
  - Typecheck passes.

## 2026-12-07 — Admin login follow-up: restore outcome, demo boundary, cleanup

Task record: **[`2026-12-07-web-admin-login.md`](2026-12-07-web-admin-login.md)** (follow-up section). Owner brief `SHAHM_WEB_ADMIN_LOGIN_FOLLOW_UP_FOR_CLAUDE.md`. Web only. Not committed.

- **Restore outcome:** session restore is `restored`, `absent` or `unavailable`, through the one refresh coordinator. On an outage, timeout or temporary gate during a reload, the real Admin and Merchant areas stay closed with a retry. Only an absent, expired or revoked session goes to sign-in.
- **Removed:** `BackendAdminSignIn.tsx`, `signInFailureMessage`, and the demo dashboard and demo Captains links into the real registration queue.
- **New and changed:**
  - Unknown `/admin/…` paths show a real-area notice and never redirect into the demo.
  - The real "Forgot password?" shows the generic instruction only; demo contacts are demo-only.
- **Verification:**
  - `admin-login.test.tsx`: 29 passed. `session.test.ts`: 34 passed.
  - `npm test`: 836 passed, 1 failed (pre-existing brand test), 5 skipped.
  - Typecheck and build pass.
  - Live API: 5/5.
  - Browser outage and recovery run passed.

## 2026-12-07 — Main web login on the SHAHM API; demo moved to `/demo`

Task record: **[`2026-12-07-web-admin-login.md`](2026-12-07-web-admin-login.md)**. Web only. No decision, backend, database or dependency change. Not committed.

- **Login:** `/login` signs an Admin in with `POST /api/v1/auth/login` and `clientType: "admin_web"`, then goes to `/admin`. It never starts the demo session.
  - Failures: one generic credential message, plus distinct messages for configuration, network, rate limit, outage and origin.
  - Submit is disabled while pending.
  - Links: «دخول التجار» → `/merchant/connect`; «النسخة التجريبية» → `/demo/login`.
- **Real Admin area `/admin`:**
  - `RequireBackendAdmin` restores the session on reload and refuses Merchant and demo sessions. It returns to `/login` on a deep link, after sign-out and when the session expires.
  - Navigation: dashboard, «طلبات تسجيل الكباتن» (no second sign-in any more) and settings.
  - The dashboard shows only the real pending count; sections with no API show no numbers.
- **Demo:** `/demo/login` with the demo accounts panel, and `/demo/admin/*` with the old pages.
- **Verification:**
  - `admin-login.test.tsx`: 20 passed.
  - `npm test`: 816 passed, 1 failed (pre-existing brand test), 5 skipped.
  - Typecheck and build pass; coverage unchanged.
  - Browser end-to-end check on an isolated local API passed.

## 2026-12-07 — Merchant order retry fix; Slice C plan

Task records: **[`2026-12-07-merchant-order-retry-fix.md`](2026-12-07-merchant-order-retry-fix.md)** and **[`2026-12-07-slice-c-plan.md`](2026-12-07-slice-c-plan.md)** (plan only, not implemented). Web only; no backend, database or decision change. Not committed, not pushed and not deployed.

- **Defect fixed:** after a lost answer, closing and reopening the review made a new key, the server answered `quote_already_used`, and a re-quote could create a duplicate order. A sent attempt (key + exact payload) is now kept until its outcome is known and replayed unchanged, even after quote expiry; only a definitive refusal starts a fresh quote, explicit confirmation and a new key.
- **Copy:** a lost answer now reads «تعذّر التأكد من حفظ الطلب…» with «إعادة المحاولة», never «لم يُنشأ الطلب».
- **Verification:**
  - `merchant-live.test.tsx` 24 passed (2 new)
  - `npm test` 796 passed, 1 failed (pre-existing brand test), 5 skipped
  - build passes; coverage unchanged
  - live API on an isolated database 5/5, with one stored order after the dropped first answer

## 2026-12-06 — Merchant Slice B: honored quote, orders, goods amount, display numbers

Task record: **[`2026-12-06-merchant-slice-b.md`](2026-12-06-merchant-slice-b.md)**. Owner decisions **D-A104–D-A106** (register §1.9; D-A98 goods-total clause amended; C6 reconfirm superseded for quoted orders). Backend, migration `OrdersR4`, live Merchant web. Not committed, not pushed and not deployed.

- **Quotes (D-A104):** `POST /merchant/delivery-quotes` binds a fee to the branch and destination (15 minutes, provisional); `POST /merchant/orders` (idempotent) stores the quoted fee even after an Admin price change, re-checks eligibility, refuses another branch's, a used or an expired quote.
- **Goods amount (D-A105):** stored exactly in fils (omitted ≠ 0); readable by the assigned Captain only (`GET /captain/orders/{orderRef}` via `orders.order_assignments`); no commission, wallet or payment effect.
- **Display numbers (D-A106):** `SH-n` orders from 10001, `U-n` users from 1001 (existing users backfilled by creation order); own-branch reads by UUID or number; formats provisional.
- **Database:** `orders.delivery_quotes`, `orders.orders` (subset), `orders.order_assignments` (subset), `auth.users.user_number`; 27 tables, 47 FKs (all RESTRICT); [EVOLUTION](../database/EVOLUTION.md), R4 ERD.
- **Web:** the live Request Captain form submits real orders with the quoted fee and re-quotes after expiry; Home and Orders list real orders; Settings shows the user number.
- **Verification:**
  - backend 127/127 (117 before)
  - `npm test` 794 passed, 1 failed (pre-existing brand test), 4 skipped
  - live API 4/4
  - headless browser walk-through passed
  - coverage thresholds met; build passes
- **Open:** quote lifetime and post-expiry behaviour, the "decided at the time" note, D-P47, D-P49, pickup-area deactivation, quote retention, Flutter Captain order screen, goods amount shown with 2 decimals.

## 2026-12-06 — Merchant portal on the real API, Slice A

Task record: **[`2026-12-06-merchant-portal-slice-a.md`](2026-12-06-merchant-portal-slice-a.md)**. Web only; no backend, database or dependency change. No approved decision changed. Not committed, not pushed and not deployed.

- **Session:** the backend browser session is now role-aware (Admin or Merchant, one per browser, because both share `__Host-shahm_refresh`). A token for an unexpected role is revoked and never kept; Captain tokens are refused.
- **Merchant reads:** `GET /merchant/account` and `GET /merchant/destinations` through a new API module, port and repository. A failed read is a typed failure with retry, never an empty list or demo data.
- **Pages:** `/merchant/connect` (real sign-in) and `/merchant/live/*` (home with Request Captain eligibility, orders, areas and prices, settings). Submitting a request and the order lists are shown as not connected yet. `/login` and the demo `/merchant/*` are unchanged.
- **Finding:** stopping the pickup area does not block ordering; `pickup_inactive` follows the pickup row's own flag, which no route changes. Recorded as an open item.
- **Verification:**
  - `npm test` 784 passed, 1 failed (the pre-existing brand test), 3 skipped
  - live API 3/3
  - headless browser walk-through passed
  - coverage thresholds met
  - build passes

## 2026-12-06 — selective web integration from `origin/Omar-Shaheem`

Task record: **[`2026-12-06-selective-web-integration-omar.md`](2026-12-06-selective-web-integration-omar.md)**. Source `e687016f`, target `merge/yousef-omar` `7b78b18d`. No decision changed. Not committed, not pushed and not deployed.

- **Ported:** the «أسعار التجار» priced-zone filters (inline range validation, inclusive bounds, invalid ranges not applied).
- **Deferred:**
  - one-step price copy (conflicts with D-A95 "never enables coverage" and the backend copy contract)
  - removal of «منطقة جديدة» and the `outline-primary` button (owner approval not recorded)
  - the login «Delivery» lockup (owner approval not recorded)
- **Baseline discrepancy kept:** `LOGIN_TITLE` is «Shaheem Delivery» (from `488c579`), while the brand test and CLAUDE.md say «شهم درايف».
- **Verification:**
  - typecheck clean
  - `npm test` 750 passed, 1 failed (the same brand test), 2 skipped
  - build passes
  - pricing filters exercised in headless Chrome

## 2026-12-06 — frontend API integration and Swagger UI

Task record: **[`2026-12-06-frontend-api-integration-and-swagger.md`](2026-12-06-frontend-api-integration-and-swagger.md)**. No decision changed. Not committed, not pushed and not deployed; no Render service exists.

- **Backend:** the OpenAPI document now states the `bearer` scheme and the `Idempotency-Key`, `X-Shahm-Registration-Proof` and `X-Shahm-Csrf` headers, derived from route metadata. Swagger UI is at `/swagger` in Development and Testing only (`Swashbuckle.AspNetCore.SwaggerUI` 11.0.1); it is not mapped in Staging. `http://localhost:5147` was added to the Development allowed origins.
- **Flutter:** shared API layer `lib/data/api/` (origin-only config, typed failures, one transport, a secure-storage session with coalesced refresh). Sign-in, restore, refresh, sign-out, registration and the profile rating run on the real API when `SHAHM_API_BASE_URL` is set.
- **Web:** `infrastructure/shahmApi.ts` was replaced by `infrastructure/data/api/` and `data/repositories/`. A refresh outage now keeps the session. New session bar with «الخروج من الخادم».
- **Verification:**
  - backend 117/117
  - Flutter analyze clean and 1,141 tests passed
  - web 745 passed, 1 pre-existing failure, typecheck and build pass
  - live client tests against a local API: 2/2 for each frontend
  - Swagger UI rendered in headless Chrome

  Details are in [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

## 2026-12-06 — authentication feature organization reviewed

Task record: **[`2026-12-06-auth-feature-organization.md`](2026-12-06-auth-feature-organization.md)**. This finishes the owner's Flutter move to `view/screens/authentication/{sign_in,sign_up}/`. It is a move only: import paths changed, and behaviour, routes and contracts did not. Live mobile docs were corrected. The React review feature and `BackendAdminSignIn` were audited and stay where they are (reasons in the record). No decision changed.

- **Verification:**
  - `flutter analyze` clean and 1,102 Flutter tests passed
  - web typecheck clean, 712/713 tests (the same pre-existing brand-copy failure) and build passes
  - `git diff --check` clean

## 2026-12-06 — Captain self-registration and Admin review (D-A103)

Task record: **[`2026-12-06-captain-registration-review.md`](2026-12-06-captain-registration-review.md)**. Owner decision D-A103 supersedes the popup in D-A39 and Admin-only Captain creation in D-A53, D-A65 and D-A97. D-P53 and D-P45 stay open. Not committed, not pushed and not deployed; registration is never mapped in Staging.

- **Backend:** migration `CaptainRegistrationR3` (+1 table) and anonymous submit and proof-checked status endpoints. Admin can list, approve and reject, with idempotency and a race-safe final decision. `POST /admin/captains` is now behind `DirectCaptainProvisioningEnabled`. See the [contract](../backend/API_CONTRACTS.md#implemented--captain-self-registration-and-admin-review-r3-d-a103) and the [R3 ERD](../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R3-captain-registration.drawio).
- **Flutter:** «ليس لدي حساب» opens the four-field form; a waiting screen follows. The request proof is kept in secure storage (`flutter_secure_storage`). The old popup was removed.
- **Web:** «طلبات تسجيل الكباتن», the first screen on the real API. The «إضافة كابتن» UI was removed.
- **Verification:**
  - backend 115/115
  - Flutter analyze clean, 1102 tests
  - web 712/713 (one pre-existing failure) and build passes
  - live HTTP acceptance 23/23

  Details are in [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

## 2026-12-05 — hosted Staging database prepared

GitHub branch `staging` was verified at `4cf748c`. Applied R1 and R2 to the isolated Neon database `shahm_staging`. Render deployment is pending access to the private repository. [2026-12-05-hosted-staging-progress.md](2026-12-05-hosted-staging-progress.md).

## 2026-12-05 — backend R2: Catalogue, Merchants, coverage/pricing, Captain administration

Task record: **[`2026-12-05-backend-implementation-r2.md`](2026-12-05-backend-implementation-r2.md)**. Status **partial**: slices 1–2 done and verified locally; slices 3–6 not started (blocked items listed there). Not committed, not pushed, not deployed; no remote database touched.

- **Code:** modules `Catalogue` and `Pricing`; `Accounts` Merchant and Captain features; Identity `RenameAsync`/`SetFullNameAsync`; Merchant and Captain role groups with own-resource reads. Contract: [`../backend/API_CONTRACTS.md` → R2](../backend/API_CONTRACTS.md#implemented--catalogue-merchants-pricing-and-captain-administration-r2). Decisions applied: D-A86, D-A87, D-A94, D-A95, D-A97, D-A100, D-A101 (no decision changed; the register was not edited).
- **Database:** migration `20261205130632_CatalogueMerchantsPricingR2` (+7 tables, PostGIS, normalization function, single-level trigger, category seed) with reviewed idempotent SQL. See [`../database/EVOLUTION.md`](../database/EVOLUTION.md) and the [implemented R1 + R2 ERD](../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-05_R2-catalogue.drawio). The ERD generator now renders exact types; the R1 diagram changed in one cell (`numeric(3,2)`).
- **Gate scope:** `POST /admin/merchants` is never mapped under the `staging` profile. The Staging provisioning authorization covers Captains only. With provisioning off, `POST /admin/captains` now answers `405`.
- **Docs fixed (finding a):** username reservations are written by the offline bootstrap in every profile; only HTTP account creation is gated. Merchant categories register discrepancy recorded in [`../decisions/OPEN_QUESTIONS.md`](../decisions/OPEN_QUESTIONS.md#register-discrepancies-recorded-not-decisions).
- **Verification:** 102/102 integration tests on PostgreSQL 18.6 + PostGIS 3.6.4 (Docker, `postgis/postgis:18-3.6`, linux/amd64, 127.0.0.1:55433), plus migration upgrade/downgrade, SQL parity and no model drift ([`../quality/VERIFICATION.md`](../quality/VERIFICATION.md)).

## 2026-12-05 — backend ERD and Class Diagram published

- Added both editable diagrams to [the backend diagram index](../backend/diagrams/README.md). The R4.1 design is paired with the catalog-generated Auth R1 schema and a source view of the current Auth R1 classes and local Staging gate.
- No product decision or database schema changed. [Task record and verification](2026-12-05-backend-diagrams.md).

## 2026-12-05 — backend documentation aligned with project decisions

Task record: **[`2026-12-05-backend-docs-alignment.md`](2026-12-05-backend-docs-alignment.md)**. Documentation only; no code, configuration, migration or Git history changed. No decision changed (the register was not edited).

- **Backend docs:** all eight files in [`../backend/`](../backend/README.md) were reconciled with the register, the R1 source and the R4.1 design. The README is now the entry point.
- **Key corrections:**
  - Catalogue citation D-A88 → D-A94.
  - "All commands POST" corrected: rating is a proposed PUT.
  - OpenAPI is also served in Staging.
  - Create Captain is also registered with the Staging provisioning authorization.
  - A bad route ID returns `validation_failed` / `user_id_invalid`.
  - `backend/shahm/` is tracked (not untracked).
  - Development also allows the `5199` origins.
  - `secrets` keeps an existing connection string, so check the target.
  - Staging needs two distinct authorizations.
- **Also updated:** `docs/decisions/OPEN_QUESTIONS.md` (D-P44/45/53/54 current handling), `docs/project/STATUS.md`, `docs/README.md`, `mobile_frontend/docs/project/PROJECT_STATUS.md`.
- **Verification:** documentation checks only ([`../quality/VERIFICATION.md`](../quality/VERIFICATION.md)).

## 2026-12-05 — shared Staging preparation (Render Free + Neon Free)

Task record: **[`2026-12-05-render-staging.md`](2026-12-05-render-staging.md)**. Baseline `488c579`; local changes only, not committed, not pushed, not deployed.

- **Backend:**
  - `Staging` environment and `staging` policy profile. It needs the owner's Staging-scoped authorization reference and never counts as D-P44, D-P45 or D-P53.
  - Policy values are now always explicit.
  - Mandatory team access gate in Staging (`403 team_access_denied`), with digest-only configuration and constant-time comparison.
  - OpenAPI in Staging behind the gate.
  - Clean exit with status 1 on refused configuration in containers.
- **Deployment assets:** `backend/Dockerfile` (pinned SDK 10.0.404 / ASP.NET 10.0.15), `.dockerignore`, `deploy/staging/runtime-grants.sql`, `scripts/team-access-token.sh`; runbook [`../backend/STAGING_RENDER.md`](../backend/STAGING_RENDER.md).
- **Decisions:** none recorded or changed.
- **Verification:** 78/78 tests. Mutation check: 6 gate tests fail without the middleware. Local container rehearsal in Staging with a restricted runtime login and two team tokens — [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

## 2026-12-04 — authentication and Admin account lifecycle (R1)

Task record: **[`2026-12-04-auth-identity.md`](2026-12-04-auth-identity.md)**. Branch `merge/yousef-omar` (`e417ea9`); local changes only, not committed, not deployed.

- **Backend:**
  - Identity in schema `auth`, JWT and server-side session check, refresh rotation with reuse detection, one Captain device session, RFC 9457 errors.
  - Admin create Captain, password reset and suspend/activate, all idempotent and audited.
  - Offline `bootstrap-admin` command.
  - Admin create Merchant is **not** built (Catalogue dependency).
- **Database:** first migration `AuthIdentityR1` (16 tables, local/test databases only) and the reviewed SQL. `auth.username_reservations` added as a D-P45 proposal. Two designed columns deferred. See [`../database/EVOLUTION.md`](../database/EVOLUTION.md) and the implemented R1 ERD in [`../database/erd/`](../database/erd/README.md).
- **Docs:** `backend/{AUTHORIZATION_AND_SESSIONS,API_CONTRACTS,ARCHITECTURE,IMPLEMENTATION_STATUS}.md`; database `SCHEMA`, `DATA_DICTIONARY`, `RELATIONSHIPS_AND_CONSTRAINTS`, `EVOLUTION`, `README`; project indexes; the frontend impact table in the task record.
- **Decisions:** none recorded. D-P44, D-P53 and D-P45 values run only under the `local-test` profile as proposals; the D-A65 vs 15-character minimum conflict and Admin MFA are open for the owner.
- **Pre-commit review (2026-12-05):**
  - Forwarded headers are trusted only from configured proxy IPs (ignored by default).
  - Browser logout enforces Origin + CSRF (`403 csrf_failed`), and native logout rejects an Origin.
  - Each route publishes its own `x-shahm-error-codes`.
  - Added `backend/scripts/local-postgres.sh` and [`../backend/LOCAL_DEVELOPMENT.md`](../backend/LOCAL_DEVELOPMENT.md).
  - The local API endpoint is corrected to `http://localhost:5147`.
- **Verification:** 62/62 integration tests on a fresh PostgreSQL 18.4 cluster; the 6 behaviour regressions fail against the pre-fix code; real Chrome browser flow; migration applied twice — [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

## 2026-12-04 — backend folder structure

Task record: **[`2026-12-04-backend-folder-structure.md`](2026-12-04-backend-folder-structure.md)**. Branch `merge/yousef-omar` (`e417ea9`); local changes only, not committed.

- **Backend:** module folders in the existing Web project `backend/shahm/` (`Modules/{Identity,Accounts,Catalogue,Pricing,Orders,Dispatch,Tracking,Finance}`, `Catalogue/{Contracts,Domain,Features,Infrastructure,Queries}`, `Platform/`) and `backend/tests/{Architecture,Integration}`; `.gitkeep` placeholders, no code. New `backend/.gitignore` (`bin/`, `obj/`).
- **Docs:** [`../backend/ARCHITECTURE.md`](../backend/ARCHITECTURE.md) and [`../backend/IMPLEMENTATION_STATUS.md`](../backend/IMPLEMENTATION_STATUS.md); stale "backend is empty" statements corrected in the current indexes.
- **Decisions:** none added or changed.
- **Verification:** scaffold build passed; ignore rules and placeholders checked — [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

## 2026-12-02 — area bundles and Captain admin actions (D-A100–D-A102)

Task record: **[`2026-12-02-areas-and-captains.md`](2026-12-02-areas-and-captains.md)**. Branch `feat/area-bundles-2026-12-02` → fast-forwarded into `merge/yousef-omar`; not pushed, not merged, not deployed.

- **Web** (`fe88bed` + docs commit):
  - «إضافة حزمة مناطق» with «مراجعة حزمة المناطق», all-or-nothing commit, `plan_changed` refresh and draft protection. The textarea import was removed.
  - «تفرع» wording.
  - Captain edit without password, plus a separate reset.
  - Rating 0 vs «لم يُقيَّم», with a «0» option; rating metadata changes only with the value; notes audited without text.
  - Truthful status dialog.
- **Database docs:** R3 editable ERD stored at [`../database/erd/`](../database/erd/README.md) (checksums OK); +0 columns; bundle and Captain commands added to `BUSINESS_TRANSACTIONS.md`.
- **Decisions:** register §1.7 (D-A100, D-A101, D-A102, D-P54); stale D-A88/D-A94 statuses corrected.
- **Verification:**
  - Web: 672 tests, build and coverage pass.
  - Runtime evidence at 375/768/1280/1920 px: [`../quality/evidence/2026-12-02/`](../quality/evidence/2026-12-02/README.md).

## 2026-12-02 — follow-up: runtime review, rating, City removal (F-1, F-2, F-4, F-5)

- **Flutter** (`c0f0493`): `CaptainRating` is the Admin's current value (`value`, `ratedAt`); 0, unrated and failed read are distinct; no average or count.
- **Web** (`d905f2a`): Governorate → Area → Subdivision without a City layer; no customer pin in the Merchant form (the Merchant pickup point is kept).
- **Web** (`11e8ec8`): review findings fixed — area wording, an import preview (later replaced by D-A100), and copy-pricing text saying coverage is not enabled.
- **Runtime review:** the first web walkthrough (evidence 01–15) and the Flutter launch on the iOS Simulator.

## 2026-12-02 — owner decision alignment (D-A84–D-A99)

Branch `merge/yousef-omar`; not pushed, not merged, not deployed.

**Web (`web_frontend/`)** — commits `362bbc5`, `8617b8c`
- No commission hold; resulting-balance recharge cap (5.000 JOD) with headroom; demo wallet threshold removed (saved key dropped by migration); lifetime net earnings with missing-snapshot handling.
- Dispatch: 3 km start, 10 km max, bounded batches (simulation values labelled).
- Captain simulator: no reject; «وصلت للمتجر» before pickup; no customer-leg map; wallet = balance + two lifetime cards + 7-day debits; rating on account; scheduled commitments with «بدء الذهاب للاستلام».
- Admin: cancel at any stage except delivered; scheduled commitment confirmation; audited rating with approved visibility text.
- Merchant: optional customer name and delivery notes; Captain first name only, no phone; cancel before arrival.
- Docs: [`../frontend/web/IMPLEMENTATION_STATUS.md`](../frontend/web/IMPLEMENTATION_STATUS.md); rules in `web_frontend/CLAUDE.md`.

**Flutter (`mobile_frontend/`)** — commit `38eb777`
- «وصلت للمتجر» arrival command/state/UI; decline command path removed; earnings/rating sources documented.
- Docs: `mobile_frontend/docs/project/PROJECT_STATUS.md` §0.4; decisions register §1.6; PIN/Decline wording superseded across instructions and architecture docs.

**Documentation** — this commit
- New repository-root [`docs/`](../README.md) (project, decisions index/alignment/open questions, database, backend, web, mobile index, quality, changelog).
- Database: R2 baseline copied; dictionary/ERD generated; +3 proposed columns; constraints, transactions and read models documented. No SQL/migrations exist.

**Verification:** [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).
