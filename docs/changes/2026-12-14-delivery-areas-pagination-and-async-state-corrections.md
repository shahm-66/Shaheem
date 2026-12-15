# Delivery Areas: pagination and async-state corrections

Date: 2026-12-14. Source: Codex's independent review of the [Delivery Areas task](2026-12-14-delivery-areas-governorates-live-integration.md). The fixes cover its three findings and the status dialog, which had the same flaw as finding 3. Nothing else changed: no schema, migration, rule, text or design change. D-P59 and D-P65 stay open, and OTP is out of scope. Local and **uncommitted**.

## 1. Baseline

`merge/yousef-omar` at `85b47c7`, with the uncommitted architecture and Delivery Areas work (90 entries, including `shahem/`). `git diff --check` was clean, nothing was staged, and the target files had no newer changes.

## 2. Findings, causes and fixes

### 2.1 The Admin table loaded the whole catalogue (D-A119)

**Cause:** the live page read `GET /admin/areas` (an options list) and filtered and searched it in the browser.

**Fix:**

- **New route:** `GET /admin/areas/directory`, following the Merchant directory convention.
  - Parameters: `governorateId`, `q`, `status`, `page`, `pageSize`.
  - The response is the shared `TablePage` envelope. A `pageSize` above 10, or a bad `page` or `status`, is rejected with 400; nothing is clamped.
- **Unit of a page:** a **top-level area with all its subdivisions**, at most 10 per page, so a page never splits a parent from its children. The total counts top-level areas.
- **Order:** Arabic name with the `ar-x-icu` collation, then ID, for areas and subdivisions alike.
- **Search:** `q` matches the name or any alias of the area or of a subdivision. `matchingAreaIds` tells the table which subdivisions to show, as the Demo search did. `status` filters top-level areas.
- **SQL:** four statements per request (total, page IDs, rows with counts, matching IDs). There is no query per parent, and counts are not multiplied by joins.
- **Web:**
  - The live page uses the shared `useSearchTerm` (300 ms, page 1 on a new term), `usePageClamp`, `TablePagination` and the toolbar counter «n من total منطقة».
  - A governorate change returns to page 1.
  - `GET /admin/areas?governorateId=` is used only by the bundle dialog, as a lookup.
  - `ServiceAreasScreen` gained optional controlled filters, a server page and two slots (counter, pagination). The Demo passes none, so it is unchanged.
- **No status filter in the UI:** the Demo page has none, and adding one would change the design. The API supports `status` and its tests cover it.

### 2.2 The bundle confirm could send a newer draft than the previewed one

**Cause:** confirmation built the request from the live form. A preview answered after an edit, or after a newer preview, could still be shown and confirmed.

**Fix** (in `AreaBundleDialogView`):
- «إنشاء» takes an immutable `structuredClone` of the draft and gives the request a number.
- An answer is used only if its number is still current. Any edit, closing the dialog, or a newer request makes it obsolete.
- The review stores the snapshot it was made from, and «تأكيد الإنشاء» commits that snapshot. A refreshed plan after `preview_outdated` is made for the same snapshot.
- The server preview, the catalogue version, atomic commit and idempotency are unchanged.
- The dialog can now be closed while a preview is pending (not while a commit is); the late answer is then ignored.

### 2.3 A late save closed a newer dialog

**Cause:** the save's promise called the current `onClose` whatever dialog was open by then. "Pending", the error toast and the retry attempt were also shared across openings.

**Fix:**
- **Form:** `ZoneDialogView` gives each opening a session number and closes only the session that saved.
- **Live container:** `LiveZoneDialog` keeps "pending", the error toast and the attempt reset per opening. A late success still shows «تم الحفظ» and refreshes the table. A late failure is not shown: nothing was saved, and the open dialog belongs to another area.
- **Status dialog:** `ZoneStatusDialogView` and `LiveZoneStatusDialog` had the same pattern and got the same guard.

## 3. Regression tests

| Finding | Tests | Proof the original failure is reproduced |
|---|---|---|
| 1 | Backend: `Area_directory_pages_ten_top_level_groups_with_their_subdivisions` (12 → 10 + 2, counters, order, attached subdivisions, `pageSize=5`), `…_filters_whole_groups_…` (subdivision name and alias search, `status`, governorate, **4 statements**), `…_refuses_an_oversized_page_size_and_bad_filters` (`pageSize=11`, `page=0`, `status`, Admin only); OpenAPI, authorization matrix and route list updated. Web: 10 groups then the rest, «10 من 13 منطقة», subdivisions under their parent, pagination, filter and search returning to page 1, the full list never read for the table | The old page called no directory and showed every area on one screen |
| 2 | Deferred-promise tests: answer after an edit is ignored; edit after a completed preview needs a new preview; an older overlapping answer cannot replace a newer one; an answer after closing does not reach the reopened dialog. Each checks the **commit payload equals the preview request** and the version | With the snapshot and staleness checks removed, 3 of these failed |
| 3 | Late success of A keeps B open with its typed text and still refreshes and shows «تم الحفظ»; late failure of A shows nothing in B; late status change of A does not close B's status dialog; a normal save still closes its own dialog; an own failure still shows its message | With the session check removed, the first test failed |

The temporary bug reintroduction was done on backed-up copies and restored; the restored files pass all 20 live-page tests.

## 4. Checks (actual runs)

| Check | Result |
|---|---|
| `dotnet build` (NuGet warning exception) | Succeeds |
| `dotnet test tests/Integration --no-build` on a disposable PostGIS container | **355 passed, 0 failed** |
| `npm test` | **1306 passed, 6 skipped** |
| `npm run build` (type check including tests, then Vite) | Passes |
| `npm run coverage` | Floors hold |
| Architecture-boundary tests | Pass (in `npm test`) |
| Lint | No lint script exists in `web_frontend` |
| `git diff --check` | Clean |

**Two test adjustments, both for intended changes:**
- **Route list:** the pinned route list in `PlatformTests` and the authorization matrix now include the new route.
- **Live wiring test:** `tests/live/catalogue-live.test.ts` now also reads the directory. It was not run this time; no local API was started.

The Demo tests and the Demo-vs-live markup check pass. The header, filters and table head are identical, and every live row equals a Demo row.

## 5. Limits

- **No status filter in the UI**, as in the Demo; the API supports one.
- **Bundle message lookup:** names in bundle messages come from a governorate lookup made after each preview, which is one more request.
- **Not checked in a real browser.**
