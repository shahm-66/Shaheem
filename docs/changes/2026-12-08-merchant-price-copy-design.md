# 2026-12-08 — Merchant price-copy review

**Status** — Yousef approved the UI design on 2026-12-08. Claude Code implemented it and fixed the review findings. Codex verified the final fixes and closed the price-copy UI review on 2026-12-08. Changes are uncommitted on `merge/yousef-omar`. The design review used Omar's `Omar-Shaheem` at `56655d8`, including the original one-step copy at `de2163a`.

## Owner decision (2026-12-08)

Yousef accepted the first option in the example below. Keep `fill_missing` and `overwrite`; keep target-only prices and leave coverage alone in both modes. The live dialog adopts a compact preview summary with expandable row detail that makes changes to price and active status visible. Keep the explicit confirmation, including the separate overwrite acknowledgement when applicable. This is a web design decision under D-A95, with the existing API, schema and order/quote rules.

## What the two implementations do

- The live Admin requires a source branch, an explicit mode and a server preview. `fill_missing` adds missing prices and keeps existing ones. `overwrite` also updates differing prices and their active flags. Both keep prices that exist only on the target and leave the coverage table alone. An Admin must explicitly confirm overwriting different prices. [Live Admin scope](../frontend/web/ADMIN_PORTAL.md) · [Current API contracts](../backend/API_CONTRACTS.md)
- Omar's one-step web prototype makes the target's prices and coverage match the source. It removes target-only prices and coverage associations and can add coverage. Its quick confirmation replaced the row-by-row preview. [Previous integration review](2026-12-06-selective-web-integration-omar.md)
- D-A95 requires independent prices and coverage, distinct source/target, preview plus confirmation and audit. Copy can affect ordering even when coverage is unchanged, since overwriting a price can copy an inactive flag. The UI should make that effect visible. [Owner decision register](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md)
- Order fees already stored are snapshots. An older quote keeps its quoted fee while its eligibility rules still pass. Turning a destination ineligible can block submission of a new order against that quote. [Quote behaviour and tests](2026-12-06-merchant-slice-b.md)

### Options reviewed before approval

The source has an active price for Khalda and an active price plus coverage for Marj Al-Hamam. The target has its own price and coverage for Abdoun, a different price for Khalda, and no price or coverage for Marj Al-Hamam.

| Candidate | Khalda | Abdoun, present on the target only | Marj Al-Hamam, new to the target |
|---|---|---|---|
| **Approved:** Keep the implemented price-copy modes and simplify the UI | Keep or update the target price according to the selected mode | Keep its price and coverage | Copy the price. Coverage stays disabled |
| Add an explicit exact-price mode | Adopt the source price | Remove its price after preview and confirmation. Keep the coverage assignment | Copy the price. Coverage stays disabled |
| Add an explicit exact-price-and-coverage mode | Match the source price and coverage | Remove its price and coverage after preview and confirmation | Copy the price and enable coverage if the source covers it |

For the last two proposals, existing callers would retain their current modes. Neither proposal is an approved contract. Either proposal changes eligibility and needs a new backend contract before it can be represented as a functioning commit action. Existing price and coverage tables are sufficient for these options. The product rule for removal, the audit payload and the preview version need to be specified before implementing either option.

## Approved review flow

```mermaid
flowchart TD
    A["Admin opens copy on the target branch"] --> B["Select the source branch and copy mode"]
    B --> C["Server returns a preview and planVersion"]
    C --> D["Show a short summary and expandable row changes"]
    D --> E["Admin confirms the reviewed plan"]
    E --> F["Send commit with planVersion and Idempotency-Key"]
    F -->|Current| G["Write the target prices and audit in one transaction"]
    F -->|Preview outdated| C
    F -->|Response uncertain| H["Retry the exact command with the same key"]
    H --> F
```

