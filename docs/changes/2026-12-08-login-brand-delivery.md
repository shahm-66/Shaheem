# 2026-12-08 — Login brand: «DELIVERY» under the logo

**Status** — Yousef approved D-A108 on 2026-12-08. Claude Code implemented the shared login branding. Codex verified it and closed the review on 2026-12-08. Changes are uncommitted on `merge/yousef-omar`.

## Source and decision

- Codex review `SHAHM_LOGIN_BRAND_UI_REVIEW.md`, the next item from the [Omar interface integration](2026-12-08-omar-web-interface-integration.md).
- Before the change, Claude confirmed:
  - `LoginBrand.tsx` showed `Shaheem Delivery`;
  - `web_frontend/CLAUDE.md` and `login-dashboard-brand.test.tsx` expected «شهم درايف»;
  - Omar's `bdf86ad`/`56655d8` show `DELIVERY` under the logo.
- Yousef chose **DELIVERY** over keeping `Shaheem Delivery` or returning to «شهم درايف».
- Recorded as **D-A108** in the [approvals register](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md) (§1.11), with an [index](../decisions/INDEX.md) row.
- **From Omar:** the arrangement only, with the title pulled into the logo's transparent bottom margin in heavy italic capitals and the tagline directly below.
- **Not ported:** his `lockup.delivery` colour token (`#586F5C`, 4.37:1). Both lines use the existing `secondary` `#263D34` (9.34:1).
- **Untouched:** his route-tree changes, as the review advised.

## Changes

| File | Change |
|---|---|
| `web_frontend/src/features/auth/components/LoginBrand.tsx` | `LOGIN_TITLE = 'Delivery'`: stored as a word and shown in capitals by CSS, so screen readers say it rather than spell it. The doc comment records the decision. `LOGIN_SLOGAN` unchanged |
| `web_frontend/src/features/auth/components/BrandShowcase.tsx` | The desktop panel `h2` has `lang="en" dir="ltr"`, `-mt-3 lg:-mt-4`, `text-2xl lg:text-3xl` extrabold uppercase italic `text-secondary`. The tagline is bold `text-secondary` (was `text-primary`). Motion classes unchanged |
| `web_frontend/src/features/auth/components/LoginHeader.tsx` | Phone header: the same lockup in an `inline-flex` column (logo, title `-mt-1`), tagline `mt-1.5`, both `text-secondary`. The «تسجيل الدخول» `h1` is unchanged |
| `web_frontend/tests/unit/features/login-dashboard-brand.test.tsx` | Only the branding assertions changed. The test now runs for `/login` (`LoginPage`) and `/demo/login` (`DemoLoginPage`). Each title has `lang`/`dir`, uppercase, the forest colour and the logo as its preceding sibling. There is no `Shaheem Delivery` or «شهم درايف», and the taglines have no tashkeel and the forest colour. The form heading and «دخول» assertions are kept; because `/login` shows its form only with an API configured (since 2026-12-07), the test supplies a signed-out fake backend. The car test and the dashboard tests are unchanged |
| `web_frontend/CLAUDE.md` | The login-brand rule describes the approved lockup and spacing |

Unchanged:
- `LoginForm`, `LoginPage` and `DemoLoginPage` logic;
- the login and refresh calls, role checks, return paths, errors and sign-out;
- the car, watermark and reduced-motion behaviour;
- the `/admin/*` and `/demo/admin/*` guards, both Merchant entries, and `/merchant/connect`.

## Verification

See [`VERIFICATION.md`](../quality/VERIFICATION.md), «Login brand: «DELIVERY» under the logo (D-A108)»:
- The focused suites gave **59 passed**, against the review's baseline of 57 passed and 1 failed.
- The full suite gave **905 passed, 0 failed, 5 skipped**. The long-standing brand failure is resolved by the approved wording, not by loosening the test.
- Typecheck and build passed.
- The browser check covered 375, 768 and 1280 px, a 1024×500 short landscape and a 740×360 phone landscape, on both entries: layout, colour, direction, overflow, links, tab order and reduced motion.

**API coverage, stated plainly:**
- `.env.local` points the dev server to `http://localhost:5149`, an API started outside this session. So `/login` ran its normal session check there, found no session and showed the form.
- No sign-in, write or authenticated flow was exercised, and 5147 was not touched.
- The session and sign-in logic itself is unchanged and covered by `admin-login.test.tsx` and `merchant-live.test.tsx`.

## Drift for Codex

- **Components:** `LoginBrand` (`LOGIN_TITLE` value), `BrandShowcase` and `LoginHeader` markup and classes only.
- **Unchanged:** the component list, no new token, no API, server class, ERD or schema change.
- **Historical records:** older task records and `VERIFICATION.md` entries that mention «شهم درايف» or `Shaheem Delivery` are left as written.

## Codex verification (2026-12-08)

Both login entry components use the same shared copy in the desktop panel and phone header. Verified English language and direction markup, the existing forest token, the approved tagline and the descriptive logo alternative. The updated test checks both presentations on both entry components and still asserts the form heading and submit button. The real entry receives the existing signed-out backend fake to exercise its configured form. The original car and dashboard assertions remain in the test file.

Independent typecheck and production build passed. The focused suites passed **59 tests**. The full suite passed **905 tests with 5 skipped**. Vite reported the main chunk exceeds its 500 kB warning threshold. The browser observations above are from Claude Code’s run, which exercised the signed-out form and did not perform authentication.

The Class Diagram’s session and guard coverage still matches the implementation. The three brand pieces retain their existing relationships, and the ERD continues to cover the same persistence model. [Diagram index](../backend/diagrams/README.md).
