# Smaller Admin reads

Date: 2026-12-13. State: implemented, local and test only, **uncommitted**. No migration, index or dependency change. D-P59 stays open.

Each Admin view now asks the server only for what it shows. **Restart the Debug API before using the new Web build:** it calls three new routes.

## What changed

| View | Before | Now |
|---|---|---|
| Dashboard | First page of registrations, for its total | `GET /admin/captain-registration-requests/summary` → `{pending}` |
| Merchant drawer | Branch, a pricing page for its counters, orders | `GET /admin/merchants/{id}/summary` (branch and counters), and the ten latest orders |
| External order form | The branch's full price list, filtered in the browser | `GET /admin/merchants/{id}/orderable-areas?q&page`: ten areas, searched and paged on the server |
| Price-copy review | Preview plus the full price list | The preview only. Each row now carries `targetOrderable` |
| Private offer | The API loaded and ranked every matching Captain; the browser also got coordinates | PostgreSQL ranks them and returns ten rows with distance and location age |

- **Area choice:** the chosen area stays while the Admin searches or changes page. The list shows no fee, because the quote is the only fee.
- **Offer candidates:** `location`, `isAvailable` and `walletBalanceFils` left the response. The Web dialog was the only client and did not show them. Sending and accepting an offer still check eligibility again under locks.
- **Copy preview:** `targetOrderable` is a hint and not part of `planVersion`, so a coverage change does not outdate a reviewed plan.

## Measurements

Five-run averages on loopback with 600 areas, 5,000 Captains and 300 pending registrations. PostgreSQL ran emulated (amd64), so compare the columns and do not read the times as production figures.

| Flow | Requests | Response bytes | Rows from PostgreSQL | PostgreSQL ms | HTTP ms |
|---|---|---|---|---|---|
| Dashboard count | 1 → 1 | 2,325 → 15 | 12 → 2 | 0.07 → 0.05 | 2.5 → 2.0 |
| Merchant drawer | 3 → 2 | 6,446 → 3,750 | 29 → 17 | 1.51 → 1.10 | 11.0 → 7.0 |
| External form, choose a branch | 1 → 1 | 157,254 → 1,005 | 603 → 13 | 0.69 → 0.66 | 4.8 → 4.9 |
| External form, one area search | 0 → 1 | 0 → 156 | 0 → 4 | 0 → 0.69 | 0 → 5.1 |
| Copy review | 2 → 1 | 215,825 → 65,471 | 1,956 → 1,052 | 1.17 → 0.67 | 9.0 → 6.0 |
| Candidates, page 1 | 1 → 1 | 3,648 → 2,099 | 5,003 → 23 | 11.76 → 11.93 | 17.9 → 17.9 |
| Candidates, page 300 | 1 → 1 | 3,791 → 2,261 | 5,003 → 23 | 10.27 → 13.45 | 17.0 → 18.3 |
| Candidates, with a search | 1 → 1 | 3,623 → 2,101 | 114 → 23 | 21.38 → 5.30 | 28.2 → 11.0 |

**Candidate ranking before the page limit.** The query still reads every matching Captain, works out eligibility and distance, counts the totals, sorts and then keeps ten. The order depends on live data (location age, wallet, session), so no index can replace that work, and none was added.
- Without a search it is **not faster on loopback**. The gain is that about 5,000 rows (roughly 700 KB) no longer travel from PostgreSQL to the API on each request.
- With a search it is about 2.5 times faster.

## Remaining full reads

| Read | Who needs it | Why |
|---|---|---|
| `GET /admin/merchants/{id}/pricing` | No Web page | Kept so that existing API clients do not break |
| `GET /merchant/destinations` | Merchant order form and printable area list | The printout needs every area |
| Price-copy preview | Copy review | The Admin approves the whole plan. It reads the source's priced areas only |
| Governorates, areas, categories | Admin forms | Form options |

Quotes, order creation and saving one price also read every area at that time. They read one since [the next task](2026-12-13-query-search-and-sessions.md).

## Checks

| Check | Result |
|---|---|
| Backend, full suite | **289 passed, 0 failed, 0 skipped**. Five new tests in `ApiEfficiencyTests`; the role tests cover the three new routes |
| Candidate order, old build against new | 7,177 output lines **identical**: every page, four searches, ties, stale fixes, revoked sessions, missing rows |
| Web, `npm run coverage` | **1174 passed, 0 failed, 5 skipped** (the opt-in live tests). Coverage 94.93 / 92.88 / 96.23 / 96.86 |
| Type check and production build | Passed |
| Web live tests on a disposable API | **5 of 5 passed** |
| Browser, headless Chrome | Request counts as above. An area on page 45 was chosen and kept during a search. No overflow or exception |
| Not run | Flutter (no Dart change), hosted environments, Safari and Firefox. The browser check had no Google Maps key, so it did not create an external order; unit tests cover that step |

## Notes

- **Older intermittent test:** `Bootstrap_is_concurrency_safe…` failed once in the first full run and once in eight runs alone. `BootstrapAdminService` checks for an Admin and then for the username in two queries before it takes its lock. If another bootstrap commits between them, the result is `ConflictExistingAccount` instead of `AlreadyBootstrapped`. No second Admin is created. This is authentication code outside this task, so it was not changed.
- **Sorting names:** ties are ordered by name in byte order, as before. Only names with characters outside the basic Unicode range (such as emoji) could sort differently.
- **Demo (D-A115):** no gap. The demo reads its own browser data, and its external order form keeps its simple area list.
