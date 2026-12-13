# Route permission matrix

Verified 2026-12-13 on the local/test Backend. It lists every `/api/v1` route and who may call it. The product rules behind it are in [Authorization and sessions](AUTHORIZATION_AND_SESSIONS.md), and request and response shapes are in [API contracts](API_CONTRACTS.md).

**The Backend decides.** Hidden buttons and guarded pages in the clients are convenience only.

This table is also a test. `AuthorizationMatrixTests` ([source](../../backend/tests/Integration/AuthorizationMatrixTests.cs)) compares the same list with the routes the server really maps. A route that is added, removed or given another role fails the test until the test and this page are updated.

## How every protected route is checked

1. **Session.** The access token must be valid, and its session is read from the database on every request. A session ended by sign-out, suspension or password reset gets `401 invalid_session` at once.
2. **Role.** The route group requires Admin, Merchant or Captain. Another role gets `403 forbidden`.
3. **Resource.** A Merchant reaches only its own branch, and a Captain only their own account, offers and assigned orders. Anything else answers `404 not_found`, the same as a missing record. The account comes from the session, never from the request.
4. **Admin target.** The server checks that the id in the path belongs to the right kind of account. Admin accounts cannot be suspended or reset through these routes (`404 account_not_found`).

A refusal changes nothing. The tests compare a digest of every row in every application table before and after.

### Evidence

| Ref | What the test proves |
|---|---|
| **R** | `Every_route_has_the_documented_role`: the mapped routes and roles are exactly the ones below |
| **S** | `Every_protected_route_refuses_bad_sessions_and_other_roles_and_changes_nothing`: each protected route is called with no token, an invalid token, an expired token, an ended session and each other role. More than 300 refusals, database unchanged |
| **O** | `Another_branch_and_another_Captain_cannot_reach_a_resource_and_change_nothing` |
| **T** | `Admin_writes_on_a_Captain_hit_the_chosen_account_once_and_are_attributed`: only the chosen Captain changes, one audit event with the Admin as actor, a retry replays, and no password in the audit |

R and S apply to every protected route. The tables name O and T only where they add something.

## Public and proof-gated routes

| Route | Called by | Control |
|---|---|---|
| `POST /auth/login` | Web, Flutter | Username and password, rate limits and lockout. Browser clients also need an allowed `Origin` |
| `POST /auth/refresh` | Web, Flutter | Web: HttpOnly cookie, allowed `Origin` and `X-Shahm-Csrf`. Flutter: refresh token in the body. Reusing an old token ends the session |
| `POST /captain/registration-requests` | Flutter | Public, rate limited, `Idempotency-Key`. Creates an inactive applicant with no role and no session. Not mapped in Staging |
| `GET /captain/registration-requests/{requestId}/status` | Flutter | The applicant's own proof, kept in the device's secure storage. Not mapped in Staging |

`POST /auth/logout` and `GET /auth/me` need any live session and act only on that session.

## Admin

