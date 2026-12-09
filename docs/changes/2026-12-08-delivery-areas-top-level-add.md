# 2026-12-08 — Delivery areas: one header action for top-level areas

**Status** — Yousef approved D-A107 on 2026-12-08. Claude Code implemented the demo UI change. Codex verified it and closed the review on 2026-12-08. The changes are uncommitted on `merge/yousef-omar`.

## Source and decision

- Codex review `SHAHM_DELIVERY_AREAS_TOP_LEVEL_ADD_REVIEW.md` (the next deferred item from the [Omar interface integration](2026-12-08-omar-web-interface-integration.md)). It examined Omar's `293dbd0`, which drops «منطقة جديدة» from the header.
- Before any code change, Claude confirmed that the header button was the only caller of `ZoneDialog`'s `new` mode. Yousef then chose **one bundle button** over keeping both header actions.
- Recorded as **D-A107** in the [approvals register](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md) (§1.10), with an [index](../decisions/INDEX.md) row. It supersedes only the standalone top-level «منطقة جديدة»; D-A94, D-A95 and D-A100 are unchanged.
- Not ported from Omar: the shared `outline-primary` button style. The header reuses the existing primary `Button`.

## Changes

| File | Change |
|---|---|
| `web_frontend/src/features/admin/service-areas/ServiceAreasPage.tsx` | The header has one primary `Button` «إضافة حزمة مناطق» (was outline, beside «منطقة جديدة»). The `Plus` import is removed and the doc comment updated. `onCreated` still selects the saved governorate and clears the search |
| `web_frontend/src/features/admin/service-areas/ZoneDialog.tsx` | `ZoneEditing` is now `section \| edit`: the unreachable `new` mode, its key, its «منطقة توصيل جديدة» title and its «تمت إضافة المنطقة» message are removed. A subdivision is created with `parentId: editing.parent.id`. Edit, governorate, aliases, notes and the subdivision form are unchanged |
| `web_frontend/tests/unit/features/owner-ui-2026-11-25.test.tsx` | The header test asserts one bundle button and no standalone top-level create button; its route and old-import assertions are kept |
| `web_frontend/tests/unit/features/areas-captains-2026-12-02.test.tsx` | Two new tests. (1) One root with aliases and notes through the bundle: the review, the saved record (governorate, `parentId` null, aliases, notes), the selected governorate and the cleared search. (2) The keyboard (focus + Enter) on «إضافة تفرع إلى خلدا» creates a subdivision with aliases and notes under Khalda, the keyboard on «تعديل خلدا» saves edited notes, and the status switch is present |

Unchanged: the bundle's draft guard, field errors, scoped duplicate handling, explicit review, atomic commit and catalogue-changed reconfirmation (existing tests kept and passing). The live route, the API, the schema and the store's `createZone` are also unchanged; `createZone` is still used by the subdivision form and by tests.

## Verification

See [`VERIFICATION.md`](../quality/VERIFICATION.md), «Delivery areas: one header action (D-A107)»:
- The focused suites gave **43 passed**, up from the 41-test baseline.
- Typecheck and build passed.
- The full suite gave **903 passed, 1 failed, 5 skipped**. The only failure is the pre-existing `login-dashboard-brand` test.
- The browser check (Arabic RTL, 1280 px and 375 px) passed: one primary header button, no overflow, a one-area bundle created, the row actions opened from the keyboard, and 0 console errors.

## Notes

- After a fresh demo reset in the browser, the catalogue starts empty («لا توجد مناطق»), while the unit-test seed includes «خلدا». This is existing demo data and was not changed.
- **Live follow-up (not done):** a real `/admin/areas` needs API wiring, a decision on where `nameEn` and the initial `isActive` (accepted by the single-create API) are entered, verification on an isolated database, and Swagger checks of the catalogue routes and the Admin permission boundary (`PlatformTests.cs`, `CatalogueTests.cs`).

## Drift for Codex

- **UI wiring:**
  - `ServiceAreasPage` opens `AreaBundleDialog` for top-level creation and `ZoneDialog` only for row edits (`edit`) and row-level subdivisions (`section`).
  - `ZoneEditing` lost its `new` variant.
- **Backend class diagram and ERD:** no change.

## Codex verification (2026-12-08)

The demo header opens the bundle for both single and multiple areas. `ZoneEditing` now covers row edit and subdivision creation. The latter submits the selected parent ID explicitly. The row status action still opens its own confirmation. The new tests verify one-area creation with aliases and notes, the resulting governorate and search filters, and keyboard access to saving a subdivision and editing an area. D-A107 is scoped to the demo header in the approvals register and index.

Independent verification passed typecheck and all **43** focused tests. The full web suite gave **903 passed, 1 failed and 5 skipped**. The sole failure was the existing `login-dashboard-brand` assertion for «شهم درايف». The browser results above are from Claude Code’s run.

Added the **Delivery areas · demo UI (D-A107)** tab to the editable Class Diagram. Checked the XML, page links, card bounds and connector references. The tab was not opened in draw.io. Existing R2 Catalogue classes and the ERD cover the API and physical schema. [Diagram index](../backend/diagrams/README.md#delivery-areas-demo-ui-d-a107-2026-12-08).
