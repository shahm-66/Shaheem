# 2026-12-08 — Live Admin Merchant management (before Slice C)

Source: owner brief `SHAHM_ADMIN_MERCHANT_MANAGEMENT_FOR_CLAUDE.md` (2026-12-08). It builds on the design review [`2026-12-08-admin-merchant-design-review.md`](2026-12-08-admin-merchant-design-review.md) and the editable diagrams indexed in [`../backend/diagrams/README.md`](../backend/diagrams/README.md).

Scope:
- Branch `merge/yousef-omar`, on top of `0c00f49` and the uncommitted live Merchant support change.
- Backend and web. **No migration and no schema change.**
- Not committed, not pushed, not deployed.

**About the five screenshots:** they were not attached to this conversation. The behaviour was taken from the existing prototype at `/demo/admin/merchants` (`MerchantsPage`, `MerchantFormDialog`, `MerchantLocationFields`, the pricing pages) and from the design review's per-screenshot table.

## Decisions taken from the docs, and product conflicts recorded

| Topic | Source | Decision in this task |
|---|---|---|
| Price copy modes | The prototype and `ADMIN_PORTAL` offer «إكمال الناقص» / «استبدال»; the 2026-12-06 review's acceptance table (`backend/shahm/docs/studies/reviews/02_DISCUSSION_REPLY_CLAUDE.md`) defines both; D-A95 forbids enabling coverage or removing target-only prices | Both are supported on the server. `mode` is optional and defaults to `overwrite`, which is exactly the earlier R2 behaviour for old callers. The UI defaults to `fill_missing`, and `overwrite` needs a separate confirmation (web rule, `web_frontend/CLAUDE.md`). Older audit rows report no mode |
| Merchant username change | D-A97 (renames keep the old name reserved); D-P45 (mechanism open); the Captain rename is mapped in every profile | **Conflict recorded:** the Captain rename writes reservations in every profile, while D-P45 leaves the mechanism open. The new Merchant rename is gated with Merchant creation (`MerchantProvisioningEnabled`: `local-test`, or the D-P45 reference outside Staging; never `staging`). Whether the Captain rename should share that gate is an owner question |
| "Open orders" count | `OrderStatuses.Terminal` (delivered, cancelled) | Open = not delivered and not cancelled, so `dispatch_expired` counts as open (it still needs Admin attention). The drawer says «طلبات مفتوحة» |
| Stale profile saves | The brief's rule against reverting a newer commercial change | Optional `expectedUpdatedAt` on the existing PATCH, refused with the existing `409 concurrent_update` and field `merchant_changed`. Omitted → unchanged behaviour |
| Directory contract | The brief: keep existing callers of the array list | A distinct read, `GET /admin/merchants/directory`. `GET /admin/merchants` is unchanged |
| Copy history | `system.audit_events` / `PricesCopied` | A bounded projection (≤ 50), with no raw JSON. **Index not added:** `audit_events` has no `resource_id` index, and copy history filters on it. That is fine at the current volume, and no measurement justified a migration; to be revisited with `EXPLAIN` evidence |

## Backend

| File | Change |
|---|---|
| `Modules/Accounts/Features/Merchants/MerchantEndpoints.cs` | **Reads:**<br>- New `GET /admin/merchants/directory`: escaped `ILIKE` search on store name, the phone's digits, and the pickup area, parent area and governorate; category (`review` = null or legacy) and status filters; `total` and `allMerchants`; newest first then id; page size ≤ 100.<br>- `AdminMerchantDto` gains labels and order totals.<br><br>**Commands:**<br>- New `PUT /admin/merchants/{id}/username` through `IAccountProvisioning.RenameAsync`, audited `account.username_changed`.<br>- `expectedUpdatedAt` guard on the profile PATCH.<br>- The pickup PATCH creates a missing pickup instead of a 500.<br><br>**Projection:** `MerchantViews` gets order totals from the Orders reader in one grouped query |
| `Modules/Orders/Contracts/IMerchantOrderReader.cs`, `Infrastructure/MerchantOrderReader.cs` | **New** Orders-owned read contract: `CountsAsync(ids)` is one `GROUP BY` and `PageAsync` is newest first, both on `ix_orders_merchant_created` |
| `Modules/Orders/Features/AdminMerchantOrderEndpoints.cs` | **New** `GET /admin/merchants/{id}/orders` (≤ 50 per page). Returns the stored snapshots, with no customer data |
| `Modules/Pricing/Features/PricingEndpoints.cs` | **Copy:** `PricingCopyModes`, with mode on preview and commit, plan version, receipt and audit.<br>**History:** new `GET …/pricing/copy-history` |
| `Modules/Accounts/Domain/PhoneNumbers.cs` | `Digits()` for phone search; `Normalize` is unchanged |
| `Platform/Hosting/ShahmApplication.cs` | Registers the reader and the orders route |

