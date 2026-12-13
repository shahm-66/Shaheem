# Captain app — integration status (2026-12-13)

The app calls the API only when it is built with `--dart-define=SHAHM_API_BASE_URL=<origin>`. Every path is defined in `StringApi` ([task](../../changes/2026-12-12-flutter-string-api.md)). "Real" below means implemented and tested against the local API contract. **Nothing has been checked on a physical device.**

| Area | Client | Server |
|---|---|---|
| Registration and waiting screen (D-A103) | Real | Local/test. Never mapped under `staging` |
| Sign-in, restore, refresh, sign-out | Real | Local/test |
| Rating on «حسابي» | Real (`GET /captain/profile`) | Local/test |
| Availability and location | Real. Location is sent in the foreground only, every 30 s | Local/test (C1) |
| Private offers and acceptance; active-order recovery | Real. Accept only, no decline | Local/test (C1) |
| «وصلت للمتجر» | Real | Local/test (C2) |
| «تم الاستلام», «بدء التوصيل», «تم تسليم الطلب» | UI only, over placeholders | Not built |
| Exact external destination after pickup; origin label | **Not shown** | In the Captain DTO (R7) |
| Wallet, lifetime statistics, delivery history | UI only, over placeholders | No Captain read |
| Account deletion | UI only | No route (D-P39) |
| Scheduled commitments | Not implemented (F-3) | Not built |
| Push, SignalR, background GPS | Not implemented | Not built |
| Navigation to the merchant | Real. A button opens the Google Maps app; no map in the app and no key (D-A123). Checked on an Android emulator; not on a physical phone | Point comes with the active order |

**Passwords (D-P53, D-A118):** registration applies the new-password rules, sign-in does not. The origin must be `https` outside loopback and `10.0.2.2`. The required symbol is `_` since 2026-12-13; the app has no button that inserts a symbol (D-A122). Sign-in uses the normal text keyboard, so older passwords with «ـ» can be typed or pasted. Keyboard availability was checked on an iOS simulator only ([task](../../changes/2026-12-13-admin-merchant-captain-number-password-ui.md#1-password-fields-d-a122)).

**Running it:** [local runbook](../../backend/LOCAL_DEVELOPMENT.md#flutter-debug-launchers).

History: the 2026-12-02 version of this page described every repository as a placeholder. That run is recorded in [VERIFICATION](../../quality/VERIFICATION.md), and the first server contract notes are in the [R1 record](../../changes/2026-12-04-auth-identity.md#frontend-impact-frontend-folders-were-not-changed).
