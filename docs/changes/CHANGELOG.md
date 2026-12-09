# Changelog

Every change records: what changed, the decision (if any), the owning document, implementation status and verification. Database changes also update [`../database/EVOLUTION.md`](../database/EVOLUTION.md).

## 2026-12-08 — Admin Distribution Center: three-column layout, no KPI cards or explanations (D-A109)

Task record: **[`2026-12-08-distribution-center-layout.md`](2026-12-08-distribution-center-layout.md)**. New owner decision D-A109 ([register §1.10](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md)). Presentation only; not committed, pushed or deployed. **No backend, Flutter or dispatch-logic change.**

- **Web:**
  - Removed the five KPI cards (`DispatchSummary.tsx` deleted), the rounds banner and all descriptions.
  - Three equal columns «العروض القائمة» · «الطلبات المؤجلة» · «بحاجة لتدخل الإدارة» (2 on tablets, 1 on phones), through the new `DispatchSection`: count badge and a one-line empty state.
  - Not-yet-offered orders are listed in the last column after the expired ones.
- **Verification:** typecheck clean; 816 passed, 2 skipped (53 files); coverage 94.48% statements, 91.33% branches; build passes.

## 2026-12-08 — Admin external delivery: Google Maps destination, one Merchant selector, honest money (D-A108)

Task record: **[`2026-12-08-external-delivery-google-maps.md`](2026-12-08-external-delivery-google-maps.md)**. New owner decision D-A108 ([register §1.10](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md)). Not committed, not pushed and not deployed. **No backend or Flutter file changed:** API, migration, Dispatch handoff and the Captain payload are a [proposal for Yousef](../backend/proposals/2026-12-08-admin-external-order-contract.md).

- **Web:**
  - Dashboard «طلب كابتن خارجي» plus the Orders «إنشاء توصيل خارجي» open the same screen.
  - One searchable Merchant combobox; suspended Merchants are not offered. The single branch and its pickup are auto-selected (D-A94 kept).
  - The destination is an exact Google Maps point (Places search or map tap + address), Google only.
  - The area review says «لا يوجد تحقق جغرافي آلي».
  - The fee comes from the server; the Captain payout and SHAHM commission show «بانتظار ربط خدمة العمولة».
  - «إنشاء الطلب وإرساله للتوزيع» stays disabled.
- **Verification:** typecheck clean; 810 passed, 2 skipped; coverage 94.44% statements; build passes.

## 2026-12-07 — Admin external delivery: domain model + Admin web screen (D-A107)

Task record: **[`2026-12-07-admin-external-delivery-ui.md`](2026-12-07-admin-external-delivery-ui.md)**. New owner decision D-A107 ([register §1.10](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md)). Not committed, not pushed and not deployed.

- **Backend (domain model only):** new `Modules/Orders/Domain/Order.cs` (`Order`, `OrderOrigin`, `OrderStatuses` from the documented status set) and `AdminExternalOrderRules.cs`. Not mapped by EF Core; no migration, endpoint or service. No existing backend file changed.
- **Web:** «إنشاء توصيل خارجي» at `/admin/orders/external/new` (button in the Orders header). Real Merchants and per-area prices from the existing `GET /admin/merchants` and `/admin/merchants/{id}/pricing`; text destination (no map); Admin-only zone review shown as a manual choice, never as validated; «إنشاء الطلب» disabled until a creation route exists.
- **Verification:** typecheck clean; 802 passed, 2 skipped; coverage 94.42% statements; build passes; backend `dotnet build` passes.

## 2026-12-06 — wallet recharge/debit server-only, live map from the server, web Captain portal removed (D-A104–D-A106)

Task record: **[`2026-12-06-wallet-debit-live-map-web.md`](2026-12-06-wallet-debit-live-map-web.md)**. New owner decisions D-A104–D-A106 ([register §1.9](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md)); D-A84 is partly superseded (the recharge limit is now ≤ 5 JOD per transaction). Not committed, not pushed and not deployed. **No backend file was edited:** the routes are a [proposal](../backend/proposals/2026-12-06-wallet-location-contracts.md).

- **Web:**
  - «محافظ الكباتن» has (+) recharge and (−) debit on the server API, with an expected-balance preview, confirmation and an idempotency key. The browser ledger and commission were removed.
  - «أرباح شهم» and the commission rate show «بانتظار ربط الخدمة».
  - The live map shows Available Captains without an order at server positions; Google Maps is used when `VITE_GOOGLE_MAPS_API_KEY` is set, OpenStreetMap otherwise.
  - The `/captain` portal was removed and Captain web sign-in is refused.
  - The «إضافة تاجر» pickup map uses Google Maps + Places search + reverse geocoding when a key is set; the current map is kept and labelled otherwise.
  - The Admin sidebar «الكباتن» is now an expandable group: «قائمة الكباتن» + «طلبات تسجيل الكباتن», with no separate top-level item.
- **Architecture audit:** [`../quality/ARCHITECTURE_AUDIT_2026-12-06.md`](../quality/ARCHITECTURE_AUDIT_2026-12-06.md). The web layers are compliant. Backend gaps were reported to its owner and not changed.
- **Open:** the customer-location map conflicts with D-A88 and D-A94 and awaits an owner decision.
- **Verification:** typecheck clean; 781 passed, 2 skipped; coverage 94.59% statements; build passes; backend `dotnet build` passes (integration tests not run: no test database).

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

## 2026-12-02 — local web startup restored

Resolved committed merge conflicts that prevented Vite from loading the web app. Confirmed the Admin areas page in Chrome at `http://localhost:5173/`. [Task record](2026-12-02-local-web-startup.md) · [Web status](../frontend/web/IMPLEMENTATION_STATUS.md).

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
