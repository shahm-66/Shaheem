# Delivery Areas: data boundary and preview efficiency

Date: 2026-12-14. Source: Codex's latest review of the [pagination and async-state corrections](2026-12-14-delivery-areas-pagination-and-async-state-corrections.md). Two findings are fixed. No schema, migration, rule, message meaning or design changed. The accepted corrections (bundle snapshot, stale previews, dialog sessions) are kept and their tests still pass. D-P59 and D-P65 stay open, and OTP is out of scope. Local and **uncommitted**.

## 1. Baseline

`merge/yousef-omar` at `85b47c7`, with the earlier uncommitted work (93 entries including `shahem/`). `git diff --check` was clean, nothing was staged, and the target files had no newer changes.

## 2. Finding 1: subdivisions bypassed the page size

**Cause:** the directory paged top-level areas and returned every subdivision inside each group. One area with 25 subdivisions returned 26 records.

**Fix:** `GET /admin/areas/directory` now pages **records**, at most 10 per page, with areas and subdivisions counted alike. `pageSize` above 10 is still rejected.
- **Order:** tree order. Each area (by Arabic name with `ar-x-icu`, then ID) is followed by its subdivisions (same order). Every record is on exactly one page; nothing is skipped or repeated.
- **Total:** counts records under the same filters as the page.
- **Filters:**
  - unchanged: governorate; `status` on the area; `q` on the name or alias of the area or of one of its subdivisions;
  - with `q`, a chosen area lists only its matching subdivisions, as the Demo search does.
- **Hierarchy across pages:** when a page starts with subdivisions whose area is on an earlier page, the response names that area in `parents`.
  - It holds only `areaId`, `governorateId`, `nameAr` and `isActive`.
  - It is not counted and carries no subdivision list. There is at most one per page, because only the first area on a page can continue from the previous one.
- **Response shape:** `AdminAreaDirectoryPage` keeps the shared `TablePage` fields and adds `parents`. `AdminAreaGroupDto` is gone, so no nested child collections remain.
- **SQL:** at most four statements (total, page IDs, rows with counts, parent context when needed). No query per parent, and no join that multiplies rows.
- **Web:**
  - the live page shows the page's records under the shared table, with the server's subdivision count on each area row;
  - a continued area appears first as a context row in the same markup, with «—» in the numeric cells, a status badge without the switch, and no actions, because only its minimal fields are on the page;
  - the Demo passes neither new table prop and renders as before.
- **Counter wording:** «n من total منطقة» keeps its existing wording; it now counts records.

## 3. Finding 2: a full-governorate read after each preview

**Cause:** the review showed names in alias messages and the «متوقفة وتبقى متوقفة» badge, which the client looked up by reading every area of the governorate.

**Fix (preferred design):** the server preview carries what the review shows, from the same catalogue reading that produced the plan.
- **`existingIsActive`** on each reused area and subdivision.
- **`matchedAreaName`** for `alias_only_match`.
- **`aliasOwners`** on the plan: for each `alias_conflict` path, the existing record or draft entry already using that alias.

`AreaKey` now carries the display name it was already reading from the same row; the catalogue version is unchanged. The client lookup and the port's `areas(governorateId)` method are removed. Preview makes exactly one call. Badge and message meanings are unchanged; when no name is given, the existing generic wording is used.

## 4. Tests (actual runs)

| Area | Tests | Result |
|---|---|---|
| Finding 1, Backend | One area with 25 subdivisions: pages of 10, 10, 6 then empty; total 26 on every page; every record exactly once in tree order; no `subdivisions` property on items; `parents` holds the area (4 fields) on pages 2 and 3. Mixed sizes 4 + 1 + 13 + 3: pages 10, 10, 1 in tree order. Filters: child-only name and alias search, `status`, governorate, empty result, ≤ 4 statements. `pageSize=11` → 400. OpenAPI: page and context schemas, no group DTO, preview fields | Pass |
| Finding 1, Web | 25 subdivisions: page 1 shows the area and 9; pages 2 and 3 show a context row («—», no switch or actions) and «10 من 26 منطقة» / «6 من 26 منطقة»; every answer ≤ 10 records. Mixed sizes across pages; filter or search back to page 1 with server counts; empty result shows the existing empty state | Pass |
| Finding 2, Backend | Preview of a stopped existing area, an alias-only match and an alias conflict returns `existingIsActive: false`, `matchedAreaName` and `aliasOwners` | Pass |
| Finding 2, Web | One new area: exactly one preview call and no governorate or directory read. Badge and alias messages come from the preview. Mapping unit tests, including the generic fallback | Pass |
| Kept corrections | Snapshot commit equals the preview request; overlapping or late previews ignored; reopen after close; Zone and status dialog sessions | Pass |
| Suites | `dotnet test tests/Integration --no-build` on a disposable PostGIS container | **357 passed, 0 failed** |
| | `npm test` | **1310 passed, 6 skipped** |
| | `npm run build` (type check including tests); `npm run coverage` | Pass; floors hold |
| | `git diff --check`; Markdown links | Clean |

**Not run:**
- **Lint:** no lint script exists.
- **Live and browser checks:** the opt-in live test (no local API this time) and a real browser.

## 5. Limits

- **Context rows have no actions:** the page holds only the continued area's minimal fields, so that row cannot be edited or switched. Its own record, with actions, is on the earlier page.
- **Counter wording:** «منطقة» now counts records, areas and subdivisions alike.
