# SHAHM backend diagrams

Reviewed 2026-12-05 against the [project conversation](https://chatgpt.com/s/cx_6b13fc20a7e88191924234057a56680b), the [owner decision register](../../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md), and the current source at baseline 488c579 plus local Staging changes.

| Editable diagram | Where to start | Scope |
|---|---|---|
| [Database ERD](SHAHM_DATABASE_ERD_2026-12-05_R4_1_AUTH_R1.drawio) | 00 START, then 12 Auth R1 scope or 01 MASTER | The R4.1 target schema plus a dedicated view of the 16 tables actually created by AuthIdentityR1. |
| [Backend Class Diagram](SHAHM_BACKEND_CLASS_DIAGRAM_2026-12-05_R4_1_AUTH_R1.drawio) | 00 START, then Auth R1 current C# implementation, "R2 · current C# implementation (2026-12-05)", the last page "R3 · Captain registration (2026-12-06)" (D-A103; added in this file, well-formed XML, not opened in draw.io during that task), or 01 Architecture | The full R4.1 target UML, external integration views and proposed API surface, plus a focused view of the existing Auth R1 classes and the locally prepared Staging gate. Page 126 (appended 2026-12-05) shows the R2 Catalogue, Merchant, Pricing and Captain classes: 26 classes, 12 relationships. Pages 1–125 are unchanged. |
| [Implemented database R1 + R2 + R3](../../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R3-captain-registration.drawio) | One page | Generated on 2026-12-06 from a database migrated to `CaptainRegistrationR3`: 24 tables, 153 columns, 37 FKs (all RESTRICT); adds `accounts.captain_registration_requests` (D-A103). |
| [Implemented database R1 + R2](../../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-05_R2-catalogue.drawio) | One page | Generated from a database migrated to `CatalogueMerchantsPricingR2`: 23 tables, 142 columns, 35 FKs (all RESTRICT). The R4.1 ERD above is not regenerated; its Auth R1 page stays the dated R1 view. |

Open the .drawio files in draw.io. The diagram contents pages link to the relevant views.

## Live Admin Merchant management (2026-12-08)

Open both editable files at **00 START** and follow the **Admin Merchants** links. The ERD has 16 pages. Its focused R4 view shows the tables and query projections used by the live directory, branch orders and price-copy history. The Class Diagram’s implemented commands and reads views show the current React wiring, C# endpoints, DTOs, Orders read port and pricing contracts. Earlier R1, R2, R3 and R4.1 pages describe their dated baselines or proposed designs.

Use the [implementation and review record](../../changes/2026-12-08-admin-merchant-management.md) for current behaviour and the [screenshot study](../../changes/2026-12-08-admin-merchant-design-review.md) for the original plan. The [catalog-generated implemented R4 ERD](../../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-06_R4-orders.drawio) remains the physical baseline.

## Admin external delivery preview (2026-12-08)

From **00 START** open **Admin external delivery · web preview**. The view shows the new Admin screen and its existing Merchant directory and pricing reads. The R4 Admin Merchant ERD view notes the reused tables. Follow the [review and scope record](../../changes/2026-12-08-omar-web-interface-integration.md) for the remaining service work.

## Merchant price copy (implemented UI and review, 2026-12-08)

From **00 START** open **Merchant price copy · implementation and review**. The view shows the live preview and confirmation components alongside the implemented backend commands. It documents the reviewed target, the warning based on the last pricing-table read, the reply checks for the active dialog and ownership of the pending retry key. The focused Admin Merchant ERD documents the current write scope. See the [implementation and review record](../../changes/2026-12-08-merchant-price-copy-design.md).

## Delivery areas demo UI (D-A107, 2026-12-08)

From **00 START** open **Delivery areas · demo UI (D-A107)**. The view shows the single top-level add action, the bundle review and the row-level edit, subdivision and status actions. It links to the existing R2 Catalogue classes for the separate Admin API. The delivery-area tables and relationships are covered by the current ERD. [Implementation and review record](../../changes/2026-12-08-delivery-areas-top-level-add.md).

## Login brand (D-A108)

From **00 START** open **Login brand · implemented UI (D-A108)**. The class view traces the shared title and tagline through the desktop and mobile presentations on both web login entries. [Review record](../../changes/2026-12-08-login-brand-delivery.md).

## Captain wallet and work eligibility (D-A109)

From **00 START** open **Captain wallet · R5 implementation and review** or **Captain wallet · R5 implemented storage**. They show the read-only Admin UI, Finance commands and two R5 tables. The work rule is implemented in Finance, with dispatch wiring still planned. The class view shows the exact amount converter, the OpenAPI schema and exact signed balance fields in reads and receipts. [Physical R5 ERD](../../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-09_R5-finance-wallet.drawio) · [Final verification](../../changes/2026-12-09-captain-wallet-policy.md#codex-final-verification-2026-12-09).

## Admin commission settings (2026-12-09)

From **00 START** open **Admin commission settings · read-only web card**. The view shows how `LiveAdminSettingsPage` renders `LiveCommissionSettingsSection`, with the shared settings UI and the commission and money helpers used for the fixed example. Its Finance link opens the target design. [Implementation and review record](../../changes/2026-12-09-admin-commission-settings.md#codex-review-and-diagram-alignment).

## Target design and implemented scope

- R4.1 ERD describes 32 proposed storage tables, six derived read models, 305 fields including read-model fields, and 63 target foreign-key relationships. Use the [R4.1 schema and data reference](../../../backend/shahm/docs/01_ERD_R4_1.md) for structures and constraints. The embedded Auth R1 page reproduces the [implemented R1 ERD](../../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-04_R1-auth.drawio) generated from the migrated database catalog. The current implemented schema (R1 + R2) is the separate [R2 diagram](../../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-05_R2-catalogue.drawio); see [`SCHEMA.md`](../../database/SCHEMA.md#implemented-subset--migration-cataloguemerchantspricingr2-2026-12-05-localtest).
- The R4.1 Class Diagram contains 440 target types, 573 target relationships and 80 proposed REST operations. Use the [class catalog](../../../backend/shahm/docs/reference/CLASS_CATALOG.md), [proposed API catalog](../../../backend/shahm/docs/reference/API_CATALOG.md), and [implemented API contract](../API_CONTRACTS.md) for the appropriate scope.
- The Auth R1 C# view is a focused source view. It shows endpoint registration, session handling, Admin commands and the Staging gate. Read the [Staging runbook](../STAGING_RENDER.md) for current deployment status and operator settings.
- D-P44, D-P45 and D-P53 remain open for the product. The fixed monthly session and temporary credential settings do not settle those decisions. The R1 username reservation table is present in the migration. The offline Admin bootstrap writes one reservation in every profile, and Captain renames reserve the new name. HTTP Captain creation in Staging needs the separate provisioning authorization, and HTTP Merchant creation is never mapped in Staging.

The physical migration and the checksummed R3/R4.1 packages remain historical source material. Use the [change record](../../changes/2026-12-05-backend-diagrams.md) for the scope and verification of this documentation revision, and the [R2 implementation record](../../changes/2026-12-05-backend-implementation-r2.md) for page 126 and the R2 ERD.

## Admin external captain request (D-A114, planned)

From **00 START** open **External captain request · planned design (D-A114)** in the Class Diagram, or **External captain request · planned storage (D-A114)** in the ERD. Both are design only: dashed amber means planned, solid green means implemented R4.
- **Class view:** the web screen, planned `AdminExternalOrderEndpoints`, `AdminExternalOrderRules`, the planned `Order` members, the shared quote issuer and the dispatch handoff.
- **ERD view:** the R4 `orders.orders` with the planned R7 columns and checks. The view adds no new table and no new FK.
- Added by script on 2026-12-09. XML checked as well-formed; not opened in draw.io.
- [Feature spec](../../project/features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md) · [Task record](../../changes/2026-12-09-external-captain-request-design.md).
