# SHAHM backend diagrams

Reviewed on 2026-12-13 against the [owner decision register](../../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md), source commit `05195c3` plus the Slice C and R7 work, which is committed in `52c4ba0`. The latest edits (D-A123, D-A124) are in `723fcd3`. Open the editable files in draw.io and use the links on **00 START**. [Review record](../../changes/2026-12-13-password-review-docs-and-diagrams.md).

**Colours:** green is implemented (local and test databases only), amber with a dashed border is planned or undecided, grey is reference or history.

| Editable file | Where to start | Scope |
|---|---|---|
| [Database ERD](SHAHM_DATABASE_ERD_2026-12-05_R4_1_AUTH_R1.drawio) | **00 START → R8 catalog** or a module such as **Orders, quotes and assignments** | Six current module views, the exact R8 physical catalog and constraints, the implemented Slice C and external request storage, the R6 snapshot, the two design snapshots and the R4.1 archive. |
| [Backend Class Diagram](SHAHM_BACKEND_CLASS_DIAGRAM_2026-12-05_R4_1_AUTH_R1.drawio) | **00 START → Implemented server architecture and entry points** or a module such as **Orders, quotes and assignments** | ASP.NET Core entry points, all 32 persisted C# types and mappings, the implemented dispatch and external request views, the web boundary, the design snapshots and the R4.1 archive. |
| [Implemented database R1–R8](../../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-13_R8-captain-number.drawio) | The catalog page and **Implemented constraints · index** | Current catalog, generated after applying R1–R8. 32 tables, 237 columns, 64 FKs, 26 UNIQUE constraints/indexes and 68 CHECK constraints. |
| [Implemented database R1–R7](../../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-11_R7-dispatch-external.drawio) | Historical | The catalog before the Captain number: 236 columns, 25 UNIQUE, 67 CHECK. |
| [Implemented database R1–R6](../../database/erd/SHAHM_DATABASE_IMPLEMENTED_R6_05195c3.drawio) | Historical | The catalog before Slice C: 29 tables, 202 columns, 53 FKs, 22 UNIQUE and 51 CHECK. |

## Delivery Areas and governorates, D-A125 (2026-12-14)

- Backend Class Diagram, one label: `CatalogueEndpoints` serves the twelve seeded governorates and the area counts, and the live `/admin/areas` page uses it with `AreaBundleEndpoints`.
- The database change (R9, `reference.governorates.sort_order`) is in the new [R9 ERD](../../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-14_R9-governorates.drawio); the R8 ERD is kept as history.
- Structure checked (XML). Not opened in draw.io. [Task](../../changes/2026-12-14-delivery-areas-governorates-live-integration.md).

## Architecture audit (2026-12-14)

- Backend Class Diagram, two labels: `MerchantOrdering` evaluates orderability (was `PricingEndpoints`), and quotes reuse `MerchantOrdering.EvaluateAsync` (was `EvaluateOrderingAsync`).
- Structure checked (XML). Not opened in draw.io. No database diagram changed. [Task](../../changes/2026-12-14-architecture-separation-audit.md).

## Address of a tapped point, D-A124 (2026-12-13)

- **Class Diagram:** **Implemented backend architecture** has a new `Locations` box. **Admin external delivery · live web screen** shows the endpoint, the Google adapter and the Web parts. **External captain request** and the web boundary name the lookup on both screens.
- **History:** the design snapshot before R7 keeps the old browser lookup.
- **ERD:** unchanged. Nothing is stored; branch points stay in `accounts.merchant_pickup_locations`.
- Structure checked (XML). Not opened in draw.io. [Task](../../changes/2026-12-13-point-address-lookup.md).

## External navigation, D-A123 (2026-12-13)

- **Class Diagram:** the Captain box on **Orders → Dispatch → Captain** shows external Google Maps navigation. The web boundary names the refused-key fallback.
- **History:** `PickupRouteDto`, `GetPickupRouteHandler` and `GoogleMapsFlutterSdk` appear only on R4.1 archive pages. They were never built and D-A123 supersedes them.
- **ERD:** unchanged. The pickup, order and location tables are reused.
- Structure checked (XML). Not opened in draw.io. [Task](../../changes/2026-12-13-google-maps-audit-and-navigation.md).

