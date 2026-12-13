# 2026-12-12 — Local Captain registration password minimum

> **Superseded on 2026-12-12** by the [unified password policy (D-P53)](2026-12-12-password-policy-and-confidentiality.md). The option below no longer exists. Kept as history.

The owner asked to ease the password requirements after trying Captain self-registration in Flutter. Development now sets `Auth:Password:LocalCaptainRegistrationMinCodePoints` to 12. The option applies to self-registration only under `local-test`. When unset, the registration minimum inherits the standard password minimum. Startup rejects an override outside the local profile or outside the range from 8 through the standard minimum.

Admin-set passwords and resets retain the standard minimum of 15 in Development. The maximum remains 128 code points, with the shared blocklist, repeated-character checks, username check, and no character composition requirements. Approval and sign-in still use the existing flow. D-P53 remains open for the product.

The registration test covers 11 and 12 code points, blocklist enforcement, the Admin provisioning boundary, approval, and subsequent Captain sign-in.

## Verification

The full Backend integration suite passed all 219 tests on disposable PostGIS. The first run hit the previously observed concurrent Admin bootstrap failure. The rerun passed. The test build kept the existing NuGet audit findings visible as warnings.

The local Debug API on port 5149 was rebuilt against the existing development database. Health returned 200. An 11-character registration password was rejected for length, and a 12-character repeated password was rejected by the common-password rule. Neither probe created an account.
