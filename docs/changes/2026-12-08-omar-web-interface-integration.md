# 2026-12-08 — Selective web interface integration from Omar

The owner requested frontend changes only, after checking the designs, project conventions and compatibility with Yousef's work. The source is Omar's GitHub branch `Omar-Shaheem` at `56655d8c5bec8de7b01e5646f33c48fb56608730`, verified with `git ls-remote`. The destination is `merge/yousef-omar` at `d8dd73a`. The common ancestor is `7b78b18d`. The implementation is a working-tree change.

## Sources and precedence

Reviewed the four documentation roots (`docs/`, `backend/shahm/docs/`, `web_frontend/docs/` and `mobile_frontend/docs/`), the web quality rules, the current approval register and API contracts, the editable class and ERD views, and the [earlier selective integration](2026-12-06-selective-web-integration-omar.md). Conversation sources included the current owner chat, available SHAHM Codex chats, the saved 2026-12-02 conversation handoff, and the separate record of Yousef's requests. The original ChatGPT SHAHM project was unavailable through the chat connector. The source branch's documentation was reviewed as evidence of Omar's design, and its proposed decisions were not registered as owner approvals.

In particular, Omar's register uses D-A104–D-A106 for wallet, tracking, and removal of the Captain simulator. Yousef's register already assigns those numbers to quote fees, goods amounts, and display numbers. Omar's external-delivery entries D-A107/D-A108 were reviewed as source-branch requirements. The port is an Admin review screen and does not activate those proposals as server policy.

## Findings by change

| Source feature | Outcome on Yousef's branch |
|---|---|
| External delivery form, `a778b10` through `56655d8` | **Adapted and integrated as a review-only Admin screen.** The dashboard links to `/admin/orders/external/new` under the existing real Admin guard. Search uses the current bounded Merchant directory, and the fee comes from the currently selected branch's existing pricing read. The original form structure, location choice, manual zone review, empty/error states and optional customer fields were retained. There is no send or write action. |
| Google Maps and Places | **Adapted only for the external preview.** Shared location search keeps Photon as its default. This preview can use a configured Google browser key or show an unavailable state. It discards stale selection results and requires explicit selection. Existing Merchant and demo maps keep their providers. One Google type-only development package was copied from Omar's lockfile and its checksum was verified. |
| Existing filters for merchants with priced areas | Already ported in the earlier selective integration. Covered by the current web suite. |
| Single-step price copy | Deferred. The source resets coverage, removes target-only prices and bypasses the preview, conflicting with D-A95 and the implemented price-copy contract. |
| Make the delivery-zone bundle the only add action and add its custom button variant | Deferred. The earlier review confirmed that the current documented catalogue retains single add, edit and subdivision actions. |
| Login DELIVERY lockup and replacement session gate | Deferred. The approved title still needs confirmation. Replacing the route tree and gate would remove the real Admin and Merchant paths and reintroduce an inline sign-in. The existing brand test exposes the discrepancy. |
| Wallet, manual debit, commission and live location screens | Deferred. Source screens rely on proposed wallet/tracking reads and writes and change the existing demo ledger, commission and tracking behaviour. Their rules need reconciliation with D-A84, D-A85, D-A96 and the current API. |
| Captain sidebar group and removal of the web Captain simulator | Deferred. The real shell currently exposes Captain registration review and has no real Captain list screen. The demo list deliberately does not link to the real review queue. Source code also deletes the existing simulator and demo sign-in path. |
| Source backend Order classes and workspace files | Excluded. Omar's standalone Order model predates Yousef's implemented R4 Order entity. The frontend reuses that branch's current read contracts. No database migration, duplicate frontend, tooling or deploy configuration was imported. |

## Review outcomes on merge/yousef-omar

Updated on 2026-12-09. The source comparison table above records the initial pass.

