# Captain registration number, Merchant page alignment, password symbol buttons removed

Date: 2026-12-13. State: implemented, local and test only, **uncommitted**. Source: the owner's "SHAHM implementation handoff for Claude". Decisions: [D-A120, D-A121, D-A122](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md), open question [D-P64](../decisions/OPEN_QUESTIONS.md). OTP is out of scope. D-P59 stays open for both who pays and who receives the external delivery fee.

**Relaunch the Debug session before opening the live Captain or Merchant list.** The updated Web requires two new response fields (`captainNumber`, `provisioningEnabled`). An API started from the older build does not send them, so both lists show «وصل رد غير متوقع من الخادم». `backend/scripts/debug-web.sh` applies the R8 SQL at launch.

## What changed

| Area | Before | Now |
|---|---|---|
| Captain number | Admin saw no Captain number | Permanent `KP-0001`, issued at approval, first table column, in the drawer, searchable |
| Captain list and drawer | Account status first | Reported availability («التوفر المعلن») first, then account status. Filters follow the same order |
| Merchant list | One status column | «استقبال الطلبات» and «تسجيل الدخول» are separate columns, in that order |
| Create or rename a Merchant where it is not allowed | Failed after submitting | Disabled, with the reason shown |
| Password forms | Buttons that insert `_` or `ـ` | Removed in Flutter, Web and the demo. The eye button stays |

The demo has the same Captain number, column order and password field (D-A115).

## 1. Password fields (D-A122)

The password rules did not change: new passwords need `_` (D-P53), and sign-in accepts every older password, including ones with `ـ`. Masking, the eye button, autofill, the forgot-password action, clearing and the Web redirect block also stay.

**iOS.** With the keyboard type used before (`visiblePassword`), iOS offered only a Latin keyboard with no switch key, masked or shown. Someone with an older `ـ` password could not type it. Flutter sign-in now uses the normal text type, so the Arabic keyboard is available in both states, and the iOS "Passwords" bar appears. Registration keeps `visiblePassword`, because new passwords are ASCII only.

| How an older `ـ` password can be entered | Evidence |
|---|---|
| Arabic keyboard | The keyboard is available (iOS 26.5 simulator, software keyboard). Typing the character by touch was not tried |
| Paste | Passes in a widget test through the platform clipboard. A tap-and-paste on the simulator was not done |
| Password manager | The "Passwords" bar appears. Filling from a saved password was not tried |

Android and physical devices were not tested.

## 2. Merchant schema, verified

Checked in the EF mappings, `CatalogueMerchantsPricingR2`, the current snapshot and the installed catalog of a disposable PostGIS database. **No Merchant schema change was needed.**

| Subject | Installed rule |
|---|---|
| Account | Unique username and `user_number`; the role comes from `auth.user_roles` |
| Branch | One branch per account (`uq_merchants_user`) |
| Category | Nullable `category_code varchar(40)` → `reference.merchant_categories.code`. The relationship overview and the text ERD said `category_id → id`; both are corrected |
| Pickup | One per branch (`uq_merchant_pickups_merchant`); area FK; `geography(Point,4326)` with range and not-(0,0) checks; phone and name checks |
| Coverage, price | One row per branch and area in each table. A price is positive and a multiple of 500 fils. Neither table refers to the other |
| Areas | Names unique inside their parent; one level of sub-areas; the parent is in the same governorate |
| Foreign keys | All `RESTRICT` |

`category_id` remains only in the historical R2, R3 and R4.1 designs and the page that compares them with the current schema.

## 3. Admin Merchant actions

Every route needs an active Admin session, checked by the API. Every command that changes a Merchant, an account, a price or an order also needs an `Idempotency-Key` and is audited in the same transaction. Two steps before a command are not: the external delivery quote and the price copy preview. Paths are under `/api/v1`.

| Action | Screen | API | Target ID | Audit or history |
|---|---|---|---|---|
| List, search, filter | `/admin/merchants` | `GET /admin/merchants/directory` | — | Read |
| Details | Drawer | `GET /admin/merchants/{id}/summary`, plus `GET …/{id}/orders` | Branch | Read, only when opened |
| Create branch and account | «إضافة تاجر» | `POST /admin/merchants` | New branch | `account.created`. Identity, role, branch and pickup commit together |
| Edit branch data | Edit dialog | `PATCH /admin/merchants/{id}` with `expectedUpdatedAt` | Branch | `merchant.updated`. A stale form gets `409` |
| Edit pickup | Edit dialog, separate save | `PATCH …/{id}/pickup` | Branch | `merchant.pickup_updated` |
| Start or stop orders | Row and drawer, «استقبال الطلبات» | `PATCH /admin/merchants/{id}` (`isActive`) | Branch | `merchant.updated`. Sign-in is unaffected |
| Allow or suspend sign-in | Drawer, «تسجيل الدخول» | `POST /admin/accounts/{userId}/status` | **Account** | `account.status_changed`. Suspension ends every session |
| Change username | Drawer | `PUT …/{id}/username` | Branch | `account.username_changed`. The old name stays reserved; sessions continue |
| Reset password | Drawer | `POST /admin/accounts/{userId}/password-reset` | **Account** | `account.password_reset`, without the value. Ends every session |
| Coverage | `/admin/merchants/:id/pricing` | `GET …/pricing/directory`, `PUT …/coverage` | Branch | `pricing.coverage_changed` |
| Price of one area | Same | `PUT …/pricing/{areaId}` | Branch and area | `pricing.price_set` |
| Copy prices | Same | `POST …/pricing/copy/preview`, `POST …/pricing/copy` | Target branch | `pricing.prices_copied`, listed in `GET …/pricing/copy-history/directory` |
| Branch orders | Drawer (latest) and the branch orders page | `GET …/{id}/orders` | Branch | Read, newest first |
| External delivery | External order screen, existing R7 flow | `POST …/{id}/delivery-quotes`, `POST /admin/orders/external` | Branch, then quote | `order.created`. Only the Admin who asked for the quote can use it |

