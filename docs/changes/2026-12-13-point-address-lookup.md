# Address of a tapped map point, looked up by the server

> **Later status (2026-12-14):** this work is now committed and on GitHub in `723fcd3`. It is still not deployed. The text below describes 2026-12-13.

Date: 2026-12-13. State: implemented, local and test only, **uncommitted**, not deployed. Source: the owner's "SHAHM point address lookup implementation" handoff. Decision: [D-A124](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md). Follows the [Google Maps audit](2026-12-13-google-maps-audit-and-navigation.md). D-P59 and [D-P65](../decisions/OPEN_QUESTIONS.md) stay open.

## 1. What changed

| | Before | Now |
|---|---|---|
| Who asks Google for the address | The browser, through the Maps JavaScript geocoder (v3) | The SHAHM API, through Geocoding **v4** |
| With the Demo Key | Refused (`REQUEST_DENIED`) | Answered |
| Five quick taps | Five calls | **One call**, for the last point |
| Choosing a search suggestion | Uses the place's own address | Unchanged: no address lookup |
| Moving or zooming the map | No lookup | Unchanged |
| A failed lookup | One general message | The point is kept, with a message for the cause and «إعادة جلب العنوان» |

Both screens use it: the Merchant pickup picker and the external-order destination. The demo portal makes no lookup and says so.

## 2. The endpoint

`POST /api/v1/admin/point-address-lookups`, Admin only. Full contract: [API contracts](../backend/API_CONTRACTS.md#point-address-lookup-d-a124).

- **Checked before Google is called:** session, role, point, then the limit of 20 lookups per Admin per minute. A refusal at any step sends nothing to Google.
- **Asked of Google:** one field, `results.formattedAddress`, in Arabic for Jordan, with a 5-second timeout and no automatic retry.
- **Plus codes** such as «XW3M+VPW، عمّان» are skipped when a street address is available. Google returned one first in the real check.
- **Not stored or logged:** the lookup reads and writes no SHAHM table beyond the normal session check. Logs hold Google's status only, never the key, point or address.

**What is saved is unchanged.** A branch saves coordinates only, in `accounts.merchant_pickup_locations`. An external order saves the point, the place ID and the address text on the order. D-P65 covers that data.

## 3. The Web side

- A tap waits 400 ms, so quick taps become one request. A request already running for the same point is shared.
- Clearing the point, choosing a suggestion, changing the branch, resetting and signing out cancel the lookup. A late answer is ignored.
- After a limit, retry waits for the time the server gives (60 seconds if none) without sending requests. Nothing retries on its own.
- Addresses are not cached.

## 4. Key

The API setting is `Maps:GeocodingApiKey`, separate from the browser key. Without it, lookups answer `address_lookup_unavailable` and the point is kept.

- **Debug launcher:** [`debug-web.sh`](../../backend/scripts/debug-web.sh) passes the Demo Key from the git-ignored `web_frontend/.env.local` to the local API. It is not printed or put on a command line.
- **Standalone API:** .NET user secrets. See the [runbook](../backend/LOCAL_DEVELOPMENT.md#maps).
- **Production:** the client's own server key, restricted to the Geocoding API and the server's address.

No Google account setting, key restriction or billing was changed.

## 5. Real Demo Key check

Headless Chrome on `http://localhost:5199` with an isolated API, synthetic Admin and public places in Amman. Nothing was saved. **Both screens behaved the same.**

| Action | Address lookups (SHAHM → Google) | Result |
|---|---|---|
| Open the map | 0 | Drawn by Google |
| One tap | 1 → 1 | Marker placed, street address shown |
| Five quick taps | 1 → 1 | Address of the last point |
| Move and zoom | 0 | Map tiles only |
| Search, choose a suggestion | 0 | Five suggestions, one place-details call, the place's address shown |
| Google refuses the key (made-up key) | 1 → 1 | Message shown, point kept |
| Three quick presses on retry | 1 → 1 | Address shown |

The browser made no geocoder calls.

| Size | Bytes |
|---|---|
| SHAHM request / answer | 50–61 / 56 |
| Google answer, one field / all fields | 1,248 / 27,381 |

About nine lookups of the daily 100 were used. **Correction:** the first three trial calls got `403` and first looked like the key being refused. They had been sent with an empty key, because the value in `.env.local` starts with a space. The API now trims the setting.

**Not checked with real Google:** the daily quota running out, and a timeout. Both are covered by fixtures.

## 6. Checks

| Check | Result |
|---|---|
| Backend, disposable PostGIS | **344 passed** |
| Web tests, types, build | **1259 passed, 5 skipped**; types and build OK |
| Web live tests against the isolated API | **5 of 5** |
| OpenAPI and `/swagger` | Route documented with Bearer, schemas, `429` and provider errors. Swagger stays off in Staging |
| Plain Backend build | Blocked by the existing advisories NU1902 and NU1903 |
| Debug launcher key handling | Syntax and key parsing checked. **The launcher itself was not run**, because a Debug session was open |
| Flutter | Not run; no Flutter change |

**One earlier Backend run had a failure** in `Bootstrap_is_concurrency_safe…`; the final run passed. The cause is older than this task: `BootstrapAdminService` checks for Admins and then for used names in two separate reads before it takes its lock. If another bootstrap finishes between them, the operator gets a false "name already used" answer. No second Admin is created. Not fixed here.

**Test isolation:** the Web tests now run with an empty Maps key. A key in `.env.local` would otherwise have reached real Google.

## 7. What remains

- **Relaunch Debug.** The API running during this task was an older build without the route.
- **Production key and quota** on the client's Google project.
- **Before real orders:** D-P65 and D-P59.
