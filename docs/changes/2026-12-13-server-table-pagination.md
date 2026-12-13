# D-A119 Server pagination for live tables

Approved by the owner on 2026-12-13 for live SHAHM tables. Numbered views request one page at a time. The Backend enforces a maximum of 10 rows per table response. Search and filters execute in PostgreSQL on the authorized result set before slicing. Tables show only the returned page. Apply the rule to legacy list paths and pickers as their clients are migrated.

## Contract and order

- Every numbered page response carries `items`, `page`, `pageSize`, `returnedCount`, and the filtered `total`. `returnedCount` is the actual number of records returned by the database for that page. A last page may carry fewer than ten records, and an empty page carries zero. `total` determines how many page buttons are available.
- **Approved order (2026-12-13, [task](2026-12-13-directory-name-order.md)).** Captains sort by full name, then user ID. Merchants sort by store name, then branch ID. Both ascending, with one Arabic collation. The sort runs in SQL after the filters and before the page.
- **Superseded by the line above; kept as history.** Account tables sort by registration time ascending, with a unique ascending ID to break timestamp ties. The Captain directory uses `auth.users.created_at` because the pending user is created when the application is submitted. The approved `accounts.captains` row may be created later. For Merchant branches use `accounts.merchants.created_at` and the branch ID.
- The Web resets to page one when search or filters change, requests pages on selection, and discards outdated responses. Changes that affect filters refresh the selected page. Keep role, session, resource scope, separate demo data, and D-P59 intact.
- The rollout covers every live Admin and Merchant table (next section).

## Rollout

State: implemented, local and test only, **uncommitted**. No migration. Restart the Debug API before using the new Web build: it calls the new `…/directory` routes.

| Table | Route | Order | Older route |
|---|---|---|---|
| Captains, wallets | `GET /admin/captains/directory` | Full name, then user ID | `GET /admin/captains`: first ten |
| Merchants, branch pickers | `GET /admin/merchants/directory` | Store name, then branch ID | `GET /admin/merchants`: first ten |
| Branch orders | `GET /admin/merchants/{id}/orders` | Newest | Same route: page size 20–50 → 10 |
| Merchant orders, home lists | `GET /merchant/orders/directory` (`group`) | Newest | `GET /merchant/orders`: 50 → newest ten |
| Dispatch queue | `GET /admin/orders/directory` (`status`) | Oldest | `GET /admin/orders`: 200 → first ten |
| Offer candidates | `GET /admin/orders/{ref}/offer-candidates` (`q`, `page`) | Eligible, then nearest | Same route, was unlimited |
| Captain registrations (the dashboard count has its own read since [the efficiency task](2026-12-13-api-efficiency-reads.md)) | `GET /admin/captain-registration-requests/directory` (`status`) | Pending: oldest | Array route: 200 → first ten |
| Pricing and coverage | `GET /admin/merchants/{id}/pricing/directory` (`q`, `filter`) | Area label | `GET …/pricing` stays complete (below) |
| Price-copy history | `GET …/pricing/copy-history/directory` | Newest | `GET …/copy-history`: 50 → ten |

**Behaviour worth knowing**
- **Offer candidates:** the search runs in PostgreSQL. Eligibility and distance depend on live server rules, so the server ranks all matching Captains and then returns ten. The response is bounded; the work behind it grows with the number of Captains. Since [the efficiency task](2026-12-13-api-efficiency-reads.md) PostgreSQL does the ranking.
- **Merchant home:** active deliveries and waiting orders are separate queries. Before, both were picked out of the latest 50 orders.
- **Pricing:** search and filters now run on the server. The counters always cover the whole catalogue, and a selection is kept across pages.

**Not paged, on purpose**
- `GET /admin/merchants/{id}/pricing`: kept complete for API clients. Since [the efficiency task](2026-12-13-api-efficiency-reads.md) no Web page reads it.
- `GET /merchant/destinations`: the order form's options and the printable area list.
- Governorates, areas and categories: form options.
- The price-copy preview: the Admin approves the whole plan.
- The Captain app's own open offers: a live list, not a table.
- **Demo gap (D-A115):** the demo tables are not paged this way. They read browser data, and D-A119 covers live tables.

## Review of the first pass

