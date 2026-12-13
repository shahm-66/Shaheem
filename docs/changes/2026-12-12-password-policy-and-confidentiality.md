# 2026-12-12 — Password policy and confidentiality (D-P53, D-A118)

Branch `merge/yousef-omar`, uncommitted. Source: Yousef's handoff "SHAHM password policy and confidentiality" and the answer in the project chat on 2026-12-12 that allows the password in the create, sign-in and reset request. Rules: [approvals register §1.20](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md).

> **Owner clarification, 2026-12-13.** D-P53 now requires ASCII underscore `_` (U+005F) as the only symbol in a new password. The rule below records the December 12 implementation. The [underscore change](2026-12-13-password-underscore-correction.md) was implemented on 2026-12-13 and replaces every mention of `ـ` and `password_missing_tatweel` below.

## Rules

**A new password (D-P53)**, for Admin, Merchant and Captain, on account creation, self-registration, reset and the first-Admin command:

- 8 to 128 Unicode code points.
- At least one `A–Z`, one `a–z`, one `0–9` and one tatweel `ـ` (U+0640).
- No other character: spaces, `-`, `_` and every other symbol are refused.
- Not a common password, and it does not contain the username.
- Checked as entered, without trimming or normalization.

Existing accounts are not re-checked and still sign in with their current password.

These are the owner's product rules. They differ from [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html#passwordver), which sets a 15-character minimum for single-factor passwords and advises against requiring character mixes.

**Transport and lifetime (D-A118):** the password travels only in the body of the request that creates, verifies or changes it, over HTTPS to the SHAHM server, which stores a hash through `PasswordHasher`. Plain HTTP is for synthetic credentials over loopback.

## What changed

**Backend**
- `PasswordPolicy` is the only policy. It lists every broken rule, length first, with five new field codes: `password_missing_uppercase`, `password_missing_lowercase`, `password_missing_digit`, `password_missing_tatweel`, `password_invalid_character`.
- The blocklist and username checks ignore the tatweel in a comparison copy. Without that, a required tatweel would hide every common password from the list.
- `Auth:Password:LocalCaptainRegistrationMinCodePoints` is removed. Startup requires exactly 8 and 128 in every profile, so **a hosted override of 15 must be removed before the next deployment**.
- `bootstrap-admin` prints the rules before the prompt and after a refusal, and reads standard input as UTF-8.
- Request records that carry a password no longer print their values through `ToString()`.

**Flutter**
- `PasswordPolicy` checks the rules on the registration form and shows every broken rule. The rules are always visible.
- The registration Cubit drops the password after any definitive answer and on close. It keeps it only while a retry of the same request is possible (no connection, throttled, outage). The repository never keeps it.
- Sign-in clears the password after a refusal and before opening registration. It does not apply the new-password rules.
- The API origin must be `https`, except for loopback hosts and the Android emulator's alias `10.0.2.2`.

**Web**
- One policy in `src/domain/account.ts` for the demo and the real Admin forms. It replaces the older prototype rules (any non-empty value, and a 6-character minimum in some forms).
- Generated demo passwords meet the policy.
- The demo Merchant edit form no longer loads or shows the stored password. Resetting it stays in Settings.
- Password forms are emptied on success, cancel and close.
- The API origin must be `https`, except for loopback hosts.

**Both clients:** a «ـ» button under each password field inserts the tatweel, because some keyboards offer only Latin characters in a password field.

## Known limits

- **Demo storage (fixed on 2026-12-13, see the [newer record](2026-12-13-password-review-docs-and-diagrams.md)):** the Web demo kept its own demo passwords in plain text in the browser's `localStorage`, and demo sign-in after a reload depended on it. The demo forms warned against typing a real password. Real accounts were not affected.
- **Idempotency record:** it stores a keyed HMAC-SHA256 fingerprint of the whole request, which includes the password, and never the value. The fingerprint detects a changed body on retry and is never returned.
- **Lost registration response:** if the applicant then changes only the password, the server answers `idempotency_conflict` when the first request had arrived.
- **Password managers:** the browser or phone may still offer to save the password. The app does not control that storage.
- **Not checked on a device:** typing the tatweel and the «ـ» button on a phone or in a browser.
- The local Debug API on port 5149 was not rebuilt, so it still runs the older policy.

## Verification

| Check | Result |
|---|---|
| Backend integration, disposable PostGIS databases | **256 passed, 0 failed, 0 skipped** |
| `bootstrap-admin` on a disposable database | Out-of-policy password refused with codes and rules (exit 6); valid 8-character password created the Admin (exit 0) |
| `flutter analyze` / `flutter test` | No issues / **1226 passed, 2 skipped** |
| Web `npx vitest run --coverage` | **1034 passed, 0 failed, 5 skipped**; coverage 94.74 / 92.88 / 96.07 / 96.84 (floors met) |
| Web `npm run build` | OK |
| Browser, device and live API tests | Not run |

The backend was built with `'-p:WarningsNotAsErrors="NU1902;NU1903"'`, because existing NuGet advisories stop a plain build. No dependency version changed. No schema change.

Supersedes the local minimum of 12 in [2026-12-12-local-captain-registration-password.md](2026-12-12-local-captain-registration-password.md). D-P59 stays open.
