# 2026-12-09 — Demo Distribution Center: three-column layout from Omar (D-A111)

**Status:** implemented in the web demo, local and uncommitted, on `merge/yousef-omar`. The D-A110 wallet work in the same working tree is untouched.

## Source and approval

- Omar's branch `Omar-Shaheem`, commit `c2871ef` ("SHAHM_Distribution_Center_UI_Refactoring_EN", 2026-12-08), plus the dashboard part of `56655d8`. Only Omar's older work was used: nothing after `ee52226`. His later push (`0b97c84`, a revert of his merge of our branch) was not used.
- Yousef (2026-12-09) asked to take Omar's remaining features, then limited it to Omar's old work. Registered as [D-A111](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md) (§1.14). Omar's own number for it, D-A109, is Yousef's wallet policy here and is not imported.

## What changed (`web_frontend/`)

| File | Change |
|---|---|
| `src/features/admin/dispatch/DispatchPage.tsx` | From `c2871ef`: three-column grid (`md` 2, `xl` 3); order «العروض القائمة», «الطلبات المؤجلة», «بحاجة لتدخل الإدارة». «بانتظار التوزيع» orders are listed after the expired ones in the third column. No KPI cards, rounds banner, D-A93 OpenDecision note or descriptions. Same order content and actions (`OfferRound`, `OrderActions`, drawer). Doc comment names D-A111 and the demo route |
| `src/features/admin/dispatch/DispatchSection.tsx` | New (from `c2871ef`): one column as a `region` with title, icon, count badge, then the list or a compact empty state with an icon |
| `src/features/admin/dispatch/ScheduledQueueCard.tsx` | From `c2871ef`: renders inside `DispatchSection` as «الطلبات المؤجلة»; description removed; WhatsApp copy, pickup time badges and actions unchanged |
| `src/features/admin/dispatch/DispatchSummary.tsx` | Deleted (only the dispatch page and `status-counts.test.tsx` used it) |
| `src/shared/components/ui/EmptyState.tsx` | From `c2871ef`: the `compact` form shows `icon` when one is passed (existing compact uses pass none, so they look the same) |
| `src/features/admin/dashboard/DashboardPage.tsx` | From `56655d8`, only the removal of «توزيع يدوي» (and its unused `Send` icon). Omar's «طلب كابتن خارجي» demo link was **not** taken: it would point the demo at the live `/admin` route |
| `tests/unit/features/dispatch-center-2026-12-08.test.tsx` | New (from `c2871ef`, header comment names D-A111): 6 tests covering the column order, no KPI cards or explanations, «إسناد خاص», scheduled actions, publish moves the order to offers, and the empty states |
| `tests/unit/features/status-counts.test.tsx` | From `c2871ef`: compares the column badges with the dashboard counts (offers = offered; needs Admin = needs_admin + pending_dispatch). The old `DispatchSummary` comparison is removed with the component |
| `tests/unit/features/login-dashboard-brand.test.tsx` | The dashboard test now asserts «إضافة تاجر» is present and «توزيع يدوي» absent. Its other assertions are unchanged |

## Unchanged

- The D-A93 rounds rule, its simulation values (D-P46), `application/dispatchQueues.ts`, `dispatchRounds.ts`, timers, offers, assignments, broadcast and the dashboard counts.
- The live `/admin` area (it has no dispatch page), backend, database and Flutter.

## Docs updated

Register §1.14 (D-A111), [`../decisions/INDEX.md`](../decisions/INDEX.md) (precedence and supersession row), [`CHANGELOG.md`](CHANGELOG.md), [`../frontend/web/ADMIN_PORTAL.md`](../frontend/web/ADMIN_PORTAL.md), [`../frontend/web/IMPLEMENTATION_STATUS.md`](../frontend/web/IMPLEMENTATION_STATUS.md), the [Omar integration record](2026-12-08-omar-web-interface-integration.md), `web_frontend/CLAUDE.md` (dashboard and Distribution Center rule) and [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

## Verification

Run 2026-12-09 by Claude Code on macOS (Darwin 25.6), Node 24, from `web_frontend/`:

| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | Exit 0, no errors |
| Targeted | `npx vitest run tests/unit/features/dispatch-center-2026-12-08.test.tsx tests/unit/features/status-counts.test.tsx tests/unit/features/login-dashboard-brand.test.tsx` | 3 files, **14 passed** |
| Web tests | `npm test` | **944 total: 939 passed, 0 failed, 5 skipped** (56 files passed, 3 skipped). Before: 938 total, 933 passed; +6 new dispatch tests |
| Coverage | `npm run coverage` | Same counts; statements 92.52 / branches 91.53 / functions 94.25 / lines 93.89 |
| Build | `npm run build` | OK; only the existing > 500 kB chunk warning |

Not checked in a browser. The layout is covered by the component tests.
