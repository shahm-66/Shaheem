# Local development runbook (backend R1 + R2)

- Everything here is local and disposable. Production deployment, production migration and production secrets need separate instructions.
- Checked against `backend/scripts/local-postgres.sh`, `backend/shahm/Properties/launchSettings.json`, `appsettings.Development.json` and the test factory on 2026-12-05.

## Prerequisites

- .NET SDK 10 (verified with 10.0.403).
- PostgreSQL 16+ server and client binaries on `PATH` (`initdb`, `pg_ctl`, `psql`). Verified with PostgreSQL 18.4 from Homebrew (`brew install postgresql@18`).
- `openssl` (for local keys).

**The script never uses a PostgreSQL that already runs on port 5432.** It creates its own private cluster:
- Location: `backend/.local/postgres` (git-ignored).
- Address: listens only on `127.0.0.1:55432`.
- Login: superuser `shahm_dev` with `trust` authentication.
- Database: `shahm_local`.
- It refuses port 5432 even if asked (`SHAHM_PG_PORT`). Overrides: `SHAHM_PG_PORT`, `SHAHM_PG_DATA`, `SHAHM_PG_USER`, `SHAHM_PG_DATABASE`.

Keep only throwaway data in this cluster.

## One-time setup (from a clean checkout, at the repository root)

```bash
backend/scripts/local-postgres.sh up        # initdb + start on 127.0.0.1:55432 + create shahm_local
backend/scripts/local-postgres.sh secrets   # set MISSING .NET user secrets: connection string, JWT key, fingerprint key (values never printed)
backend/scripts/local-postgres.sh migrate   # dotnet tool restore + dotnet ef database update (AuthIdentityR1) against the script's cluster
```

Then create the local Admin (below).

### Check the target database before writing anything

| What | Connection it uses |
|---|---|
| `migrate` | Always the script's own connection: `Host=127.0.0.1;Port=55432;Username=shahm_dev;Database=shahm_local` |
| The API and `bootstrap-admin` | The **user secret** `ConnectionStrings:Shahm` |

`secrets` only **adds missing** values and prints `kept` for existing ones. So a connection string set earlier, for example to another PostgreSQL, stays in place. The API and bootstrap would then use a different database from the one `migrate` prepared.

- `bootstrap-admin` prints `Target: host=… port=… database=… user=… environment=…` before asking for anything, and refuses if `--database` differs. Read that line.
- If it does not show `127.0.0.1`, `55432`, `shahm_local`, point the secret at the local cluster. There is no password, so nothing secret is printed:

  ```bash
  dotnet user-secrets set --project backend/shahm/shahm.csproj "ConnectionStrings:Shahm" "Host=127.0.0.1;Port=55432;Username=shahm_dev;Database=shahm_local"
  ```

### Seeing the database in pgAdmin

Register a **new** server in pgAdmin:
- Host `127.0.0.1`, port `55432`.
- Maintenance database `postgres`, user `shahm_dev`, no password.
- The data is under `shahm_local` → schemas `auth`, `accounts`, `finance`, `tracking`, `system`.

A server you already have registered on port 5432 is a **different** PostgreSQL. It does not contain this data, and the script never touches it.

To confirm what a session is connected to, run:

```sql
SELECT inet_server_addr(), inet_server_port(), current_database(), current_user;
```

The cluster must be running for pgAdmin to connect (`local-postgres.sh status`).

## Create the local Admin (once per database)

```bash
ASPNETCORE_ENVIRONMENT=Development dotnet run --project backend/shahm/shahm.csproj --no-launch-profile -- bootstrap-admin --username shahm_admin --database shahm_local
```

**Password input:**
- The default is a hidden interactive prompt, entered twice and never echoed.
- `--password-stdin` reads one line from standard input, for unattended use. Pipe it from a secret store, never from a literal in shell history.
- A password is never accepted as an argument; unknown flags are refused.

