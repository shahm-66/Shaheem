# Real Admin settings: read-only commission card (2026-12-09)

> Replaced on 2026-12-12 by the [editable global rate](2026-12-12-admin-global-commission-rate.md).

**Source:** design review *SHAHM Admin — commission settings review* (Yousef Hamdan, 2026-12-09), "Proposed first step" and the Claude Code brief. **Status:** implemented by Claude Code, uncommitted on `merge/yousef-omar`. Codex verified the read-only web scope and updated the working Class Diagram. No owner rule changed: D-A84 stays as it is, and D-P47 (the snapshot moment), the exact half-fils tie-break and the editable rate bounds stay **open** in [OPEN_QUESTIONS](../decisions/OPEN_QUESTIONS.md).

## Scope

| Area | Change |
|---|---|
| `/admin/settings` (real, under `RequireBackendAdmin`) | New card «إعدادات العمولة» between «الحساب» and «تسجيل الخروج»: status badge «تعديل العمولة غير متاح بعد»; a note that the values are a fixed illustrative example at the default rate, not the server's rate, and create no debit or revenue; three read-only rows — «رسوم التوصيل» 2.500 د.أ, «النسبة الافتراضية للمعاينة» 20%, «عمولة المثال» 0.500 د.أ. No input, button or link in the card |
| Code | `web_frontend/src/features/admin/live/LiveCommissionSettingsSection.tsx` (new; `SettingsSection`, `SettingsRow readOnly`, `Badge`). Values come from `DEFAULT_COMMISSION_BP` and `commissionFils`, with the fixed `COMMISSION_EXAMPLE_FEE_FILS = 2500`, formatted by `formatExactFils` (digit-based). `LiveAdminSettingsPage.tsx` renders it; account rows, confirmed sign-out and session restore unchanged |
| Unchanged | `/demo/admin/settings` (editable rate, preview, local audit), the live dashboard's revenue status, wallet commands, dispatch, commission writes and revenue. No API, table or migration |

## Precision note (reproduced, not fixed here)

The review asked to keep this separate from D-A109 and to fix it before any live calculator accepts arbitrary amounts. Reproduced on 2026-12-09 in Node with the same expressions as `commissionFils` and `formatMoneyExact`, compared with BigInt arithmetic:

- `commissionFils(9_007_199_254_740_967, 2000)` → `1801439850948194`; exact (half up) `1801439850948193` — one fils high, because `fee × bp` exceeds 2^53 before the division.
- `formatMoneyExact(Number.MAX_SAFE_INTEGER)` → `9,007,199,254,740.990 د.أ`; exact `9,007,199,254,740.991` — `fils / 1000` loses the last fils.

The new card uses only the fixed 2,500-fils example and the digit-based `formatExactFils`, so it is not affected. The demo `CommissionPreview` still uses both functions. Proposed follow-up (not done): BigInt or split integer arithmetic in `commissionFils`, digit-based formatting in `formatMoneyExact`, with boundary tests.

## Verification (2026-12-09)

| Check | Result |
|---|---|
| New suite `tests/unit/features/admin-live-commission-settings.test.tsx` (real `AppRoutes`, fake backend session) | **5 passed**: section order; status, note and the three example values with read-only marks; no textbox/spinbutton/switch/button/focusable in the card and no «حفظ» on the page; Tab passes over the card to sign-out, which still asks and signs out; demo settings keep the editable 20 and «حفظ» |
| `npm test` (from `web_frontend/`) | **923 passed, 0 failed, 5 skipped** (58 files: 55 passed, 3 skipped) |
| `npm run build` (tsc incl. tests + vite) | passed |
| `npm run coverage` | 92.49 / 91.54 / 94.04 / 93.88 — floors met |
| Browser (headless Chrome, CDP 9334; Vite 5199 → isolated API 5151 on a scratch PostGIS database `shahm_commission_ui`, bootstrapped synthetic Admin signed in through `/login`) | 1280 px and 375 px: `dir=rtl`, no horizontal page scroll, card and all its descendants inside the viewport, headings «الحساب / إعدادات العمولة / تسجيل الخروج», rows `2.500 د.أ` / `20%` / `0.500 د.أ`, 0 focusable elements in the card, the page's only button is «تسجيل الخروج». Keyboard: 6 Tab stops reach sign-out with a visible focus ring, none inside the card; Enter opens the confirmation, Escape closes it. Sign-out through the dialog returned to `/login`. Storage held only `shahm-demo-tick-leader`; no password or token. No console errors |
| Logs and cleanup | 0 credential matches in API, Vite and Chrome logs; scratch DB dropped, password and connection files deleted, ports 5151/5199/9334 free, container stopped; the user's API on 5147 untouched |

## Codex review and diagram alignment

- Confirmed that the guarded live settings page renders the card between account and sign-out. The component uses the existing commission helper at a fixed 2,500-fils fee and the digit-based format for both monetary values. The card has no editable controls and does not read or write commission settings.
- TypeScript and all five focused tests passed. The full web suite on Node 24.14.1 (`vitest run --configLoader runner`) passed 923 tests with 5 skipped. On the initial Node 25.8.2 run, `tests/logic.test.ts` failed while setting up a demo order. Codex reproduced both separate precision issues using the actual domain functions. The fixed example yields exactly 500 fils, and its formatter preserves the last fils even for the largest safe integer.
- Added the **Admin commission settings · read-only web card** view and contents link. XML, card bounds, links and all previous pages were checked. [Diagram index](../backend/diagrams/README.md#admin-commission-settings-2026-12-09).
- The reviewed change adds no persistence or API surface. The target Finance objects (`CommissionSetting`, `FinanceController`, `GET/PATCH /api/v1/admin/commission` and `finance.commission_settings`) remain proposed. D-P47, the half-fils tie-break and the editable rate range remain open.
