# Authorization and sessions

- **Approved rules:** D-A53, D-A65 and its supplement, D-A86, D-A87, D-A91, D-A96, D-A97, D-A101 (register §1.1, §1.6, §1.7).
- **Implemented:** authentication R1 (`backend/shahm/Modules/Identity/`, `Platform/`) and, since R2 (2026-12-05), the Merchant and Captain role policies with own-resource reads. Each section says which applies.

## 1. Approved role and ownership matrix (product rule)

Route by route, with the tests behind it: [route permission matrix](AUTHORIZATION_MATRIX.md) (2026-12-13).

| Action | Admin | Merchant (branch owner) | Captain (assignment/record owner) | Enforced today (R1 + R2) |
|---|---|---|---|---|
| Create/suspend/reset Merchant and Captain accounts | ✔ (Captains: by approving a registration, D-A103) | — | — | **Yes:** Merchant creation behind its gate; Captain accounts from approved registrations (R3), direct creation only as the gated operator/test path; reset and suspend/reactivate (Merchant/Captain targets) |
| Submit a Captain registration; read its status with the proof (D-A103) | — | — | anonymous applicant (no session) | **Yes (R3):** `POST /captain/registration-requests`, `GET …/{id}/status`; no role or session until approval |
| Review Captain registrations: list, approve, reject (D-A103) | ✔ | — | — | **Yes (R3):** `/admin/captain-registration-requests` |
| Edit Captain profile: name, phone, username, never password (D-A101) | ✔ | — | — | **Yes (R2):** `PATCH /admin/captains/{captainId}` |
| Manage governorates, areas, coverage, prices, copy pricing, area bundles | ✔ | read own coverage/prices | — | **Yes (R2):** Admin routes; Merchant reads its own orderable destinations (`GET /merchant/destinations`) |
| Create order | — | ✔ own branch | — | No |
| Cancel order | ✔ across stages; delivered + debited unresolved (D-P48) | ✔ own branch, before first arrival | ✘ never | No |
| Confirm scheduled commitment | ✔ | — | — | No |
| Accept offer / start commitment / arrive / pick up / start / complete | — | — | ✔ own offer / own commitment / live assignment | No |
| Reject/decline an offer | — | — | ✘ (no such command, D-A91) | — (absent by design) |
| Recharge wallet, view recharge history | ✔ | — | — | No |
| View own wallet, debits, lifetime statistics, rating | — | — | ✔ | **Partly (R2):** `GET /captain/profile` shows the own balance and rating; debits and statistics need orders |
| Set Captain rating, write internal notes (D-A86, D-A101) | ✔ | — | — | **Yes (R2):** `PUT /admin/captains/{captainId}/rating` |
| See Captain location | ✔ operational (separate permission) | own order, pickup leg only (D-A96) | own | No |
| Change commission %, broadcast switch | ✔ | — | — | No |

