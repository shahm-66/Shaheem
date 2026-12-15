# Delivery Areas and governorates: database, API and live Admin

Date: 2026-12-14. Source: the owner's "Delivery Areas and Governorates" request. The plan was approved with conditions:
- `sort_order` for the product order;
- only isolated temporary services;
- server-side counts;
- the Demo presentation reused without any Demo data.

**D-A125** is recorded in the [register](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md#125-the-twelve-jordanian-governorates-in-the-database-2026-12-14); I checked that D-A124 was the highest approved ID. D-P59 and D-P65 stay open, D-P65 still blocks real orders, and OTP is out of scope. Everything is local and **uncommitted**; nothing is deployed or migrated outside disposable databases.

## 1. Baseline

- **Branch and HEAD:** `merge/yousef-omar` at `85b47c7`. GitHub was at the same commit.
- **Working tree:** the accepted architecture work and its corrections, uncommitted, plus `shahem/`. `git diff --check` was clean.

## 2. What existed before

| Layer | Found |
|---|---|
| Database (R8) | `reference.governorates` (`id`, names, `is_active`, timestamps): no order column, no unique name, **no rows**. `reference.areas` with one subdivision level (trigger), a parent in the same governorate (composite FK), unique sibling names and restricted deletes. Coverage and price are separate tables |
| API | All ten Catalogue routes existed with Admin authorization, idempotency, audit and OpenAPI, registered once: governorates list, detail, create and update; areas list, detail, create and update; bundle preview and commit. The governorate list sorted by Arabic name; the area list had no Merchant or order counts |
| Web | The page existed only in the Demo (`/demo/admin/areas`, Demo store). The shared table had become presentational in the architecture task. The live Merchant pickup form already read `/admin/governorates` and `/admin/areas` |
| Diagrams | ERD R8 was current. The only Backend class diagram is the R4.1 file, already annotated for later work |

## 3. Changes

### Database: migration R9 `GovernorateCatalogueR9`

- **Schema:** adds `reference.governorates.sort_order` (integer, optional, CHECK > 0, unique index).
- **Seed:** [`GovernorateSeed`](../../backend/shahm/Modules/Catalogue/Infrastructure/GovernorateSeed.cs) inserts the twelve governorates of the Demo list, active, in its order, with fixed IDs `5e3d0000-0000-4000-8000-0000000000NN`.
- **Existing rows:** a governorate with the same name (normalised, ignoring diacritics and tatweel) keeps its ID, spelling, status and areas, and only gets its position. Two matches, or a position already held, stop the migration with `governorate_seed_conflict`.
- **No English names:** none is approved, so `name_en` stays empty.
- **Down:** drops the column and keeps every row.
- **Reviewed SQL:** [GovernorateCatalogueR9.idempotent.sql](../../backend/shahm/Platform/Persistence/Migrations/sql/GovernorateCatalogueR9.idempotent.sql).
- **Totals:** 32 tables, 238 columns, 64 FKs, 27 UNIQUE, 69 CHECK.

### Backend

- **Governorate order:** seeded positions first, then by Arabic name.
- **Area counts:** `AdminAreaDto` adds `merchantCoverageCount` and `orderCount`.
  - They are correlated counts in the same SQL as `subdivisionCount`, so there is no query per area and no join fan-out.
  - Each uses an existing index.
  - They match the Demo's meaning: coverage rows, priced or not, and orders in any status. A parent does not include its subdivisions.
  - `POST` and `PATCH` answers carry the same counts.
- **Unchanged:** no new route and no DI change. Coverage, price, orderability and order rules are as they were.

### Web

- **Data path:** port [`adminCatalogue`](../../web_frontend/src/application/adminCatalogue.ts), with its API module and repository, wired in `app/backend.ts` over the existing transport. Area writes add the `name_conflict` failure.
- **Shared presentation (no store):**
  - `ServiceAreasScreen` (the page);
  - `ZoneDialogView` and `ZoneStatusDialogView`;
  - `AreaBundleDialogView`, whose planning is injected;
  - optional props on `GovernorateSelect`, `AreaTreeTable` and `AreaBundleReview`, whose defaults keep the Demo output.
- **Demo containers:** the existing Demo file names keep their store logic and behaviour.
- **Live page:** [`/admin/areas`](../../web_frontend/src/features/admin/live/areas/LiveServiceAreasPage.tsx), with a nav entry after «الكباتن» (the Demo's position).
  - Governorates and counts come from the server.
  - Edits send the full set, keeping the English name and status the form doesn't show.
  - New subdivisions are created active.
  - Activation sends the full set with only the status changed.
  - The bundle is planned only by the server preview; its codes are shown with the Demo's Arabic wording.
  - Commit uses the preview version and one `Idempotency-Key`. An outdated catalogue shows the refreshed plan; an unknown outcome keeps the review open and retries with the same key.
- **Necessary differences from the Demo:**
  - The governorate field in an area edit is shown locked, because the server fixes it after creation.
  - The saved-routes card and the open-decision note are Demo-only and do not appear.
  - Bundle card errors appear after «إنشاء» (one server call), not while typing.
- **Shared change:** `useWriteAttempt` and `mayHaveBeenApplied` accept failures with extra kinds.

### Documentation

- Register and index; database schema, dictionary, constraints, evolution and READMEs.
- [New R9 ERD](../database/erd/SHAHM_DATABASE_IMPLEMENTED_2026-12-14_R9-governorates.drawio): generated from a database migrated to R9. Its only differences from R8 are `sort_order`, its check, its index and the counts. R8 is kept as history.
- Backend architecture, API contracts, status, runbook and README; one class diagram label.
- Web Admin portal and status; project, Flutter and agent instructions.

## 4. Checks (actual runs)

| Area | Command or method | Result |
|---|---|---|
| Migration, fresh | `MigrationTests.Fresh_database_seeds_the_twelve_governorates_in_order_with_fixed_ids`, plus `dotnet ef database update` on a new local database | 12 rows in order, fixed IDs, active, no English name, no areas |
| Migration, upgrade | `Upgrade_from_R8_reconciles_existing_governorates_and_seeds_the_rest` (reviewed SQL run twice, constraints, Down/Up), plus `psql -f` on an R8 database holding «عمان» and an area | «عمان» kept its ID and area as position 1; 12 total; the second run changed nothing |
| Migration, conflict | `Upgrade_from_R8_stops_when_two_governorates_match_one_seeded_name` | Named error; database stays at R8 with both rows |
| Reviewed SQL | `Idempotent_scripts_match_the_migrations` (R9 added) | Matches |
| Catalogue API | Governorate order; counts (zero, two coverage rows, cancelled order counted, parent and child separate, one SQL statement, PATCH and POST answers); bundle creates no coverage or price; OpenAPI for all ten routes | Passed |
| Backend suite | `dotnet build` with the NuGet warning exception; `dotnet test tests/Integration --no-build` on a disposable PostGIS container | **352 passed, 0 failed** (345 + 7 new) |
| Local server | API on `127.0.0.1:5181`, `ASPNETCORE_ENVIRONMENT=Development`, a disposable database at R9 | `/health/live` and `/health/ready` 200, `/openapi/v1.json` 200, `/swagger` loads. No token gives 401. Preview wrote 0 rows; commit wrote 3 and its same-key replay 0. Outdated version → 409 `preview_outdated`; duplicate sibling → 409 `area_name_conflict`; 0 coverage and 0 price rows. Edit kept notes; subdivision, deactivate and reactivate correct. CORS allows `localhost:5173` and `127.0.0.1:5199`, refuses an unknown origin |
| Web wiring, live | `tests/live/catalogue-live.test.ts` (opt-in) against that API, with the real transport, session and repository | 1 passed |
| Web unit and component | `npm test` | **1297 passed, 6 skipped** (one is the new opt-in live test, skipped without a server): 11 live-page tests, 6 mapping and parser tests, and boundary tests now covering `LiveServiceAreasPage`. `admin-login` now expects the new nav item |
| UI preservation | Demo and live pages rendered from the same fixture, with React's generated IDs normalised | Header, filters and table markup identical |
| Web build | `npm run build`; `npm run coverage` | Passes; coverage floors hold |
| Docs | `git diff --check`; links in changed Markdown | Clean; see §5 |

**Not run:**
- **Real browser:** the Chrome extension was not connected. The browser-side check is the live wiring test, which sends the browser `Origin` with a cookie jar.
- **Not done:** screenshots, other browsers, load tests and Flutter tests. There was no Flutter change.

**Isolation:** every database was a temporary container I created and then removed, on ports 55497–55498. My API ran on 5181 and my Vite on 5199, and both were stopped. The synthetic Admin's password file was deleted. Your Debug containers and the processes on 5147, 5149 and 5173 were not touched.

## 5. Remaining

- **Apply R9 to your Debug database** when you choose; it was not migrated.
- **D-P59, D-P65 and the official area list (CR-1.4 §1.2)** stay open.
- **Governorate positions** cannot be edited in the API or UI, by design.
- **Approved English names** can be added to the seed later.