## Captain number, R8 (2026-12-13)

- **ERD:** the catalog and constraint pages come from a database migrated to R8. The only difference from R7 is `accounts.captains.captain_number` with its check and unique index. The Captains page shows when a number is issued.
- **Class Diagram:** `Captain.CaptainNumber`, the `CaptainNumbers` formatter, the split Merchant endpoint classes and the create/rename gate.
- **Category:** current pages use `category_code`. `category_id` appears only where the R4.1 design is compared or archived.
- The sections below describe earlier reviews. Where they call R7 current, R8 replaces it.
- Structure checked (XML, IDs, connectors, page links). Not opened in draw.io. [Task](../../changes/2026-12-13-admin-merchant-captain-number-password-ui.md).

## Reconciliation with Slice C and R7 (2026-12-13)

- **Updated in the ERD:** the physical catalog and constraint tabs (now R7), the Orders and Captains modules, the R4.1 comparison, and the external request and dispatch tabs, which changed from planned to implemented.
- **Updated in the Class Diagram:** architecture, Identity, platform, Captains, Orders, the comparison, the external request and dispatch tabs, the live external delivery screen and the web boundary (live `/admin/dispatch`, demo storage without passwords, refused redirects).
- **Still planned, and marked so:** `order_assignments.end_reason` (in no migration), public rounds and batches (D-P46), the commission snapshot (D-P47), Admin cancellation and post-delivery correction (D-P48), scheduled commitments (D-P49).
- **Still open:** D-P59, for both who pays and who receives the delivery fee.
- **Kept as history:** the R6 catalog tabs, and the Slice C and external request designs as they stood before the implementation («Design snapshot · …»).
- **Verification:** every module page was compared with the R7 catalog: 32 tables and 64 FK names in both workbooks, and all column names. XML, cell ids, connector ends and page links are valid. The changed pages were rendered in local Chrome with a simple renderer to check text fit and layout. They were not opened in draw.io itself.

## D-A119 server pagination (2026-12-13)

The **00 START** links open the views for all live tables. The Class Diagram shows the request, the checks, the page response and the one exception (offer candidates, ranked in PostgreSQL before the page is cut). The editable ERD shows the existing tables and the sort columns these reads use. The generated physical catalog stays accurate because D-A119 requires no schema migration. Both views show the approved account order: name, then ID ([record](../../changes/2026-12-13-directory-name-order.md)). [Decision and study](../../changes/2026-12-13-server-table-pagination.md).

## Admin Captain management (2026-12-13)

From **00 START** open **Live Admin Captain management** in the Class Diagram: the live page, its port, the Admin routes it calls and the reserved actions (amber). The architecture, dispatch and web boundary tabs also name the new eligibility read or the Captains list. The ERD did not change, because the schema did not. [Task](../../changes/2026-12-13-admin-captain-management.md).

## Reconciliation after review (R6, 2026-12-11)

This section and the 2026-12-11 review below describe the R6 state. Slice C and R7 were implemented later that day; the section above is current.

- **Catalogue:** `accounts.merchants.category_code` is nullable `varchar(40)` and refers to `reference.merchant_categories.code`. The current diagrams show `Merchant.CategoryCode` and the four-field `MerchantCategory`.
- **Orders:** the current module views include `DeliveryQuote`, the unique order reference to `quote_id`, the independent pickup FK, and the implemented `OrderAssignment` fields and active-order index.
- **Current scope:** `00 START` opens the six current module views, including Identity support tables, Captain registration, pricing, and Finance. The tab **R4.1 → R6 · design reconciliation** lists the additional R6 tables and the R4.1 proposals outside the current schema. The R4.1 and earlier migration tabs are accessible from the archive index.
- **Verification:** EF Core metadata from the compiled source and the PostgreSQL catalog agreed on all 29 mapped tables, 202 column names and nullability flags, and 53 FK names. The physical diagram also carries all 73 UNIQUE/CHECK definitions. The implementation baseline is source commit `05195c3`.

## 2026-12-11 review

