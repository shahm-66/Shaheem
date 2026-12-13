# Captain and Merchant lists sorted by name (D-A119)

Date: 2026-12-13. State: implemented, local and test only, **uncommitted**. Approved by the owner in "SHAHM implementation addendum for Claude", which resolves D-P63. OTP is outside this task. D-P59 stays open for both who pays and who receives the external delivery fee.

**Restart the Debug API** to see the new order. No route, response shape, migration, index or dependency changed.

## The rule

| Directory | Primary sort, ascending | Tie-breaker, ascending |
|---|---|---|
| Captains | Captain full name | Internal Captain user ID |
| Merchants | Merchant store name | Internal Merchant branch ID |

This replaces registration order, both the original oldest-first rule and the temporary order that followed it.

| Read | Screen | Order |
|---|---|---|
| `GET /admin/captains/directory` | Captains, Captain wallets | Captain rule |
| `GET /admin/captains` | API clients, at most 10 rows | Same query, page 1 |
| `GET /admin/merchants/directory` | Merchants, branch search on the external order form, source branch in the price copy | Merchant rule |
| `GET /admin/merchants` | API clients, at most 10 rows | Same query, page 1 |
| Dispatch queue, registration review queue, order history, offer candidates | — | **Unchanged**, each with its own order |

- **Sequence:** PostgreSQL applies authorization and filters, then sorts, then returns the page.
- **Counts:** `returnedCount` is the rows on this page (at most 10). `total` is the filtered count across all pages.

## How names compare

Both lists use PostgreSQL's ICU Arabic collation, `ar-x-icu`, named once in `TablePaging.NameCollation`. The order does not depend on the database's default locale.

- Arabic names come before Latin names.
- Hamza forms sort as one letter: «إبراهيم», «أحمد», «احمد», «بدر». Byte order puts «أحمد» before «إبراهيم» and «احمد» after it.
- Letter case matters only between otherwise equal names: "adam", then "Adam", then "Omar".
- Digits compare one by one, so «متجر 10» comes before «متجر 2».
- Only identical names are tied; the ID then keeps the pages stable.

## Cost

Sorting 5,000 names took about 12 ms, against 2 ms by date, in a separate query on an emulated PostgreSQL. That does not justify an index today.

## Checks

| Check | Result |
|---|---|
| Backend, full suite | **301 passed, 0 failed, 0 skipped** on disposable PostGIS |
| New `DirectoryNameOrderTests` (one per directory) | 18 accounts with Arabic and Latin names, registered in the reverse order. Six equal names cross the 10-row boundary. Checks the exact order, filtered totals, returned counts, three consecutive pages with nothing repeated or missing, and that the older list equals page 1 |
| The same tests with a wrong collation, then a reversed tie-breaker | Both fail each time, as they should |
| Web, `npm run coverage` | **1200 passed, 0 failed, 5 skipped** (the opt-in live tests). Coverage 94.98 / 92.74 / 96.24 / 96.99 |
| Type check and production build | Passed |
| Web live tests on an isolated API | **5 of 5 passed** |
| Not run | Flutter (no Dart change, Admin-only routes), a browser session (no screen change), any hosted environment |

The Backend build needs `'-p:WarningsNotAsErrors="NU1902;NU1903"'` because of existing package advisories, as before.

## Limits

- **Hosted database:** `ar-x-icu` was checked only in the PostgreSQL 18 test image. Before deploying, run `SELECT 1 FROM pg_collation WHERE collname = 'ar-x-icu';`. Without it, both lists fail.
- **Changes between pages:** adding or renaming an account moves rows, so someone paging at that moment can see a row twice or miss one. Pages are exact on data that does not change.
- **Demo:** its tables keep the order of the demo store. The rule covers the SQL directories.
