# 2026-12-13 — Live Admin Captain management

Branch `merge/yousef-omar`, uncommitted, local/test only. Source: the owner's handoff "SHAHM live Admin Captain management". No approved rule changed. The two screenshots named in the handoff were not attached, so the demo table and drawer were the visual reference.

## The six actions on `/admin/captains`

| Action | State | Behaviour |
|---|---|---|
| View | Live | Drawer with name, username, phone, account status, reported availability, registration date, rating, exact balance, offer eligibility, the rating form and notes |
| Edit and reset password | Live | Name, username and phone. Reset is a separate dialog that names the account, starts empty, and is cleared when it ends or closes. It ends the Captain's sessions |
| Recharge | Placeholder | Disabled in the row and the drawer, with the reason. Waits for the approved recharge handoff |
| Rate | Live | One form for the row star and the drawer: 0 to 5, two decimals. 0 and «لم يُقيَّم» are different. The row form reads the saved notes first, so they are never erased |
| Map | Placeholder | Disabled, «الخريطة الحية غير متاحة حالياً» |
| Suspend and reactivate | Live | Confirmation names the Captain and the effect. Refused during an active delivery. Reactivation does not change the reported availability |

Behaviour shared by the live actions:
- The table and the open drawer update from the server's answer. A replayed answer may be old, so the screen reads again.
- A write that is pending cannot be sent twice. After a lost answer, the retry sends the same key and body.
- Answers for a closed drawer or another Captain are ignored.
- A refused session returns to `/login`.

The page keeps four facts apart: account status, reported availability, the wallet balance and offer eligibility. The availability filter offers the server's two values, «متاح» and «غير متاح».

## Backend

- **New read:** `GET /api/v1/admin/captains/{captainId}/offer-eligibility`. It answers whether the Captain can take a private offer now, with the reasons and the time of the check. It uses the same rule as the offers and returns no coordinates. It is not tied to an order or a distance. The server checks again when an offer is sent and accepted.
- The other actions use routes that already existed.
- **Authorization:** every route was checked by role, session and resource. No gap was found. See the [route permission matrix](../backend/AUTHORIZATION_MATRIX.md).

## Storage comparison

**No migration was needed.** The schema stays at 32 tables.

| Screen needs | Existing storage |
|---|---|
| Name, phone, registration date | `accounts.user_profiles`, `accounts.captains` |
| Username and reservation | `auth.users`, `auth.username_reservations` |
| Account status, sessions | `auth.users`, the session tables |
| Rating, time, Admin, notes | `accounts.captains` |
| Balance | `finance.wallets` |
| Availability and eligibility | `tracking.captain_availability`, the session, the wallet and `dispatch` / `orders` assignments |
| Audit and retries | `system.audit_events`, `system.idempotency_records` |
| Completed deliveries, last three days | **No source.** No server command completes a delivery, so the drawer says unavailable and never shows zero |
| Last location | Stored for eligibility only. There is no Admin read |

## Other corrections

- The live username message said 3 characters and allowed a hyphen. It now matches the server: 4 to 30 letters, digits, `_` or `.`. This also corrects the live Merchant forms.
- The live Merchant and Captain screens share one password reset dialog.
- The demo rating form shares its fields with the live form, so it now also accepts two decimals. Demo and live data stay separate.

## Checks

macOS, disposable databases, synthetic accounts. Full table in the [verification log](../quality/VERIFICATION.md).

- Backend plain build **failed** with 6 errors, all `NU1902`/`NU1903` package advisories that were there before. With `'-p:WarningsNotAsErrors="NU1902;NU1903"'` it builds, and integration is **277 passed, 0 failed, 0 skipped**.
- Web **1138 passed, 5 skipped** (the live tests). Coverage 94.92 / 93.05 / 96.36 / 96.91. Build OK.
- Flutter: no code change. Analysis clean, **1229 passed, 2 skipped**.
- Browser (headless Chrome against a local API): list, drawer, edit, taken username, reset, rating, suspend, reactivate and both placeholders, at 1360 and 390 px. The old Captain token and password stopped working after the reset.
- **Not checked in the browser:** the active-delivery refusal. A Backend test covers it with a real assignment, and a Web test covers the message.
- Not run: hosted, physical devices, Safari, Firefox.

## Waiting for

| Item | Blocks |
|---|---|
| The approved recharge handoff | Recharge from the Captains page |
| An Admin location read and a map provider | The map icon and the last location |
| Pickup and delivery commands on the server | Completed deliveries and the last three days |
| D-P59, who pays and who receives the delivery fee | Real external orders. Still open, unchanged here |

## Owner decisions

1. **Recharge on «محافظ الكباتن».** That page still has working recharge and debit buttons (D-A110). They were left alone. Should recharge stay there until the handoff?
2. **Sensitive actions.** Should a reset, a suspension or a wallet change ask the Admin to sign in again or confirm with a second factor? Today a live Admin session is enough.
3. **Admin levels (D-P51).** Every Admin can do everything on this page.
4. **Two Admins editing one Captain.** The last save wins. Merchant edits already refuse an outdated save. Should Captains do the same?
5. **Reactivation** needs no reason and no second approval. This is the existing rule.
6. **Suspension and open offers.** Suspending does not withdraw an offer already sent. The Captain cannot accept it, and it expires within two minutes.