- **Implemented Finance R6.** D-A109 allows signed balances, removes the 5 JOD business ceiling, and sets wallet eligibility for new work to `balance_fils > -1000`. D-A110 makes `finance.wallet_recharges.transfer_method` nullable and adds live Admin recharge and debit controls. Debits require a reason. The class view traces the port, repository and HTTP adapter, the idempotent command and the exact receipt. The ERD shows the recharge confirmer FK and the Captain → profile → Identity chain. Finance provides `ICaptainWorkEligibility`; dispatch and acceptance still need to call it.
- **Implemented Orders R4.** The diagram uses the actual FK `pickup_location_id → accounts.merchant_pickup_locations.id`, with a separate `merchant_id` FK. The Merchant create flow already records an immediate order in `pending_dispatch`. Captain detail reads require an existing active assignment. No route writes one today.
- **Approved external request, planned R7 (D-A114).** Six proposed columns extend `orders.orders`, with no new table or FK. The live screen previews directory and pricing data. It cannot issue a real quote or persist an order. The demo can create and route simulated orders. D-A116 approves the field limits, quote issuer check, owning-branch visibility, origin labels and access to the external destination after pickup. D-P59 stays open for the delivery-fee payer and recipient. See the [feature spec](../../project/features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md).
- **Approved local Slice C (D-A117).** The tabs show the two-minute private offer, expiry, locked eligibility and assignment, foreground GPS and active-order recovery. C2 adds first arrival and own-branch cancellation on the shared order lock. The [approved Slice C plan](../../changes/2026-12-07-slice-c-plan.md) uses the R6 baseline and leaves the Slice C migration number unassigned.
- **Implemented web scope (D-A111–D-A115).** The Web Admin and Demo tab covers the Admin navigation, demo Distribution Center, Captain presenter simulator, shared Merchant pickup picker and separate external-request flows. The real Admin tracking endpoint remains deferred.

This revision updates the editable diagrams and their indexes. It does not change application code, migrations, decisions or deployment.

## Live Admin Merchant management (2026-12-08)

Open either editable file at **00 START** and follow the **Merchant, catalogue and pricing** or focused **Admin Merchant** links. Its focused R4 view shows the tables and query projections used by the live directory, branch orders and price-copy history. The Class Diagram’s implemented commands and reads views show the current React wiring, C# endpoints, DTOs, Orders read port and pricing contracts. Earlier R1, R2, R3 and R4.1 pages describe their dated baselines or proposed designs.

Use the [implementation and review record](../../changes/2026-12-08-admin-merchant-management.md) for current behaviour and the [screenshot study](../../changes/2026-12-08-admin-merchant-design-review.md) for the original plan. The [R4 catalog](../../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R4-orders.drawio) keeps that historical baseline.

## Admin external delivery preview (2026-12-08)

From the **Live and Demo web flows** tab open **Admin external delivery · live web screen**. Since R7 the screen asks for a server quote and creates the order; the earlier preview is kept as a design snapshot. The R4 Admin Merchant ERD view notes the reused tables. Follow the [review and scope record](../../changes/2026-12-08-omar-web-interface-integration.md) for the remaining service work.

## Merchant price copy (implemented UI and review, 2026-12-08)

Open the **Merchant price copy · implementation and review** tab in the Class Diagram. The view shows the live preview and confirmation components alongside the implemented backend commands. It documents the reviewed target, the warning based on the last pricing-table read, the reply checks for the active dialog and ownership of the pending retry key. The focused Admin Merchant ERD documents the current write scope. See the [implementation and review record](../../changes/2026-12-08-merchant-price-copy-design.md).

## Delivery areas demo UI (D-A107, 2026-12-08)

Open the **Delivery areas · demo UI (D-A107)** tab in the Class Diagram. The view shows the single top-level add action, the bundle review and the row-level edit, subdivision and status actions. It links to the existing R2 Catalogue classes for the separate Admin API. The delivery-area tables and relationships are covered by the current ERD. [Implementation and review record](../../changes/2026-12-08-delivery-areas-top-level-add.md).

## Login brand (D-A108)

Open the **Login brand · implemented UI (D-A108)** tab in the Class Diagram. The class view traces the shared title and tagline through the desktop and mobile presentations on both web login entries. [Review record](../../changes/2026-12-08-login-brand-delivery.md).

