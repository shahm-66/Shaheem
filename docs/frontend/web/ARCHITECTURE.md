# Web architecture

```
src/
  domain/          pure rules (no React/browser): types, money (fils), wallet, commission, cancellation,
                   merchantPrivacy, dispatch, eligibility, orderStatus, regions, geo, time, phone
  application/     use cases over AppData: store.ts (vanilla Zustand + Immer; every action returns Result),
                   walletLedger, dispatchRounds, captainQueries, queries, pricingCopy, dashboard…
  infrastructure/  browserState (localStorage + migrateAppData), session, seed (test fixture), placeSearch
    data/api/            the real SHAHM API: config (origin + /api/v1), errors (Problem Details → ApiFailure),
                         transport (one fetch wrapper), session (role-aware backend session: Admin or Merchant), modules/<feature>/
    data/repositories/   adapters from the API modules to application ports (captainRegistrationReviewRepository, merchantPortalRepository)
  app/             composition root (state.ts, session.ts, backend.ts for the real API), routing
  features/        admin/*, merchant/*, captain/* (simulated phone), orders/ (shared cancel dialog), auth, demo
  shared/          UI kit (components/ui, one component per file), layout, map, hooks
```

- Layering: `domain` ← `application` ← `features`. UI never owns pricing, dispatch, wallet or transition rules.
- **Real API (2026-12-06, [task](../../changes/2026-12-06-frontend-api-integration-and-swagger.md)).** There is one configuration, `VITE_SHAHM_API_BASE_URL`, holding the API **origin only**; `/api/v1` is added once in `infrastructure/data/api/config.ts`. There is one transport and one backend Admin session, composed only in `app/backend.ts`. Features import `@/app/backend`, never `@/infrastructure/data/*`.
  - The demo store and session never call the API, and the API never falls back to demo data. When the variable is unset, the screen states that it is not configured.
  - **One backend session per browser (Slice A, 2026-12-06).** `admin_web` and `merchant_web` share the refresh cookie, so the session holds one user with a role (`admin` or `merchant`). `signIn(…, role)` keeps a token only for the expected role and revokes any other. Signing in as the other role replaces the session. The Admin review screen reads `currentAdmin()`; the live Merchant portal (`/merchant/live`) reads `currentMerchant()`.
  - **Routes (2026-12-07, [task](../../changes/2026-12-07-web-admin-login.md)).** The real and demo areas have separate roots, defined in `app/routes.ts`.
    - **Real:** `/login`, where the Admin signs in with `admin_web`, and `/admin/*`, guarded by `features/auth/RequireBackendAdmin.tsx`.
    - **Demo:** `/demo/login` and `/demo/admin/*`, guarded by the demo `RequireSession`. The demo Merchant portal and the Captain simulator keep their paths, but a missing demo session now goes to `/demo/login`.
    - **Merchant:** `/merchant/connect` and `/merchant/live/*` are unchanged.
    - Every route is declared in `AppRoutes` (`app/App.tsx`), and tests mount that table in a memory router.
    - The shared `LoginForm` takes its sign-in function as a prop, so the real and demo pages use the same form.
  - **Restore outcome (2026-12-07 follow-up).** `BackendSession.restore()` returns `restored`, `absent` or `unavailable`, through the one refresh coordinator. `useBackendRestore` (`app/backend.ts`) is the only restore caller: the real Admin guard, `/login`, the live Merchant guard and `/merchant/connect` all use it. Guards close their area and offer a retry when the server is `unavailable`, and go to sign-in only when the session is `absent`.
  - **Overlapping calls (2026-12-13, [task](../../changes/2026-12-13-query-search-and-sessions.md)).** `session.ts` gives each session an identity and drops late answers as `aborted`. `credentialLock.ts` orders sign-in, refresh and sign-out across tabs. `readCoalescer.ts` shares identical reads in flight and caches nothing. `useAdminRead` and `useMerchantRead` pass an `AbortSignal` to the paged reads.
  - Every failure is a typed `ApiFailure`: `network`, `timeout`, `aborted`, `malformed`, or a `problem` with status, code, field errors, `traceId` and `Retry-After`.
- Each store action runs in one Immer draft and is persisted before subscribers are notified; that is the prototype's unit of work only. Real atomicity, locks and authorization belong to the server ([`../../database/BUSINESS_TRANSACTIONS.md`](../../database/BUSINESS_TRANSACTIONS.md)).
- Persistence: `STORAGE_KEY = shahm-demo-v10`. `migrateAppData` upgrades saved data in place (2026-12-02: drops only the removed `demo.walletThreshold`; orders and ledger untouched). The live site starts empty; `createSeedData` is the test fixture only.
- **Demo passwords are never saved (2026-12-13, [task](../../changes/2026-12-13-password-review-docs-and-diagrams.md)).** A saved account holds only a random `credentialRef`. The password stays in memory in the store (`application/demoCredentials.ts`) until the tab reloads. Afterwards, open the account from «أدوات وحسابات العرض»; the built-in demo Admin can still sign in. Every load and save drops password fields, and the first load cleans data saved by older versions without reading or reusing the old values.
- **Password requests refuse redirects (2026-12-13).** `transport.ts` sends sign-in, Merchant creation and password reset with `redirect: 'error'`, so a `307`/`308` cannot forward the body. The user sees the normal connection error.
- Demo-only controls live in the demo tools drawer and are labelled as simulation.