**Policy:** in Development the `local-test` policy applies: 15–128 code points plus the local blocklist (a D-P53 proposal).

**Repeating it:**
- Repeating the command for the same username changes nothing and never changes the password.
- A different username is refused, because only the first Admin is bootstrapped.
- **Repeat the bootstrap** whenever the database is recreated: after `reset --yes`, after deleting `backend/.local/`, or after dropping `shahm_local`.
- Restarting the cluster, re-running `migrate` or applying a new migration does **not** remove the Admin.

## Repeatable operation

```bash
backend/scripts/local-postgres.sh up        # start (also after a reboot); safe to repeat
backend/scripts/local-postgres.sh status    # address, data dir, applied migrations, number of Admins
dotnet run --project backend/shahm/shahm.csproj --launch-profile http
```

The `http` profile listens on **`http://localhost:5147`** in Development. Health checks are at `/health/live` and `/health/ready`, OpenAPI is at `/openapi/v1.json`, and **Swagger UI is at `http://localhost:5147/swagger`**. The `https` profile adds `https://localhost:7185`.

### Swagger UI (Development and Testing only)

- Open `http://localhost:5147/swagger`. It loads the live `/openapi/v1.json`: tags, operation ids, `x-shahm-error-codes`, and the `Idempotency-Key`, `X-Shahm-Registration-Proof` and `X-Shahm-Csrf` headers.
- **Signing in from Swagger:** `POST /api/v1/auth/login` with `clientType: "admin_web"`. The Swagger page's own origin, `http://localhost:5147`, is in the Development `AllowedOrigins` for this purpose. Copy `accessToken` into **Authorize** (bearer). The token is not persisted when the page closes.
  - `captain_mobile` sign-in cannot be tried from Swagger, because native clients must send no `Origin` (`400 invalid_request`). Use the Flutter app or its live test.
- Use the synthetic local Admin only. Never paste a hosted credential or a Staging team token into Swagger.

### Browser portals: use the hostname `localhost` for both the page and the API

- **The cookie:** the refresh cookie is `__Host-shahm_refresh` (`Secure; HttpOnly; SameSite=Strict`).
  - **Verified in Google Chrome 158 on 2026-12-05** (headless, throwaway profile): Chrome accepts and sends a `Secure` cookie on `http://localhost`. Login, refresh, CSRF-rejected logout, logout and refresh after logout all behaved as specified, and the cookie was invisible to JavaScript.
  - Other browsers were not verified.
