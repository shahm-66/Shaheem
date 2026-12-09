# Selective web integration from `origin/Omar-Shaheem` — 2026-12-06

Status: **one feature ported; four deferred.**
- The ported change is uncommitted, in the integration checkout `merge/yousef-omar`.
- Nothing was merged, pushed or deployed.
- No decision in the register changed.
- Code changes are confined to `web_frontend/`. Outside it, only this record, `CHANGELOG.md` and `VERIFICATION.md` changed, plus the owning web docs in `docs/frontend/web/`.

## Source and target

| Item | Value |
|---|---|
| Target | `merge/yousef-omar` at `7b78b18d1848250a03e58cc276b1457a739a950e`. The tree was clean except for the pre-existing untracked `shahem/`, which was left untouched |
| Source | `origin/Omar-Shaheem` at `e687016fa5dc8e79e91cdb2b588ac2c7548293a1` (fetched 2026-12-06) |
| Merge base | `7b78b18d…`: the target itself, so every incoming web change applies against an unchanged target and nothing overlaps with local edits |
| Incoming web files | 22 under `web_frontend/` (net `HEAD…FETCH_HEAD` diff) |

**Out of scope and skipped** (not read into the target):
- `web_frontend - Copy/`, `.vite/`, `.vs/` and `.vscode/launch.json`
- `docker-compose.yml`, `tools/refine-project.*` and `docs/PROJECT_DOCUMENTATION_AR.md`
- Omar's `docs/changes/2026-12-02-local-web-startup.md` and his `CHANGELOG` and `IMPLEMENTATION_STATUS` edits

The method was a per-feature review of the net diff against the decision register (`mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md`), `docs/decisions/IMPLEMENTATION_ALIGNMENT.md`, `docs/frontend/web/ADMIN_PORTAL.md`, `web_frontend/CLAUDE.md` and `docs/backend/API_CONTRACTS.md`. Omar's commit messages and CLAUDE.md edits were treated as claims, not approvals. His branch does not change the register either.

## Decisions per feature

