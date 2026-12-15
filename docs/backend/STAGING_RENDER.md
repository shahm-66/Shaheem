# Shared Staging on Render Free + Neon Free (Auth R1, Postman-only)

Status (2026-12-05): **prepared and rehearsed locally; not deployed.**

- **Local rehearsal (2026-12-05):** the image, the configuration, the database grants and the full two-developer flow were rehearsed locally (container in `Staging` + local PostgreSQL), with a restricted runtime login and placeholder authorization references marked as rehearsal-only. Evidence: [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md). Those placeholders are evidence of a test, not authorizations.
- **Hosted verification: pending.** Nothing has run on Render or Neon.
- **Repository state:** the Staging files are committed on `merge/yousef-omar` since `4cf748c` (checked 2026-12-14). Nothing is deployed.
- **Still open, all the owner's decision:**
  - the two Staging authorizations;
  - pushing a reviewed `staging` branch;
  - creating the Render and Neon resources.

  See [Owner inputs](#owner-inputs).
- This runbook does not authorize publishing, DNS changes, a production migration, or any product decision.

**Deployment-related files:**

| File | Purpose |
|---|---|
| `backend/Dockerfile`, `backend/.dockerignore` | Container image |
| `backend/shahm/appsettings.Staging.json` | Non-secret Staging values |
| `backend/shahm/Platform/Hosting/TeamAccess.cs` | Team access gate |
| `backend/shahm/Modules/Identity/Security/AuthOptions.cs` | Profile rules |
| `backend/deploy/staging/runtime-grants.sql` | Least-privilege grants for the runtime login |
| `backend/scripts/team-access-token.sh` | Issues a team token and prints its digest |
| `backend/tests/Integration/StagingTests.cs`, `TeamAccessTests.cs` | Tests |

Task record: [`../changes/2026-12-05-render-staging.md`](../changes/2026-12-05-render-staging.md).

Data: synthetic accounts only. Never point a Staging step at `shahm_local`, and never import local accounts.

## How Staging is gated (implemented)

| Control | Where | Behaviour |
|---|---|---|
| Environment `Staging` | `ASPNETCORE_ENVIRONMENT=Staging` | Loads `backend/shahm/appsettings.Staging.json` (non-secret values). `appsettings.Development.json` is not published into the image |
| Policy profile `staging` | `Auth:PolicyProfile` (set in `appsettings.Staging.json`) | Runs **only** in `Staging`. Needs `Auth:Approvals:StagingScopeAuthorization`, a reference to the owner's written authorization of the Staging session and password values. **It is not a product decision and does not record or satisfy D-P44 or D-P53.** Product decision fields stay empty |
| Captain provisioning | `Auth:Approvals:StagingProvisioningAuthorization` | A **separate** authorization with its own scope: creating synthetic Captain accounts over HTTP, with username reservations (the D-P45 mechanism), **in Staging only**. Without it, `POST /api/v1/admin/captains` is not mapped (the route answers `405` because `GET /api/v1/admin/captains` exists), and the startup authorization alone never enables it. It never enables Merchant creation: `POST /api/v1/admin/merchants` stays unmapped in Staging whatever is configured, until the owner authorizes that scope separately. D-P45 itself stays open |
| Captain self-registration (D-A103, 2026-12-06) | `AuthOptions.CaptainRegistrationEnabled` | **Never mapped under the `staging` profile.** `POST /api/v1/captain/registration-requests`, the status read and `/admin/captain-registration-requests` answer `404` and are absent from OpenAPI (asserted by `StagingTests`). Enabling it on a hosted environment needs its own approved rollout (migration `CaptainRegistrationR3`, rate limits, client builds); the provisioning authorization above does not cover it |
| Team access | `TeamAccess:Members:<n>:Name` / `:TokenSha256`, header `X-Shahm-Team-Access` | **Mandatory in Staging**: the service refuses to start without at least one valid digest. Every request except `/health/live` and `/health/ready` needs a valid team token, or it gets `403 team_access_denied`. This applies before routing, so login, refresh and `/openapi/v1.json` are covered. Tokens are compared as SHA-256 digests in constant time, and only digests are configured. The session and role checks still apply on top |
| Hosted safety checks (D-A128) | startup | The API refuses to start with a Debug build, with `LocalDevelopment__Enabled` or `LocalSynthetic__Enabled` set, or with a non-HTTPS `Auth__Browser__AllowedOrigins__<n>`. HSTS is on. Deploy only the Release image from `backend/Dockerfile` |
| OpenAPI | `/openapi/v1.json`; `OpenApi__ServeBehindTeamAccess=true` | **Not served by default since 2026-12-15 (D-A128)**: hosted environments expose no API description unless this setting is `true`, and then only behind team access (never in Production, where the API refuses to start with it). Set it to import the document into Postman |
| Swagger UI | `/swagger` | **Not mapped in Staging** (2026-12-06; asserted by `StagingTests`: `403 team_access_denied` without a token, `404` with one). Since 2026-12-15 it is served only in local development mode (Debug build, `Development`/`Testing`, `LocalDevelopment:Enabled=true`; D-A128). A browser cannot send the team header, which is also not a CORS header, so a hosted Swagger page would need a new access arrangement. That needs owner approval; see [hosted Swagger](#hosted-swagger-ui-not-approved) |
| Forwarded headers | `Network:TrustedProxies` (empty) | Unchanged: forwarded headers are ignored unless the immediate proxy IPs are verified and listed. Render's are not, so do not add trust-all. Effect on rate limits: see [Transport and shared IP buckets](#transport-and-shared-ip-buckets) |
| Fail closed | `Program.cs` | A refused configuration exits with status 1 and a message naming the keys (no values), so the deploy fails instead of hanging |
| No startup side effects | — | The Web process never migrates and never creates the Admin |

## Owner inputs

The two authorizations below are **distinct**. Each needs its own explicit owner statement and its own reference text, for example a dated note ID. One reference is never assumed to cover both.

1. **Startup: `Auth__Approvals__StagingScopeAuthorization`** (required). The owner authorizes, for Staging only, the exact values in `appsettings.Staging.json`:
   - Session: fixed, 30 days.
   - Access token: 15 minutes (this value is already approved product-wide, D-A97).
   - Password for Admin bootstrap/reset: the approved D-P53 rules (8–128, character rules, local blocklist). Startup refuses any other bounds, so remove an `Auth__Password__*` override of 15 before deploying.
   - Lockout: 10 failures for 15 minutes.
   - Rate limits: login 30 per IP / 10 per username, refresh 60 per IP, per 60 s.

   This alone starts the service and covers health, the team gate, Admin bootstrap, Admin login, refresh, logout and `me`.
2. **Optional: `Auth__Approvals__StagingProvisioningAuthorization`.** The owner separately authorizes creating synthetic Captain accounts over HTTP in Staging, with permanent username reservations. Without it there is no Captain account, so a Captain sign-in cannot be tested.

   Username reservations are not only written under this authorization. The offline `bootstrap-admin` command provisions the first Admin through the same Identity port in every profile, so it always writes one permanent reservation for the Admin username. Renaming a Captain (`PATCH /api/v1/admin/captains/{id}`) keeps the old reservation and reserves the new name. The authorization gates only HTTP Captain creation; it does not change D-P45.
3. Permission to **push a reviewed `staging` branch** to `origin`.
4. Creation of the **Neon** project and the **Render** service in the owner's own accounts. Credentials are entered there by the owner.

None of these records or satisfies D-P44 or D-P45. D-P53 was approved separately on 2026-12-12, and its symbol changed to `_` on 2026-12-13.

## 1. Image (done locally; Render builds it from the branch)

`backend/Dockerfile` (context `backend/`) and `backend/.dockerignore`:
- **Base images:** `mcr.microsoft.com/dotnet/sdk:10.0.405` and `aspnet:10.0.16` (the 2026-12-08 security release), pinned by tag and multi-arch digest (amd64 and arm64). Changed 2026-12-15 ([stabilization](../changes/2026-12-15-stabilization-and-production-readiness.md#3-nuget-advisories-phase-3)); the earlier 10.0.404/10.0.15 images were in the advisories' range.
- **Health:** `/health/live` (process only) and `/health/ready` (database reachable, every migration applied, runtime grants present). See [operations](OPERATIONS.md#1-health-liveness-and-readiness).
- **Process:** runs as the non-root user `app` and listens on port `10000`.
- **No secrets** in build arguments or layers.
- **Build context:** excludes `tests/`, `scripts/`, `shahm/docs/`, `.local/`, `bin/`, `obj/` and secret-like files.

```bash
docker build --file backend/Dockerfile --tag shahm-api-staging:local backend
```

## 2. Neon database (owner)

1. Create a Neon Free project (or an isolated branch) for Staging, in a region close to the Render region, with a database `shahm_staging`. Prefer PostgreSQL 18 (verified locally with 18.4 for R1, and 18.6 with PostGIS 3.6.4 for R2); 17 is acceptable if PostGIS is available.
2. Create two logins: the **migration/operator** login, which owns the schemas, and a **runtime** login for the Web service. Keep both credentials out of chat and the repository. Use the **direct** (non-pooled) hostname.
3. From the operator terminal, check the target, apply the reviewed SQL, then apply the runtime grants:

```bash
cd "/Users/yousef_hamdan/Documents/GitHub/Shaheem"
stage_pg="host=<neon-direct-host> port=5432 dbname=shahm_staging user=<migration-operator> sslmode=verify-full sslrootcert=system channel_binding=require"

psql -X -W "$stage_pg" -v ON_ERROR_STOP=1 -c 'SELECT current_database(), current_user;'
psql -X -W "$stage_pg" -v ON_ERROR_STOP=1 -f backend/shahm/Platform/Persistence/Migrations/sql/AuthIdentityR1.idempotent.sql
psql -X -W "$stage_pg" -v ON_ERROR_STOP=1 -c "SELECT name, default_version FROM pg_available_extensions WHERE name = 'postgis';"   # R2 needs PostGIS
psql -X -W "$stage_pg" -v ON_ERROR_STOP=1 -c "SELECT collname FROM pg_collation WHERE collname = 'ar-x-icu';"   # must return one row: Captain and Merchant lists sort with it (D-A119)
psql -X -W "$stage_pg" -v ON_ERROR_STOP=1 -f backend/shahm/Platform/Persistence/Migrations/sql/CatalogueMerchantsPricingR2.idempotent.sql
psql -X -W "$stage_pg" -v ON_ERROR_STOP=1 -c 'SELECT migration_id FROM system.__ef_migrations_history ORDER BY migration_id;'   # expect 20261204204606_AuthIdentityR1, 20261205130632_CatalogueMerchantsPricingR2
psql -X -W "$stage_pg" -v ON_ERROR_STOP=1 -v runtime_role=<runtime-login> -f backend/deploy/staging/runtime-grants.sql
```

Apply the two files in order, R1 then R2. Both are idempotent. R2 runs `CREATE EXTENSION IF NOT EXISTS postgis`, so the operator login must be allowed to create that extension. Neon lists PostGIS as a supported extension; if the check above returns no row, stop and do not apply R2. R2 has been verified only locally (PostgreSQL 18.6 + PostGIS 3.6.4); it has not been applied to any hosted database.

**Grants now need the schema through R8.** `runtime-grants.sql` also gives `USAGE` on `auth.user_number_seq` and `accounts.captain_number_seq`, because both fill column defaults on insert. Tables added by R3, R4, C1, C2 and R7 are **not granted yet**, so Captain registration, orders and dispatch cannot run on Staging until that is reviewed.

`runtime-grants.sql` gives the runtime login only what R1, R2 and the R5 Finance routes use: `SELECT`/`INSERT`/`UPDATE` on the written tables, `INSERT`-only on audit, read-only on the framework tables and on `reference.merchant_categories`. It grants no DDL and no access to the migration history. Its only `DELETE` is on `pricing.merchant_area_coverage`, because removing coverage deletes the coverage row, and it prints the resulting grants. Re-run it after every future migration and extend it in the same change. 2026-12-09 (R5): `UPDATE` on `finance.wallets` and `SELECT, INSERT` on `finance.wallet_recharges` / `finance.wallet_entries` were added; the R3/R4 tables still have no grants (gap reported to Codex). If `sslrootcert=system` is not supported by the local libpq, give a trusted CA file. Never weaken the TLS mode.

4. **First Admin**, from the operator terminal. The password is typed into hidden prompts; nothing goes into shell history. JWT keys are not needed for this command.

```bash
read -rs -p "Neon operator password: " SHAHM_OP_PW; echo
ASPNETCORE_ENVIRONMENT=Staging \
Auth__Approvals__StagingScopeAuthorization="<owner authorization reference>" \
ConnectionStrings__Shahm="Host=<neon-direct-host>;Port=5432;Database=shahm_staging;Username=<migration-operator>;Password=$SHAHM_OP_PW;SSL Mode=VerifyFull;Channel Binding=Require" \
dotnet run --project backend/shahm/shahm.csproj --no-launch-profile -- bootstrap-admin --username shahm_stage_admin --database shahm_staging
unset SHAHM_OP_PW
```

Check the printed `Target:` line (Neon host, `shahm_staging`, `environment=Staging`) before entering the Admin password twice. The Staging password policy applies. The command refuses without the authorization reference, and it creates only the first Admin; repeating it changes nothing.

## 3. Team tokens (owner)

For each developer:

```bash
backend/scripts/team-access-token.sh <name> <private-output-file>
```

This writes the token only to that new file (mode 600) and prints the two Render entries containing the **digest**. Deliver the token privately and delete the file. **Rotation:** add the new entry under the next index, redeploy, deliver the new token, then remove the old entry and redeploy. **Revocation:** remove the entry and redeploy.

## 4. Render Web Service (owner)

**New → Web Service**, connect the private repository, then:

| Setting | Value |
|---|---|
| Name | `shahm-staging-api` (or similar) |
| Branch | the reviewed `staging` branch |
| Root Directory | `backend` |
| Language | Docker |
| Dockerfile Path / Docker Context | `./Dockerfile` / `.` |
| Instance Type | Free |
| Region | close to Neon |
| Health Check Path | `/health/ready` |
| Auto-Deploy | Off |
| Docker Command | empty |

Environment variables (Render secret configuration only; never in the Dockerfile, the repository, screenshots or chat):

| Variable | Value |
|---|---|
| `ASPNETCORE_ENVIRONMENT` | `Staging` |
| `ConnectionStrings__Shahm` | `Host=<neon-direct-host>;Port=5432;Database=shahm_staging;Username=<runtime-login>;Password=<runtime-password>;SSL Mode=VerifyFull;Channel Binding=Require` |
| `Auth__Jwt__SigningKey` | new `openssl rand -base64 32` value |
| `Auth__IdempotencyFingerprintKey` | a **different** new `openssl rand -base64 32` value |
| `Auth__Approvals__StagingScopeAuthorization` | the reference for the owner's Staging-values authorization (input 1) |
| `Auth__Approvals__StagingProvisioningAuthorization` | only if the owner separately authorized Captain creation (input 2): **its own** reference. Leave unset otherwise |
| `Auth__Browser__AllowedOrigins__0` | `https://<render-service-host>` (exact, no trailing slash), for Postman checks of the browser contract |
| `TeamAccess__Members__0__Name` / `TeamAccess__Members__0__TokenSha256` | from `team-access-token.sh` (repeat with `__1__` for the second developer) |

The profile, issuer and audience (`shahm-staging-api` / `shahm-staging-clients`), and the session and password values come from `appsettings.Staging.json`. The service will not start until the authorization reference, the keys, the connection string and at least one team digest are present.

## Transport and shared IP buckets

What is **expected** from the source; none of it has been observed on Render yet:

- **TLS** terminates at Render. Because forwarded headers are not trusted, the app sees plain HTTP from Render's proxy.
  - The refresh cookie is still always issued `Secure` (`__Host-` prefix).
  - ASP.NET Core's HSTS middleware adds its header only to requests it sees as HTTPS, so expect **no** `Strict-Transport-Security` header from the app.
  - Check whether Render redirects `http://` to `https://` and whether it adds HSTS itself.
- **Per-IP rate limits** key on the TCP peer, which is a Render proxy address, not the tester's IP.
  - Both testers therefore probably share the per-IP buckets: 30 logins and 60 refreshes per 60 s. If Render uses several proxy addresses, there may be several buckets.
  - The per-username login limit (10 per 60 s) stays separate per account.
  - A `429` with `Retry-After` during joint testing is the likely sign. Record what is actually observed.
- **Browsers:** the API is **Postman-only** in this stage. A browser page cannot send `X-Shahm-Team-Access` cross-origin: it is not an allowed CORS header, and the gate rejects preflights.

## 5. Verify (two developers, Postman)

Postman environment (private per tester): `baseUrl = https://<render-service-host>` and `teamToken = <own token>`. Every request sends `X-Shahm-Team-Access: {{teamToken}}`.

### A. Always (startup authorization only)

1. `GET /health/live` and `/health/ready` return 200 without the team header. The first request after idle can be slow on Render Free. Check the `http://` → `https://` behaviour described above.
2. Any request **without** a valid team header returns `403 team_access_denied`: login, refresh, `/openapi/v1.json`, an unknown path.
3. Admin (bootstrapped per §2.4):
   - `POST /api/v1/auth/login` with `clientType=admin_web` and `Origin: https://<render-service-host>` (that origin must be in `Auth__Browser__AllowedOrigins__0`).
   - Use the Bearer token for `GET /api/v1/auth/me`.
   - Refresh with the cookie jar, the same `Origin` and `X-Shahm-Csrf: 1`. A refresh without the CSRF header returns `403 csrf_failed` and leaves the session usable.
   - Logout with Bearer + `Origin` + `X-Shahm-Csrf: 1`. Then `me` returns `401 invalid_session` and refresh returns `401 invalid_refresh_token`.
4. Without the provisioning authorization, `POST /api/v1/admin/captains` returns `405` (the path exists for `GET`; no create operation is mapped) and OpenAPI lists no `post` for it. The second developer can repeat step 3 with their own team token against the same Admin account (synthetic credentials shared privately). Each developer's token must work independently.

### B. Only if Captain provisioning is authorized

5. The Admin creates a synthetic Captain with a UUID `Idempotency-Key`. A repeat with the same key returns `Idempotent-Replayed: true`, and the same key with a different body returns `409 idempotency_conflict`.
6. Captain (developer 2, own team token, second device): login with `clientType=captain_mobile` and **no** `Origin`. The refresh token comes in the body. `me` shows `Captain`, and an Admin route returns `403 forbidden`. A Captain sign-in always needs such an authorized synthetic test account.
7. Optionally, the Admin resets the Captain's password and suspends/reactivates the account. Each action revokes the Captain's session (`401 invalid_session`).

### Record

8. Record the evidence (date, commit, which path A/B, observed headers and rate-limit behaviour, no secrets) in [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md) and in the task record.

## Hosted Swagger UI (not approved)

Status on 2026-12-06: **no Render service exists**, so nothing is deployed and no hosted Swagger URL exists. Swagger UI was verified locally only ([task](../changes/2026-12-06-frontend-api-integration-and-swagger.md)).

**Approval needed:** a decision on how team members reach a hosted Swagger page without putting a team token in a page, bundle or Swagger configuration. Options to choose from (none chosen):
1. Keep Postman-only and import `/openapi/v1.json` (the current rule).
2. Put the service behind an identity-aware proxy that authenticates team members before the request reaches the API.
3. A server-side team sign-in that sets an HttpOnly team cookie, accepted by the team gate.

**Exact deployment step once approved:** map `UseLocalSwaggerUi()` (in `Platform/Hosting/ShahmApplication.cs`) for the approved environment behind the chosen gate; update `StagingTests` (today they assert `404`); verify locally with the `staging` profile; then push the branch and use **Manual Deploy** as below, and record the hosted check in [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

## Changing Staging later

Verify locally → review the scoped diff → (if a migration exists) apply its reviewed SQL once and re-run `runtime-grants.sql` → push the branch → **Manual Deploy** → repeat the affected checks. Auto-deploy waits until migrations are automated and ordered in CI.

## Database on Render instead?

Render Free PostgreSQL expires after 30 days and has no managed backups. It is suitable only for a short demo. Keep Neon (or a paid persistent PostgreSQL) for a shared environment.
