# 2026-12-15 — Finance handoff and module boundaries

The local `New-Omar` checkout was based on `05195c3`, the verified tip of GitHub `new-omar`. Its uncommitted changes included development across the API, web, Flutter and documentation. Git cannot tell which collaborator authored each uncommitted change.

## Delivered in the worktree

| Area | Current state |
|---|---|
| Captain wallet | Finance serves `GET /api/v1/captain/wallet` for the signed-in Captain. It returns the signed exact balance and the previous seven days of commission debits. The Orders label reader adds order labels. Admin recharges, manual debits and the wallet eligibility threshold already exist. |
| Captain app | Uses the Captain wallet API. It distinguishes an absent wallet, session and access errors from general service failures. Pull-to-refresh uses the same WalletCubit. |
| Global commission settings | Finance owns the rate, formula and transactional `ICommissionTermsProvider`. R8 adds the settings table. The Admin API, audit history and live web settings are present. |
| AF-06 | Accounts and Orders share a pure digit extractor. Orders still enforces its own `07` prefix and ten-digit rule. |
| AF-10 | Pricing takes actor usernames through `IAccountNameReader`. |
| AF-01 | The local unit-test scanner checks relative module references and direct Identity set access, with regression tests for both. CI, deeper Platform checks and table-specific ownership checks remain open. |

## Next Finance slice

Persist the commission rate and amount inside order creation as approved by D-A116. D-A117 approves Decimal for financial data, while storage precision and API compatibility details are still proposals. Historical orders without snapshots must retain their unknown status until the owner decides how to handle them; the live rate does not reconstruct their historical commission. Delivery completion, settlement and earnings depend on the later Orders/Dispatch flow.

[Finance API contracts](../backend/API_CONTRACTS.md) · [Remediation plan](../backend/architecture-audit-2026-12-12/SHAHM_ARCHITECTURE_REMEDIATION_PLAN.md) · [Open decisions](../decisions/OPEN_QUESTIONS.md) · [Verification](../quality/VERIFICATION.md)