The Captain directory, wallets, Merchant directory and pickers follow the rule. Four problems were found and fixed:
1. **Merchant search:** a name search containing a digit, such as «مطعم 7», also matched every phone number with that digit.
2. **Tests on a password-protected PostgreSQL:** five lock tests lost the password when they opened a second connection (`HeldRowLock`).
3. **Wallets:** the page did not step back when the list became shorter.
4. **Hidden count (older bug):** `DataTable` dropped its toolbar when a table had no legend, so the pricing table never showed its row count.

## Verification

Run on 2026-12-13 with synthetic data, in a disposable password-protected PostGIS container that has been removed. The Debug services were not touched.

| Check | Result |
|---|---|
| Backend integration, full suite | **284 passed, 0 failed, 0 skipped** (6 new). Includes Captain and Merchant directories, wallets, authorization matrix and OpenAPI |
| Web, `npm run coverage` | **1161 passed, 0 failed, 5 skipped** (the opt-in live tests). Coverage 94.93 / 92.88 / 96.21 / 96.85, floors met |
| Web live tests against a disposable API | **5 of 5 passed**, three runs in a row with `--no-file-parallelism`. The first run, in parallel, had one failed sign-in (below) |
| `npm run build` | Passed |
| Browser, headless Chrome at 1360 and 390 px | All eight paged pages opened page 2 with the right rows and count; Captain search in the offer dialog worked. No horizontal overflow, no console exception |
| Flutter | Not run: no Dart change |

**Remaining gaps**
- The plain Backend build still stops on the known NuGet advisories `NU1902` and `NU1903`. The run used the documented flag.
- Query plans were not measured on a large data set, and no index was added.
- **Found, not changed:** simultaneous sign-ins to one account can answer `409 concurrent_update`, even with the right password. In a small test, a wrong-password request sent at the same moment was enough to cause it. It is older than this task and needs its own decision.

## PostgreSQL impact

The account queries filter and order using existing columns. The account implementation requires no database migration. Evaluate query plans on representative data before adding an index. The editable ERD documents which existing relationships supply the read. The generated physical catalog remains the schema reference.

## Proposal only — Captain and Merchant registration codes

D-A106 already assigns a unique, stable `auth.users.user_number` from a single sequence shared by all roles. The current display code `U-…` is exposed in the user's own account view. Reusing that number with a role prefix would need an explicit decision to expose it to Admins, and produces a shared suffix rather than a separate sequence from 0001.

If each roster must start independently at 0001, consider a separate immutable bigint for the approved Captain and for the Merchant branch. Render codes such as `KP-0001` and `MT-0001` in the first Admin list column and in the detail view, with digits beyond four when needed. Keep the existing UUID keys and D-A106 numbers. An exact search can parse a prefix and number and query the unique index. Use the stored number for support and audit references. A number derived from row position could change when rows are filtered or removed. The Captain issuance event would need approval. Issuing at approval numbers roster entries, while issuance on application introduces gaps from incomplete or rejected registrations.

An independent numbering migration would backfill existing entries in ascending registration order with a deterministic tie-breaker, enforce unique numbers, and provision concurrent new entries from separate database sequences. Verify that repeated requests preserve an assigned code and that simultaneous registrations receive distinct codes. Sequence gaps are possible after a rollback. If strict gaplessness is a product requirement, it needs a separate design and would add write contention. None of these numbering options is approved by this task. [PostgreSQL sequence semantics](https://www.postgresql.org/docs/current/functions-sequence.html).

### Recommendation for the owner's decision

**Issue the Captain number at approval, not on application.**
- The number then means "an approved Captain". A rejected or waiting applicant never has one.
- Issued on application, every rejected request leaves a permanent gap. This already happens to `U-…` numbers, because the applicant's identity is created on application.
- **Gaps stay possible either way.** A PostgreSQL sequence does not give a number back when a transaction rolls back. Read `KP-0007` as a name, not as "the seventh Captain".
- Numbers given at approval follow the approval order. The Captain table follows the application order, so the two can differ.

Merchants have no approval step, so `MT-…` would be issued when the branch is created.

**To decide:** (1) separate numbers per role, or the existing shared user number with a prefix; (2) approval or application; (3) whether small gaps are acceptable. Until then UUIDs and the `U-…` policy (D-A106) stay as they are, and nothing was built.