**Availability**

| Environment | What works |
|---|---|
| Local and test | Everything above |
| Staging (prepared, not deployed) | Create and rename are not registered (D-P45). Branch orders and external delivery also cannot run yet: the runtime login has no grants on the R4 and R7 order tables |
| Demo | Its own browser data, without the API |

The directory response now says whether create and rename are registered (`provisioningEnabled`). The page uses it to disable both and explain why. The API still decides.

## 4. Captain patterns used by the Merchant page

| Pattern | Captain source | Merchant page |
|---|---|---|
| Ten rows per page from the server, with returned and filtered counts (D-A119) | `LiveCaptainsPage`, `TablePager` | Same |
| Debounced search that cancels old requests | `useSearchTerm`, `useAdminRead` | Same |
| Drawer reads only what it shows, only when opened | `LiveCaptainDrawer` | `summary` and recent orders |
| Password reset separate from edit | `PasswordResetDialog` | Same component |
| Confirmation before a sensitive action, then feedback | Status dialog | Commercial, sign-in and reset dialogs |
| Escape closes the top dialog only | Both drawers | Fixed in this task |
| The API enforces authorization | Admin route group | Same |

**Captain-only actions, not copied to Merchants**

| Action | State |
|---|---|
| Approve or reject a registration | Works, on its own page |
| Rating and internal notes | Works |
| Dispatch eligibility with reasons | Works, read only |
| Wallet recharge and debit | Works on the wallets page. The shortcut on the Captain row stays disabled |
| Live map, completed deliveries | Not built; shown as unavailable |

**Code ownership.** `MerchantEndpoints.cs` mixed directory, branch and account work. The gated username change moved to `MerchantAccountEndpoint.cs`, and the shared projections to `MerchantViews.cs`. Routes and transactions are the same. Accounts owns the branch, Identity the sign-in, Pricing prices and coverage, and Orders the history and external orders.

## 5. Captain registration number (D-A120)

**Storage.** Migration `20261213111421_CaptainNumberR8` adds `accounts.captains.captain_number bigint NOT NULL`, unique and positive, filled by the sequence `accounts.captain_number_seq` as the column default. No table or foreign key was added.

**When it is issued.** On insert of the roster row, in the approval transaction. Direct creation by an Admin, where enabled, uses the same default. Pending and rejected requests have no roster row and so no number. The code never updates it, so edits, suspension and a repeated approval keep the original.

**Existing Captains** are numbered 1, 2, 3… by approval time. A Captain with no recorded approval uses the roster row's creation time, and the user ID breaks ties. The sequence continues after the highest number.

**Display.** At least four digits: `KP-0001`, `KP-10000`. Always left to right.

**Search.** `KP-` in any letter case, then the number with or without leading zeros, finds exactly one Captain through the unique index. Digits alone still search phone numbers.

**Limits**

- Numbers can have gaps. PostgreSQL does not return a sequence value after a rollback ([sequence functions](https://www.postgresql.org/docs/18/functions-sequence.html)), so a gap does not mean a deleted Captain.
- The number is a label for support. Routes use the user ID, and no permission depends on the number.
- It appears only in the Admin Captain list and detail, not in the Captain app or the registration queue. The account's own `U-…` number (D-A106) is unchanged.
- Rolling the migration back drops the numbers. Applying it again repeats the same backfill rule, which may give different numbers if roster rows changed meanwhile. Do not roll back once codes are in use.
- The Staging grants give the runtime login `USAGE` on the two number sequences. It can take the next value but not reset a sequence.

## 6. Checks

| Check | Result |
|---|---|
| Backend, full suite on disposable PostGIS | **311 passed, 0 failed, 0 skipped**. No pending model change |
| Captain number tests | Fresh install and upgrade with backfill; pending and rejected; concurrent approvals; same-key retry; stability after edits and suspension; code search; more than four digits; sequence rights under the restricted runtime login |
| Sessions and scope | Missing, expired, revoked and wrong-role sessions, and cross-branch access, are refused (`AuthorizationMatrixTests`) |
| Plain Backend build | **Blocked by existing NuGet advisories** NU1902 and NU1903. The tests use the approved flag `WarningsNotAsErrors`. No dependency was changed |
| Web unit tests and coverage | **1209 passed, 0 failed, 5 skipped** (the opt-in live tests). Coverage 95.04 / 92.78 / 96.28 / 97 |
| Web type check, production build | Passed. The existing chunk-size warning remains |
| Web live tests on an isolated API | **5 of 5 passed** |
| Browser, headless Chromium, production build, right to left | Column and badge order, code search, drawers, dialogs, Escape and the create/rename notice behave as described. No overflow at 390 px, no console errors, no password in the URL or browser storage. The notice was tested by changing the directory answer, not on Staging |
| Flutter | `flutter analyze` clean. `flutter test` **1237 passed, 2 skipped** |
| iOS | iPhone 17e simulator only; see section 1 |
| Diagrams | XML, IDs, connectors and page links are valid. Not opened in draw.io |

**Not run:** Android, physical devices, Staging or any hosted database, load tests.

## 7. Next

Verified features, upcoming work and owner decisions are listed in the [Web implementation status](../frontend/web/IMPLEMENTATION_STATUS.md#admin-merchant-management-register).
