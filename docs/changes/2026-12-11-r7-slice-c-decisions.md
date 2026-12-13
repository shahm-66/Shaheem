# 2026-12-11 — R7 and Slice C design approvals

Yousef approved the project-chat proposals on 2026-12-11 (Asia/Amman). The [approval register](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md#r7-slice-c-approval) records D-A116 and D-A117. This revision is about the approved design and implementation sequence.

## R7 · external captain request (D-A116)

- Text limits: notes ≤500 characters and address plus building details ≤500 combined after trimming. Preserve optional place ID up to 300 characters. The display separator is presentation text. Use one count for the stored values across web, server and PostgreSQL.
- Consume quotes only for the same issuing account, authorized channel, branch and destination. Use the provisional 15-minute configuration and enforce single use. Apply the issuer predicate to the Merchant path as well as the new Admin path.
- The owning branch sees «أنشأه فريق شهم» and can cancel before first arrival with C2. Admin sees «طلب خارجي». The currently assigned Captain can get the exact point and address after pickup. The offer carries the area and fee. Document provider data source and retention before storing real order locations.
- Apply ordinary delivery-fee commission on completion. Initial external orders leave goods amount absent. **D-P59 remains open for the delivery-fee payer and recipient.** That policy is needed before using real external orders. D-P47 snapshot timing remains open.
- The planned R7 shape adds six columns and reuses the existing references. R7 alone returns a pending order and `dispatch.state = not_available`. C1 will provide the queue read for both origins.

## Slice C · private dispatch first (D-A117)

- C1 starts with a test Merchant order. The server owns the two-minute private offer. Flutter loads offers on entry, resume and explicit refresh. Use foreground GPS for the local trial.
- Verify at offer and acceptance: active Captain account, Available, current-session fix received within 90 s at ≤100 m accuracy, zero active assignments, and balance > −1,000 fils. Use the shared lock order and partial unique indexes for one active assignment per order and per Captain.
- Reads use effective expiry. A successful replacement write or later worker persists expiry under the order lock. C2 adds first arrival and own-branch Merchant cancellation on that same lock. The first committed operation decides what the other can do.
- Field trials need operational alerts and a way to close a delivery. D-P46, D-P47, D-P48 and D-P49 keep their scopes. The migration revision for Slice C remains pending.

## Scope and verification

Four editable diagram tabs were updated in the [backend diagram bundle](../backend/diagrams/README.md). The R6 catalog and its constraints remain the implemented baseline. The approved plans and contract describe pending implementation. No backend, client or migration code was changed.