## Captain wallet and work eligibility (D-A109)

From **00 START** open **Live wallet controls** (Class Diagram) or **Wallet storage and work eligibility** (ERD). See the [R5 policy and verification](../../changes/2026-12-09-captain-wallet-policy.md#codex-final-verification-2026-12-09), [R6 write controls](../../changes/2026-12-09-admin-wallet-write-controls.md) and [physical R6 ERD](../../database/erd/SHAHM_DATABASE_IMPLEMENTED_R6_05195c3.drawio).

## Admin commission settings (2026-12-09)

Open the **Admin commission settings · read-only web card** tab in the Class Diagram. The view shows how `LiveAdminSettingsPage` renders `LiveCommissionSettingsSection`, with the shared settings UI and the commission and money helpers used for the fixed example. Its Finance link opens the target design. [Implementation and review record](../../changes/2026-12-09-admin-commission-settings.md#codex-review-and-diagram-alignment).

## Archived target design and historical implementation

- R4.1 ERD describes 32 proposed storage tables, six derived read models, 305 fields including read-model fields, and 63 target foreign-key relationships. Use the [R4.1 schema and data reference](../../../backend/shahm/docs/01_ERD_R4_1.md) for structures and constraints. The embedded Auth R1 page reproduces the [implemented R1 ERD](../../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-04_R1-auth.drawio) generated from the migrated database catalog. The [physical R6 catalog](../../database/erd/SHAHM_DATABASE_IMPLEMENTED_R6_05195c3.drawio) and its constraint tabs are also available from **00 START**. See [`SCHEMA.md`](../../database/SCHEMA.md) for the dated migration scopes.
- The R4.1 Class Diagram contains 440 target types, 573 target relationships and 80 proposed REST operations. Use the [class catalog](../../../backend/shahm/docs/reference/CLASS_CATALOG.md), [proposed API catalog](../../../backend/shahm/docs/reference/API_CATALOG.md), and [implemented API contract](../API_CONTRACTS.md) for the appropriate scope.
- The Auth R1 C# view is a focused source view. It shows endpoint registration, session handling, Admin commands and the Staging gate. Read the [Staging runbook](../STAGING_RENDER.md) for current deployment status and operator settings.
- D-P44 and D-P45 remain open for the product; D-P53 was approved on 2026-12-12. The fixed monthly session and temporary credential settings do not settle those decisions. The R1 username reservation table is present in the migration. The offline Admin bootstrap writes one reservation in every profile, and Captain renames reserve the new name. HTTP Captain creation in Staging needs the separate provisioning authorization, and HTTP Merchant creation is never mapped in Staging.

The physical migration and the checksummed R3/R4.1 packages remain historical source material. Use the [change record](../../changes/2026-12-05-backend-diagrams.md) for the scope and verification of this documentation revision, and the [R2 implementation record](../../changes/2026-12-05-backend-implementation-r2.md) for page 126 and the R2 ERD.

## Admin external captain request (D-A114 and D-A116, implemented locally)

From **00 START** open **External captain request · R7 implemented** in the Class Diagram, or **External captain request · R7 implemented storage** in the ERD. Amber marks what must be decided before real use.
- **Class view:** the live web screen, `AdminExternalOrderEndpoints` with its validation, `DeliveryQuoteIssuer` and the shared dispatch queue.
- **ERD view:** `orders.orders` with the six R7 columns and checks. R7 itself adds no table and no FK.
- [Feature spec](../../project/features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md) · [2026-12-11 decisions](../../changes/2026-12-11-r7-slice-c-decisions.md).

## Slice C private offers, arrival and cancellation (D-A117)

Implemented on 2026-12-11 (local/test). From **00 START** open **Dispatch and assignments · implemented storage** in the ERD, or **Orders → Dispatch → Captain · Slice C implemented** in the Class Diagram. [Implementation](../../changes/2026-12-11-slice-c-r7-implementation.md) · [review fixes](../../changes/2026-12-12-slice-c-r7-review-fixes.md) · [original plan](../../changes/2026-12-07-slice-c-plan.md).
