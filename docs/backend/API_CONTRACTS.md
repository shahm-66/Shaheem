# API contracts

- **Implemented (R1, source in `backend/shahm/`):** the authentication and Admin account routes in the next section, checked against the endpoint source and the integration tests on 2026-12-05.
- **Implemented (R2, 2026-12-05):** Catalogue, Merchants, coverage and prices, and Captain administration; see [Implemented — R2](#implemented--catalogue-merchants-pricing-and-captain-administration-r2).
- **Everything under [Proposed business routes](#proposed-business-routes-not-implemented) is design.** No client calls any of it.
- **Approved API governance** (D-A54): REST `/api/v1` + OpenAPI, stable RFC 9457 codes, POST business commands for sensitive order transitions, generated Dart/TypeScript clients. No generated client exists yet.

## Implemented — authentication and Admin accounts (R1)

### Conventions

- **OpenAPI** at runtime: `/openapi/v1.json`, served in **Development, Testing and Staging**. In Staging it sits behind the team access gate. It is not served in Production or any other environment.
  - Each operation lists the codes its handler and endpoint filters can return under `x-shahm-error-codes`, taken from `WithProblems(…)` metadata.
  - The full catalog, including global codes, is under `info.x-shahm-error-codes`.
  - **Since 2026-12-06** ([task](../changes/2026-12-06-frontend-api-integration-and-swagger.md)), the document also states each operation's contract headers. They are derived from route metadata, so they cannot drift from the handlers:
    - A `bearer` HTTP security scheme (JWT access token). Every operation without `AllowAnonymous` carries it. Today 36 operations are secured; 4 are anonymous: login, refresh, registration submit and registration status.
    - `Idempotency-Key` (required, UUID) on every operation that declares `invalid_idempotency_key` (19 operations).
    - `X-Shahm-Registration-Proof` (required) on the two operations that declare `invalid_registration_proof`.
    - `X-Shahm-Csrf` (optional; browser clients only) on refresh and logout.
    - Summaries and descriptions on the auth, registration and Captain-profile operations.
  - `X-Shahm-Team-Access` is deliberately **not** documented as a parameter or a security scheme. A test asserts it never appears in the document.
- **Swagger UI** at **`/swagger`**, over the generated `/openapi/v1.json`, in **local development mode only** (Debug build, `Development`/`Testing` and `LocalDevelopment:Enabled=true`; D-A128, 2026-12-15 — before, the environment name was enough) (Swashbuckle.AspNetCore.SwaggerUI 11.0.1, the static UI only; the document still comes from Microsoft.AspNetCore.OpenApi). Outside that mode `/openapi/v1.json` is served only with `OpenApi:ServeBehindTeamAccess=true` behind the team gate, never in Production ([operations](OPERATIONS.md#2a-real-order-gate-and-hosted-configuration-d-p65-open-d-a127-d-a128)).
  - It shows operation ids and request durations. Try-it-out is on, and authorization is not persisted in the browser.
  - It is **not mapped in Staging**: `/swagger` answers `403 team_access_denied` without a team token and `404` with one. See [`STAGING_RENDER.md`](STAGING_RENDER.md#how-staging-is-gated-implemented).
  - Examples in the document are synthetic; no credential, token or proof is configured in it.
- **Bodies:** JSON (`application/json`). Login, refresh, create Captain, password reset and status accept at most **16 KiB**.
- **Errors:** `application/problem+json` (RFC 9457) with `type` (`urn:shahm:problem:<code-with-hyphens>`), `title`, `status`, `code` and `traceId`. Field errors add `errors: { field: [code] }`.
- **Caching:** every `/api/v1` route that runs sends `Cache-Control: no-store`, refusals included (D-A123, 2026-12-13). A request stopped earlier, such as a `401` without a token, carries no data and no such header.
- **CORS** applies only to the origins in `Auth:Browser:AllowedOrigins`.
  - It allows credentials, the request headers `Content-Type`, `Authorization`, `Idempotency-Key` and `X-Shahm-Csrf`, and exposes `Retry-After`, `Idempotent-Replayed` and `Location`.
  - `X-Shahm-Team-Access` is **not** an allowed CORS header, so a browser page cannot reach a Staging deployment (Postman-only, by design; from source, not runtime-tested).

### Routes

| Route | Who | Request | Success | Route-level error codes (OpenAPI `x-shahm-error-codes`) |
|---|---|---|---|---|
| `POST /api/v1/auth/login` | Anonymous. Rate-limited per client IP (fixed window) and per username (`LoginThrottle`) | `{username, password, clientType}`, `clientType` ∈ `admin_web`, `merchant_web`, `captain_mobile`. **Browser types** need an allow-listed `Origin` (no CSRF header at login). **`captain_mobile`** must not send `Origin` | `200 {tokenType:"Bearer", accessToken, accessTokenExpiresAt, sessionExpiresAt, refreshToken?, user}`. `refreshToken` only for `captain_mobile`; browsers get the `__Host-shahm_refresh` cookie | `invalid_request`, `validation_failed`, `invalid_credentials`, `csrf_failed`, `payload_too_large`, `unsupported_media_type`, `rate_limited`, `service_unavailable` |
| `POST /api/v1/auth/refresh` | Anonymous (refresh credential). Rate-limited per IP | **Browser:** cookie + allow-listed `Origin` + `X-Shahm-Csrf: 1`, no body. **Native:** `{refreshToken}`, no `Origin`. Cookie **and** body → `400 invalid_request` | `200`, same shape as login. The presented credential is used up | `invalid_request`, `invalid_refresh_token`, `csrf_failed`, `payload_too_large`, `unsupported_media_type`, `rate_limited`, `service_unavailable` |
| `POST /api/v1/auth/logout` | Signed in (Bearer) | Checked against the session's **stored** client type before anything changes. **Browser session:** allow-listed `Origin` + `X-Shahm-Csrf: 1`, cookie sent with `credentials: 'include'`. **Native:** Bearer only, no `Origin`. A rejected logout revokes nothing | `200 {userId, changedAt}`. The session and its refresh family are revoked. Browser: `Set-Cookie` expires the cookie | `invalid_request`, `authentication_required`, `invalid_session`, `csrf_failed`, `service_unavailable` |
| `GET /api/v1/auth/me` | Signed in | — | `200 {userId, username, role, fullName, clientType, sessionExpiresAt}` | `authentication_required`, `invalid_session`, `service_unavailable` |
| `POST /api/v1/admin/captains` | Admin; `Idempotency-Key` (UUID). **Registered only when provisioning is enabled** (see below); otherwise not mapped (since R2 the path answers `405`, because `GET /api/v1/admin/captains` exists) | `{username, password, fullName, phoneNumber}`. Phone: 10 digits after normalization. Full name 1–100 characters | `201` + `Location: /api/v1/admin/captains/{userId}`: `AdminCaptainDto {userId, captainNumber, username, fullName, phoneNumber, isActive:true, isAvailable:false, walletBalanceFils:0, rating:null, ratedAt:null, createdAt}`. `captainNumber` is the display code, for example `KP-0001` (D-A120); every `AdminCaptainDto` carries it. The same transaction creates the wallet and availability rows. The `Location` target `GET …/captains/{id}` is implemented since R2 (`AdminCaptainDetailDto`; no credentials) | `invalid_request`, `validation_failed`, `invalid_idempotency_key`, `authentication_required`, `invalid_session`, `forbidden`, `username_unavailable`, `idempotency_conflict`, `concurrent_update`, `payload_too_large`, `unsupported_media_type`, `password_policy_violation`, `service_unavailable` |
| `POST /api/v1/admin/accounts/{userId}/password-reset` | Admin; `Idempotency-Key` | `{newPassword}` | `200 {userId, changedAt, revokedSessions}`. Never returns either password | as create, minus `username_unavailable`, plus `account_not_found` |
| `POST /api/v1/admin/accounts/{userId}/status` | Admin; `Idempotency-Key` | `{isActive, reason?}` (reason ≤ 200 characters) | `200 {userId, isActive, changed, changedAt, revokedSessions}`. Repeating the current state returns `changed:false` | as create, minus `username_unavailable` and `password_policy_violation`, plus `account_not_found`, `account_has_active_delivery` |

**When `POST /api/v1/admin/captains` is registered** (`AuthOptions.DirectCaptainProvisioningEnabled`, since D-A103 on 2026-12-06). Direct creation of an active Captain is no longer the product workflow — Captains self-register and an Admin approves ([R3](#implemented--captain-self-registration-and-admin-review-r3-d-a103)). It is kept only as a confined operator/test path:

| Profile | Registered when |
|---|---|
| `local-test` (Development or Testing) | Always (integration fixtures, local operators) |
| `staging` (environment `Staging`) | `Auth:Approvals:StagingProvisioningAuthorization` is non-empty (synthetic team accounts) |
| Any other profile | **Never** (before D-A103: with `UsernameReservationDecision`). Such a profile maps the registration routes instead |

The React Admin portal no longer offers direct creation (D-A103).

Profiles: [`AUTHORIZATION_AND_SESSIONS.md`](AUTHORIZATION_AND_SESSIONS.md#4-policy-profiles-verified-in-source).

**Target and scope rules:**
- The two account routes act only on Merchant or Captain accounts. An Admin target or an unknown ID returns `404 account_not_found`.
- Since R2 they act on Merchant accounts too (`userId` of the Merchant's login).

`POST /api/v1/admin/merchants` is implemented in R2 (below), under its own registration rule.

### Idempotency (Admin commands; D-A56)

- The key is scoped per actor and command.
  - **Same key + same body:** returns the stored status, body and `Location` with `Idempotent-Replayed: true`.
  - **Same key + different body:** `409 idempotency_conflict`.
  - **Same key while the first request is still processing:** `409 concurrent_update`.
  - **Missing or non-UUID key:** `400 invalid_idempotency_key`.
- Passwords are never stored in the record. Requests are fingerprinted with HMAC-SHA256 under `Auth:IdempotencyFingerprintKey`, which differs from the JWT key.
- Login and refresh are never replayed from storage.

### Error-code matrix

| Status | `code` | Raised by | When |
|---|---|---|---|
| 400 | `invalid_request` | Route | Malformed JSON or wrong JSON types; missing body; an `Origin` sent by a native client (login, refresh with a body, logout); cookie and body both sent to refresh |
| 400 | `validation_failed` | Route | Field codes. **Login:** `username_required`, `username_length`, `username_characters`, `password_required`, `password_too_long` (over the configured maximum), `client_type_invalid`. **Create Captain:** the username codes, `password_required`, `full_name_required`, `full_name_too_long`, `phone_invalid`. **Reset/status:** `user_id_invalid` (an unparseable `{userId}`), `password_required` (`newPassword`), `is_active_required`, `reason_too_long` |
| 400 | `invalid_idempotency_key` | Route | Missing or non-UUID `Idempotency-Key` |
| 401 | `invalid_credentials` | Route | Any failed sign-in: unknown, wrong password, locked, inactive, wrong portal. One uniform body |
| 401 | `authentication_required` | Authentication | No bearer token on a protected route |
| 401 | `invalid_session` | Authentication | Token expired or invalid, or the session/user is revoked or inactive |
| 401 | `invalid_refresh_token` | Route | Missing, unknown, expired, revoked or reused refresh credential |
| 403 | `forbidden` | Authorization | Signed in without the required role |
| 403 | `csrf_failed` | Route | Browser login without an allowed `Origin`; browser refresh/logout without an allowed `Origin` **and** `X-Shahm-Csrf: 1` |
| 403 | `team_access_denied` | **Global middleware** | See [below](#403-team_access_denied) |
| 403 | `orders_not_enabled` | Route (D-P65 gate) | Order creation or progression on a deployment that is not a local synthetic one. See [below](#403-orders_not_enabled) |
| 403 | `pickup_source_not_permitted` | Route (D-P65, D-A128) | A Merchant pickup point declared as `google_places` or `google_map_tap` while D-P65 is open. Nothing is written. On `POST /admin/merchants` and `PATCH /admin/merchants/{merchantId}/pickup` |
| 404 | `account_not_found` | Route | Target is not a Merchant/Captain account |
| 404 | `not_found` | Global (status pages) / route | Unknown or unmapped route. Since R2 also an unknown resource id on an R2 route (merchant, governorate, area, Captain) |
| 405 | `method_not_allowed` | Global | Wrong HTTP method. Also `POST /admin/captains` or `POST /admin/merchants` when creation is not registered, because the path exists for `GET` |
| 409 | `username_unavailable` | Route / constraint | Username taken or reserved (field `username`). D-P45 mechanism |
| 409 | `idempotency_conflict` | Route | Same key, different request |
| 409 | `account_has_active_delivery` | Route | Suspending a Captain with an active delivery (D-P54 keeps this refusal). Active means an unended assignment on an order that is not finished |
| 409 | `concurrent_update` | Route / constraint | A lost race, serialization failure, deadlock or in-flight idempotent request; retry |
| 409 | `offer_unavailable` | Route (C1) | The offer expired, was withdrawn or accepted, or belongs to another Captain |
| 409 | `captain_not_eligible` | Route (C1) | Eligibility failed at offer or acceptance; `errors.reasons` holds the codes |
| 409 | `order_not_dispatchable` | Route (C1) | The order is not effectively `pending_dispatch` |
| 409 | `captain_arrived` | Route (C2) | Merchant cancel after the Captain's first arrival |
| 409 | `order_cancelled` | Route (C2) | The order was cancelled (arrival, or a repeat cancel with a new key) |
| 409 | `order_not_cancellable` | Route (C2) | Picked up, delivered or otherwise past cancellation |
| 413 | `payload_too_large` | Route / global | Body over 16 KiB |
| 415 | `unsupported_media_type` | Route / global | Body not `application/json` |
| 422 | `password_policy_violation` | Route | Every route that sets a password (Admin create, Merchant create, reset, Captain registration); never sign-in. Every broken rule is listed, length first. Field codes: `password_too_short` (under 8), `password_too_long` (over 128), `password_missing_uppercase`, `password_missing_lowercase`, `password_missing_digit`, `password_missing_underscore` (`_`, U+005F; it replaced `password_missing_tatweel` on 2026-12-13), `password_invalid_character`, `password_too_common`, `password_contains_username`. The answer never contains the value (D-P53) |
| 429 | `rate_limited` | Route / rate limiter | Login (per IP and per username), refresh (per IP) and point address lookup (per Admin); with `Retry-After` |
| 500 | `internal_error` | Global | Unexpected; no details |
| 502 | `address_lookup_failed` | Route (D-A124) | Google timed out, failed or sent an unusable answer. A retry may work |
| 503 | `address_lookup_unavailable` | Route (D-A124) | No server key, or Google refused it. A retry does not help |
| 503 | `address_lookup_quota_exhausted` | Route (D-A124) | Google's quota is used up; `Retry-After` when Google sent one |
| 503 | `service_unavailable` | Route / authentication / global | Database unavailable, including during the per-request session check |

Client recovery for each code is in [`AUTHORIZATION_AND_SESSIONS.md`](AUTHORIZATION_AND_SESSIONS.md#7-recovery-rules-for-clients).

### `403 team_access_denied`

| | Documented contract | Current effect (source, tests) |
|---|---|---|
| Where | Shared Staging only, or wherever `TeamAccess:Enabled` is true | Active in environment `Staging` (mandatory: startup fails without at least one valid digest) or when `TeamAccess:Enabled=true`. Inactive in Development and Testing by default |
| What | Missing or invalid `X-Shahm-Team-Access` token | The middleware runs **before** routing, CORS, rate limiting and authentication. It covers every path except `/health/live` and `/health/ready`: login, refresh, all API routes, `/openapi/v1.json`, and unknown paths |
| Response | `403` Problem Details, code `team_access_denied` | As documented. The header is removed from the request after the check. A browser CORS preflight would also get 403 |
| OpenAPI | — | Listed in the document-level catalog, not in per-operation `x-shahm-error-codes` (it is global) |
| Client handling | Not a session failure: do not refresh or sign out; fix the team token | No client implements it yet. Neither client calls the API |

Tests: `TeamAccessTests` (no/wrong/empty token on each route class, health open, session and role still enforced, rotation, OpenAPI, no token in logs). Evidence: [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md) (2026-12-05).

### `403 orders_not_enabled`

Added 2026-12-15 ([record](../changes/2026-12-15-corrective-stabilization-after-codex-review.md#f1--d-p65-fail-closed-guard-critical)). **D-P65 stays open**; this is the technical guard behind its "no real orders" rule.

| | Contract |
|---|---|
| Routes | `POST /merchant/orders`, `POST /admin/orders/external`, `POST /admin/orders/{orderRef}/private-offer`, `POST /captain/offers/{offerId}/accept`, `POST /captain/orders/{orderRef}/arrival` (listed in each operation's `x-shahm-error-codes`) |
| When | Any layer of the gate fails: Release build, environment other than `Development`/`Testing`, no `LocalSynthetic:Enabled=true`, trusted proxies configured, non-loopback database, database without the v2 synthetic marker of its own cluster, a non-loopback listener, or a request that is not local (peer, `Host`, proxy headers). See [operations](OPERATIONS.md#2a-real-order-gate-and-hosted-configuration-d-p65-open-d-a127-d-a128) (D-A127, D-A128, 2026-12-15) |
| Not affected | Quotes (they hold merchant, area and fee only), every read, `POST /merchant/orders/{orderRef}/cancel`, availability, location, catalogue, pricing, accounts, wallets |
| Order | After authentication and authorization (`401`/`403 forbidden` come first), before the handler: no idempotency record, lock or write happens |
| Bypass | None: no setting, header, query value, role or body field is read. An EF save that would create or advance order work (adds, and since D-A129 modifications such as acceptance or arrival) is refused in the persistence layer; on a database not marked synthetic the R11 trigger refuses the same writes from any path (bulk update, raw SQL), answered as this problem |
| Enabling | Only after D-P65 is decided and the owner approves, by a reviewed code change to `RealOrderGate` |
| Client handling | Not a session failure. Show that orders are not available on this service; do not retry |

Tests: `RealOrderGateTests` (Production profile + restricted runtime login).

## Implemented — Catalogue, Merchants, pricing and Captain administration (R2)

Source: `backend/shahm/Modules/{Catalogue,Accounts,Pricing}`; task record [`../changes/2026-12-05-backend-implementation-r2.md`](../changes/2026-12-05-backend-implementation-r2.md). Conventions are those of R1 (Problem Details, OpenAPI `x-shahm-error-codes`, 16 KiB bodies unless stated). **Every command** (POST/PATCH/PUT below) needs a UUID `Idempotency-Key` and follows the [idempotency rules](#idempotency-admin-commands-d-a56): same key + same body replays with `Idempotent-Replayed: true`, different body → `409 idempotency_conflict`. Ids in the path that are not UUIDs → `400 validation_failed` with `{field}_invalid` (for example `merchant_id_invalid`). Unknown ids → `404 not_found`. Collections are returned whole (no paging yet). Write commands append an `audit_events` row; notes text is never audited (only "notes changed").

### Routes

| Route | Who | Request | Success |
|---|---|---|---|
| `GET /api/v1/admin/governorates` · `GET …/{governorateId}` | Admin | — | `GovernorateDto {governorateId, nameAr, nameEn?, isActive, areaCount, createdAt, updatedAt}`. **Order (D-A125, 2026-12-14):** the twelve seeded governorates in the product's order, then any added later by Arabic name. The position is not part of the contract |
| `POST /api/v1/admin/governorates` | Admin | `{nameAr, nameEn?, isActive?}` (default `true`) | `201` + `Location: /api/v1/admin/governorates/{id}` |
| `PATCH /api/v1/admin/governorates/{governorateId}` | Admin | Full editable set `{nameAr, nameEn?, isActive}`; `isActive` required | `200 GovernorateDto` |
| `GET /api/v1/admin/areas?governorateId=` · `GET …/{areaId}` | Admin | — | `AdminAreaDto {areaId, governorateId, parentAreaId?, nameAr, nameEn?, isActive, aliases[], adminNotes?, subdivisionCount, merchantCoverageCount, orderCount, createdAt, updatedAt}`. **Counts (2026-12-14):** direct subdivisions; coverage rows of this destination (one per covering branch, priced or not); orders sent to it in any status. A parent does not include its subdivisions' rows. One SQL statement for the whole list. `POST` and `PATCH` answers carry the same counts (a new area has zeros) |
| `GET /api/v1/admin/areas/directory?governorateId=&q=&status=&page=&pageSize=` | Admin | — | `AdminAreaDirectoryPage {items: AdminAreaDirectoryItem[], page, pageSize, returnedCount, total}` **(2026-12-14)**: the Admin Delivery Areas table. **`items.length ≤ 10`**: each item is one persisted area or subdivision, flat (no child list); `pageSize` above 10 → `400 pageSize_too_large`, never clamped. `total` counts matching records (the shared envelope's name for the total count). Tree order: each area (Arabic name `ar-x-icu`, then ID) followed by its subdivisions (same order), so every record is on exactly one page and the page counts add up to `total`. A subdivision item carries two scalars of parent context, `parentAreaNameAr` and `parentAreaIsActive` (null on an area); the parent is never sent as another record. `q` chooses areas by the name or any alias of the area or one of its subdivisions and then lists only the matching subdivisions; `status` (`active`/`inactive`) applies to the area. At most four SQL statements. The plain list above stays for forms (options) |
| `POST /api/v1/admin/areas` | Admin | `{governorateId, parentAreaId?, nameAr, nameEn?, aliases?, adminNotes?, isActive?}` (default `true`). `parentAreaId` null = top-level area; otherwise a subdivision of a top-level area in the same governorate | `201` + `Location: /api/v1/admin/areas/{id}` |
| `PATCH /api/v1/admin/areas/{areaId}` | Admin | Full editable set `{nameAr, nameEn?, aliases?, adminNotes?, isActive}`; `isActive` required. Governorate and parent cannot change | `200 AdminAreaDto` |
| `POST /api/v1/admin/areas/bundles/preview` | Admin; no key, no write | `{governorateId, areas:[{nameAr, aliases?, adminNotes?, subdivisions?:[{nameAr}]}]}`, ≤ 500 entries, body ≤ 128 KiB | `200 AreaBundlePlan {governorateId, governorateName, isValid, counts, areas[] (status new/existing/error, existingAreaId?, detailsIgnored, errors, subdivisions[]), errors{path:[codes]}, catalogueVersion}`  **Display fields (2026-12-14):** each area and subdivision entry adds `existingIsActive` (the reused record's status, null unless `existing`) and `matchedAreaName` (the record whose alias matched, for `alias_only_match`); the plan adds `aliasOwners` (`alias_conflict` path → name of the record or draft entry using that alias). The client needs no catalogue read to show the review |
| `POST /api/v1/admin/areas/bundles` | Admin | Same draft + `catalogueVersion` from the preview | `201 AreaBundleReceipt {governorateId, counts, createdAreaIds}` + `Location: /api/v1/admin/areas?governorateId=…`. All or nothing; existing areas are reused, never modified (their aliases/notes in the draft are reported as `detailsIgnored`); no coverage or prices |
| `GET /api/v1/admin/merchant-categories` | Admin | — | `MerchantCategoryDto[] {code, nameAr, sortOrder, isSelectable}`, in `sortOrder` |
| `GET /api/v1/admin/merchants` · `GET …/{merchantId}` | Admin | — | `AdminMerchantDto {merchantId, userId, username, storeName, categoryCode?, categorySelectable, storePhoneNumber, merchantActive, loginActive, pickup?, createdAt, updatedAt, categoryLabel?, pickupAreaLabel?, pickupGovernorateName?, orderCount, openOrderCount}` (the last five added 2026-12-08, see below); `pickup = {areaId, governorateId, latitude, longitude, isActive, updatedAt}`. The list stays an unpaged array ordered by store name The list returns the first ten branches by creation time and ID ascending. |
| `POST /api/v1/admin/merchants` | Admin. **Registered only when Merchant provisioning is enabled** (below) | `{storeName, categoryCode, phoneNumber, username, password, pickup:{areaId, latitude, longitude, source}}` — `source` required since 2026-12-15 (D-A128): `google_places`, `google_map_tap`, `openstreetmap`, `photon` or `manual`, exact lower-case; missing → `400` `pickup.source: pickup_source_required`, other → `pickup_source_unknown`; either Google value → `403 pickup_source_not_permitted` before anything is reserved or written | `201 AdminMerchantDto` + `Location: /api/v1/admin/merchants/{id}`. One transaction: login (role Merchant, username reservation), merchant row, pickup point |
| `PATCH /api/v1/admin/merchants/{merchantId}` | Admin | `{storeName, categoryCode, phoneNumber, isActive, expectedUpdatedAt?}`. An unchanged legacy or null category is kept; a new value must be selectable. `expectedUpdatedAt` (2026-12-08, optional) refuses a stale save | `200 AdminMerchantDto`. `merchantActive` is separate from the login's `isActive` (use the R1 status route for the login) |
| `PATCH /api/v1/admin/merchants/{merchantId}/pickup` | Admin | `{areaId, latitude, longitude, source?}` — `source` as for creation (field `source`); a new declaration for the same point is stored and audited (`source: {from, to}`). Since D-A129 `source` may be omitted **only** when the coordinates equal the stored point exactly (an area-only edit): the stored provenance, `legacy_unknown` included, is kept; a new or moved point without one answers `400 source: pickup_source_required` | `200 AdminMerchantDto`. For an older branch with no pickup row it creates one (2026-12-08; it previously failed with a server error). `403 pickup_source_not_permitted` for a Google source (D-A128). The source is stored (`legacy_unknown` for points saved before R10) but not returned in the DTO |
| `GET /api/v1/admin/merchants/{merchantId}/summary` | Admin | — | `{merchant: AdminMerchantDto, pricing: {destinations, activeDestinations, covered, priced, orderable}}`. The Merchant drawer's one read: no pricing rows ([task](../changes/2026-12-13-api-efficiency-reads.md)). Error: `not_found` |
| `GET /api/v1/admin/merchants/{merchantId}/orderable-areas` | Admin | `q?` (≤ 100, area label), `page?` | `{items[{areaId, label}], page, pageSize, returnedCount, total}`: the covered, actively priced, active areas of this branch, ten per page by label then area id. Search and filter run before the page is cut. No fee: the quote is the only fee. Errors: `not_found`, `validation_failed` (`q_too_long`, `page_invalid`) |
| `GET /api/v1/admin/merchants/{merchantId}/pricing` | Admin | — | `MerchantPricingView {merchantId, counters{destinations, activeDestinations, covered, priced, orderable}, rows[{areaId, governorateId, parentAreaId?, label, areaActive, covered, deliveryFeeFils?, priceActive?, orderable}]}`. Unpaged; kept for API clients, no Web page reads it |
| `GET /api/v1/admin/merchants/{merchantId}/pricing/directory` | Admin | `q?` (≤ 100, area label), `filter?` (`covered`, `uncovered`, `priced`, `unpriced`, `orderable`), `page?` | `{items, page, pageSize, returnedCount, total}` of `PricingRowDto`, plus `merchantId` and `counters`. Ten rows per page, ordered by label then area id. `counters` always cover the whole catalogue, whatever the filter. The pricing table uses this route ([D-A119](../changes/2026-12-13-server-table-pagination.md)). Errors: `not_found`, `validation_failed` (`filter_invalid`, `q_too_long`, `page_invalid`) |
| `PUT /api/v1/admin/merchants/{merchantId}/pricing/{areaId}` | Admin | `{deliveryFeeFils, isActive?}` (default `true`): > 0, multiple of 500 fils | `200 PricingRowDto`. Never changes coverage |
| `PUT /api/v1/admin/merchants/{merchantId}/coverage` | Admin; body ≤ 64 KiB | `{action, areaIds?}`: `enable`/`disable` with ids (≤ 2000), `enable_all_active` / `disable_all` without ids | `200 CoverageReceipt {merchantId, added, removed, coveredCount}`. Never changes prices. `enable_all_active` is computed on the server from active area chains |
| `POST /api/v1/admin/merchants/{merchantId}/pricing/copy/preview` | Admin; no key, no write | `{sourceMerchantId, mode?}` | `200 PricingCopyPlan {sourceMerchantId, targetMerchantId, new, updated, unchanged, rows[{areaId, label, sourceFeeFils, sourceActive, targetFeeFils?, targetActive?, change: new/update/same/kept, targetOrderable}], planVersion, mode, kept}` (`mode`/`kept` 2026-12-08; `targetOrderable` 2026-12-13: the target covers the area with an active price right now. It is a hint and not part of `planVersion`) |
| `POST /api/v1/admin/merchants/{merchantId}/pricing/copy` | Admin | `{sourceMerchantId, planVersion, mode?}` | `200 PricingCopyReceipt {…, new, updated, unchanged, mode, kept}`. Writes the target's prices only (new rows; `update` rows only in `overwrite`); coverage untouched; nothing deleted. An omitted `mode` is `overwrite`, the original behaviour |
| `GET /api/v1/admin/captains` | Admin | — | First at most 10 Captain accounts as `AdminCaptainDto[]`, by full name then user ID: the same rows as page 1 of the unfiltered directory. Use the directory for numbered pages. |
| `GET /api/v1/admin/captains/directory` | Admin | `q?` (≤ 100, name, username or phone; a complete `KP-` code, any letter case, with or without leading zeros, matches one Captain exactly), `status?` (`active` or `inactive`), `availability?` (`available` or `unavailable`), `page?` (1-based, defaults to 1) | `{items, page, pageSize, returnedCount, total}`. Ten rows per page, ordered by full name, then user ID, both ascending ([approved order](../changes/2026-12-13-directory-name-order.md)). Arabic names come before Latin ones. `returnedCount` is the actual page size and `total` is the filtered count. |
| `GET /api/v1/admin/captains/{captainId}` | Admin | — | `AdminCaptainDetailDto {…AdminCaptainDto, ratedByUserId?, adminNotes?, updatedAt}`. Never a password or hash |
| `PATCH /api/v1/admin/captains/{captainId}` | Admin | `{username, fullName, phoneNumber}`; **no password field** (reset stays the separate R1 route) | `200 AdminCaptainDetailDto`. A rename keeps the old username reservation and reserves the new one in the same transaction |
| `PUT /api/v1/admin/captains/{captainId}/rating` | Admin | `{rating?, adminNotes?}`: rating 0–5 with at most 2 decimals, `null` clears; 0 is a real rating; notes ≤ 2000 | `200 AdminCaptainDetailDto`. `ratedAt`/`ratedByUserId` change only when the value changes; a notes-only edit leaves them |
| `GET /api/v1/admin/captains/{captainId}/offer-eligibility` | Admin | — | `200 {captainUserId, scope: "private_offer", eligible, reasons[], checkedAt}` (2026-12-13). Can this Captain take a private offer now; the same rule and reason codes as `offer-candidates`. Not tied to an order or a distance, returns no coordinates, and is checked again at offer and acceptance. `400 validation_failed` for a bad id, `404 not_found` when it is not a Captain |
| `GET /api/v1/merchant/account` | Merchant (own) | — | `MerchantAccountDto {merchantId, username, storeName, categoryCode?, storePhoneNumber, merchantActive, pickup?, userNumber}`. No user id, no Admin data. `userNumber` (`U-n`) added in R4 (D-A106) |
| `GET /api/v1/merchant/destinations` | Merchant (own) | — | `MerchantDestinations {orderingAvailable, blockers[], destinations[{areaId, label, deliveryFeeFils}]}`. Blockers: `merchant_inactive`, `pickup_missing`, `pickup_inactive`, `no_orderable_destination`. A destination needs an active area chain, coverage and an active price. Labels look like `خلدا › الحي الشرقي` |
| `GET /api/v1/captain/profile` | Captain (own) | — | `CaptainProfileDto {userId, username, fullName, phoneNumber, isActive, isAvailable, walletBalanceFils, rating?, ratedAt?, userNumber}`. No notes and no rating Admin. `userNumber` (`U-n`) added in R4 (D-A106) |

Own-resource reads resolve the merchant or Captain from the session user, never from a client-supplied id. A signed-in user of another role gets `403 forbidden`.

**When `POST /api/v1/admin/merchants` is registered** (`AuthOptions.MerchantProvisioningEnabled`): in `local-test` always; under any non-Staging profile when `Auth:Approvals:UsernameReservationDecision` is set (D-P45); **never under the `staging` profile**, because the Staging provisioning authorization covers synthetic Captain accounts only. When not registered, the path answers `405` and OpenAPI lists no `post`.

### R2 error codes

New Problem codes: **`409 area_name_conflict`** (a name or alias clashes with a sibling; field codes `name_exists`, `name_matches_alias`, `alias_conflict`, `alias_repeated`; also raised when the database's `uq_areas_scoped_normalized_name` catches a race) and **`409 preview_outdated`** (bundle `catalogueVersion` or copy `planVersion` no longer matches; preview again). Existing codes reused: `validation_failed`, `not_found`, `forbidden`, `idempotency_conflict`, `concurrent_update`, `username_unavailable`, `password_policy_violation`, `payload_too_large`, `unsupported_media_type`, `service_unavailable`.

| Route group | `validation_failed` field codes |
|---|---|
| Governorates | `name_required`, `name_too_long` (100), `is_active_required` (PATCH) |
| Areas | `governorate_required`, `governorate_not_found`, `parent_not_found`, `parent_is_subdivision`, `name_required`, `name_too_long`, `aliases_too_many` (20), `alias_too_long`, `notes_too_long` (1000), `is_active_required` (PATCH) |
| Area bundle | `governorate_required`, `governorate_not_found`, `areas_required`, `bundle_too_large` (500), `entry_required`, `name_required`, `name_too_long`, `repeated_in_bundle`, `ambiguous_match`, `alias_only_match`, `alias_conflict`, `alias_repeated`, `notes_too_long`, `catalogue_version_required`; keyed by path such as `areas[0].subdivisions[1].nameAr`. Commit of an invalid plan → `400 validation_failed` with the plan's errors |
| Merchants | `store_name_required`, `store_name_too_long` (100), `category_required`, `category_unknown`, `category_not_selectable`, `phone_invalid`, `is_active_required`, `pickup_required`, `area_required`, `area_not_found`, `area_inactive` (area, its parent and governorate must be active), `coordinates_required`, `coordinates_invalid`, `coordinates_out_of_range`, `coordinates_null_island`; create also the R1 username and password codes |
| Prices | `delivery_fee_required`, `delivery_fee_not_positive`, `delivery_fee_step` (500 fils) |
| Coverage | `action_invalid`, `area_ids_required`, `area_ids_not_allowed`, `area_ids_too_many` (2000), `area_not_found` |
| Price copy | `source_required`, `source_same_as_target`, `plan_version_required` |
| Captains | R1 username codes, `full_name_required`, `full_name_too_long`, `phone_invalid`, `rating_out_of_range`, `rating_precision`, `notes_too_long` (2000) |

Constraint races map to stable codes: a unique or single-level violation from a concurrent write → `409 concurrent_update`; a sibling-name race → `409 area_name_conflict`.

## Implemented — Captain self-registration and Admin review (R3, D-A103)

Owner decision **D-A103** (2026-12-06). Implemented source with real PostgreSQL integration tests and a live local acceptance run ([task record](../changes/2026-12-06-captain-registration-review.md)). Mapped only where `AuthOptions.CaptainRegistrationEnabled` is true: the `local-test` profile, or a non-Staging profile with `Auth:Approvals:UsernameReservationDecision` (D-P45). **Not mapped under the `staging` profile** (the hosted rollout is a separate task); OpenAPI then lists none of these paths.

### Routes

| Route | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `POST /api/v1/captain/registration-requests` | **Anonymous.** Rate-limited per client IP (`Auth:RateLimits:RegistrationPerIpPermits`, default 10 per window, separate from login). Password hashing behind a concurrency gate (`RegistrationHashConcurrency`, default 4; 2 s wait) | Headers: `Idempotency-Key` (UUID, the client's operation id) and `X-Shahm-Registration-Proof` (32+ random bytes, base64url, 43–128 characters). Body — exactly `{fullName, phoneNumber, username, password}`; any other member → `400 invalid_request`. Name trimmed, 1–100; phone 10 digits after normalization; username D-A65 syntax; password checked by the configured backend policy (D-P53) | `201` + `Location: /api/v1/captain/registration-requests/{requestId}/status`, `Cache-Control: no-store`: `{requestId, status:"pending", submittedAt, statusPath}`. Creates an **inactive** user with no role, profile, Captain, wallet, availability or session, the username reservation, the request and audit `captain_registration.submitted`. A retry with the same operation id, the same proof and the same body returns the same receipt | `invalid_request`, `validation_failed` (`fullName`: `full_name_required` / `full_name_too_long`; `phoneNumber`: `phone_invalid`; `username`: the D-A65 codes; `password`: `password_required`), `password_policy_violation` (422, field codes such as `password_too_short`), `invalid_idempotency_key`, `invalid_registration_proof` (missing/malformed proof header), `username_unavailable`, `idempotency_conflict` (same operation id with another proof or body), `concurrent_update`, `payload_too_large`, `unsupported_media_type`, `rate_limited`, `service_unavailable` (also when the hash gate is full: `503` + `Retry-After: 1`) |
| `GET /api/v1/captain/registration-requests/{requestId}/status` | **Anonymous + proof.** Header `X-Shahm-Registration-Proof`. Rate-limited per IP (`RegistrationStatusPerIpPermits`, default 60) | — | `200 {requestId, status, submittedAt, decidedAt}`, `no-store`. `status` ∈ `pending`, `approved`, `rejected` | `invalid_registration_proof` (401) for an unknown id, a malformed id, a missing proof or a wrong proof — indistinguishable on purpose; `rate_limited`, `service_unavailable` |
| `GET /api/v1/admin/captain-registration-requests` | Admin | `?status=` `pending` (default), `approved`, `rejected` | `200 AdminCaptainRegistrationDto[]` `{requestId, fullName, phoneNumber, username, status, submittedAt, decidedAt}`. Pending oldest first; decided newest decision first; **the first ten only** (D-A119); `no-store`. Never a password, hash, proof, digest, fingerprint or operation id | `validation_failed` (`status_invalid`), `authentication_required`, `invalid_session`, `forbidden`, `service_unavailable` |
| `GET /api/v1/admin/captain-registration-requests/summary` | Admin | — | `200 {pending}`, `no-store`. The dashboard count: no registration row is selected or sent | auth codes |
| `GET /api/v1/admin/captain-registration-requests/directory` | Admin | `status?` as above, `page?` | `{items, page, pageSize, returnedCount, total}` of `AdminCaptainRegistrationDto`, same order and `no-store`, ten rows per page ([D-A119](../changes/2026-12-13-server-table-pagination.md)) | `validation_failed` (`page_invalid`), auth codes |
| `POST /api/v1/admin/captain-registration-requests/{requestId}/approve` | Admin; `Idempotency-Key` | — | `200 {requestId, status:"approved", changed, decidedAt, reviewedByUserId, captainUserId}`. In one transaction: activates the user (new security stamp), adds the Captain role, profile, Captain row, 0-fils wallet and unavailable availability; audits `account.created` (reason `captain_registration`) and `captain_registration.approved`. The Captain then signs in normally (`captain_mobile`) | `validation_failed` (malformed id), `invalid_idempotency_key`, `authentication_required`, `invalid_session`, `forbidden`, `not_found`, `idempotency_conflict`, `registration_already_decided` (409; `errors.status` = the standing status), `concurrent_update`, `service_unavailable` |
| `POST /api/v1/admin/captain-registration-requests/{requestId}/reject` | Admin; `Idempotency-Key` | — | `200 {requestId, status:"rejected", changed, decidedAt, reviewedByUserId, captainUserId:null}`; audit `captain_registration.rejected`. The identity stays inactive; the username stays reserved | as approve |

**Decision rules:** the request row is locked (`FOR UPDATE`), then the user row. The first valid decision wins. The **same** decision again (another Admin, or a new key) → `200` with `changed:false` and the standing reviewer; the **opposite** decision → `409 registration_already_decided`. A failure mid-approval rolls everything back; the request stays consistently pending and a retry provisions once.

**Proof handling:** the client generates the proof and keeps it (Flutter: platform secure storage). The server stores only its SHA-256 digest and compares in constant time; the header is redacted from request logging. The password is never stored outside the Identity hash, never logged and never returned (D-A118).

**Pending/rejected applicants get no session:** sign-in answers the generic `401 invalid_credentials` (the user is inactive and has no role); Admin account routes (`/admin/accounts/{userId}/…`, `/admin/captains/{id}`) answer `404 account_not_found` for them.

## Implemented — Merchant orders, honored quotes and display numbers (R4, D-A104–D-A106)

Owner decisions **D-A104–D-A106** (2026-12-06, `SHAHM_MERCHANT_SLICE_B_OWNER_DECISIONS.md`). Implemented with PostgreSQL integration tests and a local live run ([task record](../changes/2026-12-06-merchant-slice-b.md)). Local only; no hosted rollout. Immediate orders only; dispatch, offers, transitions and the assignment route are not built, so orders stay `pending_dispatch`.

### Routes

| Route | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `POST /api/v1/merchant/delivery-quotes` | Merchant (own branch). No `Idempotency-Key` (a quote changes no order) | `{destinationAreaId}` | `201 DeliveryQuoteDto {quoteId, destinationAreaId, destinationLabel, deliveryFeeFils, expiresAt}`. Bound to the signed-in branch and that destination; fee = the current Merchant + area price (the server reads that area only); `expiresAt` = now + `Orders:QuoteLifetimeMinutes` (15, **provisional**) | `invalid_request`, `validation_failed` (`destinationAreaId`: `destination_required`), `ordering_unavailable` (409; `errors.ordering` = the `GET /merchant/destinations` blockers, or `errors.destinationAreaId = destination_not_orderable`), `authentication_required`, `invalid_session`, `forbidden`, `not_found`, `payload_too_large`, `unsupported_media_type`, `service_unavailable` |
| `POST /api/v1/merchant/orders` | Merchant (own branch); `Idempotency-Key` (command `merchant.order.create`) | `CreateOrderRequest {quoteId, destinationAreaId, customerName?, customerPhone?, deliveryNotes?, goodsAmountFils?}`. **No fee field.** Blank optional text = absent. Phone normalized, must be `07` + 8 digits. `goodsAmountFils`: integer 0–99,999,999; omitted ≠ 0 | `201 MerchantOrderDto` + `Location: /api/v1/merchant/orders/{orderId}`. `deliveryFeeFils` = the quote's fee even if the price changed after the quote (D-A104). Audit `order.created` (no customer data). Same key + same body → the original response with `Idempotent-Replayed: true` | `validation_failed` (`quoteId`: `quote_required` / `quote_invalid` — unknown or another branch's quote; `destinationAreaId`: `destination_required` / `quote_destination_mismatch`; `customerName`: `customer_name_too_long`; `customerPhone`: `customer_phone_invalid`; `deliveryNotes`: `delivery_notes_too_long`; `goodsAmountFils`: `goods_amount_negative` / `goods_amount_too_large`), `quote_already_used` (409), `quote_expired` (409; get a new quote), `ordering_unavailable` (409, current eligibility at submission), `invalid_idempotency_key`, `idempotency_conflict`, `concurrent_update`, `invalid_request`, `authentication_required`, `invalid_session`, `forbidden`, `not_found`, `payload_too_large`, `unsupported_media_type`, `service_unavailable` |
| `GET /api/v1/merchant/orders` | Merchant (own branch) | — | `200 MerchantOrderDto[]`, the **newest ten only** (D-A119) | `authentication_required`, `invalid_session`, `forbidden`, `not_found`, `service_unavailable` |
| `GET /api/v1/merchant/orders/directory` | Merchant (own branch) | `group?`: `waiting` (no Captain yet) or `active` (a Captain is assigned); omitted = all. `page?` | `{items, page, pageSize, returnedCount, total}` of `MerchantOrderDto`, newest first, ten rows per page ([D-A119](../changes/2026-12-13-server-table-pagination.md)) | `validation_failed` (`group_invalid`, `page_invalid`), others as above |
| `GET /api/v1/merchant/orders/{orderRef}` | Merchant (own branch) | `orderRef` = UUID, `SH-n` (case-insensitive) or `n` | `200 MerchantOrderDto` | `404 not_found` for a malformed reference and for another branch's order by **any** identifier; others as above |
| `GET /api/v1/captain/orders/{orderRef}` | Captain holding the order's **active assignment** | as above | `200 CaptainOrderDto {orderId, orderNumber, status, storeName, pickup? {latitude, longitude} (`null` when the stored point cannot be used; the order stays readable, D-A123), destinationLabel, customerName?, customerPhone?, deliveryNotes?, deliveryFeeFils, goodsAmountFils?, createdAt}` — the goods amount is the amount to collect, shown separately from the fee (D-A105) | `404 not_found` when unassigned, assignment ended, another Captain's, or unknown; `authentication_required`, `invalid_session`, `forbidden`, `service_unavailable` |

`MerchantOrderDto {orderId, orderNumber, status, orderKind, destinationAreaId, destinationLabel, customerName?, customerPhone?, deliveryNotes?, deliveryFeeFils, goodsAmountFils?, createdAt}` — no Captain data (none is assigned yet). `orderNumber` = `SH-n`; the format is **provisional** and produced only by `OrderReferences`.

**Rules:** the quote row is locked `FOR UPDATE` inside the idempotency transaction; a quote serves one order. Eligibility (active Merchant, active pickup, coverage, active area chain, active price) is evaluated by the same function as `GET /merchant/destinations`. Authorization never depends on a display number. The goods amount never feeds fee, commission, earnings or wallet, and no payment is processed. Not yet: Admin order lists, scheduled orders (D-P49), commission snapshot (D-P47), assignment writes (dispatch).

## Implemented — Admin Merchant management (2026-12-08)

Owner brief `SHAHM_ADMIN_MERCHANT_MANAGEMENT_FOR_CLAUDE.md`; design review [`2026-12-08-admin-merchant-design-review.md`](../changes/2026-12-08-admin-merchant-design-review.md); [task record](../changes/2026-12-08-admin-merchant-management.md). No migration: every read is a projection of R1–R4 tables. All routes are Admin-only (`401` without a token, `403` for Merchant and Captain).

### Routes

| Route | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `GET /api/v1/admin/merchants/directory` | Admin | Query: `q?` (≤ 100; store name, phone digits incl. Arabic-Indic, pickup area, parent area or governorate; `%`/`_` literal), `categoryCode?` (a code, or `review` = null/legacy), `status?` (`active`/`inactive`, commercial), `page?` (≥ 1, default 1), `pageSize?` (1–10, default 10) | `200 AdminMerchantDirectory {items: AdminMerchantDto[], total, allMerchants, page, pageSize, returnedCount, provisioningEnabled}`, ordered by store name, then branch ID, both ascending ([approved order](../changes/2026-12-13-directory-name-order.md)). `total` is the filtered count and `allMerchants` ignores the filters. `provisioningEnabled` says whether create and rename are registered in this environment; it is a display hint, not a permission. `GET /api/v1/admin/merchants` returns page 1 of the unfiltered list as an array | `validation_failed` (`page_invalid`, `pageSize_too_large`, `status_invalid`, `q_too_long`…), auth codes |
| `PUT /api/v1/admin/merchants/{merchantId}/username` | Admin; `Idempotency-Key` (`admin.merchant.rename`). **Registered only with Merchant provisioning** (never under `staging`; it writes a permanent reservation, D-P45) | `{username}` | `200 AdminMerchantDto`. User id and user number unchanged; the old name stays reserved; a case-only change is allowed; password and sessions untouched; audited `account.username_changed` | `username_unavailable` (409), `validation_failed`, `not_found` |
| `GET /api/v1/admin/merchants/{merchantId}/orders` | Admin | Query: `page?` (≥ 1), `pageSize?` (1–10, default 10; larger → `pageSize_too_large`, D-A119) | `200 AdminMerchantOrderPage {merchantId, items[{orderId, orderNumber (SH-…), status, orderKind, destinationLabel, deliveryFeeFils, createdAt}], total, open, page, pageSize, returnedCount}`, newest first. Snapshots as stored; no customer data | `not_found`, `validation_failed` |
| `GET /api/v1/admin/merchants/{merchantId}/pricing/copy-history` | Admin | Query: `limit?` (1–10, default 10, D-A119) | `200 PricingCopyHistoryEntry[] {copiedAt, sourceMerchantId?, sourceStoreName?, actorUsername?, new, updated, unchanged, mode?, kept?}` from `system.audit_events` (`pricing.prices_copied`, this target), newest first. `mode`/`kept` are null for copies made before modes existed. No raw audit JSON | `not_found`, `validation_failed` |
| `GET /api/v1/admin/merchants/{merchantId}/pricing/copy-history/directory` | Admin | Query: `page?` | `{items, page, pageSize, returnedCount, total}` of `PricingCopyHistoryEntry`, newest first, ten rows per page ([D-A119](../changes/2026-12-13-server-table-pagination.md)) | `not_found`, `validation_failed` |

**Changed existing contracts (additive):**
- `AdminMerchantDto` gains `categoryLabel` (the catalogue's Arabic name, null for a null/unknown code), `pickupAreaLabel` («منطقة › تفرع»), `pickupGovernorateName` (both null without a pickup), `orderCount` and `openOrderCount`. Open = neither `delivered` nor `cancelled` (`dispatch_expired` counts as open). Totals come from one grouped Orders query (`IMerchantOrderReader`), not one query per row.
- `PATCH …/{merchantId}`: optional `expectedUpdatedAt`. When sent and the branch's `updatedAt` differs (microsecond precision), `409 concurrent_update` with field `expectedUpdatedAt: merchant_changed`; nothing is written. Omitted keeps last-write-wins. It is in the idempotency fingerprint only when sent.
- `PATCH …/{merchantId}/pickup` creates the pickup row for a branch that has none (area chain validated; audited with `created: true`).
- Price copy `mode`: `overwrite` (default; replaces differing target prices) or `fill_missing` (adds missing prices; differing target prices are reported `kept`). The plan version covers the mode for `fill_missing`, and is unchanged for `overwrite`, so a pre-mode preview still confirms. A preview made for one mode cannot confirm the other (`preview_outdated`). `mode_invalid` for another value. The audit row records `Mode` and `Kept`.

## Proposed business routes (not implemented)

**Sources:**
- The full proposed surface (80 REST operations, the SignalR hub, explicitly absent endpoints) is the R4.1 [API catalog](../../backend/shahm/docs/reference/API_CATALOG.md) (design, 2026-12-03).
- This section keeps the earlier command table from this repository. It **does not choose** between the two where they differ: the [differences](#differences-from-the-r41-catalog) are listed below and get resolved when each route's OpenAPI operation is written.

**Common rules (proposed):**
- Commands require `Idempotency-Key` (UUID).
- The actor always comes from the session.
- Failures are Problem Details with a stable `code`.
- A foreign resource answers 404.

### Commands

| Command | Proposed path | Actor | Success | Error codes proposed here | Rule |
|---|---|---|---|---|---|
| Accept offer | `POST /api/v1/captain/offers/{offerId}/accept` | Captain | `200` active order | `offer_unavailable`, `not_eligible`, `already_assigned` | D-A93 first valid atomic acceptance |
| Arrive at pickup | `POST /api/v1/captain/orders/{orderId}/arrival` | Captain (live assignment) | `200` with `pickupArrivedAt` (same value on repeat) | `not_assigned`, `order_cancelled`, `invalid_stage` | D-A90 |
| Confirm pickup | `POST /api/v1/captain/orders/{orderId}/pickup` | Captain | `200` `picked_up` | `arrival_required`, `invalid_stage` | D-A90 |
| Start delivery | `POST /api/v1/captain/orders/{orderId}/start-delivery` | Captain | `200` `on_the_way` | `invalid_stage` | D-A90 (kept separate) |
| Complete delivery | `POST /api/v1/captain/orders/{orderId}/complete` | Captain | `200 {orderId, deliveredAt}` | `invalid_stage` | D-A84 single debit; C4 open |
| Start scheduled commitment | `POST /api/v1/captain/commitments/{commitmentId}/start` | Captain (own) | `200` `heading_to_pickup` | `busy`, `commitment_not_current` | D-A92 |
| Merchant cancel | `POST /api/v1/merchant/orders/{orderId}/cancel` | Merchant (own branch) | `200` | `captain_arrived`, `order_final`, `not_found` (also other branches) | D-A91 |
| Admin cancel | `POST /api/v1/admin/orders/{orderId}/cancel` | Admin | `200` | `order_final`, `delivered_settlement_undecided` | D-A91; delivered case D-P48 |
| Confirm scheduled commitment | `POST /api/v1/admin/orders/{orderId}/commitment` | Admin | `200` | `not_scheduled`, `captain_inactive` | D-A92 |
| Recharge wallet | `POST /api/v1/admin/captains/{captainId}/recharges` | Admin | `201` wallet operation receipt | `validation_failed`, `not_found`, `idempotency_conflict` | D-A109 positive verified recharge, including amounts and balances above 5,000 fils. **Implemented local/test (R5)** |
| Admin wallet debit | `POST /api/v1/admin/captains/{captainId}/debits` | Admin | `201` wallet operation receipt | `validation_failed`, `not_found`, `idempotency_conflict` | D-A109 audited manual adjustment. The balance can be negative and may cross the work threshold. **Implemented local/test (R5)** |
| Set Captain rating | `PUT /api/v1/admin/captains/{captainId}/rating` | Admin | `200` | `rating_out_of_range` | D-A86, D-A101 |
| Copy merchant pricing | `POST /api/v1/admin/merchants/{targetId}/pricing/copy` | Admin | `200` changed rows | `same_merchant`, `preview_stale` | D-A95 |

### Captain wallet commands and work eligibility (D-A109)

**Implemented in local/test (2026-12-09, migration `FinanceWalletR5`; not deployed).** `GET /api/v1/admin/captains` and `GET /api/v1/admin/captains/{captainId}` (and the Captain's own `GET /api/v1/captain/profile`) return the signed `walletBalanceFils` and, additively, `walletBalanceFilsExact` — the same stored bigint as signed base-10 text — and, on the Admin reads, the server's balance check `walletAllowsNewWork` (`balance_fils > -1000`; one wallet criterion, not a dispatch authorization or account activation). **Exact balances:** R5 preserves every existing signed `bigint`. A value beyond ±(2^53 − 1) is still written exactly as a JSON number, but a JSON-number client (JavaScript `JSON.parse`) cannot read it exactly, so such clients read the `…Exact` string. Nothing is rounded, clamped or rewritten. The two POST commands need an Admin session and a UUID `Idempotency-Key`. Problem Details use the existing vocabulary, including `invalid_request` (body that cannot bind), `invalid_idempotency_key` and `concurrent_update` (same key still processing). OpenAPI tag «Admin captain wallets», operation ids `RechargeCaptainWallet` and `DebitCaptainWallet`.

| Command | Body | Receipt |
|---|---|---|
| Recharge | `{amountFils, transferMethod?, externalReference?}` after Admin verifies receipt externally. **D-A110 (R6):** `transferMethod` is optional; absent, `null` or blank is stored as NULL. When sent it must be `cliq`, `bank_transfer` or `e_wallet`. The live web sends `{amountFils}` only. Reference trimmed, ≤ 100, not unique | `201 {entryId, captainUserId, kind, amountFils, deltaFils, balanceBeforeFils, balanceAfterFils, balanceBeforeFilsExact, balanceAfterFilsExact, walletAllowsNewWork, amountNeededForWorkFils, rechargeId, recordedAt}` with `kind = recharge_credit`. `balanceBeforeFils` can be a preserved legacy value beyond ±(2^53 − 1) (read `balanceBeforeFilsExact`); `balanceAfterFils` is always within the range |
| Admin debit | `{amountFils, reason}`; reason trimmed, required, ≤ 500 | Same receipt with `kind = manual_adjustment`, `deltaFils = −amountFils`, `rechargeId = null` |

**Accepted amount shape:** `amountFils` is a plain JSON integer literal from 1 to 9,007,199,254,740,991 (OpenAPI `integer`, `int64`, `minimum 1`, `maximum 2^53 − 1`). The server classifies the original token before any numeric conversion, so nothing is narrowed or rounded. The wire amount is a positive whole number of fils for either command. Stored balance and the balance fields are signed. There is no 5,000-fils limit on the amount or the resulting balance, and neither the balance nor the work threshold caps a debit. `captainUserId`, `deltaFils`, `walletAllowsNewWork`, `amountNeededForWorkFils` and `rechargeId` are additive to the planned receipt.

| Field error (`400 validation_failed`) | When |
|---|---|
| `amountFils: amount_required` | missing or JSON `null` |
| `amountFils: amount_not_integer` | a fraction or exponent literal, even when its value is whole: `1000.5`, `1000.0`, `1000.00000000000000000000000001`, `1e3` (never rounded) |
| `amountFils: amount_must_be_number` | a quoted value (`"1000"`), boolean, array or object |
| `amountFils: amount_must_be_positive` | `0`, `-0` or negative |
| `amountFils: amount_out_of_range` | above 2^53 − 1 (9,007,199,254,740,991), the largest integer a JSON-number client holds exactly |
| `amountFils: balance_out_of_range` | the resulting balance would leave ±(2^53 − 1); checked under the wallet lock, nothing written |
| `transferMethod: transfer_method_invalid` | unknown value (`transfer_method_required` was removed by D-A110) |
| `externalReference: external_reference_too_long`, `reason: reason_required` / `reason_too_long` | length rules above |
| `captainId: captain_id_invalid` | route id is not a UUID |

`404 not_found`: no wallet for that Captain. Both commands share one idempotency command type, and the fingerprint holds the operation kind, Captain, amount and method/reference or reason. The same key with the same payload replays the stored receipt (`Idempotent-Replayed: true`). The same key reused for another amount, reason, Captain or the other operation returns `409 idempotency_conflict`. Each success writes, in one transaction: the wallet row locked `FOR UPDATE`, one `finance.wallet_entries` row (plus one `finance.wallet_recharges` row for a recharge), the balance update and one audit event (`wallet.recharged` / `wallet.debited`, with entry, kind, amounts and before/after balances; the debit reason is the audit reason). Any failure rolls back all of it, including the idempotency record. A body that is not valid JSON, or an unexpected type for the other fields, still gives `invalid_request`. Every amount refusal happens before the idempotency record, so no balance, ledger, audit or replay row is written.

Work eligibility reuses actual balance and requires **`balance_fils > -1000`**. The server rule lives in one place (`CaptainWalletRules.AllowsNewWork`), and `ICaptainWorkEligibility.CheckWalletAsync(captainUserId, lockWallet)` is the check offer, acceptance, manual assignment and scheduled activation must call (with the lock, after the order lock) once those flows exist; no dispatch or assignment route exists yet. In a future eligibility/assignment contract, use a typed `wallet_balance_blocked` reason under the existing `not_eligible` pattern. Give the affected Captain their own balance and the amount needed to reach −999 fils, when safe to represent. Re-evaluate before new assignment under lock. A started trip still uses its assigned-owner transitions, and Merchant responses carry no wallet information. [D-A109 designs and tests](../changes/2026-12-09-captain-wallet-policy.md).

**Review status.** Codex verified the exact JSON amount validation and signed balance fields and closed the local Finance review on 2026-12-09. Since D-A110 the live Admin wallet page records recharges (amount only) and debits (amount + reason) through these commands. [Final verification](../changes/2026-12-09-captain-wallet-policy.md#codex-final-verification-2026-12-09).

### Admin external captain request (D-A114, implemented locally 2026-12-11)

**Implemented locally** on 2026-12-11 (D-A114 refined by D-A116). Migration `OrdersAdminExternalR7`, in commit `52c4ba0`; not deployed. The [task record](../changes/2026-12-11-slice-c-r7-implementation.md#r7--admin-external-order-d-a114-refined-by-d-a116) lists the differences from the plan:

- `dispatch.state` is always `queued`, because the C1 queue exists.
- The response has no `Location` header, because there is no single-order Admin read.
- Address errors (`destination_address_required`, `destination_address_too_long`) are reported on the `addressText` field.

Feature spec: [`../project/features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md`](../project/features/ADMIN_EXTERNAL_CAPTAIN_REQUEST.md).
- It reuses the R4 quote and order model: the honored quote of D-A104, the same `orders.orders` table and the same `SH-n` numbering.
- Omar's proposal is kept as reference input only ([`proposals/2026-12-08-admin-external-order-contract.md`](proposals/2026-12-08-admin-external-order-contract.md)). Its `price_changed` error and smallint `origin` are replaced below by the quote and a text origin.
- The open part of D-P59 is who pays and who receives the delivery fee. External orders use the ordinary delivery-fee commission on completed delivery. Goods amount is absent in the initial version. D-P47 still governs snapshot timing.

| Route | Actor | Request | Success | Errors |
|---|---|---|---|---|
| `POST /api/v1/admin/merchants/{merchantId}/delivery-quotes` | Admin. No `Idempotency-Key` (a quote changes no order) | `{destinationAreaId}` | `201 DeliveryQuoteDto {quoteId, destinationAreaId, destinationLabel, deliveryFeeFils, expiresAt}`. Same rules as the Merchant quote: `PricingEndpoints.EvaluateOrderingAsync` for that branch, fee = current price, lifetime `Orders:QuoteLifetimeMinutes` (15 minutes provisional, D-P55). Also requires the branch's login to be active. `created_by_user_id` = the Admin | `validation_failed` (`destinationAreaId`: `destination_required`), `ordering_unavailable` (409; `errors.ordering` blockers incl. `merchant_login_inactive`, or `errors.destinationAreaId = destination_not_orderable`), `not_found` (branch), `authentication_required`, `invalid_session`, `forbidden`, `service_unavailable` |
| `POST /api/v1/admin/orders/external` | Admin; `Idempotency-Key` (command `admin.order.external.create`) | `CreateAdminExternalOrderRequest {merchantId, quoteId, destinationAreaId, destination: {latitude, longitude, addressText?, placeId?}, buildingDetails?, customerPhone?, deliveryNotes?, zoneReviewConfirmed}`. **No fee, pickup, status, origin or actor field.** Blank optional text = absent | `201 AdminExternalOrderDto {orderId, orderNumber ("SH-n"), status: "pending_dispatch", origin: "admin_external", merchantId, destinationAreaId, destinationLabel, deliveryFeeFils, dispatch: {state: "not_available" \| "queued"}, createdAt}`. Send `Location: /api/v1/admin/orders/{orderId}` when the referenced Admin read is available. One transaction: quote consumed, order inserted with the pickup snapshot from `accounts.merchant_pickup_locations`, audit `order.created` (origin, no customer data), outbox `order.created` once its Dispatch consumer is wired. Same key + same body → original response with `Idempotent-Replayed: true` | `validation_failed` (`merchantId`: `merchant_required`; `quoteId`: `quote_required` / `quote_invalid`; `destinationAreaId`: `destination_required` / `quote_destination_mismatch`; `destination`: `destination_point_invalid`; `addressText`/`buildingDetails`: `destination_address_required` / `destination_address_too_long`; `placeId`: `place_id_too_long`; `customerPhone`: `customer_phone_invalid`; `deliveryNotes`: `delivery_notes_too_long`; `zoneReviewConfirmed`: `zone_review_required`), `quote_already_used` (409), `quote_expired` (409), `ordering_unavailable` (409, eligibility at submit), `not_found`, `invalid_idempotency_key`, `idempotency_conflict`, `concurrent_update`, `invalid_request`, `authentication_required`, `invalid_session`, `forbidden`, `payload_too_large`, `unsupported_media_type`, `service_unavailable` |

**Quote consumption.** Take the quote lock and validate issuer, channel, branch, area, expiry and single use. The Admin must be the account that issued the R7 quote. Enforce the corresponding issuer predicate on the Merchant path. A wrong issuer uses `quote_invalid`. Create-time branch and destination eligibility is evaluated again. The quote sets the fee.

**Destination and reads.** Trim text. Delivery notes allow up to 500 characters. Address plus building details allow 500 combined, with at least one non-blank field. Count the stored fields consistently across clients, the server and PostgreSQL. Record the coordinate/address source and retention before storing provider-derived data with real orders. Admin reads show «طلب خارجي». The owning Merchant sees «أنشأه فريق شهم» and obtains D-A91 cancellation with C2. Only the currently assigned Captain can receive the exact external destination and address, after pickup. Offer payloads omit customer data and goods amount.

**Dispatch receipt.** R7 creates the order as `pending_dispatch`, and `dispatch.state` is `queued`: the shared Admin queue (`GET /admin/orders`) lists both origins. Captain acceptance is still a separate step. Clients also accept `not_available`.

**Origin on reads (implemented).** `origin` (`merchant_portal` or `admin_external`) appears on:

- `AdminQueueOrderDto`;
- `AdminMerchantOrderDto` (the branch order list);
- `MerchantOrderDto`: the branch shows «أنشأه فريق شهم» and never receives the exact destination;
- `CaptainOrderDto`.

`CaptainOrderDto.externalDestination {latitude, longitude, addressText, buildingDetails}` is set only for an `admin_external` order in `picked_up` or `on_the_way`. Every Captain order read requires the caller's live assignment. Otherwise the field is `null`. `CaptainOfferDto` is unchanged (area and fee).

**Character count.** Lengths are Unicode code points of the trimmed stored values, matching PostgreSQL `char_length` and `varchar(n)`. The same count applies to the Merchant `customerName` and `deliveryNotes`. The «، » display separator is not counted.

### Point address lookup (D-A124)

**Implemented locally** on 2026-12-13, in commit `723fcd3`; not deployed. [Task record](../changes/2026-12-13-point-address-lookup.md). It turns a point tapped on the Admin map into a display address. No SHAHM record is read or written beyond the session check.

| Route | Auth | Request | Success | Errors |
|---|---|---|---|---|
| `POST /api/v1/admin/point-address-lookups` (operation `LookupPointAddress`, tag "Admin locations") | Admin. No `Idempotency-Key` (it changes nothing) | `{latitude, longitude}`. `POST`, so the point stays out of URLs | `200 {formattedAddress}`, an Arabic address, or `null` when Google knows none. `Cache-Control: no-store` | `authentication_required`, `invalid_session`, `forbidden`, `validation_failed` (field `coordinates`, the codes used for a Merchant pickup), `rate_limited`, `payload_too_large`, `unsupported_media_type`, `address_lookup_failed`, `address_lookup_unavailable`, `address_lookup_quota_exhausted`, `service_unavailable` |

- **Order of checks:** session, role, point, then the limit per Admin (20 in 60 seconds, with `Retry-After`). Google is called only when all pass.
- **Provider:** Google Geocoding v4, field `results.formattedAddress` only, 5-second timeout, no automatic retry. A cancelled request cancels the call.
- **Settings:** `Maps:GeocodingApiKey`, `Maps:AddressLookupTimeoutSeconds`, `Maps:AddressLookupPermitsPerActor`, `Maps:AddressLookupWindowSeconds`. An empty key turns the lookup off.
- **The limit counts per API process.** With several instances, each counts separately.

### Slice C private dispatch (D-A117, implemented locally 2026-12-11)

**Implemented locally** on 2026-12-11. Migrations `DispatchPrivateOfferC1` and `OrderArrivalCancellationC2`, in commit `52c4ba0`; not deployed. [Task record](../changes/2026-12-11-slice-c-r7-implementation.md).

| Route | Actor | Notes | Errors beyond the common set |
|---|---|---|---|
| `GET /admin/orders?status=` | Admin | Queue of both origins, **oldest first** (`created_at`, then order number), the **first ten only** (D-A119). `status` is the *effective* status (`pending_dispatch` or `offered_privately`, with the open offer and its remaining seconds); the filter is applied in the query **before** the row limit (fix 2026-12-12) | `validation_failed` |
| `GET /admin/orders/directory?status=&page=` | Admin | `{items, page, pageSize, returnedCount, total}` of the same queue rows, same order and effective-status filter, ten rows per page ([D-A119](../changes/2026-12-13-server-table-pagination.md)) | `validation_failed` |
| `GET /admin/orders/{orderRef}/offer-candidates?q=&page=` | Admin | `{orderId, orderNumber, status, offerable, candidates, page, pageSize, returnedCount, total, eligibleTotal}`, ten Captains per page (D-A119). `q` (name, username or phone) is applied in the database. Order: eligible first, then nearest, name and id; PostgreSQL works out eligibility and distance for every match before it cuts the page. Rows, reasons, ages, distances and both counts come from one statement and one time, so they always agree; a page past the end is empty and keeps the counts. `total` counts the search result and `eligibleTotal` the eligible Captains in it. Each Captain has `eligible` and `reasons` (`account_inactive`, `not_available`, `location_missing`, `location_stale`, `location_inaccurate`, `active_assignment`, `wallet_blocked`, `wallet_missing`), `locationAgeSeconds?` and `distanceMeters?`. Since 2026-12-13 it has no coordinates, accuracy, fix time, availability flag or wallet balance | `not_found` |
| `POST /admin/orders/{orderRef}/private-offer` | Admin, `Idempotency-Key` (`admin.order.private_offer`) | `{captainUserId}`. 201 returns the queue row with `openOffer`. 120 s of server time. Eligibility is re-checked under the order, account and wallet locks | `order_not_dispatchable`, `captain_not_eligible` (`errors.reasons`), `not_found` |
| `GET` / `PUT /captain/availability` | Captain | `PUT {isAvailable}`, idempotent | `validation_failed` |
| `PUT /captain/location` | Captain | `{latitude, longitude, accuracyMeters, capturedAt}`. Keeps the latest fix of the current session; a repeat of an older fix is ignored | `validation_failed` |
| `GET /captain/offers` | Captain | Own open, unexpired offers: area, fee, remaining seconds. No customer data | — |
| `POST /captain/offers/{offerId}/accept` | Captain, `Idempotency-Key` | First acceptance wins. Creates the assignment (`start_reason = private_offer`); returns `CaptainOrderDto`. Offer expiry and eligibility (incl. GPS freshness) are judged at the server time read **after** the order, offer, account, availability and wallet locks; at `now >= expires_at` → `offer_unavailable` with no writes (fix 2026-12-12) | `offer_unavailable` (expired, withdrawn, taken or another Captain's), `captain_not_eligible` |
| `GET /captain/orders/active` | Captain | 204 when none | — |
| `POST /captain/orders/{orderRef}/arrival` | Assigned Captain, `Idempotency-Key` (`captain.order.arrival`) | Records the first arrival once; a repeat returns the first time | `order_cancelled`, `not_found` |
| `POST /merchant/orders/{orderRef}/cancel` | Owning branch, `Idempotency-Key` (`merchant.order.cancel`) | Before first arrival only. Under the order lock: expiry, offer withdrawn, live assignment ended, `cancelled_at` | `captain_arrived`, `order_not_cancellable`, `order_cancelled`, `not_found` |

**Review fixes (2026-12-12, [task record](../changes/2026-12-12-slice-c-r7-review-fixes.md)):**
- **Effective status on reads.** `GET /merchant/orders`, `GET /merchant/orders/{orderRef}` and the Admin Merchant orders page report an `offered_privately` order whose offer has reached `expires_at` as `pending_dispatch`, without writing (no status change, no `offer_expired` event).
- **Server time after locks.** Private offer, Captain acceptance and quote consumption (`POST /merchant/orders`, `POST /admin/orders/external`) read the server clock only after taking their row locks; a quote that expires while a create waits on its lock → `quote_expired`, quote left unused.
- **Captain replays.** The stored replay of accept and arrival omits customer name, phone, notes, goods amount and external destination. A replay returns the full `CaptainOrderDto` only while the same Captain still holds the live assignment. Afterwards it returns the original status with the same shape, rebuilt from an allowlist of basic fields, with those five fields null. This also covers records stored before the redaction.

The original plan text follows. C1 starts with a local test Merchant order. Planned endpoints include `GET /admin/orders`, `GET /admin/orders/{orderRef}/offer-candidates`, `POST /admin/orders/{orderRef}/private-offer`, `GET /captain/offers`, `POST /captain/offers/{offerId}/accept`, `GET /captain/orders/active`, `GET/PUT /captain/availability` and `PUT /captain/location`, under `/api/v1`. The private offer lasts two minutes.

Offer and accept check active account, Available, a valid current-session fix received within 90 seconds at ≤100 m accuracy, no live assignment and wallet balance > −1,000 fils. Accept under the order/offer, account, availability and wallet locks as applicable. A read calculates effective expiry using server time. Commit expiry on a successful write or a future worker under the order lock. C2 adds first arrival and own-branch cancellation on that same lock. See the [approved Slice C plan](../changes/2026-12-07-slice-c-plan.md).

### Reads, lookups and previews (proposed; no `Idempotency-Key`, no writes)

| Kind | Examples (catalog paths) | Note |
|---|---|---|
| Lookups | `GET /captain/orders/active`, `GET /captain/orders/{orderId}/outcome` (`active` / `delivered` / `cancelled` / `reassigned` / `unresolved`), `GET /captain/orders/history`, `GET /captain/wallet`, `GET /captain/statistics`, `GET /captain/rating`, `GET /merchant/orders`, `GET /merchant/orders/{orderId}/tracking`, `GET /admin/tracking` | Active-order recovery (D-A73), own history (D-A83), wallet/statistics (D-A84), rating (D-A86), tracking privacy (D-A96) |
| Previews | `POST /admin/areas/bundles/preview`, `POST /admin/merchants/{targetId}/pricing/copy/preview` | **POST but read-only**: the body is a draft. The commit is a separate idempotent command that re-validates (D-A100, D-A95) |

There is **no** Captain decline/reject/cancel command and **no** pickup PIN endpoint (D-A89, D-A91). Also absent by design: public sign-up, hard-delete execution, automated recharge, WhatsApp automation, a customer API ([catalog → absent endpoints](../../backend/shahm/docs/reference/API_CATALOG.md#explicitly-absent-endpoints)).

### Business areas listed only in the catalog

| Area | Catalog routes (proposed) | Rules |
|---|---|---|
| Merchant accounts and pickup | `GET/POST/PATCH /admin/merchants…`, `PATCH /admin/merchants/{merchantId}/pickup`, `GET /merchant/account` | D-A94 (independent branch accounts, valid pickup ≠ (0,0)) |
| Captain profile | `GET /admin/captains`, `GET /admin/captains/{id}`, `PATCH /admin/captains/{captainId}` (name, phone, username; never password), `GET /captain/profile` | D-A101 |
| Catalogue | governorates, merchant categories, areas, area bundles | D-A94, D-A100 |
| Pricing and coverage | `GET …/pricing`, `PUT …/pricing/{areaId}`, `PUT …/coverage`, `GET /merchant/destinations` | D-A95 |
| Orders | ~~`POST /merchant/orders` (C6 `expectedFeeFils` open)~~ — implemented in R4 with a server quote instead (D-A104, C6 superseded for quoted orders); Admin order lists still proposed | D-A88, D-A95, D-A104 |
| Dispatch | private offer, release queued order, queue, settings, broadcast | D-A93; values D-P46 |
| Tracking | `PUT /captain/location` (no idempotency key; late or duplicate samples are ignored), `PUT/GET /captain/availability`, `GET …/pickup-route` | D-A57, D-A96; E8/C7 open |
| Finance | recharges list, wallet entries, commission get/set | D-A84 and D-A109. D-P47 remains open |
| Identity extras | `PUT /captain/push-registration`, `POST/GET /captain/account/deletion-request` | D-A72, D-A78; D-P39 |
| Operations | audit, alerts, dashboard | D-P52 (alert detail open) |

### Differences from the R4.1 catalog

| Topic | This file | R4.1 catalog | Status |
|---|---|---|---|
| Idempotency mismatch code | Implemented R1: `idempotency_conflict`. Recharge row above: `idempotency_payload_mismatch` | `idempotency_payload_mismatch` | Conflict. R1 is the implemented contract; align the proposed names before the next slice's OpenAPI |
| Per-route error codes | Proposed per command (e.g. `offer_unavailable`, `captain_arrived`) | Typical statuses only, plus `plan_changed` and `not_orderable`/`fee_changed` (C6 candidates; for Merchant order creation superseded by the R4 quote codes `quote_expired`, `quote_already_used`, `ordering_unavailable`) | Not frozen; set per operation in OpenAPI |
| Pricing copy | Commit only, `preview_stale` | Separate `…/copy/preview` read + commit; `plan_changed` | The catalog shape is more complete; codes differ |
| Captain command responses | "order" / receipt | `CaptainActiveOrderDto`; complete → `DeliveryReceipt` | Compatible; DTO names from the catalog |
| Rating response | `200` | `AdminCaptainDto` | Compatible |
| Admin cancel scope | Any stage except delivered (D-P48) | "Across non-final stages", delivered blocked pending D-P48 | Same effect; the register (D-A91) says "across stages" |

## Role-separated read DTOs (proposed; privacy is enforced by the DTO, not by hiding columns in a UI)

| DTO | Includes | Never includes |
|---|---|---|
| `AdminOrderDto` | Everything operational, full Captain identity, arrival time, cancel actor, assignment history | Password data, tokens |
| `MerchantOrderDto` | Own-branch order data, statuses, Captain **first name**, `canCancel` | Captain phone, full name, user/session IDs, wallet, rating; any location |
| `MerchantTrackingDto` | Location only during the authorized pickup leg (`accepted`/`heading_to_pickup`, including waiting after arrival before pickup) | Location for unstarted commitments, after pickup, after reassignment, cancellation, completion or revoked access |
| `CaptainActiveOrderDto` | Stage, `pickupArrivedAt`, merchant + pickup point, area, optional customer name/phone/notes, full fee | Other Captains' data |
| `CaptainWalletDto` / `CaptainStatisticsDto` | Balance; debits in the 7-day window; lifetime `deliveredCount`, net `earningsFils` (null when a snapshot is missing) | Recharge history (Admin-only) |
| `CaptainRatingDto` | `ratingValue` (0–5, null = unrated; 0 is a real value), `ratedAt` | Admin notes, Admin identity |

Events (SignalR/push) are separate from read DTOs and carry identifiers only ([`REALTIME_AND_BACKGROUND_JOBS.md`](REALTIME_AND_BACKGROUND_JOBS.md)).
