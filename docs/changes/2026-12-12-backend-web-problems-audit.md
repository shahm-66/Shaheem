# 2026-12-12 — Backend and Web problems audit

Scope: backend, database, web, configuration and tests. The Flutter app was read for diagnostics only and not changed. No migration, schema, public API or dependency changed. Nothing was committed or deployed.

## VS Code Problems

118 entries in 24 files, all under `mobile_frontend/`: 89 errors and 29 informational. Backend: 0. Web: 0.

- The 89 errors (`private_optional_parameter` 13, `undefined_named_parameter` and `missing_required_argument` 76) have one cause: the code uses private named parameters, which the Dart 3.8.1 installed on this machine does not support. The app analyzed clean with Flutter 3.44.6 / Dart 3.12.2 in the [wallet audit](2026-12-12-captain-wallet-audit.md). The fix is the local SDK, not the code.
- Informational: 22 `RegExp` deprecation notes and 7 `TODO(debug-preview)` notes.

## Repaired

| Problem | Root cause | Change |
|---|---|---|
| With `runtime-grants.sql`, the Staging runtime login could not create any account, register a Captain or use orders (`permission denied for sequence user_number_seq`) | The R3 and R4 migrations added tables and sequences without extending the grants. Every other test connects as the schema owner, so none noticed | Grants added for `accounts.captain_registration_requests`, the `orders` tables and both number sequences. `RuntimeGrantsTests` now runs the API as that restricted login |
| `Accounts` joined the Finance wallet and Tracking availability tables, and restated the D-A109 threshold | No read port existed | `ICaptainWalletReader` (Finance) and `ICaptainAvailabilityReader` (Tracking). Wallet provisioning returns the new wallet. Captain responses are unchanged |
| `Accounts` used `Orders.Domain` to format user numbers | The formatter was placed with the order formatter | Moved to `UserReferences` in `Identity/Contracts` |
| Unused imports and symbols in two web files and three web test files | Left over from earlier edits; `tsc` does not check them in this project | Removed |

**Operator action:** re-run `runtime-grants.sql` on Staging after the R8 migration is applied. It was not run on any hosted database.

## Reviewed and left unchanged

- A temporary ESLint run outside the project gave 29 hits on `web_frontend/src`. Two were unused imports (removed). The rest were false positives or deliberate: React Router `navigate`, request-generation refs, effects that must run only when their target changes, and labels or keyboard handling the tool does not recognise.
- Timers and listeners in `src` are cleaned up where they need to be.

## Open

The first two items were closed the same day in [Admin operational readiness](2026-12-12-admin-operational-readiness.md).

- `Orders` reads `Accounts.Domain` (Merchant) and calls `PricingEndpoints.EvaluateOrderingAsync`, while `Accounts` uses an `Orders` contract, so the two modules depend on each other. `Pricing` locks `accounts.merchants` directly. Captain registration uses `SessionStore` from `Identity.Infrastructure`. Fixing these needs new contracts inside the order-creation and approval transactions, so it belongs in its own task.
- `tests/Architecture/` is still empty: no test enforces module boundaries.
- The main web bundle is above Vite's default size notice.

Checks: [VERIFICATION](../quality/VERIFICATION.md).
