# Project status (2026-12-05)

| Component | State | Detail |
|---|---|---|
| Web portals | Prototype, browser-only data; aligned with the 2026-12-02 decisions except the follow-ups | [`../frontend/web/IMPLEMENTATION_STATUS.md`](../frontend/web/IMPLEMENTATION_STATUS.md) |
| Captain app | Client implemented with placeholders/demo; arrival added, decline path removed | [`../frontend/mobile/INTEGRATION_AND_STATUS.md`](../frontend/mobile/INTEGRATION_AND_STATUS.md) |
| Backend | **R1 authentication** (committed in `488c579`): Identity, sessions, refresh rotation, Admin create Captain / reset / suspend, migration `AuthIdentityR1` (16 tables). **R2, uncommitted** ([task](../changes/2026-12-05-backend-implementation-r2.md)): Catalogue (governorates, areas, area bundles, categories), Merchant provisioning and pickup points, per-Merchant coverage, prices and price copy, Captain administration and own profile, migration `CatalogueMerchantsPricingR2` (+7 tables, PostGIS); 102 integration tests passed on 2026-12-05. Orders, dispatch, finance, tracking and realtime not built. Shared Staging prepared (Render/Neon), **uncommitted**, rehearsed locally, not deployed. No client calls the API yet. No deployment. Console stub in separate `shahem/` | [`../backend/IMPLEMENTATION_STATUS.md`](../backend/IMPLEMENTATION_STATUS.md) |
| Database | Proposed design (R3); R1 and R2 subsets implemented as migrations `AuthIdentityR1` and `CatalogueMerchantsPricingR2` (23 tables with PostGIS, local/test databases only) | [`../database/README.md`](../database/README.md) |
| Decision status (2026-12-09) | D-A109 resolves D-P38 and D-P41. Finance writes and the new-work threshold are approved and planned. | [`../decisions/OPEN_QUESTIONS.md`](../decisions/OPEN_QUESTIONS.md) |

Latest verification: [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md). Not done in this task: deployment, push, merge to `main` (forbidden by the assignment).