**What the code enforces (R1 + R2):**
- An authenticated session on every `/api/v1` route except login, refresh and the two anonymous Captain registration routes (R3; the status read needs the applicant's proof).
- The Admin role on `/api/v1/admin/*`.
- At login, `clientType` must match the account's single role: Admin → `admin_web`, Merchant → `merchant_web`, Captain → `captain_mobile`.
- **Client use (2026-12-06, updated 2026-12-07):** the React web uses `admin_web` from its main login page `/login`, which leads to the real Admin area `/admin` with the Captain registration review. Since Slice A it also uses `merchant_web` (`/merchant/connect`, `/merchant/live`). The server policy is unchanged. Both share the cookie below, so the web keeps **one** backend session per browser and switches role on sign-in. It never keeps a token whose role differs from the one requested: it revokes it through logout.
- Account commands accept only Merchant or Captain targets.
- The Merchant role on `/api/v1/merchant/*` and the Captain role on `/api/v1/captain/*` (R2). Another role gets `403 forbidden`.
- Own-resource reads (R2): `GET /merchant/account` and `GET /merchant/destinations` find the merchant by `merchants.user_id = session user`; `GET /captain/profile` reads the session user's Captain row. These routes take no id from the client, so a Merchant or Captain cannot name another branch's or Captain's record. The Captain profile never includes notes or the rating Admin's identity.

Order ownership (live assignment, record owner) will be resolved the same way when orders exist, never from an ID sent by a client alone.

## 2. Identity (approved; R1 status per line)

- **One shared identity store** for all roles (`auth.users` + `auth.user_roles`). No Admin table, no per-role user database. Public registration: none (D-A97) **except the Captain self-registration of D-A103 (R3)**, which creates an inactive identity with no role and grants nothing until an Admin approves. **R1:** implemented. Exactly one role per user (`uq_user_roles_single_role`). Public Identity routes (`MapIdentityApi`, registration, confirmation, external logins) are not mapped; `POST /api/v1/auth/register` returns 404.
- **Account creation:**
  - Admin provisions Merchant accounts and resets Merchant and Captain credentials. Captain accounts come from self-registration + Admin approval (D-A103, 2026-12-06); direct Admin creation remains only as the gated operator/test path (`local-test`; Staging with its provisioning authorization).
  - The first Admin is created only by the offline operator command `bootstrap-admin`. It is never an HTTP route and never runs at startup. It creates only the first Admin, and repeating it changes nothing.
  - No endpoint creates an Admin. Admin-to-Admin management stays open (D-P51).
  - **R1:** Captain creation, reset and bootstrap are implemented. **R2:** Merchant creation is implemented (login + merchant + pickup point in one transaction). It is registered in `local-test` and under the D-P45 decision reference, never under the `staging` profile.
- **Usernames:**
  - Format `^[A-Za-z0-9_.]{4,30}$` (D-A65). Only the edges are trimmed.
  - A 10-character all-digit value is normalized from Arabic-Indic (٠–٩) and Extended Arabic-Indic (۰–۹) to Latin digits, keeping the leading zero (D-A65 supplement).
  - Unique across roles, case-insensitive, and **never reused, even after suspension, rename or deletion** (approved rule, D-A97). The permanent-reservation mechanism is open (**D-P45**).
  - **R1:** implemented through `normalized_username = lower(username)` (CHECK-enforced). The proposed mechanism `auth.username_reservations` is written in the same transaction as every provisioned name. No API deletes a reservation, and no user hard-delete exists.
- **Passwords** are hashed by Identity and never returned to any UI, DTO, audit record or log. In Admin details, "login data" means the username only; a reset sets a new password and never reveals the old one (D-A97, D-A101). **R1:** implemented.

## 3. Credential rules by layer

These are three different things; do not merge them.

| Layer | Rule | Source / status |
|---|---|---|
| **Client sign-in validation (Flutter)** | Username rules above; password 8–128 characters, kept exactly as typed (no trim); Arabic messages per the D-A65 supplement | Approved D-A65; implemented in Flutter (Task 03). The web sign-in checks only that it is not empty |
| **API credential verification (R1 login)** | Username shape checks (`username_required`, `username_length`, `username_characters`); password **non-empty** and **at most `Auth:Password:MaxCodePoints`** (128) Unicode code points; then Identity hash verification. **No minimum length and no blocklist at sign-in.** Every failed credential returns `401 invalid_credentials` | Implemented (`LoginHandler.cs`). Matches the D-A65 supplement: weak-password rejection happens at create/reset, never at sign-in |
| **New-password policy (create, registration, reset and bootstrap, all roles)** | 8–128 Unicode code points; at least one `A–Z`, `a–z`, `0–9` and `_` (U+005F); no other character; compared exactly as entered; embedded local blocklist (also rejects one repeated character and a repeated blocked word) and username check, which also compare with `_` ignored; never sent to an external service | Implemented (`PasswordPolicy.cs`). Approved **D-P53** (2026-12-12; the symbol changed from `ـ` to `_` on 2026-12-13, [record](../changes/2026-12-13-password-underscore-correction.md)). Never applied at sign-in, so older passwords keep working. The validator accepts only 8 and 128 in every profile |

Length unit: R1 counts Unicode code points, as Flutter does. The open "password length unit" item in [Flutter `PROJECT_STATUS.md` §4](../../mobile_frontend/docs/project/PROJECT_STATUS.md#4-known-issues-and-housekeeping) therefore has a backend answer for R1.

## 4. Policy profiles (verified in source)

`Auth:PolicyProfile` selects which configured values may run (`AuthOptions.cs`, `AuthOptionsValidator.PolicyErrors`). The API and `bootstrap-admin` use the same check. The session and password values never have code defaults: every profile must set them explicitly.

| Profile | Allowed environment | Needs | Captain creation | Status |
|---|---|---|---|---|
| *(empty)* | — | — | — | `appsettings.json` default: startup refused |
| `local-test` | Development or Testing only | Nothing more. Values are technical proposals for D-P44/D-P45; the password values are the approved D-P53 rules | Direct creation and registration (R3) always enabled | Implemented; `appsettings.Development.json` |
| `staging` | `Staging` only | `Auth:Approvals:StagingScopeAuthorization`: a reference to the owner's authorization of the Staging values, **for Staging only** | Direct creation only with a separate `Auth:Approvals:StagingProvisioningAuthorization`; registration (R3) **never mapped** | Implemented, uncommitted, not deployed ([`STAGING_RENDER.md`](STAGING_RENDER.md)). Neither reference counts as D-P44, D-P45 or D-P53 |
| any other name | any environment (including Production) | `Auth:Approvals:SessionPolicyDecision` **and** `PasswordPolicyDecision`, which are owner decisions for D-P44/D-P53 | Registration (R3) only with `UsernameReservationDecision` (D-P45); direct creation never | Code path exists. **No such configuration exists**, because D-P44 is open (D-P53 was approved 2026-12-12). Production is a pending choice |

In every profile:
- Session mode must be `fixed` (sliding is not implemented).
- Lifetime must be 1–90 days.
- The password minimum must be exactly 8 and the maximum exactly 128 (D-P53).

### Configured values per environment

| Value | Approved? | Development (`local-test`) | Staging (prepared) |
|---|---|---|---|
| Access token | **Approved: 15 min** (D-A53/D-A97) | 15 | 15 |
| Session | "One month" approved; fixed vs sliding **open (D-P44)** | fixed 30 days | fixed 30 days |
| New password | **Approved (D-P53)** | 8–128, character rules, blocklist | same |
| Lockout | Implementation choice | 10 failures / 15 min (tests use 5) | 10 / 15 min |
| Rate limits (per 60 s) | Implementation choice | login 30/IP, 10/username; refresh 60/IP; registration submit 10/IP, status 60/IP, 4 concurrent password hashes (R3) | login/refresh same; registration not mapped |
| Username reservations | Rule approved; mechanism open (D-P45) | on | written by the offline Admin bootstrap and by every Captain rename (always on, as everywhere); HTTP Captain creation only with the provisioning authorization; Merchant creation never mapped in Staging |

The Staging values are proposals that await the owner's Staging-scoped authorization. Rehearsal references used locally were test placeholders, not authorizations ([evidence](../quality/VERIFICATION.md)).

## 5. Sessions and tokens

### Approved

- Access token 15 minutes.
- Rotated, hashed refresh tokens.
- Session "one month", with fixed vs sliding open (**D-P44**). The older "90-day inactivity" wording is superseded, not replaced.
- One device session per Captain. Logout or a device switch **never cancels an active order** (D-A97).
- Suspension or a credential reset revokes sessions immediately, checked on the server (D-A53, D-P16).

### Implemented in R1

- **Access token:** JWT HS256, 15 minutes, claims `sub`, `sid`, `role`, `jti`.
  - Every authenticated request re-checks in PostgreSQL that the user is active and the session is unrevoked and unexpired.
  - If that check cannot run, the request fails closed with `503`.
- **Session:** `auth.user_sessions.expires_at` = sign-in + `Auth:Session:LifetimeDays` (fixed). Refresh never extends it.
- **Refresh rotation and reuse:**
  - The token is 32 random bytes (base64url), stored only as a SHA-256 hash, and single-use.
  - Rotation runs in one transaction with locks in a fixed order: user → session → token.
  - Presenting an already-used token revokes the whole session (`refresh_reuse`).
- **Captain:** one live `captain_mobile` session (partial unique index `uq_captain_unrevoked_mobile_session`). A new sign-in revokes the previous one (`replaced_by_new_device`) and touches no order data.
- **Reset or suspension:**
  - Revokes all of the user's sessions and refresh tokens and rotates the security stamp, in the same transaction.
  - A sign-in racing a reset or suspension loses (it re-checks under the user lock).
  - Suspension is refused with `409 account_has_active_delivery` when the Orders port reports an active delivery (D-P54 keeps this refusal; no automatic cancel or reassign). Until orders exist the port reports "none", and it fails closed if an orders table appears without an implementation.
  - Reactivation never makes a Captain Available (D-A87).

### Immediate revocation vs product deletion

- **Revocation (implemented):** suspension and reset end access at once. The account, history and username reservation remain.
- **Account deletion:** retention, anonymization and hard deletion are a different product question (**D-P39, D-P50**).
  - R1 has no deletion route and no hard delete.
  - The Flutter deletion request (D-A78) reports honest Pending/Completed outcomes only from a future server contract.

## 6. Transport per client (implemented)

| Client (`clientType`) | Refresh credential | Required headers |
|---|---|---|
| `admin_web`, `merchant_web` | Cookie `__Host-shahm_refresh`: `HttpOnly; Secure; SameSite=Strict; Path=/`, no `Domain`, expires with the session. Its value never appears in a body | Login: `Origin` exactly in `Auth:Browser:AllowedOrigins`. Refresh and logout: that `Origin` **and** `X-Shahm-Csrf: 1`. Otherwise `403 csrf_failed`, and nothing rotates or is revoked. Logout is checked against the session's stored client type |
| `captain_mobile` | `refreshToken` in the login/refresh body; kept in platform secure storage (D-P03) | No `Origin` on login, refresh or logout (`400 invalid_request`). Logout uses the Bearer token only |

- Browser clients keep the access token in memory only.
- No client may put tokens in `localStorage`, URLs or logs.
- Locally, the page and the API must share the hostname `localhost` ([`LOCAL_DEVELOPMENT.md`](LOCAL_DEVELOPMENT.md#browser-portals-use-the-hostname-localhost-for-both-the-page-and-the-api)).

**Client address for rate limits:** the TCP peer address. `X-Forwarded-For` / `-Proto` are honoured only from peers listed in `Network:TrustedProxies` (exact IPs, `ForwardLimit = 1`). The list is empty by default ([details](LOCAL_DEVELOPMENT.md#reverse-proxies-networktrustedproxies)).

**Team access gate (Staging):** a developer-environment gate in front of everything above. It is not an identity or role check ([`API_CONTRACTS.md`](API_CONTRACTS.md#403-team_access_denied)).

## 7. Recovery rules for clients

| Situation | Client action |
|---|---|
| `401 invalid_session` / `authentication_required` on an API call | Call refresh once. If it succeeds, retry the call once |
| `401 invalid_refresh_token` | Sign out locally and show the login screen. Do not retry |
| Network failure or 5xx **during refresh** | Keep the refresh credential and retry later. If the server had already rotated it, the next refresh returns `invalid_refresh_token`; then sign out |
| Network failure **during an Admin command** | Repeat it with the **same** `Idempotency-Key`. The server replays the original result (`Idempotent-Replayed: true`) |
| `429 rate_limited` | Wait for `Retry-After` |
| `503 service_unavailable` | Keep the session and retry later. Never treat 503 as a sign-out |
| `403 team_access_denied` (Staging) | Not a session problem: fix the team token; do not refresh or sign out |
| Active-order recovery after sign-in, resume or reconnect (planned) | Re-read the active order (D-A73). An unavailable/failed read is not "no active order" and not a logout. Signing out or switching devices never cancels the order (D-A97); access to it is re-authorized by live assignment. Own past orders are readable by ownership (D-A83) |

**React web restore (2026-12-07).** The web reports each reload restore as one of three outcomes (`RestoreOutcome` in `web_frontend/src/infrastructure/data/api/session.ts`, using the same single in-flight refresh):

- `restored`: the server confirmed the session.
- `absent`: the refresh was refused (`400`/`401`, `403 csrf_failed`), or the answer was unreadable or for a role the client does not keep. The client goes to sign-in.
- `unavailable`: a network failure, timeout, `5xx`, `429` or the Staging team gate. Protected screens stay closed and a retry is offered. The session is not ended, and access is never granted before the server confirms it.

This client behaviour follows the table above; the server policy is unchanged.

**Overlapping calls (2026-12-13, [task](../changes/2026-12-13-query-search-and-sessions.md)).** Both clients follow these rules:

- An answer belongs to the session that asked for it. After a sign-out or another sign-in, a late answer is discarded (`aborted` on the web, `ApiSessionSuperseded` in Flutter). It never restores the closed session, ends the new one, or is retried as another user.
- A `401` for a token that has already been renewed is retried with the new token, without another refresh. There is at most one refresh and one retry per call, with the same method, body and `Idempotency-Key`.
- **Web:** sign-in, refresh and sign-out run one at a time across tabs through the Web Lock `shahm-refresh-credential`. No token is shared between tabs. A tab whose cookie now belongs to another account ends its session.
- **Web sign-out with an expired access token:** the client renews once, only to revoke, and never keeps the new token.
- **Flutter:** writes to secure storage run in order, so a late save cannot land after a sign-out.

A credential that the server renewed while the page or app was closing is lost; the user signs in again. Rotation has no grace period.

The mobile mapping of sign-in failures (every failure is the generic `invalid_credentials`; a blocked account shows up later as `invalid_session` / `invalid_refresh_token`) is in the [R1 frontend-impact table](../changes/2026-12-04-auth-identity.md#frontend-impact-frontend-folders-were-not-changed).

## 8. Admin account actions and their boundaries

| Action | Rule | R1 |
|---|---|---|
| Profile edit | Name, phone and username only; never loads or sends a password (D-A101) | **Implemented (R2)**: `PATCH /admin/captains/{captainId}`. No password field; a rename keeps the old reservation and reserves the new name |
| Password reset | Separate explicit action with an empty field, audited without the password (D-A101) | **Implemented**: `POST /admin/accounts/{userId}/password-reset`; revokes sessions |
| Rating and notes | One current value 0–5 set by Admin, shown to the Captain; 0 ≠ unrated ≠ unavailable; value changes audited with before/after; notes internal and audited as "notes changed" without the text; `ratedAt`/`ratedBy` change only when the value changes (D-A86, D-A101) | **Implemented (R2)**: `PUT /admin/captains/{captainId}/rating`, 0–5 with 2 decimals, `null` clears; notes only in the Admin detail |
| Suspension | Account activity, availability and eligibility are separate (D-A87). Refused while a delivery is active (D-P54 open) | **Implemented**: `POST /admin/accounts/{userId}/status` with the refusal guard |