- The controls should show both branch names and show changes to fee and active status. Keep the detailed comparison available under the summary. If a future mode removes prices or changes coverage, show each of those operations separately, including effects on orderable destinations, before confirmation.
- Ask for confirmation before applying changes. When a preview is stale, refresh the displayed plan and require a new confirmation. When a response is lost, keep the source, mode, plan version and request key until the same operation can be resolved.
- The Class Diagram adds **Merchant price copy · approved UI design**, with pending UI cards beside the implemented server contracts. The Admin Merchant ERD tab identifies the affected price and audit rows and the preserved coverage. The physical tables remain the current R4 baseline. [Diagram index](../backend/diagrams/README.md)

## Findings for the UI and documentation

- The live dialog leaves its source and mode controls active during the asynchronous preview. A late response can then show the previous source or mode. A confirmation can combine the selected source with an earlier preview. The API rejects incompatible price versions, but the visual mismatch is confusing. Bind the displayed preview and commit to its source, target and mode, and keep inputs locked while an uncertain commit is retried.
- The existing preview does not show target-only rows, since the operation keeps them. The current audit event records the source, mode and counts. The transaction document also mentions per-area before/after, which the current audit writer does not store. Reconcile the documented audit expectation before designing another mode. [Transaction documentation](../database/BUSINESS_TRANSACTIONS.md)
- Acceptance for the approved implementation should exercise both existing modes, target-only prices, untouched coverage, inactive source prices, stale preview, ambiguous commit and preserved quote/order snapshots. UI tests should exercise source and mode changes during preview and retry.

## Verification

Reviewed the live dialog and server implementation, the prototype diff at `de2163a`, and the existing API integration assertions. A Node 24.14.1 Vitest run passed all **48 tests** across `admin-merchants.test.tsx`, both Admin Merchant API/repository tests, and both merchant pricing filter suites. The editable diagrams were validated as XML, including links, card bounds and connectors. They were not opened in draw.io. The 48 tests are the design review baseline; UI implementation and its verification remain pending.

**Implementation brief:** `SHAHM_MERCHANT_PRICE_COPY_UI_FOR_CLAUDE.md` is supplied as a standalone handoff. Update this task record after the implementation review.

## Implementation result (2026-12-08, Claude Code)

Web only: no API, schema, audit, quote, order or demo-store change. Work is uncommitted.

**Files**
- New `web_frontend/src/features/admin/live/merchants/CopyPlanReview.tsx`: `CopyPlanReview` (summary and «تفاصيل المعاينة»), `copyRowEffect`, `COPY_MODE_LABEL`.
- `LiveCopyPricingDialog.tsx`, rewritten around a `BoundPreview` (source id and name, mode, plan) and a `CopyCommand` (source, mode, plan version) kept by the existing `useWriteAttempt`. New optional props are `orderableAreaIds` and `onMaybeChanged`.
- `LiveMerchantPricingPage.tsx` passes the target's orderable destinations and reloads after an uncertain close.
- `web_frontend/tests/unit/features/admin-merchants.test.tsx`: seven new tests. The existing copy test's «سيُستبدل» assertion is now scoped to the summary counts, because the label now appears in both the summary and the detail.

**Behaviour against the acceptance checks**
1. **Modes and preserved data.** Both modes call the existing preview and commit with their mode. The summary shows the server's `new`, `update`, `same` and `kept` counts. The detail is a native `<details>`, and Enter opens it, as tested in the browser. The note states that target-only prices stay and gives no count for them. In the browser run, the target-only Abdoun price and coverage, and Marj's uncovered state, were unchanged after both copies.
2. **Active-flag changes and empty plans.** Each detail row shows the current and copied fee and active flag. An active-to-inactive update on a destination that is orderable today reads «…فتتوقف الطلبات الجديدة لهذه المنطقة», with a summary line that says coverage does not change. Without the pricing table it falls back to «السعر سيصبح موقوفاً». A new inactive price reads «يُنسخ السعر موقوفاً». An empty-source or zero-write preview disables confirmation.
3. **Late and stale previews.** A sequence number drops late previews, and every source or mode change clears the preview and its approval. The commit uses the bound preview's source, mode and plan version. `preview_outdated` triggers exactly one re-preview of the bound selection and resets the approval.
4. **Lost commit answers.** A lost or still-running commit freezes search, source, mode and approval. «إعادة المحاولة» sends identical arguments and key, as asserted in the tests. Success refreshes the table and history once. Closing while the outcome is unknown («إغلاق وتحديث الجدول») reloads both rather than claiming either result.

