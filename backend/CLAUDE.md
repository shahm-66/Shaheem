# CLAUDE.md — SHAHM Backend

Start with [`docs/backend/README.md`](../docs/backend/README.md) and the approvals register, [`ARCHITECTURAL_DECISIONS.md`](../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md).

## Captain and Merchant directories (D-A119)

- **Order:** Captains by full name then user ID; Merchants by store name then branch ID; all ascending. Approved by the owner ([record](../docs/changes/2026-12-13-directory-name-order.md)). Never go back to registration order.
- **Collation:** use `TablePaging.NameCollation`. Do not rely on the database locale or sort names in C#.
- **Sequence:** authorization and filters in SQL, then the sort, then the page. At most 10 rows. `returnedCount` is the rows on the page; `total` is the filtered count.
- **Shared reads:** wallets, branch pickers and the capped `GET /admin/captains` and `GET /admin/merchants` use the same query as the directories. Change `DirectoryRowsAsync` or `PageRowsAsync`, never one caller.
- **Not covered:** the dispatch queue, registration review queue, order history and offer-candidate ranking keep their own order.
- **Tests:** `DirectoryNameOrderTests`, `CaptainDirectoryTests`, `AdminMerchantManagementTests`.

## Captain number (D-A120)

- `accounts.captains.captain_number` comes only from the column default (`accounts.captain_number_seq`). Never set or update it in code.
- `CaptainNumbers` is the only formatter and parser of `KP-0001`. Gaps are normal. Routes and permissions use the user ID.
- A new sequence or table needs its grant in `deploy/staging/runtime-grants.sql` in the same change.
- [Task record](../docs/changes/2026-12-13-admin-merchant-captain-number-password-ui.md).
