# Web portals (`web_frontend/`)

The Admin and Merchant portals, Arabic-first and RTL. **Live screens** (`/admin/*`, `/merchant/live/*`) use the SHAHM API when `VITE_SHAHM_API_BASE_URL` is set. **The demo** (`/demo/*`, `/merchant/*`, `/captain`) keeps its data in `localStorage`; a Zustand store stands in for the backend there. Rules for agents: [`web_frontend/CLAUDE.md`](../../../web_frontend/CLAUDE.md) (updated 2026-12-02). Quality rules: [`.claude/FRONTEND_QUALITY.md`](../../../.claude/FRONTEND_QUALITY.md).

| File | Content |
|---|---|
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Layers, composition root, persistence and migration |
| [`ADMIN_PORTAL.md`](ADMIN_PORTAL.md) | Admin pages, their files, data sources, actions |
| [`MERCHANT_PORTAL.md`](MERCHANT_PORTAL.md) | Merchant pages, privacy, cancellation |
| [`SHARED_CONTRACTS.md`](SHARED_CONTRACTS.md) | Domain rules shared by both portals (and the Captain simulator) |
| [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md) | Dated changes (newest first), what is still demo-only, follow-ups |

Run (from `web_frontend/`): `npm install`, `npm run dev`, `npm test`, `npm run build`, `npm run coverage`.
