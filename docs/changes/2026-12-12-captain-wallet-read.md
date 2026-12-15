# 2026-12-12 — Captain wallet read

**Implemented.** The local checkout matches the tracked `origin/merge/yousef-omar` at `05195c3`. Finance serves `GET /api/v1/captain/wallet` using the Captain session. One query reads the signed balance and the caller's seven-day commission history, with order snapshot labels. Exact decimal text accompanies the numeric fils fields. The current Finance schema supports this query without a migration.

**Approved behavior.** D-A76 and D-A84 define the Captain's balance and commission history. D-A109 and D-A110 govern the existing Admin wallet commands and work threshold. The commission history returns `commission_debit` entries, with a start-inclusive window and newest entries first.

**Pending.** Lifetime earnings require the completing assignment and stored commission snapshot. Those parts of the completion flow are pending. [Flutter integration](2026-12-12-captain-wallet-mobile.md).

**Verification.** See the [verification log](../quality/VERIFICATION.md#2026-12-12--captain-wallet-read).
