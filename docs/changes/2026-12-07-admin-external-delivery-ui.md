# 2026-12-07 — Admin external delivery: backend domain model + Admin web screen

**Source:** owner prompt "SHAHM_Admin_External_Delivery_Models_and_Admin_Web_UI_Only_EN" (2026-12-07).
**Decision:** D-A107 ([register §1.10](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md)).
**Scope:** backend domain model and Admin web UI only. No API, service, EF mapping, migration, dispatch, finance, map, Merchant web or Flutter change. Not committed, not pushed and not deployed.

## What the audit found (Phase 0)

- **No backend `Order` model existed.** `Modules/Orders` had only the `ICaptainActiveDeliveryReader` port and a stub; `orders.orders` is a *proposed* table in [`../database/DATA_DICTIONARY.md`](../database/DATA_DICTIONARY.md).
- **A Merchant is one branch** with one pickup point (D-A94: `Merchant` + `MerchantPickupLocation`). The "Merchant → Branch" selection therefore resolves to one branch per Merchant.
- **Zones are catalogue areas** (D-A94, no geofences), and the fee is `MerchantAreaPrice` per Merchant and area (D-A95). The designed order carries `destination_area_id`; there are no customer coordinates.
- **Existing authorized reads are already on the server:**
  - `GET /admin/merchants` returns `AdminMerchantDto`, including the pickup area and coordinates.
  - `GET /admin/merchants/{id}/pricing` returns each destination with coverage, fee and `orderable`.
  - The web had no adapter for these reads.
- **Gaps in the designed order:** no origin field, no free-text destination, and no Admin zone-review actor or time.
- **No route creates an order.** Order creation and listing therefore cannot be connected in this task.

## Backend (domain model only)

All changes are in new files under `backend/shahm/Modules/Orders/Domain/`. No existing file changed.

- **`Order.cs`:**
  - **`OrderOrigin`:** `MerchantPortal = 0` (the default, so older records keep their meaning) and `AdminExternal = 1`.
  - **`OrderStatuses`:** exactly the documented status set; no new status.
  - **`Order`:** the creation-time fields of the designed `orders.orders`, plus:
    - `Origin`;
    - `DestinationAddressText`, which is provider-neutral;
    - `ZoneReviewedByUserId` / `ZoneReviewedAt`, the reviewing Admin and the UTC time.
  - The creating Admin is the existing `CreatedByUserId`. There is no Merchant validation field and no customer aggregate.
- **`AdminExternalOrderRules.cs`:** field rules for an Admin external order:
  - the destination text is required (≤ 500 characters);
  - the zone review is required;
  - the phone is optional but, when given, must be 10 digits;
  - the notes are at most 1000 characters.

The model is **not mapped**: there is no `IEntityTypeConfiguration`, so the EF model and the database are unchanged.

## Web (Admin)

- **Entry:** «إنشاء توصيل خارجي» in the Orders page header, which opens `/admin/orders/external/new`. No new sidebar item.
- **Files:**
  - Port and pure rules: `application/externalDelivery.ts`.
  - API: `infrastructure/data/api/modules/merchants/adminMerchantsApi.ts`.
  - Repository: `infrastructure/data/repositories/externalDeliveryDirectoryRepository.ts`.
  - Wiring: `merchantDirectory` in `app/backend.ts`.
  - UI: `features/admin/external-delivery/` (page, form, sections A–D, review summary and data hook).
- **Sections:**
  - **A. Merchant and branch:**
    - The Merchant is chosen from the server list, with a search box. Inactive Merchants and Merchants without a pickup point are listed but cannot be chosen, and the reason is shown.
    - The branch is the Merchant's single pickup point, shown read-only.
    - The pickup address shows the area label from the server and the stored coordinates.
  - **B. Customer destination:**
    - Fields: locality (required), street (optional), building or description (required).
    - There is no map; the hint says Google search comes in a later, separately approved phase.
  - **C. Delivery-zone review (Admin only):**
    - The Admin chooses one of this Merchant's configured destinations. Only orderable ones can be chosen; the others show their reason.
    - The Admin then ticks «راجعتُ عنوان العميل…».
    - The status reads «اختيار يدوي من الإدارة» next to «تحقق الخادم: بانتظار الربط». It never shows a "validated" badge.
  - **D. Customer:** optional phone (07 + 10 digits when given) and optional delivery notes. There is no name field.
  - **E. Review and price:**
    - A summary of what was entered.
    - The fee is shown only from the server's active price for the chosen area. Otherwise the summary says «سيُؤكَّد سعر التوصيل بعد ربط الخادم».
  - **F. Actions:**
    - «إلغاء» returns to the Orders page.
    - «التحقق من المدخلات» runs the local checks and focuses the first invalid field.
    - «إنشاء الطلب» is **disabled**, with its reason shown, because no creation route exists.
- **States:**
  - **API not configured:** the whole form is shown with a "not connected" notice and empty selects, never sample Merchants.
  - **API configured:** the screen sits behind `BackendAdminGate`, which handles loading, failure with retry, and the empty list.
- **List badge (§6.3):** not added. The demo order list has no origin, and no server read returns orders yet.

## Pending (not in this task)

- **Server route that creates an Admin external order:**
  - It must check the pickup on the server and record the snapshots.
  - It must take the fee from `MerchantAreaPrice`.
  - It must record the origin and the reviewing Admin and time.
  - Proposal shape: [`../../SHAHM-External-Delivery-Review.md`](../../SHAHM-External-Delivery-Review.md).
- **Persistence:**
  - Columns to add to `orders.orders`: `origin`, `destination_address_text`, `zone_reviewed_by_user_id` and `zone_reviewed_at`.
  - Also needed: an EF configuration and a migration, all in the Orders slice.
- **Order list:** an Admin orders read on the server, which would then allow the «Admin External» badge.

## Verification

- **Backend:** `dotnet build backend/shahm/shahm.csproj` succeeded with 0 warnings and 0 errors. No backend unit-test project has sources (`backend/tests/Unit` holds only build output), so no backend tests were run.
- **Web:**
  - `npx tsc --noEmit -p .` is clean.
  - `npx vitest run --coverage`: 802 passed, 2 skipped (51 files). Coverage: statements 94.42%, branches 91.27%, functions 95.13%, lines 96.29%; the floors hold.
  - New tests: 10 unit tests (`tests/unit/application/external-delivery-2026-12-07.test.ts`) and 8 component tests (`tests/unit/features/external-delivery-2026-12-07.test.tsx`).
  - `npm run build` passes, with the existing chunk-size warning.
  - `git diff --check` is clean.
  - There is no lint script.
