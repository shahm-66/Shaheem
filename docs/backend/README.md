# Backend documentation

Last aligned: 2026-12-05 ([docs alignment](../changes/2026-12-05-backend-docs-alignment.md); [R2 implementation](../changes/2026-12-05-backend-implementation-r2.md)).

**2026-12-09:** [D-A109 wallet design](../changes/2026-12-09-captain-wallet-policy.md) updates recharge, manual debit and work eligibility. The [reference-package update](../../backend/shahm/docs/2026-12-09-WALLET_POLICY_UPDATE.md) maps the changes against the dated R4.1 design.

## Status at a glance

- **Implemented: authentication R1** (sign-in, refresh, logout and `me`, plus Admin create Captain, password reset and suspend/reactivate; committed in `488c579`).
- **Implemented, uncommitted: R2** (2026-12-05): Catalogue (governorates, areas, area bundles, categories), Merchant provisioning and pickup points, per-Merchant coverage, prices and price copy, Captain administration and own profile, and migration `CatalogueMerchantsPricingR2` (PostGIS). Verified locally only.
- **Prepared but uncommitted: shared Staging.** This is local work: the `staging` profile, the team access gate, the Dockerfile and the runtime grants. It was rehearsed locally and is **not deployed**.
- **Not built:** orders, dispatch, finance, tracking, realtime and outbox. Their rules are approved product behaviour or R4.1 design, and they exist only in the web prototype or the Flutter client, if at all.
- **Implemented, uncommitted: R3** (2026-12-06, D-A103): Captain self-registration and Admin review, migration `CaptainRegistrationR3`. Not mapped under `staging`; hosted rollout is separate.
- **Clients** (2026-12-06, [task](../changes/2026-12-06-frontend-api-integration-and-swagger.md)): each runs only when its base-URL setting is provided.
  - Flutter: sign-in, session restore and refresh, sign-out, the registration and waiting screens, and the «حسابي» rating (`GET /captain/profile`).
  - React: the Admin «طلبات تسجيل الكباتن» screen with its own backend sign-in and sign-out.
  - Everything else is still client-side.
- **Swagger UI:** `http://localhost:5147/swagger` locally (Development and Testing). Not hosted.

Each document below marks every statement as **approved rule**, **proposed design**, **implemented source**, **local runtime evidence** or **hosted verification**. A decision row is not proof of code, and a design catalog entry is not an approved contract.

## Where to find what

| Need | Go to |
|---|---|
| Product rules (approved, pending, superseded) | Approvals register [`mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md`](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md): §1.6 (D-A84–D-A99), §1.7 (D-A100–D-A102), §3 ledger. Index: [`../decisions/INDEX.md`](../decisions/INDEX.md). Open items: [`../decisions/OPEN_QUESTIONS.md`](../decisions/OPEN_QUESTIONS.md) |
| Business rules in prose | [`mobile_frontend/docs/project/PRODUCT_OVERVIEW.md`](../../mobile_frontend/docs/project/PRODUCT_OVERVIEW.md), and the R4.1 rule summary [`backend/shahm/docs/03_BUSINESS_RULES_AND_TRANSACTIONS.md`](../../backend/shahm/docs/03_BUSINESS_RULES_AND_TRANSACTIONS.md) |
| Project conversation | The [owner-designated conversation](https://chatgpt.com/s/cx_6b13fc20a7e88191924234057a56680b). It could not be read on 2026-12-05 (the shared page returned no content). The local handoff `SHAHM_COMPLETE_CONVERSATION_HANDOFF_2026-12-02.md` (owner's Codex workspace, outside the repository) was used instead. Later decisions are in the register |
| What exists now | [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md), and the project status [`../project/STATUS.md`](../project/STATUS.md) |
| Implemented API | [`API_CONTRACTS.md`](API_CONTRACTS.md#implemented--authentication-and-admin-accounts-r1) (R1) and [R2](API_CONTRACTS.md#implemented--catalogue-merchants-pricing-and-captain-administration-r2). At runtime: `/openapi/v1.json` in Development, Testing and Staging; Swagger UI `/swagger` in Development and Testing |
| Implemented database | [`../database/SCHEMA.md`](../database/SCHEMA.md#implemented-subset--migration-authidentityr1-2026-12-04-localtest), [`../database/EVOLUTION.md`](../database/EVOLUTION.md), and the diagrams [`R1`](../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-04_R1-auth.drawio) and [`R1 + R2`](../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-05_R2-catalogue.drawio) |
| Run it locally | [`LOCAL_DEVELOPMENT.md`](LOCAL_DEVELOPMENT.md) |
| Shared Staging (prepared) | [`STAGING_RENDER.md`](STAGING_RENDER.md) |
| Editable backend diagrams | [ERD and Class Diagram](diagrams/README.md), with the R4.1 target, the Auth R1 implementation views and the R2 C# implementation page |
| Planned work: design baseline | R4.1 package [`backend/shahm/docs/00_START_HERE.md`](../../backend/shahm/docs/00_START_HERE.md): [ERD](../../backend/shahm/docs/01_ERD_R4_1.md), [class diagram](../../backend/shahm/docs/02_CLASS_DIAGRAM_R4_1.md), [API catalog (80 proposed operations)](../../backend/shahm/docs/reference/API_CATALOG.md), [decision queue](../../backend/shahm/docs/05_DECISIONS_AND_REVIEWS.md), [readiness](../../backend/shahm/docs/06_IMPLEMENTATION_READINESS.md) |
| Architecture, scaling and cost research | [`backend/shahm/docs/04_ARCHITECTURE_RESEARCH_AND_OPERATIONS.md`](../../backend/shahm/docs/04_ARCHITECTURE_RESEARCH_AND_OPERATIONS.md), [`07_STUDIES_AND_SOURCES.md`](../../backend/shahm/docs/07_STUDIES_AND_SOURCES.md) (dated 2026-12-02/03; prices and capacities are assumptions) |
| Proposed database design (R3 repository ERD) | [`../database/README.md`](../database/README.md), [`../database/erd/`](../database/erd/README.md) |

## Files in this folder

| File | Content |
|---|---|
| [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md) | Verified implementation boundary: tracked R1, uncommitted Staging work, `shahem/`, frontend integration, dated test evidence |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Modular monolith, module ownership, `Contracts/` ports, scoped transaction; R1 vs placeholder vs planned; R4.1 design material |
| [`API_CONTRACTS.md`](API_CONTRACTS.md) | Implemented routes, errors, headers and idempotency; proposed business routes and their differences from the R4.1 catalog |
| [`AUTHORIZATION_AND_SESSIONS.md`](AUTHORIZATION_AND_SESSIONS.md) | Approved role matrix vs R1 enforcement; credential rules by layer; policy profiles; transport, rotation, recovery, revocation |
| [`REALTIME_AND_BACKGROUND_JOBS.md`](REALTIME_AND_BACKGROUND_JOBS.md) | Re-read hints, outbox and leases, dispatch, offer expiry, GPS, tracking privacy (all planned) |
| [`LOCAL_DEVELOPMENT.md`](LOCAL_DEVELOPMENT.md) | Disposable PostgreSQL, secrets, bootstrap, local API, browser rules, tests, pgAdmin, reset |
| [`STAGING_RENDER.md`](STAGING_RENDER.md) | Shared Staging on Render Free + Neon Free: settings, authorizations, database grants, Postman checks |

The separate nested repository `shahem/` (a console project) is not the backend starting point. Its future is an owner decision.
