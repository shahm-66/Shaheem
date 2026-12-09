# 2026-12-08 — Live Merchant «دعم شهم»: no demo contacts in the real portal

Source: owner brief `SHAHM_LIVE_MERCHANT_SUPPORT_FOLLOW_UP_FOR_CLAUDE.md` (2026-12-08). It closes finding 6 of the [Admin login record](2026-12-07-web-admin-login.md).

Scope:
- Branch `merge/yousef-omar`, web only.
- No change to the Admin sign-in, the Merchant session, the API or the database. Independent of Slice C.
- Not committed.

## The defect

In the live portal (`/merchant/live`), the «دعم شهم» dialog rendered `SupportContactList`, which reads the prototype store. Support contacts configured in the demo could therefore appear in the real Merchant portal as if they were official.

## What changed

| File | Change |
|---|---|
| `web_frontend/src/features/support/SupportContactsUnavailable.tsx` | **New.** The existing neutral copy «قنوات التواصل مع شهم غير متاحة بعد» / «ستظهر هنا أرقام وقنوات دعم شهم الرسمية فور اعتمادها.», unchanged, as a component that reads no data |
| `web_frontend/src/features/support/SupportContacts.tsx` | `SupportContactList` reuses that component for its empty state. Its doc comment now says it reads the prototype store and is for demo screens only. Behaviour unchanged |
| `web_frontend/src/features/merchant/live/LiveMerchantLayout.tsx` | The «تواصل مع شهم» dialog renders `SupportContactsUnavailable` instead of `SupportContactList`. The «دعم شهم» entry and the dialog are kept |
| Tests | `merchant-live.test.tsx`: the live dialog shows the unavailable state, with no link, even with a demo contact configured. `shells-settings.test.tsx`: the demo portal dialog still shows that demo contact as a WhatsApp link |

The demo portal (`MerchantLayout`), the Captain simulator and the demo login keep using `SupportContactList` with the demo's data.

## Tests

| Check | Result |
|---|---|
| `npx vitest run tests/unit/features/merchant-live.test.tsx tests/unit/features/shells-settings.test.tsx tests/unit/features/review-fixes.test.tsx tests/unit/features/admin-login.test.tsx` | **77 passed** |
| Mutation check | With the live dialog put back on `SupportContactList`, the new live test fails (1 failed); the code was restored |
| `npx tsc --noEmit` | exit 0 |
| `npm test` | **838 passed, 1 failed, 5 skipped**. The failure is the pre-existing `login-dashboard-brand` brand-copy test («شهم درايف» not found); it is unrelated and unchanged |

Not run: a browser check and the live API tests. The change is a component swap inside the dialog, with no API call, and the component tests cover it.

## Docs updated

[`../frontend/web/MERCHANT_PORTAL.md`](../frontend/web/MERCHANT_PORTAL.md), [`CHANGELOG.md`](CHANGELOG.md), [`../quality/VERIFICATION.md`](../quality/VERIFICATION.md), [`2026-12-07-web-admin-login.md`](2026-12-07-web-admin-login.md) (finding 6).