Every route uses the existing minimal-API conventions (`WithName`, `WithSummary`, `Produces`, `WithProblems`). OpenAPI is generated from them: the `Idempotency-Key` header, the bearer scheme and the error codes per operation.

## Web

| Area | Files |
|---|---|
| Port and adapters | `application/adminMerchants.ts`; `infrastructure/data/api/modules/adminMerchants/adminMerchantsApi.ts` (strict parsers); `infrastructure/data/repositories/adminMerchantsRepository.ts`; `app/backend.ts` (`BackendWiring.adminMerchants`) |
| Screens (`features/admin/live/merchants/`) | `LiveMerchantsPage`, `LiveMerchantDrawer`, `CreateMerchantDialog`, `EditMerchantDialog`, `CommercialStatusDialog`, `LoginAccessDialog`, `PasswordResetDialog`, `RenameDialog`, `LivePickupFields`, `LiveCategorySelect`, `AdminMerchantOrdersPage`, `LiveMerchantPricingPage`, `LivePriceDialog`, `LiveCopyPricingDialog`, `messages.ts`, `useAdminRead.ts`, `useWriteAttempt.ts` |
| Routes and navigation | `app/App.tsx` (`/admin/merchants`, `…/:merchantId/orders`, `…/:merchantId/pricing`); `LiveAdminLayout` («التجار») |

Behaviour is described in [`../frontend/web/ADMIN_PORTAL.md`](../frontend/web/ADMIN_PORTAL.md). The rules that matter most:
- **Writes:** every write keeps its key and exact body until the outcome is known. A lost create locks the form, and «إعادة المحاولة» replays the same request, so the server returns the branch it already made.
- **Passwords** exist only in form state and the in-memory attempt, and are cleared on success, cancel and close. None was found in browser storage.
- **The two statuses** are separate confirmed actions.
- **Counters** show the server's coverage, price and orderable counts, not the prototype's «مناطق مفعّلة».
- **Demo:** `/demo/admin/merchants` and its store are untouched.

## Tests and verification (actual results)

| Check | Result |
|---|---|
| Backend baseline before the change | 127/127. A first attempt failed 126 tests only because Docker was not running; the container was started and the run repeated |
| New `AdminMerchantManagementTests` | **11 passed**:<br>- **Create:** create → `201` + `Location` → directory (by name, Arabic-Indic phone, area, parent and governorate) → detail labels → the new branch's sign-in, own account and blocked ordering.<br>- **Directory:** filters, counts, page-size-1 paging without overlap, literal wildcards, field errors, unchanged array list.<br>- **Duplicates:** a case-insensitive duplicate, a reserved (renamed-away) name, a concurrent duplicate (one row), and a lost-response replay (`Idempotent-Replayed`, same id and `Location`) with `idempotency_conflict` for a changed body.<br>- **Refusals:** a password-policy refusal and an inactive area chain write nothing (no identity, reservation, Merchant, pickup or audit), and blank fields are each named.<br>- **Roles:** Admin-only on every new route (Merchant and Captain 403, no token 401).<br>- **Edits:** a stale edit is refused without reverting; commercial off blocks quotes while sign-in works; login off revokes sessions and leaves the commercial flag.<br>- **Legacy data:** a null pickup and null category, and the pickup created by the PATCH.<br>- **Rename:** same user id and user number, old name reserved, case-only change, conflict mapping, new name signs in, old one does not.<br>- **Branch orders:** paging, totals, two-branch separation, no customer data, snapshots unchanged after price, name and pickup edits.<br>- **Copy:** modes bound to the preview, stale preview refused, coverage untouched, target-only price kept, history including an old row without a mode, and a copy after a quote never changing the quoted fee |
| `PlatformTests` / `StagingTests` | OpenAPI path list, headers, security and status codes for the new routes. Under `staging` there is no Merchant `post` and no rename route, while the reads stay |
| Full backend suite | **138 passed, 0 failed, 0 skipped**; build 0 warnings |
| Web `admin-merchants.test.tsx` | **15 passed** (directory, create incl. lost answer and field errors, drawer, statuses, rename and reset, edits, legacy, orders, pricing, copy, demo/real boundary) |
| Web adapter tests | `admin-merchants-api.test.ts` 4 and `admin-merchants-repository.test.ts` 24 passed |
| `npx tsc --noEmit` | exit 0 |
| `npm test` | **878 passed, 1 failed, 5 skipped**. The failure is the pre-existing `login-dashboard-brand` brand-copy test («شهم درايف» not found), unchanged and unrelated. `admin-login.test.tsx` now expects «التجار» in the real navigation |
| Coverage (brand test excluded) | 96.08 / 93.77 / 96.58 / 98.07 (before 95.96 / 93.5 / 96.06 / 97.99). A first run fell to 88% functions until the adapter tests were added |
| `npm run build` | Succeeded |
| Swagger UI and browser | Both on an isolated PostGIS database; see [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md) |

