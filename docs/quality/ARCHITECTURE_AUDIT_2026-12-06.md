# Architecture audit — Modular Monolith and Clean Architecture (2026-12-06)

**Scope:** web (`web_frontend/src`, tests, configuration) and backend (`backend/shahm`, `backend/tests`), plus tracked configuration and secrets.

**Method:** read-only. The backend belongs to Yousef, so no backend file was changed. Generated folders (`node_modules`, `bin`, `obj`, `dist`, `coverage`) were excluded, after checking that they are not tracked.

**Source:** owner prompt §13, task [`2026-12-06-wallet-debit-live-map-web.md`](../changes/2026-12-06-wallet-debit-live-map-web.md).

## Verdict

- **Web: compliant.** The layers point inward:
  - `domain` ← `application` ← `infrastructure` / `features`;
  - adapters implement application ports;
  - one composition root (`src/app`);
  - 0 runtime import cycles and 0 orphan files across 204 files.
  
  The remaining gaps are size and leftovers. They are not about dependency direction.
- **Backend: structurally a modular monolith, but the module boundaries are enforced by convention only.** It is one deployable with module folders, `Contracts/` ports, feature folders and a shared `Platform/`. Two gaps break the documented rule "other modules only through `Contracts/`":
  - read-side joins into other modules' entities;
  - one use of another module's `Infrastructure`.
  
  These produce two folder-level cycles. No architecture test guards the rules (`tests/Architecture/` is empty).

## Actual structure (short)

```text
web_frontend/src
├── domain/          pure rules (money, geo, dispatch, regions, status …) — imports nothing outside domain
├── application/     use cases, store, ports (AppRepository, CaptainWalletPort, CaptainLocationsPort, CaptainRegistrationReviewPort)
├── infrastructure/  adapters: browserState, session, placeSearch, maps/ (Google), data/api (transport, session, modules/*), data/repositories/*
├── app/             composition root: state.ts, session.ts, backend.ts, maps.ts
├── features/        admin/*, merchant/*, auth/*, orders, demo (UI only)
└── shared/          ui kit, layout, map primitives, hooks

backend/shahm  (one ASP.NET Core project, one ShahmDbContext — documented choice)
├── Platform/   Persistence (DbContext, migrations), Idempotency, Audit, Problems, Hosting, Cli
└── Modules/
    ├── Identity   Contracts · Domain · Features · Infrastructure · Security   (auth, sessions, admin accounts)
    ├── Accounts   Domain · Features · Infrastructure                         (merchants, captains, captain registration)
    ├── Catalogue  Contracts · Domain · Features · Infrastructure · Queries   (governorates, areas, categories)
    ├── Pricing    Domain · Features · Infrastructure                         (merchant coverage and prices)
    ├── Finance    Contracts · Domain · Infrastructure                        (wallet row only; slice 5 not built)
    ├── Tracking   Contracts · Domain · Infrastructure                        (availability row only; slice 4 not built)
    ├── Orders     Contracts · Infrastructure                                 (port stub; slice 3 not built)
    └── Dispatch   (empty)
```

## Dependency checks (evidence)

### Web (scripted grep plus an import-graph scan)

| Rule | Result |
|---|---|
| `domain` imports only `domain` | ✅ 0 violations |
| `application` imports no React, `infrastructure`, `features`, `app` or `shared` | ✅ 0 violations (only `domain` and `application`) |
| No browser APIs (`window`, `document`, `localStorage`, `fetch`) in `domain`/`application` | ✅ 0 |
| `infrastructure` depends only on `application` ports and `domain` | ✅ (`browserState` → `AppRepository`, repositories → their ports) |
| `features` never import `@/infrastructure` (except `placeSearch` types) | ✅ Google and the backend are reached through `@/app/maps` and `@/app/backend` |
| `shared` never imports `features` | ✅. `shared/hooks/application.ts` → `@/app/state` is the documented bridge |
| Runtime import cycles | ✅ 0 (204 files) |
| Files nothing imports | ✅ 0 |
| `console.log`, TODO/FIXME in `src` | ✅ none |
| Money or trusted finance in the browser | ✅ removed (D-A104): no ledger, commission or revenue computed client-side |

### Backend (namespace scan of `using Shahm.Modules.X.*` across modules)