| Route | Web action | Extra scope or evidence |
|---|---|---|
| `GET /admin/captains` | Bounded legacy first-page array | |
| `GET /admin/captains/directory` | Captain table, wallets, page and filter results | Name then ID, at most 10 rows. Exact `KP-` code search. The Captain number is Admin-only and never grants access |
| `GET /admin/captains/{captainId}` | Captain drawer, edit and rating forms | No password or hash |
| `GET /admin/captains/{captainId}/offer-eligibility` | Captain drawer | Captains only; no coordinates. O |
| `PATCH /admin/captains/{captainId}` | Edit Captain | Captains only. T |
| `PUT /admin/captains/{captainId}/rating` | Rate Captain (row and drawer) | Captains only. T |
| `POST /admin/accounts/{userId}/password-reset` | Reset password (Captain, Merchant) | Not Admin accounts. Ends the target's sessions. T |
| `POST /admin/accounts/{userId}/status` | Suspend or reactivate sign-in (Captain, Merchant) | Not Admin accounts. Refused during an active delivery. O, T |
| `POST /admin/captains/{captainId}/recharges`, `/debits` | «محافظ الكباتن» only. The Captains page does not call them | Captains only |
| `POST /admin/captains` | None (operator and test path) | Mapped only when provisioning is enabled |
| `GET /admin/captain-registration-requests/summary` | Dashboard count | Counter only. Not mapped in Staging |
| `GET /admin/captain-registration-requests/directory`, `POST …/{requestId}/approve`, `/reject` | Registration review | Not mapped in Staging |
| `GET /admin/captain-registration-requests` | None (first ten rows) | Not mapped in Staging |
| `GET /admin/governorates`, `GET /admin/areas`, `GET /admin/merchant-categories` | Merchant forms and pricing | |
| `GET /admin/governorates/{governorateId}`, `POST /admin/governorates`, `PATCH …/{governorateId}` | None yet | |
| `GET /admin/areas/{areaId}`, `POST /admin/areas`, `PATCH …/{areaId}`, `POST /admin/areas/bundles`, `/bundles/preview` | None yet | |
| `GET /admin/merchants` | None (the directory is used) | |
| `GET /admin/merchants/directory`, `GET /admin/merchants/{merchantId}` | Merchant list, pricing page, edit | The directory says whether create and rename are available |
| `GET /admin/merchants/{merchantId}/summary` | Merchant drawer | Branch and counters, no pricing rows |
| `GET /admin/merchants/{merchantId}/orderable-areas` | Area list of the external order form | One branch, no fees |
| `POST /admin/merchants` | Add Merchant | Not mapped in Staging |
| `PATCH /admin/merchants/{merchantId}`, `PATCH …/pickup` | Edit business details, pickup | |
| `PUT /admin/merchants/{merchantId}/username` | Change username | Not mapped in Staging |
| `GET /admin/merchants/{merchantId}/orders` | Branch orders | |
| `GET …/{merchantId}/pricing/directory`, `PUT …/pricing/{areaId}`, `PUT …/coverage` | Pricing and coverage | |
| `GET …/{merchantId}/pricing` | None | Complete catalogue, kept for API clients |
| `POST …/pricing/copy/preview`, `POST …/pricing/copy`, `GET …/pricing/copy-history/directory` | Price copy | |
| `GET …/pricing/copy-history` | None (latest ten rows) | |
| `POST /admin/merchants/{merchantId}/delivery-quotes`, `POST /admin/orders/external` | «طلب كابتن خارجي» | A quote works only for the Admin who asked for it |
| `POST /admin/point-address-lookups` | Address of a tapped point: Merchant pickup and external request | Limited per Admin. Other roles and invalid points never reach Google |
| `GET /admin/orders/directory`, `GET …/{orderRef}/offer-candidates`, `POST …/{orderRef}/private-offer` | «مركز التوزيع» | Eligibility checked again under locks. Candidates carry distance and location age, never coordinates |
| `GET /admin/orders` | None (first ten rows) | |

## Merchant

| Route | Web action | Scope |
|---|---|---|
| `GET /merchant/account`, `GET /merchant/destinations` | Home, settings, areas | Own branch |
| `POST /merchant/delivery-quotes`, `POST /merchant/orders` | Request Captain | Own branch. Another branch cannot use the quote. O |
| `GET /merchant/orders/directory` | Home, orders | Own branch |
| `GET /merchant/orders` | None (newest ten rows) | Own branch |
| `GET /merchant/orders/{orderRef}` | None yet | Own branch. O |
| `POST /merchant/orders/{orderRef}/cancel` | Cancel before arrival | Own branch. O |

## Captain

| Route | Flutter action | Scope |
|---|---|---|
| `GET /captain/profile` | Account, rating | Own account |
| `GET`, `PUT /captain/availability` | Availability switch | Own account |
| `PUT /captain/location` | Foreground location | Own account and current session |
| `GET /captain/offers`, `POST /captain/offers/{offerId}/accept` | Offers | Own offers. O |
| `GET /captain/orders/active` | Current order and the pickup point for external navigation. Opening Google Maps calls no route | Own assignment |
| `GET /captain/orders/{orderRef}` | None yet | Own assignment. O |
| `POST /captain/orders/{orderRef}/arrival` | Arrived at the store | Own assignment. O |

## Demo

Demo pages (`/demo/…` and the demo `/merchant`) work on browser data and never call these routes. Their buttons are outside this matrix.

## Result of the 2026-12-13 check

**No authorization gap was found, and no rule was changed.** One route was added: the Admin eligibility read.

These points need an owner decision. None of them breaks a current rule:

| Point | Today |
|---|---|
| Fresh sign-in or a second factor before a sensitive action (reset, suspend, wallet) | Any live Admin session can do it |
| Admin levels (D-P51) | Every Admin can do everything an Admin can do |
| Two Admins editing the same Captain | The last save wins for the profile and the rating. Both are audited. Merchant edits already refuse an outdated save |