| Topic | Adopted and verified scope | Diagram / decision |
|---|---|---|
| External delivery | Protected review screen with Merchant directory and price reads. Optional Google configuration scoped to the preview. | [External delivery class and storage views](../backend/diagrams/README.md#admin-external-delivery-preview-2026-12-08) |
| Price copy | Yousef chose an expandable review using the existing D-A95 preview, fill-missing/overwrite modes and separate coverage rules. Claude implemented it and Codex closed review. | [D-A95 UI and review record](2026-12-08-merchant-price-copy-design.md) · [Class view](../backend/diagrams/README.md#merchant-price-copy-implemented-ui-and-review-2026-12-08) |
| Delivery areas | Yousef approved one top-level bundle action in the demo. Row edits and new subdivisions continue through `ZoneDialog`. | [D-A107](2026-12-08-delivery-areas-top-level-add.md) · [Class view](../backend/diagrams/README.md#delivery-areas-demo-ui-d-a107-2026-12-08) |
| Login | Yousef approved DELIVERY under the logo with the existing dark green on both login entries. Session routing remains the integrated Admin/Merchant design. | [D-A108](2026-12-08-login-brand-delivery.md) · [Class view](../backend/diagrams/README.md#login-brand-d-a108) |
| Wallet | Yousef approved recharge above 5 JOD and manual debit into negative balance, with strict new-work threshold below. **Adopted 2026-12-09 (D-A110):** Omar's recharge/debit dialog is wired to the live `/admin/wallets` without his 5 JOD cap, balance-capped debit or zero-balance disable; recharge is amount only, debit adds a required reason. [Task record](2026-12-09-admin-wallet-write-controls.md). | [D-A109](2026-12-09-captain-wallet-policy.md) · [Class and ERD design](../backend/diagrams/README.md#captain-wallet-and-work-eligibility-d-a109) |
| Distribution Center | **Adopted 2026-12-09 (D-A111):** Omar's `c2871ef` three-column layout on the demo `/demo/admin/dispatch` (waiting orders folded into «بحاجة لتدخل الإدارة», no KPI cards or rounds banner), plus the demo dashboard's removal of «توزيع يدوي» from `56655d8`. Omar's «طلب كابتن خارجي» demo link was not taken. Source limited to work up to `ee52226`. [Task record](2026-12-09-omar-dispatch-layout.md). | [D-A111](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md) |
| Captain navigation | **Adopted 2026-12-09 (D-A112, option A):** Omar's `ba0687e` collapsible sidebar group. Real shell groups «طلبات تسجيل الكباتن» + «محافظ الكباتن»; demo shell groups «قائمة الكباتن» + «محافظ الكباتن». Omar's mix of the demo list with the real queue was not taken. The Captain simulator removal stays deferred. [Task record](2026-12-09-omar-captains-nav-group.md). | [D-A112](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md) |
| Remaining items | **Decided 2026-12-09 (D-A113):** Captain simulator kept, demo panel lists Admin/Merchant only plus «محاكي الكابتن (للعرض)» (Omar's sign-in refusal and session purge not taken); Google pickup map on live and demo Merchant forms with OSM fallback; live map deferred (needs `GET /admin/tracking`); demo money unchanged. Skipped: docker-compose, backend Order classes, one-step price copy, already-adopted external-delivery split, `tools/refine-*`, stale Arabic doc. [Task record](2026-12-09-omar-remaining-features.md). | [D-A113](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md) |
| «طلب كابتن خارجي» | **Entry points added 2026-12-09:** a live sidebar item and the renamed dashboard button open the review-only screen. Omar's `ee52226` version never created an order (submit disabled, no server service), and his demo links pointed to the live route, so no demo route was added. [Task record](2026-12-09-omar-remaining-features.md). | — |

The tracking item stays deferred under D-A113 §4; Captain navigation is adopted above (D-A112). The wallet threshold in D-A109 requires a balance strictly above −1.000 JOD to take new work.

## Interfaces and data

- Browser session: the existing Admin guard and API transport. No second sign-in or new role.
- Reads: `GET /api/v1/admin/merchants/directory` and `GET /api/v1/admin/merchants/{merchantId}/pricing`. Physical tables are the existing branch, pickup, catalogue, coverage and price rows.
- Client drafts are in memory. The map provider only receives place-search queries and geocoding requests when the user interacts with it. Customer phone and notes stay within the form.
- The summary labels the current configured fee. The customer point and zone selection do not infer geographical containment, fix a price, create an order, write dispatch or calculate a payout. Order creation and server financial rules need separate implementation.
- The [editable class diagram](../backend/diagrams/SHAHM_BACKEND_CLASS_DIAGRAM_2026-12-05_R4_1_AUTH_R1.drawio) adds a web preview view. The [editable ERD](../backend/diagrams/SHAHM_DATABASE_ERD_2026-12-05_R4_1_AUTH_R1.drawio) notes the existing read dependencies. The new diagram nodes were checked structurally as XML, including page links, card bounds and connector targets. They were not opened in draw.io.

The [Admin portal docs](../frontend/web/ADMIN_PORTAL.md) describe the current route. Test commands and observed results are in the [verification log](../quality/VERIFICATION.md).