**Decisions and notes for review**
- The ordering effect uses the target's pricing table loaded on the page (`orderable`), not the preview, which has no coverage field. If that table is stale, the flag can be stale too. The server's preview counts and plan version stay authoritative.
- At 375 px the detail table scrolls horizontally inside its own box (`min-width: 30rem`); the page does not overflow.
- ESLint has no configuration in `web_frontend`, so `npx eslint` cannot run (pre-existing).
- Class drift for Codex: add the UI cards `CopyPlanReview` / `copyRowEffect` (`CopyRowEffect`: `stops_orders`, `deactivates`, `activates`, `new_inactive`), plus the dialog's `BoundPreview` and `CopyCommand` and its two new props. There is no server or schema drift.

**Verification:** see `docs/quality/VERIFICATION.md`, «Merchant price-copy review UI».


## Codex implementation review (2026-12-08)

The summary, detailed disclosure, mode-specific counts, zero-write state, stale-preview recovery, and same-command retry for a fixed branch match the approved design. Two additional cases were reproduced with the current code in a temporary copy of the React tests and a mocked Admin port.

| Priority | Finding and evidence | Required follow-up |
|---|---|---|
| High | **The reviewed target can change.** In `LiveCopyPricingDialog`, `BoundPreview` and `CopyCommand` omit the target UUID. The commit takes it from the current prop. A navigation between two pricing paths using the same React route left the first review open, and confirmation called the mock commit on the second branch. The server plan version is built from price rows and mode, so two targets with no price rows can share a version for the same source and mode. A version error cannot be relied on to prevent this case. | Bind the target UUID and name to the preview, send that target in the exact command, and invalidate visible and in-flight previews on a target change. A pending retry must stay bound to its original target. Test same-route navigation between two targets with the dialog open. |
| Medium | **The order-stop warning overstates the read contract.** `PricingRowDto.orderable` is the active area chain, coverage and active positive price check. Branch activation and pickup are checked separately in `EvaluateOrderingAsync`. The mock returned a commercially paused Merchant with an orderable row, and the dialog still claimed the area accepts orders now. The same issue applies to a missing or inactive pickup, in addition to the previously documented staleness. | Retain the definite inactive-price warning. Show any effect on order acceptance conditionally or use known branch eligibility and qualify the result as a snapshot. Cover paused branch and missing/inactive pickup cases. |

Independent verification: all **50** focused Admin Merchant screen and adapter tests passed, and `tsc --noEmit` passed. The full web suite gave **892 passed, 1 failed, 5 skipped**. The sole failure remains the existing «شهم درايف» assertion. Both exploratory cases failed their expected safety behaviours. They exercised mocked reads and writes only. Claude's isolated real-API run remains the browser evidence for the authored implementation.

The editable Class Diagram tab **Merchant price copy · implemented UI and review** now describes `CopyPlanReview`, `copyRowEffect`, `BoundPreview`, `CopyCommand` and the two dialog props. It marks both review findings. Its XML, page links, connectors and card layout bounds were validated. The price-copy ERD already matches the physical schema and current write scope. No application source was changed during this review.

**Claude follow-up:** `SHAHM_MERCHANT_PRICE_COPY_REVIEW_FIXES_FOR_CLAUDE.md`.

## Review fixes (2026-12-08, Claude Code)

Web only, uncommitted. There is no API, schema, audit or demo change, and the browser run was not repeated: these are mocked-port fixes.

**1 — The target is bound to the reviewed operation** (`LiveCopyPricingDialog.tsx`)
- **Bound data:** the target id and name are now stored with the preview, next to the source, mode and plan. The pending command carries `targetId` as well.
  - The preview, the displayed review (title row «إلى»), the commit and the same-key retry all use that bound target, never the live `target` prop.
  - The plan version is not used to identify the target.
- **Target change on the same route:** the dialog clears the preview, its approval, the pending command and the frozen state, then calls `onClose`. No review or retry for A is ever offered under B's name.
- **Late answers:** a late preview for the old target is dropped. A late commit answer for the old target is ignored: no success report and no reload of B's table or history.
- **Render guard:** the review only renders when its bound target matches the current one, which covers the single render before the effect runs.
- **Fixed target:** retry on the same branch is unchanged. The existing same-key test still passes.