- **Same site:** the page and the API must be on the **same site**. A page on `http://localhost:5173` calling `http://127.0.0.1:5147` signs in, but every refresh fails with `401 invalid_refresh_token`, because the `SameSite=Strict` cookie is withheld across sites. Use `http://localhost:5173` → `http://localhost:5147`.
- **Allowed origins:** the page `Origin` must be in `Auth:Browser:AllowedOrigins`. Development allows `http://localhost:5173`, `http://127.0.0.1:5173` (Vite default), `http://localhost:5199`, `http://127.0.0.1:5199` and `http://localhost:5147` (the API's own Swagger UI page, since 2026-12-06).
  - An allowed `127.0.0.1` origin passes the Origin check, but its cookie still fails the same-site rule against a `localhost` API.
- **Requests:** browser requests use `credentials: 'include'`. Refresh and logout also send `X-Shahm-Csrf: 1`. Keep the access token in memory only.
- **Unverified fallback:** if a browser refuses `Secure` cookies on `http://localhost`, use the `https` profile (after `dotnet dev-certs https --trust`) and add the page's HTTPS origin to `AllowedOrigins` in user secrets.

### Captain self-registration locally (D-A103)

In `local-test` the registration and review routes are always mapped ([contract](API_CONTRACTS.md#implemented--captain-self-registration-and-admin-review-r3-d-a103)). Apply migration `CaptainRegistrationR3` first (`local-postgres.sh migrate`, or `dotnet ef database update` against a PostGIS database — the R2 migration needs PostGIS, which the Homebrew cluster may lack; the Docker target below has it).

- **Flutter app:** `flutter run --dart-define=SHAHM_API_BASE_URL=http://localhost:5147` (Android emulator: `http://10.0.2.2:5147`). The value is the **origin only**; the app adds `/api/v1`. Without the define, registration and sign-in report that the service is not configured. Since 2026-12-06, sign-in, session restore, sign-out and the «حسابي» rating also use the API.
- **React Admin:** put `VITE_SHAHM_API_BASE_URL=http://localhost:5147` in `web_frontend/.env.local` (see `.env.example`), run `npm run dev`, open `http://localhost:5173/login` and sign in with the bootstrapped Admin (`clientType: "admin_web"`). You land on `/admin`; «طلبات تسجيل الكباتن» is in the sidebar with no second sign-in. A deep link such as `/admin/captain-registrations` goes to `/login` first and returns after sign-in. The access token stays in memory. The refresh cookie needs the same hostname (`localhost`) for page and API, and the page origin must be in `Auth:Browser:AllowedOrigins`.
  - Without `VITE_SHAHM_API_BASE_URL`, `/login` explains that the connection is not configured and shows no form.
  - The prototype demo, with local data and no API, is at `/demo/login`. Merchants sign in at `/merchant/connect` (2026-12-07).
- **Scripted check:** the dated acceptance run is recorded in [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md) (submit, replay, proof status, pending sign-in refused, Admin queue, approve/replay/competing decision, reject, Captain sign-in, CORS preflight).
- **Live client tests (opt-in, local API only).** Both are skipped unless `SHAHM_LIVE_API` is set. Each creates synthetic registration requests, so use a scratch database:
  ```bash
  # from mobile_frontend/
  SHAHM_LIVE_API=http://localhost:5147 SHAHM_LIVE_ADMIN_USER=<local admin> \
    SHAHM_LIVE_ADMIN_PASSWORD_FILE=<file with that password> flutter test test/live/api_live_test.dart
  # from web_frontend/
  SHAHM_LIVE_API=http://localhost:5147 SHAHM_LIVE_ADMIN_USER=<local admin> \
    SHAHM_LIVE_ADMIN_PASSWORD_FILE=<file with that password> \
    SHAHM_LIVE_MERCHANT_PASSWORD_FILE=<file with a synthetic Merchant password, ≥ 15 characters> npx vitest run tests/live
  ```
  `tests/live/merchant-live.test.ts` (Slice A) also provisions a governorate, two areas, two Merchant branches, coverage and a price through the Admin routes, and then deactivates one branch. Use a scratch database only. The page origin it sends is `http://localhost:5173`, which must be in `Auth:Browser:AllowedOrigins`.
- **React Merchant (live, Slice A):** with the same `.env.local`, open `http://localhost:5173/merchant/connect` and sign in with a Merchant created by an Admin (`POST /admin/merchants`). Prices need coverage **and** a price in steps of 500 fils.
- **Merchant orders (Slice B, R4):** apply migration `OrdersR4` first. In `/merchant/live`, choosing an area requests a quote; confirming creates an immediate order that stays `pending_dispatch` (dispatch is not built). The quote lifetime is `Orders:QuoteLifetimeMinutes` (default 15, 1–1440; set it in user secrets or `appsettings.Development.json` to test expiry). The Slice B block of `tests/live/merchant-live.test.ts` also changes a price after quoting and checks the honored fee; use a scratch database. The dated run (API on port 5149 against scratch database `shahm_slice_b`) is in [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).
- **Retry check (2026-12-07):** `tests/live/merchant-retry-live.test.ts` runs with the same variables; it provisions its own branch, drops the first order answer after the server has saved it, and checks that the retry returns the same order. Scratch database only.
- **Captain order read:** `GET /captain/orders/{orderRef}` answers only for an active assignment, and no route creates one yet; only the integration tests insert assignments.

## Unit tests

VS Code uses `backend/Shahm.slnx` to load the API and both test projects. From `backend/`, `dotnet restore Shahm.slnx -p:NuGetAuditMode=all` checks the dependencies and `dotnet build Shahm.slnx --no-restore` builds the same solution. Use the .NET 10 SDK with ASP.NET Core runtime 10.0.16 or a later .NET 10 servicing patch.

From `backend/`, run `dotnet test --project tests/Unit/Shahm.UnitTests.csproj`. This project runs without PostgreSQL.

## Integration tests (safe target)

```bash
eval "$(backend/scripts/local-postgres.sh test-env)"   # SHAHM_TEST_POSTGRES → the local cluster's `postgres` database
cd backend && dotnet test --project tests/Integration/Shahm.IntegrationTests.csproj
```

- **What the tests need:** `SHAHM_TEST_POSTGRES` must be an **admin connection to a disposable instance**.
- **What they do:** each test class creates `shahm_it_<random>`, migrates it and drops it with `FORCE` afterwards. `shahm_local` is not touched. Never point the variable at a server holding data you care about.
- **Debugging:** set `SHAHM_TEST_DUMP_ERRORS=1` to print server-side errors.
- **Since R2 the migrations need PostGIS.** The Homebrew cluster from `local-postgres.sh` has no PostGIS, so R2 migrations and the tests fail there (`extension "postgis" is not available`). Use the Docker target below.

### PostGIS test target (Docker)

Used for the R2 verification on 2026-12-05: image `postgis/postgis:18-3.6` (PostgreSQL 18.6, PostGIS 3.6.4), platform `linux/amd64` (the image has no arm64 build; on Apple Silicon it runs under emulation), bound to loopback port 55433, so the clusters on 5432 and 55432 are untouched. Trust authentication on loopback, throwaway data only.

```bash
docker pull --platform linux/amd64 postgis/postgis:18-3.6
docker run -d --platform linux/amd64 --name shahm-pg-postgis-test \
  -p 127.0.0.1:55433:5432 -e POSTGRES_USER=shahm_test -e POSTGRES_HOST_AUTH_METHOD=trust \
  postgis/postgis:18-3.6
psql -X -h 127.0.0.1 -p 55433 -U shahm_test -d postgres -c 'CREATE EXTENSION IF NOT EXISTS postgis; SELECT postgis_full_version();'

export SHAHM_TEST_POSTGRES="Host=127.0.0.1;Port=55433;Username=shahm_test;Database=postgres"
cd backend && dotnet test --project tests/Integration/Shahm.IntegrationTests.csproj
```

Remove it when done: `docker rm -f shahm-pg-postgis-test`. To run the API locally against PostGIS, point `ConnectionStrings:Shahm` at a database in this container (for example `Host=127.0.0.1;Port=55433;Database=shahm_local;Username=shahm_test`) and apply the migrations with `dotnet ef database update` as before.

## Reverse proxies (`Network:TrustedProxies`)

- **Default (empty): forwarded headers are ignored.** `X-Forwarded-For` and `X-Forwarded-Proto` have no effect, and the login/refresh limits use the TCP peer address. This is correct locally and wherever clients connect directly.
- **Behind a reverse proxy or load balancer:** list the **exact IPs of the immediate proxies**, for example `"Network": { "TrustedProxies": [ "10.0.0.5" ] }`.
  - Only requests whose TCP peer is one of them may set the client address and scheme, and only the last entry is used (`ForwardLimit = 1`).
  - Host names and CIDR ranges stop startup.
  - The middleware runs first in the pipeline.
- If the proxy chain or its address changes, revisit the setting. Do not widen it to a range without a separate decision.

## Destructive local reset

```bash
backend/scripts/local-postgres.sh down          # stop; data kept (not destructive)
backend/scripts/local-postgres.sh reset --yes   # DELETES backend/.local/postgres and every local database in it
```

After `reset`, run `up`, `migrate` and the Admin bootstrap again. User secrets are kept.
