# 2026-12-13 — The password symbol is the ASCII underscore (D-P53)

Branch `merge/yousef-omar`, uncommitted. Source: the owner's handoff "SHAHM password policy correction to ASCII underscore". It changes one rule of the [2026-12-12 policy](2026-12-12-password-policy-and-confidentiality.md). The confidentiality rules (D-A118) are unchanged.

> **Update, later on 2026-12-13 (D-A122):** the buttons that insert `_` or `ـ`, described below, were removed. The password rule is unchanged. [Record](2026-12-13-admin-merchant-captain-number-password-ui.md).

## Rule

| | Previous (2026-12-12) | Now (2026-12-13) |
|---|---|---|
| Required symbol, and the only one allowed | tatweel `ـ` (U+0640) | underscore `_` (U+005F) |
| Error code when it is missing | `password_missing_tatweel` | `password_missing_underscore` |
| A new password that contains `ـ` | Accepted | Refused with `password_invalid_character` |

A new password still needs 8 to 128 code points with at least one `A–Z`, one `a–z` and one `0–9`. Common passwords and passwords that contain the username are still refused, and the value is still checked as entered.

**Cutoff.** The new rule applies to every password created or reset by a build that contains this change. It does not touch accounts:

- Passwords set under any earlier rule, including the tatweel one, still sign in.
- Stored hashes are not changed, and sign-in does not check the policy.
- The next reset of such an account must follow the new rule.

## What changed

**Backend.** `PasswordPolicy` is the only authority. `bootstrap-admin` prints the new rule. No endpoint, schema or migration change.

**Common-password and username checks, the same in all three codebases:**
- The common-password check ignores `_` on both sides, so `Password123_` is refused as common.
- A password is refused if it contains the username as written. It is also refused if it contains the username once `_` is ignored on both sides, provided at least 3 characters of the username remain. Without that minimum, a username such as `a___` would refuse almost every password.
- The comparison copies are never stored. The original value is what gets hashed.

**Flutter.** Registration checks the new rule and has a button that inserts `_` at the cursor. Sign-in has a separate, labelled action that inserts `ـ`, because the iOS password keyboard offers no Arabic letters and older passwords may need it. Both are the shared `PasswordSymbolInsertButton`, which replaces the uncommitted `TatweelInsertButton`.

**Web.** The live and demo forms follow the new rule, and generated demo passwords use `_`. The «_» button appears only on new-password fields. At sign-in a legacy password can be typed or pasted. Demo storage cleanup, in-memory demo credentials and `redirect: 'error'` are unchanged.

**Diagrams.** No current Class Diagram view names the symbol, the rule or the error code, and the schema is unchanged. Neither the Class Diagram nor the ERD was edited.

## Checks

macOS, disposable databases, synthetic credentials only.

| Check | Result |
|---|---|
| Backend plain build | **Failed:** 6 errors, all `NU1902`/`NU1903` package advisories that were there before. Versions unchanged |
| Backend integration, built with `'-p:WarningsNotAsErrors="NU1902;NU1903"'` | **273 passed, 0 failed, 0 skipped** |
| `flutter analyze` / `flutter test` | No issues / **1229 passed, 2 skipped** (the live tests) |
| Web `npm test` | **1093 passed, 5 skipped** (the live tests) |
| Web coverage / build | 94.82 / 93 / 96.24 / 96.85, floors met / OK |
| Live client tests against a local API | Web **5 of 5**, Flutter **2 of 2** |
| `bootstrap-admin` on a disposable database | Refused a hyphen, a tatweel, a common password and one containing the username (exit 6). Accepted a valid one |
| Legacy sign-in | A password stored under the tatweel rule signs in and its hash stays the same (integration test and browser) |
| Live Captain list | Signed out, `/admin/captains` goes to `/login`. After Admin sign-in it loads Captains from `GET /api/v1/admin/captains` |
| Confidentiality | Password tests pass. The synthetic password was absent from the API log and from browser storage |
| Browser (headless Chrome, production build) | «_» inserts at the cursor in Create Merchant. No insert button at sign-in |
| iOS simulator with the software keyboard | The sign-in action inserts U+0640 and the registration button inserts U+005F, both at the cursor |

One Web run failed 8 tests while an iOS build was using the machine. The same suite passed in full before that run, in the coverage run after it, and again on the idle machine. No test was changed for it.

## Limits

- **Not checked:** a physical phone, Android, Safari and Firefox.
- **iOS "Use Strong Password":** iOS offers this panel on the registration field. Apple's suggested passwords normally contain hyphens, which the rule refuses. The applicant then sees the rule and has to type a password. This was also true under the tatweel rule. The suggestion itself was not tried.
- **Running Debug session:** it was not restarted, so its API may still enforce the earlier rule until the next start.
- **Deploy order:** an older client refuses `_`, and an older server refuses it too. Update the API and both clients together.
- **D-P59 stays open:** who pays and who receives the external delivery fee.