**2 — The ordering warning is qualified** (`CopyPlanReview.tsx`)
- **Classifier:** `copyRowEffect(row)` now reads only the preview row and returns `deactivates`, `activates` or `new_inactive`. The `stops_orders` value is gone.
- **Definite warning:** every active-to-inactive copy shows that new orders to that area will not be accepted after the copy, and that coverage does not change. This holds whatever the branch status.
- **Snapshot hint:** the hint from the page's pricing read (`listedOrderable`) says the area «كانت مغطاة وسعرها فعّال في آخر قراءة لجدول الأسعار». The summary adds that order acceptance also depends on the branch status and pickup point.
- **Removed claim:** «تستقبل الطلبات الآن» no longer appears anywhere.
- **Unchanged:** the explicit overwrite confirmation and the coverage and target-only note.

**Tests** (`web_frontend/tests/unit/features/admin-merchants.test.tsx`)
- The test mount now includes a `Navigator`, so a test can move the same `MemoryRouter` from `/admin/merchants/m-1/pricing` to `/admin/merchants/m-3/pricing`. The source is m-2.
- **Fix 1** has four regression tests:
  - after a reviewed preview on A, B cannot confirm and reopening on B starts empty;
  - a late A preview is discarded on B;
  - an ambiguous A commit offers no retry under B, B's inputs aren't frozen, and every commit targets m-1;
  - an in-flight A commit that resolves on B reports no copy and doesn't reload B's history.
- **Fix 2** has three regression tests: a paused branch, no pickup, and an inactive pickup, each with an orderable row.
- The summary and classifier tests were updated to the qualified wording and the new classifier.
- **Check against the old behaviour:** I temporarily restored it (commit to the live target, no target-change handling, no render guard, unqualified hint). All 7 new regression tests and the updated summary test failed (8 in total); with the fix restored, all pass.

**Verification (actual):**

| Check | Result |
|---|---|
| `npx tsc --noEmit` | Passed |
| Feature, API and repository suites (`admin-merchants.test.tsx`, `admin-merchants-api.test.ts`, `admin-merchants-repository.test.ts`) | **57 passed** (29 + 4 + 24) |
| `npm test` | **899 passed, 1 failed, 5 skipped**. The only failure is the pre-existing `login-dashboard-brand` «شهم درايف» test |

**Class drift for Codex:**
- `BoundPreview` gains `targetId` and `targetName`; `CopyCommand` gains `targetId`.
- `CopyRowEffect` drops `stops_orders`; `copyRowEffect` takes only the row.
- New `listedOrderable(row, orderableAreaIds?)`.
- There is no server or schema drift.

## Codex re-review (2026-12-08)

The previous findings were addressed in their original scenarios. The reviewed target UUID is now part of the preview and exact commit command. Navigating directly from A to B clears A's review and the warning now distinguishes an inactive price from a last-read coverage and price hint. Both checks are documented in the updated Class Diagram. The ERD continues to represent the same physical schema and copy writes.

Two additional navigation sequences reproduced with temporary mocked-port regression tests. They are part of the same commit-lifecycle issue.

| Scenario | Observed result | Required follow-up |
|---|---|---|
| A has a commit in flight. Navigate to B, submit a copy and lose its reply. A then returns success before B is retried. | B's retry targets B correctly but generates a different idempotency key. The older A response clears `useWriteAttempt.pending.current` before the dialog discards that response. | Clear the stored command only if the completing request still owns the pending attempt. Preserve B's exact key and inputs regardless of A's timing. |
| A has a commit in flight. Navigate to B, return to A and open a fresh dialog. The original A response then returns success. | The fresh A dialog closes. The check in `LiveCopyPricingDialog` compares only the merchant UUID, which matches again. | Invalidate earlier commit completions with a dialog or operation identity on target change and unmount. Only the active generation can update UI state or call success/refresh callbacks. |