| From → To | Via | Assessment |
|---|---|---|
| Accounts → Identity `Contracts`/`Security`, Finance `Contracts`, Tracking `Contracts` | ports | ✅ as designed |
| Identity → Orders `Contracts` | port (`IActiveDeliveryReader`) | ✅ |
| Accounts → **Finance.Domain** (`Wallet`) and **Tracking.Domain** (`CaptainAvailability`) | `CaptainViews.Details` joins in [`CaptainEndpoints.cs`](../../backend/shahm/Modules/Accounts/Features/Captains/CaptainEndpoints.cs) | ⚠️ cross-module entity read. Not covered by the R2 note, which names only Catalogue and Identity reads |
| Finance → **Accounts.Domain** (`Captain`), Tracking → **Accounts.Domain** | EF foreign-key mapping in `WalletConfiguration` and `CaptainAvailabilityConfiguration` | ⚠️ together with the row above: cycles **Accounts ↔ Finance** and **Accounts ↔ Tracking** |
| Accounts → **Identity.Infrastructure** (`SessionStore`) | [`AdminCaptainRegistrationEndpoints.cs`](../../backend/shahm/Modules/Accounts/Features/CaptainRegistration/AdminCaptainRegistrationEndpoints.cs) | ⚠️ another module's infrastructure; should be an Identity `Contracts` port |
| Pricing → Accounts/Catalogue/Identity `Domain`; Accounts → Catalogue.Domain | read joins and FK mapping | ⚠️ documented in [`ARCHITECTURE.md`](../backend/ARCHITECTURE.md) (R2: "a read-only port layer between modules is not built yet") |

## Findings

| # | Severity | Where | Finding | Recommendation | Fixed? |
|---|---|---|---|---|---|
| 1 | High | backend Accounts ↔ Finance/Tracking | Folder-level cycles caused by entity joins plus FK configs | Add read ports (e.g. `Finance.Contracts.IWalletBalanceReader`, `Tracking.Contracts.IAvailabilityReader`) or record a documented exception for read projections. Owner: Yousef | No: backend is out of scope |
| 2 | High | `backend/tests/Architecture/` | Empty: no test enforces module or layer rules | Add NetArchTest-style rules (no `Modules.X.Infrastructure` from another module; `Domain` independent) once #1 and #3 are settled | No |
| 3 | Medium | Accounts → `Identity.Infrastructure.SessionStore` | Bypasses the Identity ports | Expose session revocation via `Identity.Contracts` | No |
| 4 | Medium | `web_frontend/src/application/store.ts` (949 lines) | Over the 800-line soft ceiling | Split by use-case group (orders, accounts, catalogue) under a separate plan; it is the demo store until the Orders slice exists | No: needs a plan |
| 5 | Medium | web merchants, orders, pricing | Still on the browser demo store, not the backend | Planned: move per slice using the `infrastructure/data/api/modules/<feature>` pattern | n/a (by design) |
| 6 | Medium | web ↔ backend contracts | Wallet routes and `GET /admin/tracking` are web-side proposals. Idempotency code names differ (`idempotency_conflict` vs `idempotency_payload_mismatch`) | Settle names in [`proposals/2026-12-06-wallet-location-contracts.md`](../backend/proposals/2026-12-06-wallet-location-contracts.md) | Documented |
| 7 | Low | web domain/application | Exports left unused after browser finance and the simulator were removed: `liveMapPresence`, `commissionRevenue`, `rechargeHeadroom`, `RECHARGE_LIMIT_ERROR` (tests only) | Delete after owner approval (rule 0.3) | Listed |
| 8 | Low | web Google maps | `google.maps.Marker` is deprecated in favour of `AdvancedMarkerElement`, which requires a Map ID | Switch when a Map ID is configured | No |
| 9 | Low | web bundle | One 706 kB chunk (209 kB gzip) | Lazy-load map pages | No |
| 10 | Info | `Modules/Dispatch` empty; `Orders` port stub | Slices 3–5 not started | — | n/a |

**Secrets and configuration:**
- `git grep` for Google, OpenAI and GitHub keys, private keys, Neon/Postgres URLs with passwords and `Password=` connection strings found **no real secret**. The only hits are placeholders in `docs/backend/STAGING_RENDER.md`.
- `appsettings*.json` hold no connection string.
- No `bin/`, `obj/`, `dist/`, `coverage/`, `node_modules/`, `.env` or `tsbuildinfo` files are tracked.
- `VITE_*` values are public by design. The Google key must be a referrer-restricted browser key.

**Conflict markers:** none in tracked sources or docs, after `docs/changes/CHANGELOG.md` was resolved in this task.

## Moves, renames and deletions in this task

No file was moved or renamed for structure. The deletions are owner-requested behaviour removals, listed in the [task record](../changes/2026-12-06-wallet-debit-live-map-web.md):
- the browser ledger;
- simulated location reports;
- the web Captain portal;
- the legacy live-map panels.

## Verification actually run (2026-12-06, local)

- **Web:**
  - `npx tsc --noEmit -p .` is clean.
  - `npx vitest run --coverage`: 779 passed, 2 skipped (49 files).
  - Coverage: statements 94.54%, branches 91.31%, functions 94.85%, lines 96.47%.
  - `npm run build` passes, with the chunk-size warning.
  - `git diff --check` is clean.
- **Backend:** `dotnet build backend/shahm/shahm.csproj` succeeded with 0 warnings and 0 errors.
  - The integration tests were **not run**: they need `SHAHM_TEST_POSTGRES`, a disposable PostgreSQL instance, which is not available on this machine.
- **No lint script** exists in `web_frontend/package.json`; none was added.
