# Delivery Areas: hard record pagination and self-contained preview

Date: 2026-12-14. Source: the owner's "Mandatory Hard Pagination and Self-Contained Bundle Preview" request, after Codex's review. No schema, migration, rule, message meaning or Demo change. The accepted snapshot, stale-preview and dialog-session fixes are kept, and their tests still pass. D-P59 and D-P65 stay open, and OTP is out of scope. Local and **uncommitted**.

## 1. Baseline and what was already in place

`merge/yousef-omar` at `85b47c7`, with the earlier uncommitted work (96 entries including `shahem/`). `git diff --check` was clean and nothing was staged.

The review's two reproductions described the code before the [previous correction](2026-12-14-delivery-areas-data-boundary-and-preview-efficiency.md). By then:
- **Paging:** the directory already paged flat records (`Skip`/`Take` on the record set), so one area with 25 subdivisions gave 10, 10 and 6.
- **Preview:** the dialog already decorated the review from the preview alone.

This request adds two rules that the previous design did not meet, and both are now met:
- **Context on the item:** parent context must be scalar fields on the subdivision item, not a separate `parents` list.
- **No repeated parent row:** the area of a continued subdivision must not be shown as a second, duplicate row.

## 2. Contract: hard record pagination

`GET /admin/areas/directory` returns `AdminAreaDirectoryPage {items, page, pageSize, returnedCount, total}`, the shared `TablePage` envelope:
- **`items.length ≤ 10`.** Each item is one persisted area or subdivision, `AdminAreaDirectoryItem`, flat with no child list. `pageSize` above 10 → `400 pageSize_too_large` (the existing convention: refused, never clamped). The client parser also refuses more than ten.
- **`total`** counts matching records. It is the existing envelope's name for the total count; I did not rename it.
- **Order:** tree order. Each area (Arabic name with `ar-x-icu`, then ID) is followed by its subdivisions (same order). Every record is on exactly one page, and the page counts add up to `total`. Repeated requests return the same order.
- **Parent context:** each subdivision item carries `parentAreaNameAr` and `parentAreaIsActive`; both are null on an area. Nothing else about the parent is sent, and the parent is never sent as another record. The `parents` list and `AreaParentContextDto` are removed.
- **Filters:** unchanged, and applied to items and total alike. Governorate; `status` on the area; `q` on the name or alias of the area or one of its subdivisions, listing then only the matching subdivisions.
- **SQL:** at most four statements. Filtered count, page IDs ordered and paged in the database, rows with counts, and the parents' names and statuses for at most ten items. No catalogue load, no query per parent, no children loaded for selected parents.
- **Web request:** one page per request, with `page`, `pageSize=10`, `governorateId` and `q`.

## 3. Display of a continued subdivision

A subdivision whose area is on another page is shown **once**, as a normal subdivision row with its own actions, switch and counts, plus a muted line «ضمن: <area>» under its name. The wording is the one the edit dialog already uses.
- **No repeated area row:** the area itself is not repeated as a row.
- **Lookup only:** its name and status, from the item's scalars, are kept only as a lookup for that label, the «المنطقة الأم متوقفة» badge and the edit dialog's «ضمن: …» description.
- **Demo:** the Demo passes no such rows and renders as before.
- **Empty state:** a page holding only continued subdivisions is no longer treated as empty.

## 4. Self-contained bundle preview (kept from the previous correction)

The preview returns:
- `existingIsActive` on each reused area and subdivision, for the badge;
- `matchedAreaName` for `alias_only_match`;
- `aliasOwners`, giving the name of the record or draft entry behind each `alias_conflict`.

The dialog makes exactly one request, a `POST` to `/admin/areas/bundles/preview`, and reads no catalogue list. The port no longer has a list method. Messages and badges keep their meaning.

## 5. Tests (actual runs)

| Area | Evidence | Result |
|---|---|---|
| 26-record fixture, Backend | One area and 25 subdivisions: `returnedCount` and `items` length 10, 10, 6, then 0; `total` 26 on every page; 26 distinct IDs in tree order and their sum equals the total; no `subdivisions`, `children` or `parents` property; the area's context is null and every subdivision has exactly its area's name and status; a repeated read gives the same order; `pageSize=5` → 5 items | Pass |
| Other Backend | Mixed sizes across boundaries (10, 10, 1); child-only name and alias search, `status`, governorate, empty result; ≤ 4 statements; `pageSize=11`, `page=0`, `status=deleted` → 400; Admin only; OpenAPI: page and item schemas, no group, context or parents schema | Pass |
| 26-record fixture, Web | Page 1 shows the area and 9 subdivisions with no «ضمن» line. Page 2 shows 10 rows, all subdivisions, each with «ضمن: منطقة كبيرة», no area row, and their own actions. Page 3 shows 6. Counters «10 من 26», «6 من 26». Server answers measured at 10, 10, 6. Each page is a new server request | Pass |
| Requests, Web | Real API module and repository over a recording session: the directory request is exactly `/admin/areas/directory` with `page`, `pageSize=10`, `governorateId`, `q`; a page of 11 records, or an area item carrying parent context, is refused; a preview is exactly one `POST /admin/areas/bundles/preview` | Pass |
| Preview, Web | One new area: one preview call, no governorate or directory read; badge and alias messages from the preview | Pass |
| Kept fixes | Commit equals the previewed request; edits and close invalidate previews; older answers ignored; Zone and status dialog sessions | Pass |
| Suites | `dotnet test tests/Integration --no-build` on a disposable PostGIS container | **357 passed, 0 failed** |
| | `npm test` | **1313 passed, 6 skipped** |
| | `npm run build` (type check including tests); `npm run coverage`; boundary tests | Pass; floors hold; pass |
| | `git diff --check`; Markdown links | Clean |

**Not run:**
- **Lint:** no lint script exists.
- **Live and browser checks:** the opt-in live test and a real browser.

## 6. Limits

- **Counter wording:** «n من total منطقة» counts records, areas and subdivisions alike, with its existing wording.
- **Search results:** a search lists only matching subdivisions under their area, as the Demo does, so `total` counts those records.
