# Architecture separation audit

Date: 2026-12-14. Source: the owner's "Architecture Separation Audit and Targeted Refactoring" request. **Internal moves only:** no route, payload, SQL, migration, screen, text or product rule changed. No decision was made. D-P59 and D-P65 stay open, OTP is out of scope, and real orders stay blocked. Local and **uncommitted**, for Codex review.

## 1. Baseline

| Item | Value |
|---|---|
| Branch | `merge/yousef-omar` |
| Local HEAD and GitHub branch | `85b47c71d70d933791051f68e9524111e0abb464`, checked with `git ls-remote` before editing |
| Working tree before | The [Git status task](2026-12-14-git-status-after-documentation-push.md) (three edited docs and its record, uncommitted) and the untracked `shahem/` |

## 2. Method

Each project was searched in full, not sampled:

- **Flutter:** import direction of `domain`, `view`, `util` and `helper`; JSON parsing outside `data`; Cubits reaching repositories; file sizes.
- **Web:** imports of `domain` and `application` (React, zustand, browser APIs, outer layers); features reaching `infrastructure`; live screens reading the demo store; files mixing the demo store and the real backend.
- **Backend:** every `using` of another module's namespace, and every call from one module into another module's `*Endpoints` class.

Rules came from [web_frontend/CLAUDE.md](../../web_frontend/CLAUDE.md), [mobile_frontend/CLAUDE.md](../../mobile_frontend/CLAUDE.md) and the [Backend architecture](../backend/ARCHITECTURE.md#cross-module-rules). The task named `mobile_frontend/docs/state/STATE_MANAGEMENT.md`, which does not exist; the file is [architecture/STATE_MANAGEMENT.md](../../mobile_frontend/docs/architecture/STATE_MANAGEMENT.md).

## 3. Audit matrix

| Project | File / class | Current responsibilities | Finding | Evidence | Correction |
|---|---|---|---|---|---|
| Flutter | `data/api/string_api.dart` `StringApi` | API origin, prefix and routes; **also** Google Maps app links | **Actual responsibility violation** | Two `Uri` builders and a coordinate formatter for another app, documented as "not SHAHM endpoints" | **Fixed:** links moved to `PickupNavigationLauncher` |
| Flutter | `helper/navigation/pickup_navigation_launcher.dart` | Platform choice, validation, launch | Correct; the cohesive owner of the links | Already chose the link per platform | Now builds the links too |
| Flutter | `domain/` | Entities, ports, use cases | Correct | No Flutter, `data`, `view` or package import | None |
| Flutter | `view/` | Screens, widgets, Cubits | Correct | No `data`, HTTP, storage or `url_launcher` import; no JSON parsing | None |
| Flutter | `view/.../home_availability_cubit.dart` | Availability workflow | Correct | Uses the domain port `AvailabilityPermissionGateway`, not an API repository | None |
| Flutter | `util/routes/go_router.dart`, `route_guard.dart` | Routing composition | Correct by convention | Imports Cubits and screens to build routes, as documented | None |
| Flutter | `main.dart` (555 lines) | Composition root | Correct | Only wiring | None |
| Web | `features/admin/service-areas/AreaTreeTable.tsx` | Table rendering **and** demo-store reads and counting | **Actual responsibility violation** | Read `useAppStore` and computed counts itself | **Fixed:** presentation only; the page passes data |
| Web | `ZoneStatusDialog.tsx` and `AreaTreeTable.tsx` | Same counting rule written twice | Minor (duplicate rule) | Identical `coverage`/`orders` filters | **Fixed:** one `areaUsage` in `application/queries.ts` |
| Web | `ServiceAreasPage.tsx`, `ZoneDialog.tsx`, `AreaBundleDialog.tsx`, `DeliveryRoutesCard.tsx` | Demo containers calling store actions | Correct for the demo | Demo screens are meant to use the demo store | None. The live Delivery Areas task supplies its own containers |
| Web | `domain/`, `application/` | Rules, use cases, vanilla store | Correct | No React, `zustand/react`, browser API or outer-layer import; `zustand/vanilla` is the documented store | Now enforced by a test |
| Web | `features/**/live/` | Real API screens | Correct | None reads the demo store; no file mixes demo store and backend | Now enforced by a test |
| Web | `infrastructure/data/**` → `application` | Adapters implementing ports | Correct | Dependency points inward | None |
| Web | `shared/hooks/application.ts` | Demo-store hooks under `shared/` | Minor organizational improvement | Imports `@/app/state`; `StatusBadge` and `markers` import its types. CLAUDE.md names this file as an allowed import | Deferred (§6) |
| Web | `features/merchant/location/usePlaceSearch.ts` | Defaults to the Photon adapter | Minor, documented exception | CLAUDE.md: "never `@/infrastructure` (except `placeSearch`)" | None |
| Backend | `Pricing/Features/PricingEndpoints` | HTTP adapter **and** the orderability rule the Orders module calls | **Architectural dependency violation** | `DeliveryQuoteIssuer` called `PricingEndpoints.EvaluateOrderingAsync` | **Fixed:** rule and its query moved to `MerchantOrdering` |
| Backend | `Orders/Features/CaptainOrderEndpoints` | One route **and** the Captain order view and replay rules (D-A105, D-A116) | **Architectural dependency violation** | Dispatch acceptance, active order and arrival called it | **Fixed:** moved to `CaptainOrderViews` |
| Backend | `Orders/Features/MerchantOrderEndpoints` | Routes **and** the Merchant order view and branch lookup (D-A96) | **Architectural dependency violation** | Dispatch cancellation called `OwnMerchantIdAsync` and `ToMerchantDto` | **Fixed:** moved to `MerchantOrderViews` |
| Backend | `Catalogue/Features/CatalogueEndpoints` (311 lines) | Governorates, areas, categories | Correct | One module, shared problem sets, same table family; bundles already separate | None. Not split now: the Delivery Areas and Governorates task changes this file |
| Backend | Modules reading other modules' entities | Joins through `ShahmDbContext` | Correct by convention | Documented R2 rule; no read-port layer yet | None |
| Backend | `SessionStore` (Identity infrastructure) used by Accounts, Dispatch, Tracking | Session revocation and checks | Minor organizational improvement | No `Contracts/` port for it | Deferred (§6) |
| Backend | `OrderDispatchLock` (Dispatch infrastructure) used by Orders | Effective status, live offers | Minor organizational improvement | Shared lock helper, no port | Deferred (§6) |
| Backend | `MerchantViews` (Accounts) used by Pricing | Merchant row projection | Minor organizational improvement | One call in `SummaryAsync` | Deferred (§6) |

## 4. Changes

| File | Change |
|---|---|
| [string_api.dart](../../mobile_frontend/lib/data/api/string_api.dart) | Google Maps links removed; header says other apps' links live with their feature |
| [pickup_navigation_launcher.dart](../../mobile_frontend/lib/helper/navigation/pickup_navigation_launcher.dart) | Builds the same two links (same text, latitude first, seven decimals) |
| [string_api_test.dart](../../mobile_frontend/test/string_api_test.dart) | Link test replaced by a boundary check: `StringApi` has no `google`, `comgooglemaps`, `Uri ` or `import` |
| [current_order_workflow_test.dart](../../mobile_frontend/test/current_order_workflow_test.dart) | Takes over the exact link values of the removed test |
| [queries.ts](../../web_frontend/src/application/queries.ts) | New pure `areaUsage` |
| [AreaTreeTable.tsx](../../web_frontend/src/features/admin/service-areas/AreaTreeTable.tsx) | No store; takes `areas` and `usageOf` |
| [ServiceAreasPage.tsx](../../web_frontend/src/features/admin/service-areas/ServiceAreasPage.tsx) | Reads the store and passes data to the table |
| [ZoneStatusDialog.tsx](../../web_frontend/src/features/admin/service-areas/ZoneStatusDialog.tsx) | Uses `areaUsage` |
| [architecture-boundaries.test.ts](../../web_frontend/tests/unit/architecture-boundaries.test.ts) | New, six checks |
| [MerchantOrdering.cs](../../backend/shahm/Modules/Pricing/Features/MerchantOrdering.cs) | New; the orderability query moved verbatim from `PricingEndpoints`, `EvaluateOrderingAsync` renamed `EvaluateAsync` |
| [PricingEndpoints.cs](../../backend/shahm/Modules/Pricing/Features/PricingEndpoints.cs) | Block removed; `using static MerchantOrdering` keeps the handler bodies unchanged |
| [CaptainOrderViews.cs](../../backend/shahm/Modules/Orders/Features/CaptainOrderViews.cs), [MerchantOrderViews.cs](../../backend/shahm/Modules/Orders/Features/MerchantOrderViews.cs) | New; moved verbatim from the two endpoint classes |
| [OrderEndpoints.cs](../../backend/shahm/Modules/Orders/Features/OrderEndpoints.cs) | Blocks removed; one call renamed |
| [DeliveryQuoteIssuer.cs](../../backend/shahm/Modules/Orders/Features/DeliveryQuoteIssuer.cs), [CaptainOfferEndpoints.cs](../../backend/shahm/Modules/Dispatch/Features/CaptainOfferEndpoints.cs), [OrderLifecycleEndpoints.cs](../../backend/shahm/Modules/Dispatch/Features/OrderLifecycleEndpoints.cs) | Call the new classes |
| [ArchitectureBoundaryTests.cs](../../backend/tests/Integration/ArchitectureBoundaryTests.cs) | New: no module calls another module's `*Endpoints` class |

Documentation: [Backend architecture](../backend/ARCHITECTURE.md#cross-module-rules), [Backend status](../backend/IMPLEMENTATION_STATUS.md), [Flutter architecture](../../mobile_frontend/docs/architecture/ARCHITECTURE.md), [Flutter status](../../mobile_frontend/docs/project/PROJECT_STATUS.md), [Admin portal](../frontend/web/ADMIN_PORTAL.md), [external request spec](../project/features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md) and [open questions](../decisions/OPEN_QUESTIONS.md) (method name only), [diagram notes](../backend/diagrams/README.md). In the [Backend Class Diagram](../backend/diagrams/SHAHM_BACKEND_CLASS_DIAGRAM_2026-12-05_R4_1_AUTH_R1.drawio), two labels were changed. No ERD changed.

## 5. Checks

| Project | Command | Result |
|---|---|---|
| Flutter | `flutter analyze` | No issues (after removing the import my change left unused) |
| Flutter | `flutter test` | **1239 passed, 2 skipped** |
| Flutter | `string_api_test`, `current_order_workflow_test`, `current_order_test` | 116 passed |
| Web | `npm test` | **1265 passed, 5 skipped** (1259 before, plus the 6 boundary checks) |
| Web | `npm run build` (tsc + vite) | Passes; the existing chunk-size notice remains |
| Backend | `dotnet build` with `-p:WarningsNotAsErrors="NU1902;NU1903"` | Succeeds; only the known NuGet advisories |
| Backend | `dotnet test tests/Integration --no-build` | **345 passed, 0 failed** (344 before, plus the boundary test) |
| All | `git diff --check` | Clean |

- **Backend test database:** the run against the shared test container on port 55433 was refused, because that container also holds the Debug database. The suite ran instead on a separate disposable PostGIS container, which I started and then removed.
- **A first run there reported 310 failures in two seconds,** because the database was still starting up. With a proper readiness wait, all tests passed.
- **No lint script** exists in `web_frontend/package.json`. No Playwright or screenshot comparison was run.

**UI preservation:** the table renders the same markup from the same values; only where the values come from changed. The Delivery Areas component tests (`areas-captains-2026-12-02`, `owner-ui-2026-11-25` and others) pass unchanged. Visual equality was not checked with screenshots.

## 6. Deferred

| Finding | Why not now |
|---|---|
| `shared/hooks/application.ts` reads the demo store from `shared/` | Documented as an allowed import. Moving it touches about 20 files (more than 10 needs an approved plan) |
| `SessionStore`, `OrderDispatchLock`, `MerchantViews` used across modules without a `Contracts/` port | Each needs a new port and DI registration across several modules. They are shared helpers, not business rules in an HTTP class |
| `CatalogueEndpoints` split | Cohesive today; the Delivery Areas and Governorates task changes this file |
| Live Delivery Areas screen | Out of scope; the presentational table is ready for it |

## 7. Follow-up after Codex's review (2026-12-14)

Codex found three gaps; the reviewed Backend moves were not changed. Sections 1–6 above keep their original results.

| Finding | Fix |
|---|---|
| **1.** The Web boundary test let any `../` import pass without resolving it | [importGraph.ts](../../web_frontend/tests/unit/architecture/importGraph.ts) resolves each import to its real file: relative paths from the importer's folder, the `@/` alias, extensionless paths and `index` files. The layer is read from the resolved path. Domain may import only domain; application only domain and application, with no React bindings |
| **2.** Only `live/` folders were scanned | The production scope now comes from the router: [App.tsx](../../web_frontend/src/app/App.tsx) is parsed into top-level routes, each classified as production (`/login`, `/admin`, `/merchant/connect`, `/merchant/live`), demo or redirect. A new unclassified route fails the test. Each production screen's run-time import graph must not reach the demo store, saved state, fixtures, demo credentials or presenter tools. Demo screens may, and a positive control checks that. Shared code must not, except the documented demo hooks file |
| **3.** `AreaTreeTable` called `usageOf` twice per row | One call per row, read by both count cells |

**The wider scope found two existing problems, both fixed by moving code only:**
- **`/admin/merchants`:** the live Merchants screen loaded the demo store through the shared `StatusBadge`, which took `OP_STATUS_LABEL` from `shared/hooks/application`. The labels and the status type now live in [StatusBadge.tsx](../../web_frontend/src/shared/components/StatusBadge.tsx), with the same text. The hooks file re-exports them for the demo screens.
- **Live Merchant cancel dialog:** it loaded the demo store through `features/orders/CancelOrderDialog.tsx`. The shared frame moved unchanged to [CancelOrderFrame.tsx](../../web_frontend/src/features/orders/CancelOrderFrame.tsx).

**Regression tests:**
- **[architecture-boundaries.test.ts](../../web_frontend/tests/unit/architecture-boundaries.test.ts), 20 tests.** In-memory fixtures cover: relative domain → application rejected; same-layer `./` allowed; `../` landing in an allowed or a forbidden layer; application → domain allowed; a production external-order screen importing the demo store rejected; the same import in the demo screen allowed; a shared component importing the store rejected; type-only imports ignored. The real tree is also checked with one file overridden in memory, both for the external-order screen and for a domain file.
- **[area-tree-table-usage.test.tsx](../../web_frontend/tests/unit/features/area-tree-table-usage.test.tsx).** Three rows give three `usageOf` calls, and the counts shown are the returned values.

**Checks:**

| Check | Result |
|---|---|
| A temporary `src/domain/zz_tmp_boundary_probe.ts` with `../application/queries` | Real scan failed; after deleting the file it passed (20/20). The file is gone |
| `npm test` | **1280 passed, 5 skipped** |
| `npm run build` | Passes |
| `git diff --check` | Clean |

Flutter and Backend were not run again. Their totals in section 5 stay earlier evidence. No route, text, layout, count rule, API or schema changed.

