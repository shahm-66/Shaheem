# 2026-12-09 — Admin sidebar «الكباتن» group from Omar (D-A112)

**Status:** implemented in the web app, local and uncommitted, on `merge/yousef-omar`. The D-A110, D-A111 and demo-wallet work in the same tree are untouched.

## Source and approval

- Omar's branch `Omar-Shaheem`, commit `ba0687e` (2026-12-07): `shared/components/layout/NavGroup.tsx` and the `AppShell` group item. Only Omar's older work was used (nothing after `ee52226`).
- Yousef asked about Omar's sidebar («Minu bar») change and chose option A: "A إذا هي الأفضل" (2026-12-09). Registered as [D-A112](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md) (§1.15). Omar's own numbering is not imported.
- Not taken: Omar grouped the demo Captains list with the real registration queue in one shell. That breaks the 2026-12-07 rule that real and demo areas never link to each other.

## What changed (`web_frontend/`)

| File | Change |
|---|---|
| `src/shared/components/layout/NavGroup.tsx` | New (from `ba0687e`): `ShellNavLink`, `ShellNavGroup`, `NavLinkItem`, `NavGroupItem`. The parent is a disclosure button (`aria-expanded`, `aria-controls`), collapsed by default, opened automatically when a child route is active (light tint while collapsed with an active child), children indented in a labelled list. Doc comment names D-A112 |
| `src/shared/components/layout/AppShell.tsx` | From `ba0687e`: `ShellNavItem` = link, group or action; the list renders groups through `NavGroupItem`. Sidebar and phone drawer share it |
| `src/features/admin/live/LiveAdminLayout.tsx` | Real shell: «الكباتن» group with «طلبات تسجيل الكباتن» (`/admin/captain-registrations`) and «محافظ الكباتن» (`/admin/wallets`) |
| `src/features/admin/AdminLayout.tsx` | Demo shell: «الكباتن» group with «قائمة الكباتن» (`/demo/admin/captains`) and «محافظ الكباتن» (`/demo/admin/wallets`); dispatch badge mapping skips groups |
| `tests/unit/shared/appShell.test.tsx` | +2: group is a keyboard disclosure (Enter/Space, 44px, collapsed list hidden); opens on a child route and works inside the phone drawer (closes after navigating) |
| `tests/unit/features/shells-settings.test.tsx` | Demo nav labels now exclude the grouped links; +2 (adapted from Omar): demo group expands/collapses with its two demo links once each, `aria-current`; direct open of a child keeps it expanded |
| `tests/unit/features/admin-login.test.tsx` | Real nav: top-level links are «لوحة التحكم», «التجار», «الإعدادات»; the registrations link is reached through the group. +1: a live Captain page opens the group with that child current; the real group contains real `/admin` links only |

Routes, guards, permissions and page content are unchanged.

## Verification

Run 2026-12-09 by Claude Code on macOS (Darwin 25.6), Node 24, from `web_frontend/`:

| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | Exit 0 |
| Targeted | `npx vitest run tests/unit/features/shells-settings.test.tsx tests/unit/features/admin-login.test.tsx tests/unit/features/admin-captain-wallets.test.tsx` and `tests/unit/shared/appShell.test.tsx` | **57 + 8 passed** |
| Web tests | `npm test` | **956 total: 951 passed, 0 failed, 5 skipped** (before: 951 / 946) |
| Coverage | `npm run coverage` | 92.63 / 91.64 / 94.35 / 93.99 |
| Build | `npm run build` | OK; only the existing > 500 kB chunk warning |

Not checked in a browser.