**Not run:**
- Flutter (unchanged).
- Hosted environments (out of scope).
- A `5xx` or Staging gate in the browser (covered by unit tests).

## Drift for the editable diagrams (Codex)

**No schema drift.**

**Class drift:**
- **New:** `IMerchantOrderReader`, `MerchantOrderCounts`, `MerchantOrderSummary`, `MerchantOrderReader`, `AdminMerchantOrderEndpoints`, `AdminMerchantOrderDto`, `AdminMerchantOrderPage`, `AdminMerchantDirectory`, `MerchantUsernameRequest`, `PricingCopyModes`, `PricingCopyHistoryEntry` (and the private `CopyChanges` reader).
- **Changed:** `AdminMerchantDto` (+5 fields); `MerchantProfileRequest` (+`ExpectedUpdatedAt`); `PricingCopyDraft` and `CommitPricingCopyRequest` (+`Mode`); `PricingCopyPlan` and `PricingCopyReceipt` (+`Mode`, `Kept`); `PhoneNumbers.Digits`; `MerchantViews` (takes the reader).

The checksummed packages were not touched.

## Codex implementation review and diagram sync

Codex matched the five original screenshots to the prototype and the new live sources. The live routes cover creation and listing, details and saved location, separate profile and pickup edits, commercial and sign-in switches, branch orders, and delivery areas and pricing. Username and password actions are available on the details drawer. Coverage, active prices and orderability are distinct counts.

| Review finding | Follow-up for Claude Code |
|---|---|
| Creation and rename are absent from the Staging API, but the live directory and drawer still advertise both actions. The create button also appears in the empty directory. | Drive both controls from the server's provisioning capability and give unavailable environments clear UI feedback. Keep the Admin reads and the other permitted actions usable. Verify both provisioning-enabled and provisioning-disabled profiles in the web tests. |
| On the last page of a filtered directory, changing the final branch so it leaves the filter can make the page empty while matching branches still exist on earlier pages. The pager disappears because it is inside the non-empty branch. | Return to the last valid page or keep back navigation available. Test a filtered list with 26 matches, followed by a change to the only row on page 2. |

Recommendations for the owner decisions:

- Keep Merchant rename within the existing provisioning gate while D-P45 is open. Review hosted authorization and existing Captain behaviour before changing its separate gate. A unified reservation policy for both roles needs an explicit decision.
- Keep the old API default of `overwrite` for callers that omit the mode. Keep `fill_missing` as the live UI default with a confirmation before overwrite.
- Treat `dispatch_expired` as needing attention outside the active-delivery metric. The current API field is `openOrderCount` and it includes expired dispatches. Any metric or label change needs to be applied consistently to directory, details and branch orders. No policy was approved during this review.
- Leave the audit index unchanged until real query measurements justify one. The reported browser console error is still unclassified. A browser rerun can log the page-error stack and timestamp if it recurs.
- Keep `AdminMerchantManagementTests` together as a feature integration suite. It crosses Accounts, Pricing and Orders and covers the end-to-end flow.

The two existing [editable class views](../backend/diagrams/SHAHM_BACKEND_CLASS_DIAGRAM_2026-12-05_R4_1_AUTH_R1.drawio) now describe the implemented commands and reads. The [editable ERD](../backend/diagrams/SHAHM_DATABASE_ERD_2026-12-05_R4_1_AUTH_R1.drawio) now describes the live query projections over the same R4 tables. Codex verified XML, links, card bounds and connector targets. The diagrams were not opened in draw.io during this review. Application code, migration files and the generated physical ERD were outside these edits.

| Independent check | Result |
|---|---|
| Five relevant web test files with `vitest run --configLoader runner` | 90 passed. Covered Admin Merchant screens, API and repository adapters, owner UI and Admin login. |
| Full web suite with Node 24.14.1 and `vitest run --configLoader runner` | 881 passed, 1 failed, 5 skipped in this rerun. The only failure was the existing «شهم درايف» assertion. With host Node 25.8.2, the demo logic harness also failed during load. Using Node 24.14.1, as in the recorded implementation run, resolved the extra suite failure. |
| `tsc --noEmit` | Passed. |
| Backend PostGIS and Swagger | The implementation run remains the evidence. The review sandbox refused the local PostGIS connection and Docker socket access. |
