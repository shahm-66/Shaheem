# 2026-12-08 — Admin Distribution Center: three-column layout, no KPI cards or explanations

**Source:** owner spec "SHAHM_Distribution_Center_UI_Refactoring_EN" (2026-12-08).
**Decision:** D-A109 ([register §1.10](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md)).
**Scope:** presentation only. **Not committed, not pushed and not deployed.**

## What changed (`web_frontend/src/features/admin/dispatch/`)

- **Removed from the page:**
  - The five KPI cards. Their component `DispatchSummary.tsx` was deleted; it had no other user. The counts stay on the dashboard, and `countByGroup` / `ORDER_GROUP_LABEL` are unchanged.
  - The rounds banner (rounds × seconds, per-round chips, the simulation `OpenDecision` note).
  - The page description and every section description.
- **New `DispatchSection.tsx`:** one column. It holds a title and icon (shared `CardHeader`), a compact count `Badge`, a divider, and the order list or a one-line empty state with a small icon.
- **`DispatchPage.tsx`:**
  - A grid of three equal columns from `xl`, two from `md` and one on phones.
  - The columns, in order: «العروض القائمة», «الطلبات المؤجلة», «بحاجة لتدخل الإدارة».
  - Each order shows the same content as before: reference (opens the drawer), status badge, Merchant → destination, fee, waiting time and queue reason. Offers also show `OfferRound` (round, radius, countdown, each Captain's response), and every order keeps `OrderActions`.
- **`ScheduledQueueCard.tsx`:** now renders inside `DispatchSection` under the title «الطلبات المؤجلة». The description was removed. The WhatsApp copy, the pickup time, its «قريب» / «فات موعد الاستلام» badges and the actions are unchanged.
- **Shared `EmptyState`:** the `compact` form now shows the `icon` when one is passed. Existing compact uses pass no icon, so they look the same.

## Layout decision to review

The spec lists three columns, but the page also had a fourth queue: «بانتظار التوزيع» (immediate orders not offered yet, e.g. after the public broadcast was stopped). To avoid hiding these orders, they are now listed in «بحاجة لتدخل الإدارة», after the expired ones. Their own status badge «بانتظار التوزيع» and their reason are shown, and their actions («نشر للعموم», «إسناد خاص», «إلغاء») are kept.

The column count is therefore needs-Admin + waiting, while the dashboard shows those two numbers separately.

## Unchanged

- Dispatch rounds, timers, offers, status transitions, manual and private assignment, scheduled commitments, broadcast, permissions and `application/dispatchQueues.ts`.
- Backend, Flutter and database.

## Verification

- `npx tsc --noEmit -p .` is clean.
- New `tests/unit/features/dispatch-center-2026-12-08.test.tsx` (6 tests):
  - the three columns and their order;
  - no KPI cards or explanations;
  - the «إسناد خاص» dialog opens;
  - a scheduled order shows the WhatsApp and commitment actions;
  - «نشر للعموم» moves an order to the offers column with its live round;
  - the empty states.
- `status-counts.test.tsx` now compares the column badges with the dashboard counts.
- Full suite, coverage and build: see the CHANGELOG entry.