Codex independently reran typecheck and the **57** focused tests successfully. The full web suite produced **899 passed, 1 failed and 5 skipped**. The sole failure is the existing «شهم درايف» assertion. Both new exploratory tests reproduced the issues above with a mocked Admin port. This re-review did not rerun the live browser workflow.

The [editable diagram index](../backend/diagrams/README.md#merchant-price-copy-implemented-ui-and-review-2026-12-08) points to the updated Class Diagram view. XML, page links, connectors and card bounds were checked. Application changes remain with Claude Code. The follow-up brief is `SHAHM_MERCHANT_PRICE_COPY_LATE_RESPONSE_FOR_CLAUDE.md`.

## Late commit responses (2026-12-08, Claude Code)

Codex verified the target binding and the qualified warning, then reproduced two timing cases with the mocked port. Both are fixed. The fix is web-only and uncommitted; the API, D-A95 behaviour and the earlier fixes are unchanged.

**1 — An old completion no longer clears a newer retry key** (`useWriteAttempt.ts`)
- `run` now clears the stored attempt only if it still owns it (`pending.current === attempt`), and only on a definitive answer.
- A late answer for an attempt that was already replaced (by `reset` on a target change, then a newer write) leaves the newer attempt and its key in place.
- The hook is shared by the other live Admin Merchant dialogs. Their behaviour for a single attempt is unchanged, and the full suite passes.

**2 — A late answer can't revive a newer visit** (`LiveCopyPricingDialog.tsx`)
- Each dialog lifecycle has an identity (`lifecycle`), renewed on every target change and on unmount.
- Previews and commits capture it before awaiting. Their answer is acted on, including any state change, `onCopied`, `onMaybeChanged` or refresh, only if that lifecycle is still current and the bound target still matches. The target check stays as a separate condition.
- So in an A → B → A sequence, the first A request's success no longer closes or refreshes the fresh A dialog.

**Tests** (`admin-merchants.test.tsx`, using `twoBranchPort`, `openCopyOnA`, `goToB` and deferred promises)
- **Retry key:** A's commit is held; B's copy loses its answer; A then succeeds. B's retry sends exactly B's first arguments and key (`m-3`, `m-2`, `fill_missing`, `v-empty-target`), and that key differs from A's.
- **Return to A:** A's commit is held through A → B → A, and a new dialog is opened with a source selected. When A's first request succeeds, the same dialog stays open with its selection, shows no success message, and doesn't reload pricing or history; there is one commit in total.
- **Each fix checked separately:** removing only the ownership check failed only the retry-key test, and removing only the lifecycle check failed only the return-to-A test. With both restored, everything passes.
- The earlier 7 regression cases and the same-target retry test still pass.

**Verification (actual):**

| Check | Result |
|---|---|
| `npx tsc --noEmit` | Passed |
| Feature, API and repository suites | **59 passed** (31 + 4 + 24) |
| `npm test` | **901 passed, 1 failed, 5 skipped**. The only failure is the pre-existing `login-dashboard-brand` «شهم درايف» test |

**Class drift for Codex:**
- `useWriteAttempt` now clears only the attempt it owns. There is no signature change.
- `LiveCopyPricingDialog` has a private `lifecycle` identity alongside `targetRef`.
- There is no server or schema drift.

## Codex final verification (2026-12-08)

Both exploratory tests from the previous review passed against the updated code with the Admin port mocked. In the first, the old response from A leaves B's exact request and retry key intact. In the second, the first A response after A → B → A leaves the fresh dialog open and triggers no refresh or success notification. The shared `useWriteAttempt` checks ownership before clearing a pending attempt. The dialog checks its lifecycle identity and bound target before acting on a reply.

Typecheck and all **59** focused tests passed independently. The full web suite reported **901 passed, 1 failed and 5 skipped**. The existing `login-dashboard-brand` assertion for «شهم درايف» was the sole failure. This verification used mocked timing tests for the two regressions and did not rerun the live browser workflow.

The editable Class Diagram now records the dialog lifecycle and pending-attempt ownership alongside the bound target. The focused Admin Merchant ERD already represents the copy writes and schema. [Diagram index](../backend/diagrams/README.md#merchant-price-copy-implemented-ui-and-review-2026-12-08).

