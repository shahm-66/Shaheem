# One-statement reads, economical search and session fixes

Date: 2026-12-13. State: implemented, local and test only, **uncommitted**. No migration, index or dependency change. OTP is outside this task. D-P59 stays open for both who pays and who receives the external delivery fee.

**Restart the Debug API** to get the server changes. No route or response shape changed, so the old and new Web builds work with either.

## What changed

### Offer candidates describe one moment

The page, the two counts, eligibility, reasons, location age and distance now come from **one SQL statement** and one captured time. Before, the counts and the page were separate queries, so a Captain who changed between them could be counted one way and shown another. Order, ties, limits and the ten-row page are the same. Sending and accepting an offer still check eligibility again under locks.

### Pricing reads one area

Quotes, order creation (Merchant and external) and saving one price read only the chosen area. A second short query asks "does the branch have any orderable area?" only when the chosen one is not orderable, to choose between `no_orderable_destination` and `destination_not_orderable`. Error order, quote binding and expiry, idempotency, locks and audit are unchanged. `GET /merchant/destinations` stays complete because Merchants print it; PostgreSQL now filters it.

### The oldest-first default is retired (D-A119)

> **Superseded the same day.** The owner approved name, then ID, and it is implemented: [directory name order](2026-12-13-directory-name-order.md). The text below is history.

The owner retired "oldest registration first" as the **default rule** for the Captain and Merchant directories and the wallet list that shares the Captain read. The new order is [D-P63](../decisions/OPEN_QUESTIONS.md), waiting for the owner. Until then the code keeps its current stable order (registration time, then ID) as a **temporary** one. Ten rows per page and the totals stay. The dispatch queue, the registration queue, order history and offer ranking are not affected.

**Recommendation for D-P63**
- **Default:** display name A–Z with an Arabic collation, then the unique ID. Staff look people up by name.
- **Status and availability:** filters, not sort order.
- **Other views:** newest first for "recent sign-ups", and status first for a triage view, if these are built.
- **Evidence:** `ar-x-icu` exists in the PostgreSQL 18 image used for tests. The byte order used today puts «احمد» after «إبراهيم» and apart from «أحمد»; `ar-x-icu` puts «أحمد» and «احمد» together. Check that the hosted database has the collation before choosing.

### Search asks only when it can help

| Field | Kind | Behaviour now |
|---|---|---|
| Branch search on the external order form | Search only | Nothing on open, focus or one letter. Reads after two letters and 300 ms, or on Enter |
| Source branch in «نسخ الأسعار من تاجر» | Search only | Same. Before, it loaded ten branches when the dialog opened |
| Captains, Merchants, branch pricing, offer candidates, delivery areas | Directory | One first page. Typing returns to page 1 and reads once after 300 ms. Clearing reads once |
| Merchant «المناطق» page | Local | Filters the complete printable list in the browser. No requests |
| Place search on the map | Outside the API | Already waited for two letters and cancelled old requests. Unchanged |

- **Letters** exclude outer spaces, Arabic diacritics and tatweel.
- **The chosen branch stays** while the Admin searches for another one. Typing no longer clears the branch, its area and its quote.
- **Outdated requests are cancelled**, down to PostgreSQL. A late answer is never shown.
- **Identical reads at the same moment share one request.** The key is the session, route, filters and page. Nothing is kept after the answer, because no repeated-read problem was measured that needs a cache.
- **No search index.** The slowest search over 5,000 Captains took 14 ms in an emulated PostgreSQL.

### Sessions

| Defect found | Web | Flutter |
|---|---|---|
| A refresh that finished after sign-out brought the session back | Fixed | Fixed |
| A late answer or `401` from the previous account was retried as, or ended, the new account | Fixed | Fixed |
| A late `401` for a token that was already renewed caused a second refresh | Fixed | Fixed |
| Two tabs sent the same single-use refresh cookie, and the server revoked the session as stolen | Fixed with a browser lock (Web Locks) | One app instance |
| Sign-out with an expired access token left the cookie, so a reload signed back in | Fixed: renews once, only to revoke | Not affected: the device token is deleted |
| A sign-in that finished after sign-out was kept | Not affected: calls are ordered | Fixed |

The server's rotation and reuse detection did not change. The access token stays in memory, and no token is shared between tabs.

## Measurements

5,000 Captains, 2,000 Merchants and a branch with 601 priced areas. Averages of 15 calls on loopback. PostgreSQL ran emulated (amd64), so compare the columns and do not read the times as production figures. Rows and statements include session checks.

