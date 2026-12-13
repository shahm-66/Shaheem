# Frontend documentation

| Client | Project | Docs |
|---|---|---|
| Admin + Merchant web portals (and a simulated Captain phone for demos) | `web_frontend/` — React 18, TypeScript, Vite, Tailwind, Zustand | [`web/`](web/README.md) |
| Captain mobile app | `mobile_frontend/` — Flutter, flutter_bloc, go_router | [`mobile/`](mobile/README.md) → canonical Flutter docs in `mobile_frontend/docs` |

Both clients call the local SHAHM API when their origin is set (`VITE_SHAHM_API_BASE_URL`, `SHAHM_API_BASE_URL`). Without it they say the service is not configured and never fall back to demo data. The web demo (`/demo/*`) and the Flutter debug demo are separate. No hosted API exists. See [`../backend/IMPLEMENTATION_STATUS.md`](../backend/IMPLEMENTATION_STATUS.md).
