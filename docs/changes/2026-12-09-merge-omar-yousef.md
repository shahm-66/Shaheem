# 2026-12-09 — Merge of `Omar-Shaheem` with `merge/yousef-omar`

**Branch:** `merge/omar-yousef-2026-12-09`, for review by Omar and Yousef before it reaches `Omar-Shaheem`.
**Why:** merge `ee52226` on `Omar-Shaheem` was committed with conflict markers in 26 files, so the web app did not build. It was undone by revert `0b97c84`; no history was rewritten.

## Approach

- **Base:** Yousef's `merge/yousef-omar` at `019b611`.
  - It is the integration branch. On 2026-12-08 it already adapted Omar's work up to `56655d8`, with a documented outcome per feature ([`2026-12-08-omar-web-interface-integration.md`](2026-12-08-omar-web-interface-integration.md)).
  - It holds the real-server structure (`/admin` real, `/demo/admin` demo) and the backend wallet slice.
- **Added from Omar:** the work after `56655d8` (commit `c2871ef`), which Yousef had not reviewed yet:
  - **Distribution Center layout:** three columns, no KPI cards or explanations. Task record [`2026-12-08-distribution-center-layout.md`](2026-12-08-distribution-center-layout.md). Yousef had not changed these files, so they were taken as they were.
  - **Demo dashboard:** «توزيع يدوي» removed.
  - **Register:** recorded as **D-A110**. It was D-A109 on Omar's branch, but D-A109 here is the Captain wallet.
- **Commit history:** the branch starts from `Omar-Shaheem` (`0b97c84`), so it fast-forwards onto it. Git already records Yousef's commits as merged (through `ee52226`), so later merges from his branch start from `019b611`.

## Still open: decide together

These items were built differently on the two branches. They are **not** on this branch in Omar's form; Omar's code stays in history (`c2871ef` and earlier).

| Topic | Omar's branch | This branch (Yousef's) | Who decides |
|---|---|---|---|
| Decision numbers | D-A104 wallets server-only, D-A105 live map + Google, D-A106 web Captain portal removed, D-A107/D-A108 external delivery | D-A104–D-A106 quote fee, goods amount, display numbers; D-A107 areas header action; D-A108 login brand; D-A109 wallet | Omar + Yousef: renumber Omar's entries as new IDs or record them as rejected or superseded |
| Wallet policy | ≤ 5 JOD per recharge, debit ≤ balance (never negative) | Recharge may exceed 5 JOD, Admin debit may go negative, new work only above −1 JOD (D-A109) | **Owner**: the two rules contradict each other |
| Wallet and live-map screens | Server-only screens behind an inline sign-in gate | Real `/admin/wallets` is read-only; live map stays demo | Omar + Yousef, once the Finance and tracking APIs are accepted |
| Web Captain simulator | Removed | Still present under the demo | Owner / Omar + Yousef |
| External delivery screen | Directory port, Google search, zone review, disabled create | Adapted review-only screen on the real Admin guard | Yousef's adaptation is kept; any missing UI detail is a follow-up |

## Verification

- `npx tsc --noEmit -p .` is clean.
- `npx vitest run`: 929 passed, 5 skipped (59 files), meaning Yousef's 923 plus the 6 Distribution Center tests.
- Coverage: 92.53% statements, 91.54% branches, 94.15% functions, 93.88% lines; floors met.
- `npm run build` passes.
- `git grep` finds no conflict markers.
- No backend, Flutter or database change beyond what `019b611` already contains.
