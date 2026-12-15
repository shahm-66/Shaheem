# 2026-12-12 — Commission snapshot at order creation (D-A116)

**Documentation only.** No code, schema, migration, test or app file changed, and no build or test was run.

**Decision.** The commission is fixed when an order is created, for Merchant orders and Admin external orders. Owner's words: «أعتمد قرار تثبيت نسبة العمولة عند إنشاء الطلب، على طلبات التاجر والطلبات الخارجية.» Full text: [D-A116](../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md), §1.19.

**Number.** The package expected D-A111. D-A111–D-A115 were already used for web decisions of 2026-12-09, so the next free number was taken.

**Replaced.** Only the snapshot moment in D-A59 (first public broadcast, private acceptance, scheduled assignment) and in D-A47 and D-A61 (confirmed scheduled assignment). The old text stays in the register with a note. D-P47 is resolved, and so is the commission part of D-P59. D-A109 and D-A110 are unchanged.

**Dispatch design.** [The design](../backend/proposals/2026-12-12-dispatch-engine-design.md) now takes the snapshot in the order-creation transaction through the existing `ICommissionTermsProvider`. Dispatch only reads it.

## What does not follow the decision yet

| Place | Today |
|---|---|
| Server | Orders are saved without a snapshot |
| Web prototype | Snapshot at acceptance, or at Admin confirmation for scheduled orders |
| Comment in `backend/shahm/Modules/Finance/Contracts/ICommissionTermsProvider.cs` | Still says the moment is open (D-P47) |
| R4.1 design package (`backend/shahm/docs/`) and dated task records | Still list D-P47 as open. They are history and were not edited |

## Still open

- Lowest and highest commission rate, and the half-fils tie-break.
- Cancellation after delivery, refunds and incidents after pickup (D-P48).
- Who pays and collects the fee on external orders (D-P59).
- How to treat orders created before the server takes snapshots.
- Whether a Merchant may see the commission on its own orders.
