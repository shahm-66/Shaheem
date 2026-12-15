# Backend documentation

Last aligned: 2026-12-14 ([status and history corrections](../changes/2026-12-14-documentation-status-and-history-corrections.md)). Application work is committed in `723fcd3`; nothing is deployed.

**2026-12-09:** [D-A109 wallet design](../changes/2026-12-09-captain-wallet-policy.md) updates recharge, manual debit and work eligibility. The [reference-package update](../../backend/shahm/docs/2026-12-09-WALLET_POLICY_UPDATE.md) maps the changes against the dated R4.1 design.

## Status at a glance

- **Implemented on local/test:**
  - R1 authentication and Admin account commands.
  - R2 catalogue, Merchants, coverage and prices, Captain administration.
  - R3 Captain self-registration and Admin review.
  - R4 Merchant orders with honored quotes.
  - R5/R6 Captain wallets: recharge, debit and the new-work threshold.
  - C1 private dispatch, Captain availability and location. C2 first arrival and Merchant cancellation.
  - R7 Admin external orders.
  - R8 permanent Captain number.
  - R9 the twelve governorates (D-A125) and the live Delivery Areas page.
  - Address lookup for a tapped map point (D-A124).
  - One password policy for every role (D-P53).
- **Not built:** pickup and delivery transitions, completion commission, public dispatch rounds, scheduled orders, outbox, realtime, background jobs, generated clients.
- **Open:** D-P59, who pays and who receives the delivery fee on an external order; D-P65, retention of Google-derived points and addresses, which blocks real orders; D-P66 offer delivery, D-P67 hosting, D-P68 operational retention.
- **Stabilization 2026-12-15:** [report](../changes/2026-12-15-stabilization-and-production-readiness.md). Plain build clean of advisories; runtime grants cover every route; readiness checks migrations and grants; local telemetry; local backup/restore verified. No hosted monitoring or backup exists.
- **Staging:** prepared and rehearsed locally, **not deployed**. No hosted database exists.
- **Clients:** the React portals and the Flutter app call the API when their origin is set. See the [web](../frontend/web/IMPLEMENTATION_STATUS.md) and [mobile](../frontend/mobile/INTEGRATION_AND_STATUS.md) status pages.
- **The R4.1 package** in `backend/shahm/docs/` is a dated design. Its [implementation update](../../backend/shahm/docs/2026-12-13-IMPLEMENTATION_UPDATE.md) says what has since been built.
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
| Who may call each route | [`AUTHORIZATION_MATRIX.md`](AUTHORIZATION_MATRIX.md), checked by `AuthorizationMatrixTests` |
| Implemented database | [`../database/SCHEMA.md`](../database/SCHEMA.md), [`../database/EVOLUTION.md`](../database/EVOLUTION.md) and the current physical diagram, [R9, 32 tables](../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-14_R9-governorates.drawio). Earlier diagrams are kept in [`../database/erd/`](../database/erd/README.md) |
| Run it locally | [`LOCAL_DEVELOPMENT.md`](LOCAL_DEVELOPMENT.md) |
| Shared Staging (prepared) | [`STAGING_RENDER.md`](STAGING_RENDER.md) |
| Health, telemetry, connection budget, rate limits, Maps costs, benchmarks | [`OPERATIONS.md`](OPERATIONS.md) (2026-12-15) |
| Editable backend diagrams | [ERD and Class Diagram](diagrams/README.md): implemented R1–R8 and Slice C views (R9 in the database ERD), the R4.1 target, and dated design pages |
| Planned work: design baseline | R4.1 package [`backend/shahm/docs/00_START_HERE.md`](../../backend/shahm/docs/00_START_HERE.md): [ERD](../../backend/shahm/docs/01_ERD_R4_1.md), [class diagram](../../backend/shahm/docs/02_CLASS_DIAGRAM_R4_1.md), [API catalog (80 proposed operations)](../../backend/shahm/docs/reference/API_CATALOG.md), [decision queue](../../backend/shahm/docs/05_DECISIONS_AND_REVIEWS.md), [readiness](../../backend/shahm/docs/06_IMPLEMENTATION_READINESS.md) |
| Architecture, scaling and cost research | [`backend/shahm/docs/04_ARCHITECTURE_RESEARCH_AND_OPERATIONS.md`](../../backend/shahm/docs/04_ARCHITECTURE_RESEARCH_AND_OPERATIONS.md), [`07_STUDIES_AND_SOURCES.md`](../../backend/shahm/docs/07_STUDIES_AND_SOURCES.md) (dated 2026-12-02/03; prices and capacities are assumptions) |
| Proposed database design (R3 repository ERD) | [`../database/README.md`](../database/README.md), [`../database/erd/`](../database/erd/README.md) |

## Files in this folder

| File | Content |
|---|---|
| [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md) | Verified implementation boundary per slice, Staging, `shahem/`, client integration, dated test evidence |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Modular monolith, module ownership, `Contracts/` ports, scoped transaction; R1 vs placeholder vs planned; R4.1 design material |
| [`API_CONTRACTS.md`](API_CONTRACTS.md) | Implemented routes, errors, headers and idempotency; proposed business routes and their differences from the R4.1 catalog |
| [`AUTHORIZATION_AND_SESSIONS.md`](AUTHORIZATION_AND_SESSIONS.md) | Approved role matrix vs R1 enforcement; credential rules by layer; policy profiles; transport, rotation, recovery, revocation |
| [`REALTIME_AND_BACKGROUND_JOBS.md`](REALTIME_AND_BACKGROUND_JOBS.md) | What is implemented (private dispatch, foreground location) and what is not (outbox, workers, SignalR, push, public rounds); the approved rules and design for each |
| [`LOCAL_DEVELOPMENT.md`](LOCAL_DEVELOPMENT.md) | VS Code Debug launchers, API origins, maps readiness, disposable PostgreSQL, secrets, bootstrap, browser rules, tests, reset |
| [`STAGING_RENDER.md`](STAGING_RENDER.md) | Shared Staging on Render Free + Neon Free: settings, authorizations, database grants, Postman checks |

The separate nested repository `shahem/` (a console project) is not the backend starting point. Its future is an owner decision.