| Operation | Statements | Rows from PostgreSQL | PostgreSQL ms | HTTP ms (median) |
|---|---|---|---|---|
| Merchant quote | 5 → 5 | 606 → 5 | 1.02 → 0.23 | 4.1 → 3.2 |
| Merchant creates an order | 11 → 11 | 612 → 11 | 1.37 → 0.62 | 8.0 → 7.4 |
| Admin quote | 6 → 6 | 607 → 6 | 0.90 → 0.19 | 4.1 → 3.2 |
| Admin creates an external order | 12 → 12 | 613 → 12 | 1.40 → 0.61 | 9.1 → 7.9 |
| Save one price | 8 → 8 | 609 → 8 | 1.24 → 0.21 | 5.8 → 5.1 |
| Printable destination list | 4 → 4 | 605 → 604 | 0.70 → 0.85 | 3.7 → 4.3 |
| Candidates, page 1 | 5 → 4 | 23 → 13 | 10.39 → 10.25 | 16.5 → 15.8 |
| Candidates, page 400 | 5 → 4 | 23 → 13 | 11.61 → 14.28 | 17.5 → 19.7 |
| Candidates, with a search | 5 → 4 | 23 → 13 | 8.40 → 7.57 | 13.5 → 13.2 |
| Candidates, page past the end | 5 → 4 | 4 → 4 | 20.67 → 13.87 | 27.6 → 19.0 |

- **Candidates are not faster in general.** The gain is a consistent answer. A deep page is slightly slower, because the counts and the page now share one plan.
- **The quote plan uses existing indexes** (`pk_merchant_area_coverage`, `ix_merchant_area_prices_area_id`, `uq_areas_id_governorate`): 9 buffer reads.

| Directory read | PostgreSQL ms | HTTP ms (median) |
|---|---|---|
| Captains: first page / page 150 | 6.8 / 7.1 | 13.3 / 12.9 |
| Captains: name search (635 results) / one letter (every Captain) | 12.4 / 14.2 | 17.6 / 18.6 |
| Merchants: first page / name search (400 results) | 0.5 / 2.4 | 3.5 / 6.9 |

## Checks

| Check | Result |
|---|---|
| Plain Backend build | **Fails** on six package advisories, as before: NU1902 and NU1903 for `Microsoft.AspNetCore.Identity.EntityFrameworkCore` 10.0.14, `Microsoft.Extensions.Identity.Core` 10.0.14 and `Microsoft.Bcl.Cryptography` 10.0.2. With `'-p:WarningsNotAsErrors="NU1902;NU1903"'`: 0 errors |
| Backend, full suite | **299 passed, 0 failed, 0 skipped** on disposable PostGIS (10 new, `QueryShapeTests`) |
| The new tests on the old code | 8 of 10 fail, as they should. The other two check that blockers and their order did not change, and pass on both |
| Candidates, old build against new | 30 pages and searches, including the eligible/blocked boundary and pages past the end: **identical** |
| Web, `npm run coverage` | **1200 passed, 0 failed, 5 skipped** (the opt-in live tests). Coverage 94.98 / 92.74 / 96.24 / 96.99 |
| Type check and production build | Passed |
| Web live tests on an isolated API | **5 of 5 passed** |
| Browser, headless Chrome | Request counts as in the search table. Two tabs with expired access tokens: one refresh each, both accepted. Sign-out with an expired token, reload, the other tab, a Merchant signing in afterwards: all correct. No token in storage, no page exception |
| Cancellation | A directory query waiting in PostgreSQL disappeared after the client disconnected |
| Flutter | `flutter analyze` clean. **1235 passed, 2 skipped** (6 new). The 2 opt-in live tests passed on the isolated API |
| iOS simulator | Passed on a separate iPhone 17e simulator (iOS 26.5): sign-in, Keychain restore after relaunch with three calls at once, and a sign-out that overtook a refresh. The stored token was gone and the server session revoked. The check drove the session code directly, not the app screens |
| Not run | Android, a physical iPhone, hosted environments, Safari and Firefox |

## Remaining limits

- **Reload during a refresh.** If the page or app closes after the server renewed the token and before the answer is stored, the new credential is lost and the user signs in again. The server has no grace period for this, by design.
- **Two accounts in one browser.** The refresh cookie is shared. If one tab signs in as another account, the first tab ends at its next refresh. If the first tab signs out before that, the server also clears the new account's cookie, and that account signs in again when its access token ends.
- **No Web Locks** (an insecure origin): calls are ordered inside one tab only. HTTPS and `localhost` both have it.
- **Flutter sign-out with an expired access token** leaves the server session until its fixed expiry. Its only refresh token is deleted from the device.
- **Full reads that stay:** `GET …/pricing` (API clients), the printable destination list, the price-copy plan, and form options.
- **Intermittent test fixed:** `Merchant_order_to_private_offer_to_acceptance…` failed in one of the full runs. Its fake clock gave the offer and the acceptance the same time, so sorting by time could return either first. The test now moves the clock one second between them. The last three full runs passed.
- **Older intermittent test:** `Bootstrap_is_concurrency_safe…` ([details](2026-12-13-api-efficiency-reads.md#notes)) did not fail in this task and was not changed.
- **Demo (D-A115):** no gap. The demo has no server search and no API session.