| Feature | Source commits | Rule or contract checked | Outcome |
|---|---|---|---|
| Priced-zone filters on «أسعار التجار» | `a376dd1` (filters part) | D-A95 (coverage ≠ price, independent counters); `ADMIN_PORTAL` pricing row; the earlier filter behaviour (Master Prompt §16) | **Ported.** `src/application/merchantPricingFilters.ts` and `MerchantPricingPage.tsx` taken as written; the page diff contains filter changes only |
| One-step price copy ("the target becomes the source") | `de2163a`, the `PricingCopyPreviewTable` deletion in `a376dd1` / `7b5d89a`, follow-ups in `7b5d89a` and `2c05c40` | **D-A95**: "Price copy: different source/target, preview + confirmation, audited, independent snapshot, **never enables coverage**". `ADMIN_PORTAL`: "copy changes prices only". **Backend contract** (`API_CONTRACTS.md` R2): preview, then commit; "Upserts the target's prices only; coverage untouched; nothing deleted" | **Deferred: conflict.** The incoming rule sets the target's coverage to the source's (it enables coverage), deletes target-only price rows, and removes the row-by-row preview and the fill/overwrite choice. The "owner 2026-12-02" claim is not in the register. Porting it would also make the prototype disagree with the implemented API |
| Delivery areas: «إضافة حزمة مناطق» as the only add action | `293dbd0` | D-A100 adds the bundle dialog and does not remove the single add. `ADMIN_PORTAL` `/admin/areas`: "Single add/edit and «إضافة تفرع إلى …» kept" | **Deferred: approval not verifiable.** Removing «منطقة جديدة» is claimed as "owner 2026-12-02" but is not recorded. The bundle flow, duplicate handling and subdivision actions stay unchanged |
| Shared `Button` `outline-primary` variant | `293dbd0` | Shared UI kit; its only caller is the deferred areas change | **Deferred with that feature.** It would be an unused variant; the colours were not otherwise reviewed |
| Login branding («Delivery», «DELIVERY» lockup, enlarged logo, `lockup.delivery` #586F5C token) | `4d9b6e8`, `5e629f7`, `bdf86ad`, `6d4fd09` | `web_frontend/CLAUDE.md` (title «شهم درايف», lockup sizes) and the brand test; no register entry for any title change | **Deferred: approval not verifiable.** Claimed as "owner 2026-12-03" with no record. The test edit only renames the assertion |

## The baseline brand discrepancy (not caused by this task)

- `tests/unit/features/login-dashboard-brand.test.tsx` expects «شهم درايف», as does `web_frontend/CLAUDE.md`.
- The code says `LOGIN_TITLE = 'Shaheem Delivery'`. That value came into this branch with commit `488c579` (2026-12-05, "Backend Create & Update").
- The test therefore fails on the baseline, and still fails after this task.
- It was kept as is, because it exposes a real difference between the code and the documented rule. Omar's branch would change the title again, to «Delivery».

**Owner decision needed:** the approved login title and lockup — «شهم درايف», «Shaheem Delivery» or «Delivery». Then align `LoginBrand.tsx`, the test and CLAUDE.md together.

## Files changed in this task

- **New:**
  - `web_frontend/src/application/merchantPricingFilters.ts` (from source, unchanged)
  - `web_frontend/tests/unit/application/merchant-pricing-filters.test.ts`: the filter cases from Omar's `pricing-copy-filters.test.ts`, plus an inclusive-boundary assertion
  - `web_frontend/tests/unit/features/merchant-pricing-filters.test.tsx`: the filter cases from Omar's `merchant-pricing-copy-filters.test.tsx`
- **Changed:**
  - `web_frontend/src/features/admin/merchant-pricing/MerchantPricingPage.tsx` (from source, unchanged)
  - `web_frontend/CLAUDE.md`: one pricing-filters line. Omar's copy, areas and login lines were not taken
- **Docs:**
  - `docs/frontend/web/ADMIN_PORTAL.md` (pricing row) and `docs/frontend/web/IMPLEMENTATION_STATUS.md`
  - this record, `CHANGELOG.md` and `../quality/VERIFICATION.md`

**Behaviour of the ported filters:**
- «عدد المناطق المسعّرة» من/إلى are optional whole numbers. Blank means no limit; Arabic digits are accepted; both bounds are inclusive.
- An invalid bound or من > إلى is shown inline under the group, with `aria-invalid` and `aria-describedby`, and is not applied. An invalid range never empties the list.
- «مسح الفلاتر» clears the area and the range but keeps the name search, and is disabled when there is nothing to clear.
- This changes the earlier behaviour in three ways: invalid bounds were silently ignored; the button also cleared the search; and the button was hidden instead of disabled.

## Verification

Exact commands are in [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md).

| Check | Baseline (`7b78b18`) | After |
|---|---|---|
| `npm run typecheck` | clean | clean |
| `npm test` | 745 passed, 1 failed (brand), 2 skipped | **750 passed**, 1 failed (the same brand test), 2 skipped |
| `npm run build` | passes | passes |
| Browser: headless Chrome 158 over CDP, Vite dev server, demo Admin, `/admin/pricing` | — | Filter card renders; 5/1 → inline range error, both inputs `aria-invalid`, linked by `aria-describedby`; `1.5` → bound error; `٢` accepted; «مسح الفلاتر» clears the bounds and keeps the search; no horizontal overflow at 375 px; RTL; no console errors |

**Not exercised in the browser:** filtering on real rows. The live demo starts with no Merchants, so matching is covered by the unit and component tests only. The deferred flows (copy, areas, login) were not changed, so they were not re-run beyond the full suite.

## Open items

1. **Login title and lockup:** an owner decision (see above).
2. **Price copy:** if the owner wants "the target becomes the source", D-A95 and the backend copy contract (`…/pricing/copy`, which today upserts prices only) must change first. Then the web prototype can follow.
3. **«منطقة جديدة» removal:** needs a recorded owner decision before it is ported, together with the `outline-primary` button variant.
