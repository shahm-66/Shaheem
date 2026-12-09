# 2026-12-07 — Merchant order retry: keep the sent attempt across review close and reopen

Source: owner brief `SHAHM_SLICE_B_RETRY_FIX_AND_SLICE_C_HANDOFF.md` §1 (2026-12-07). Branch `merge/yousef-omar`, on top of the uncommitted Slice A and Slice B work. Web only; no backend, database, dependency or decision change. Not committed, not pushed and not deployed. The Slice C plan from the same brief is in [`2026-12-07-slice-c-plan.md`](2026-12-07-slice-c-plan.md).

## The defect

The server can save an order and lose the answer on the way back. Before this fix (Slice B, [record](2026-12-06-merchant-slice-b.md)):

1. `useLiveOrderForm` kept its `Idempotency-Key` only while the review stayed open. `openReview` made a new key.
2. After a lost answer, closing and reopening the review sent the same quote under a **new** key. The server answered `quote_already_used` (the first order had used it).
3. The client treated that as "get a new quote", showed the review again, and a second confirmation created a **duplicate order**.
4. The dialog also said «لم يُنشأ الطلب: …» for a lost answer, which is wrong: the order may have been saved.

## What changed

| File | Change |
|---|---|
| `web_frontend/src/features/merchant/live/useLiveOrderForm.ts` | New `SentAttempt` (key + quote + exact `CreateOrderDraft`), created by the first confirm of a review and kept in a ref for this visit to the form. Every retry replays it unchanged: inside the dialog, after closing and reopening, and after the quote's expiry time. Only a **definitive refusal** (`quote_expired`, `quote_used`, `ordering_unavailable`, `invalid`) ends it. An expired or used quote then gets a fresh quote and the review shows again (with the old fee when it changed); the Merchant confirms the new fee, which starts a new attempt with a new key. The review now carries the frozen `draft`, so it shows what will be sent, not the live form. `unresolved` is exposed for the panel |
| `web_frontend/src/features/merchant/live/messages.ts` | `ORDER_OUTCOME_UNKNOWN` (in the dialog) and `ORDER_OUTCOME_UNKNOWN_NOTICE` (on the form) |
| `web_frontend/src/features/merchant/request-captain/OrderReviewDialog.tsx` | Optional `outcomeUnknown` on `ReviewState`: title «تعذّر التأكد من حفظ الطلب», an amber notice without the «لم يُنشأ الطلب» prefix, buttons «رجوع إلى النموذج» / «إعادة المحاولة» («جاري التحقق...» while sending). The demo portal never sets it and is unchanged |
| `web_frontend/src/features/merchant/live/LiveRequestCaptainPanel.tsx` | Review details come from the frozen draft. While an attempt is unresolved and the dialog is closed, the form shows the notice and «التحقق من الطلب السابق»; the main confirm button also reopens that attempt instead of starting a new order |
| `web_frontend/tests/unit/features/merchant-live.test.tsx` | Two new tests; the existing lost-answer test now expects the "could not confirm" copy and «إعادة المحاولة» (same key and payload assertions kept) |
| `web_frontend/tests/live/merchant-retry-live.test.ts` | **New**, opt-in: the real hook against a local API through a fetch that lets the first `POST /merchant/orders` reach the server and drops its answer |

Outcome classes:

| Answer | Treated as | Attempt |
|---|---|---|
| `201` (first or replay) | Saved | Cleared; form reset; toast with the server's `SH-…` |
| `network`, `unavailable` (5xx, Staging gate), `unexpected` (unreadable body, `409 concurrent_update`, `409 idempotency_conflict`) | **Outcome unknown** — «تعذّر التأكد من حفظ الطلب…» | Kept; retry replays it |
| `session`, `forbidden`, `rate_limited` | Not processed, but harmless to replay | Kept; their own message |
| `quote_expired`, `quote_used` | Refused — this attempt made no order | Cleared; fresh quote; explicit confirmation; new key |
| `ordering_unavailable`, `invalid` | Refused | Cleared; destinations re-read / field errors |

Why a replay is safe after expiry: `IdempotentCommandRunner` looks up `(actor, merchant.order.create, key)` **before** it runs the command, so a saved order is returned (`Idempotent-Replayed: true`) without re-checking the quote. If nothing was saved, the replay runs the command and gets a definitive refusal.

Scope limits: the attempt lives in memory for this visit to the form (leaving the page or reloading forgets it, by design — no order draft or customer data goes to browser storage). Draft edits never change a sent attempt.

## Tests

| Check | Result |
|---|---|
| `npx vitest run tests/unit/features/merchant-live.test.tsx` | **24 passed** (22 before + 2 new) |
| New unit regression | Server accepts, answer lost (`network`), review closed, the draft name edited, review reopened (shows the sent name, not the edit), «إعادة المحاولة» → same key, identical payload `{quoteId: 'q-a-3-3000', areaId: 'a-3', customerName: 'سارة', goodsAmount: 12350}`, `quote` called once (no fresh quote), toast «تم إنشاء الطلب SH-10042» |
| New unit test | Outage on an attempt whose quote is past `expiresAt` → replay still sends the old quote with the old key; the server then refuses `quote_expired` → new quote, «تأكيد بالرسوم الجديدة», new key |
| Kept green | Lost answer retried inside the dialog (same key and payload); genuine quote expiry (new quote, explicit confirm, new key) |
| `npx tsc --noEmit` | exit 0 |
| `npm test` | **796 passed, 1 failed, 5 skipped** (baseline 794 / 1 / 4). The failure is the pre-existing `login-dashboard-brand` test («شهم درايف» vs `LOGIN_TITLE`), unrelated |
| Coverage (brand test excluded) | 95.96 / 93.5 / 96.06 / 97.99 — unchanged, floors met |
| `npm run build` | Succeeded (existing chunk-size warning) |
| Live, isolated DB `shahm_retry_fix`, API on 5149 | **5/5 passed** (`backend-live` 2, `merchant-live` 2, `merchant-retry-live` 1). The retry test: first answer dropped after the server answered, close/reopen, retry → same key, byte-identical body, one `onCreated`. PostgreSQL afterwards: the retry branch has **exactly one** order (`order_number` 10001, goods 12350, fee 2500) |

Not run: a browser walk-through of the new dialog state (covered by the component tests); Flutter and backend suites (no change there).

## Findings

1. The pre-fix test asserted «لم يُنشأ الطلب: تعذّر الاتصال…» for a lost answer. That text was the second half of the defect, so the assertion was changed to the new copy; its key and payload checks are unchanged.
2. An unresolved attempt is forgotten when the Merchant leaves the page. Recovering it later would need the server to list orders by key or a short-lived non-identifying marker; neither exists, and storing the draft in the browser is ruled out. The order list on Home and «الطلبات» still shows a saved order after a reload.

## Docs updated

[`CHANGELOG.md`](CHANGELOG.md), [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md), [`../README.md`](../README.md), [`../frontend/web/MERCHANT_PORTAL.md`](../frontend/web/MERCHANT_PORTAL.md), [`../frontend/web/IMPLEMENTATION_STATUS.md`](../frontend/web/IMPLEMENTATION_STATUS.md), [`../backend/LOCAL_DEVELOPMENT.md`](../backend/LOCAL_DEVELOPMENT.md) (new live file), `web_frontend/CLAUDE.md`.
