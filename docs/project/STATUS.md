# Project status (2026-12-13)

The address of a point tapped on an Admin map now comes from the SHAHM API (D-A124), checked with the real Demo Key on both screens. Relaunch Debug to use it. [Task](../changes/2026-12-13-point-address-lookup.md).

The Captain app no longer contains a map: a button opens Google Maps (D-A123). Stored Google points and addresses have no retention rule yet, which **blocks real orders** (D-P65). [Task](../changes/2026-12-13-google-maps-audit-and-navigation.md).

Every live table now loads ten rows per page from the server (D-A119, [task](../changes/2026-12-13-server-table-pagination.md)). Admin pages also ask the server only for what they show ([task](../changes/2026-12-13-api-efficiency-reads.md)). Search, quotes and sign-in renewal were tightened in an [earlier task](../changes/2026-12-13-query-search-and-sessions.md). Captain and Merchant lists are sorted by name ([task](../changes/2026-12-13-directory-name-order.md)). Captains now have a permanent number, `KP-0001`, and the Merchant page follows the same patterns ([latest task](../changes/2026-12-13-admin-merchant-captain-number-password-ui.md)).

Everything after the last commit on `merge/yousef-omar` is uncommitted. Slice C and R7 are local/test only. Nothing is deployed, and no field trial has run. Per-surface detail: [2026-12-13 record](../changes/2026-12-13-password-review-docs-and-diagrams.md#status-by-surface).

| Component | State | Detail |
|---|---|---|
| Web portals | **Live on the API when configured:** Admin sign-in, dashboard, Merchants, pricing, external Captain request, dispatch queue and private offer, Captain registrations, Captain management, wallets; Merchant portal with immediate orders and cancellation before arrival. **Demo:** a separate area on browser data, which saves no password | [`../frontend/web/IMPLEMENTATION_STATUS.md`](../frontend/web/IMPLEMENTATION_STATUS.md) |
| Captain app | **Real with `SHAHM_API_BASE_URL`:** registration, sign-in and session, rating, availability, foreground location, private offers, active order, arrival. **Placeholders:** steps after arrival, wallet, history, push. Never run on a physical device | [`../frontend/mobile/INTEGRATION_AND_STATUS.md`](../frontend/mobile/INTEGRATION_AND_STATUS.md) |
| Backend | R1–R8 and Slice C1/C2: identity, catalogue, Merchants, pricing, Captain registration, Merchant orders, Captain wallets, private dispatch, arrival, cancellation, external orders. **Not built:** pickup and delivery transitions, completion commission, public rounds, scheduled orders, outbox, realtime. Staging is prepared and rehearsed locally, not deployed | [`../backend/IMPLEMENTATION_STATUS.md`](../backend/IMPLEMENTATION_STATUS.md) |
| Database | 32 tables through `CaptainNumberR8` (ten migrations), local/test databases only. Wider R4.1 design kept beside it | [`../database/README.md`](../database/README.md) |
| Decision status | Passwords: D-P53 and D-A118 implemented. External orders and Slice C: D-A116 and D-A117 implemented locally. **D-P59 stays open:** who pays and who receives the delivery fee | [`../decisions/OPEN_QUESTIONS.md`](../decisions/OPEN_QUESTIONS.md) |

Latest verification: [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md). Not done: commit of the current work, push, deployment, merge to `main`.
