# Repository map (verified 2026-12-02; application rows 2026-12-13)

## In the repository

| Path | What it is | Entry points |
|---|---|---|
| `web_frontend/` | React/Vite Admin and Merchant portals: live screens over the SHAHM API, plus a separate browser-data demo (with a simulated Captain phone) | `src/main.tsx`, `src/app/App.tsx`; `npm run dev/test/build` |
| `mobile_frontend/` | Flutter Captain app | `lib/main.dart`; `flutter analyze`, `flutter test`; API: `--dart-define=SHAHM_API_BASE_URL=<origin>`; demo: `flutter run --debug --dart-define=SHAHM_DEMO=true` |
| `mobile_frontend/docs/` | Canonical Flutter docs **and** the project-wide approvals register | `docs/README.md` |
| `docs/` | Repository-level docs (this folder): project, decisions index, database, backend, web, quality, changelog | `docs/README.md` |
| `backend/shahm/` | ASP.NET Core Web project (`net10.0`): R1–R8 and Slice C1/C2, ten EF Core migrations, `bootstrap-admin` CLI; R4.1 design package in `docs/` | `shahm.csproj`, `Program.cs` |
| `backend/tests/` | `Integration/`: `Shahm.IntegrationTests` (real disposable PostgreSQL; counts in [VERIFICATION](../quality/VERIFICATION.md)); `Architecture/` still empty | `Integration/Shahm.IntegrationTests.csproj` |
| `.claude/` | Agent rules (`FRONTEND_QUALITY.md`), project skills and third-party agents | — |
| `docs/database/baseline-R2-2026-12-01/` | Owner's R2 database reference (dated input) | — |

## On this computer only

Git does not track these, so a GitHub checkout does not have them. That is expected: Git never stores empty folders, and untracked files stay local. First recorded 2026-12-02; still present, unchanged in kind, on 2026-12-14.

| Path | What it is |
|---|---|
| `shahem/` | **Separate nested Git repository** (no commits, files staged) with `shahem.sln` |
| `shahem/shahem_backend/` | .NET 10 console app printing "Hello, World!". Not the SHAHM API |
| `src/` (root) | Folder tree with **no files** (`src/shared/components/layout`, `src/shared/hooks`); not used by any project |

Nothing was moved to match the documentation structure.
