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
  - Every failure is a typed `ApiFailure`: `network`, `timeout`, `aborted`, `malformed`, or a `problem` with status, code, field errors, `traceId` and `Retry-After`.
- Each store action runs in one Immer draft and is persisted before subscribers are notified; that is the prototype's unit of work only. Real atomicity, locks and authorization belong to the server ([`../../database/BUSINESS_TRANSACTIONS.md`](../../database/BUSINESS_TRANSACTIONS.md)).
- Persistence: `STORAGE_KEY = shahm-demo-v10`. `migrateAppData` upgrades saved data in place (2026-12-02: drops only the removed `demo.walletThreshold`; orders and ledger untouched). The live site starts empty; `createSeedData` is the test fixture only.
- Demo-only controls live in the demo tools drawer and are labelled as simulation.
