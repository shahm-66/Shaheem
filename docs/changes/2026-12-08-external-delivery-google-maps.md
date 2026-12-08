# 2026-12-08 — Admin external delivery: Google Maps destination, Merchant selector, honest money

**Source:** owner spec "SHAHM_External_Delivery_Branches_Google_Maps_EN" (2026-12-08).
**Decision:** D-A108 ([register §1.10](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md)).
**Not committed, not pushed and not deployed.**

## Owner choices (2026-12-08, before implementation)

1. **Scope:** web only now; the backend (API, persistence, Dispatch) is for Yousef. A contract was written: [`../backend/proposals/2026-12-08-admin-external-order-contract.md`](../backend/proposals/2026-12-08-admin-external-order-contract.md).
2. **Branches:** keep D-A94. A Merchant is one branch with one pickup point, auto-selected.
3. **Captain payout:** show the fee only. Payout and commission stay «بانتظار ربط خدمة العمولة».

## Findings that limit the feature

- **Orders:** there is no Orders table, endpoint or use case. Only the D-A107 domain classes exist.
- **Dispatch:** the module is empty.
- **Commission:** no server calculation exists.
- **Pickup points:** `merchant_pickup_locations.merchant_id` is unique, so each Merchant has exactly one.
- **Flutter:**
  - It has a Google pickup map and `pickupLocation`, but no destination coordinates.
  - Orders and offers still come from demo fixtures, not a real order API.
- **Google key:** `VITE_GOOGLE_MAPS_API_KEY` is set neither locally nor on Vercel. The Vercel project has no environment variables.

## Web changes

- **Entry points:** Dashboard «طلب كابتن خارجي» (new) and Orders «إنشاء توصيل خارجي» both open `/admin/orders/external/new`.
- **Dashboard:** the «توزيع يدوي» quick action was removed (owner 2026-12-08). The Distribution Center is still reachable from the sidebar «مركز التوزيع».
- **A. Merchant (`MerchantCombobox`, new):**
  - One searchable combobox replaces the separate search box and dropdown.
  - Only active Merchants whose login is active are listed. Typing filters the list and never selects; selection is explicit by mouse or Enter, and Esc closes the list.
  - The single branch is auto-selected and shown read-only: store name, pickup area label from the server, and the coordinates as secondary text.
  - A missing or stopped pickup point blocks the order and links to the Merchants page.
- **B. Customer location:**
  - Google Places search (`LocationSearchField` with `searchGooglePlaces`) or a tap on the map (`GooglePickupMap`, reused through new `label` / `markerTitle` props).
  - A tap triggers a reverse-geocode lookup; a failure keeps the point and asks for building details.
  - The chosen address is shown, with the coordinates as secondary text and «مسح الموقع».
  - Building details are optional.
  - **Google only:** without a key, or when Google fails to load, the section shows a setup or failure message and no map.
- **C. Area review:**
  - Wording: «مراجعة المنطقة من الإدارة» and «لا يوجد تحقق جغرافي آلي».
  - The configured price is shown next to the chosen area. Confirming shows «تم تأكيد المراجعة من الإدارة».
  - Changing the Merchant, area or destination clears the confirmation.
  - No disabled select is shown before a Merchant is chosen.
- **D. Customer:** optional phone and notes (unchanged).
- **E. Review:**
  - Merchant, pickup, customer location, area, review status and phone.
  - **Amounts:** «أجرة التوصيل» comes from the server price. «مستحق الكابتن» and «عمولة شهم» show «بانتظار ربط خدمة العمولة».
- **Status and footer:**
  - The large banner became a one-line note.
  - Footer: «إنشاء الطلب وإرساله للتوزيع» is **disabled**, with its reason, next to «إلغاء». «التحقق من المدخلات» is kept as a small ghost action.
- **Distinct states:**
  - API not configured;
  - Merchant read failed (with retry);
  - no active Merchant;
  - Merchant without a pickup point;
  - no orderable area;
  - Google not configured;
  - Google failed to load;
  - creation/dispatch not available.
- **Rules (`application/externalDelivery.ts`):**
  - `DestinationPoint` (position, address, Place ID) replaces the locality, street and building text fields. The point must be valid and not (0,0).
  - If there is no address, building details are required.
  - A pickup blocker blocks the order.
  - `isListedMerchant` decides which Merchants are listed.

## Files

- **New:**
  - `features/admin/external-delivery/MerchantCombobox.tsx`
  - `docs/backend/proposals/2026-12-08-admin-external-order-contract.md`
  - this record
- **Changed:**
  - `application/externalDelivery.ts`
  - `features/admin/external-delivery/{MerchantSection,DestinationSection,ZoneReviewSection,ReviewSummary,ExternalDeliveryForm}.tsx`
  - `features/admin/merchants/GooglePickupMap.tsx` (optional props; defaults unchanged)
  - `features/admin/dashboard/DashboardPage.tsx`
  - both external-delivery test files
  - `web_frontend/CLAUDE.md`
  - register, INDEX, CHANGELOG
  - `mobile_frontend/docs/project/PROJECT_STATUS.md` (mobile impact §0.7)
- **Unchanged:** backend, Flutter, database.

## Not done (blocked; see the contract)

- Order creation, persistence and migration.
- The Dispatch handoff.
- The server-side payout calculation.
- The Flutter destination map and navigation.
- Several branches per Merchant (not approved).

The feature is **partially implemented**: the Admin form is complete for review, but no order can be created.

## Verification

- `npx tsc --noEmit -p .` is clean.
- `npx vitest run --coverage`: 810 passed, 2 skipped (51 files). Coverage: statements 94.44%, branches 91.32%, functions 95.14%, lines 96.30%.
- New and updated tests: 14 unit tests and 12 component tests in the two external-delivery files. The component suite was run three times without a failure.
- `npm run build` passes, with the existing chunk-size warning.
- `git diff --check` is clean.
- **Not run:**
  - Backend build and tests: no backend change.
  - Flutter analyze and tests: no Flutter change.
  - A real Google Maps run: no key is configured.
