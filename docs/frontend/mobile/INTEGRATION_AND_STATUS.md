# Captain app — integration status (2026-12-02)

| Area | Client | Server contract |
|---|---|---|
| Four tabs, Home, Current Order recovery, no notifications feed | Implemented (earlier tasks) | Active-order read missing |
| Offers: accept only, no decline/reject anywhere | **Implemented 2026-12-02** (domain decline command removed; declined history read-only) | Offers list/accept missing |
| «وصلت للمتجر» → «تم الاستلام» (no PIN) → «بدء التوصيل» → «تم تسليم الطلب» | **Arrival implemented 2026-12-02**; PIN already absent | Proposed in [`../../backend/API_CONTRACTS.md`](../../backend/API_CONTRACTS.md) |
| Wallet: one balance, lifetime count + net earnings, 7-day debits | Configured builds read the balance and commission history through the Captain session and use the server's window | `GET /api/v1/captain/wallet` implemented; lifetime statistics read pending |
| Rating on «حسابي» | UI implemented; entity still average+count (adapter rule documented) | Rating read missing (`ratingValue`, `ratedAt`) |
| Scheduled commitments + «بدء الذهاب للاستلام» | **Not implemented** (no read model/screen; F-3) | Proposed command only |
| Push/SignalR hints, GPS reporting, Google Maps keys | Adapters/placeholders | Missing |

Every repository in production wiring is a "not configured" placeholder; no endpoint is invented. Verification of this task: `flutter analyze` → no issues; `flutter test` → **1,070 passed** (baseline 1,079; decline-only tests removed, arrival tests added). No device or simulator run.

> **Backend R1 (2026-12-04):** authentication routes now exist (local/test only). Contract differences that affect this client — username pattern, password minimum, cookie/CSRF or secure-storage refresh, and uniform `invalid_credentials` at sign-in — are listed in [`../../changes/2026-12-04-auth-identity.md`](../../changes/2026-12-04-auth-identity.md#frontend-impact-frontend-folders-were-not-changed). The client is not wired yet.
