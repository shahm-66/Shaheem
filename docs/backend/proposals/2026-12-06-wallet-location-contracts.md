> **Reference input from Omar, not approved (copied 2026-12-09 from his commit `ee52226`, D-A113 §4).**
> Kept unchanged below only as input for a future backend `GET /admin/tracking` (live map). Nothing here is approved.
> - Its wallet section (§1) is **superseded by D-A109/D-A110**: there is no 5,000-fils recharge limit, a manual debit may take the balance below zero and requires a reason, and new work needs balance > −1,000 fils. The implemented contract is in [`../API_CONTRACTS.md`](../API_CONTRACTS.md).
> - Its decision numbers (D-A104, D-A105) are **Omar's numbering**, not this register's: in our register D-A104/D-A105 are Merchant Slice B decisions. Its links to Omar's task records may not resolve here.
> - The live-map snapshot is **not built**; the demo map stays unchanged until the endpoint exists and is reviewed.

---

# Proposal — Captain wallet operations and Admin live-map snapshot (2026-12-06)

**Status: proposal, not implemented.** Written by the web side for the backend owner (Yousef). No backend file was edited. Nothing here is approved until it is implemented, reviewed and recorded in [`../API_CONTRACTS.md`](../API_CONTRACTS.md).

Owner decisions: [register §1.9](../../../mobile_frontend/docs/decisions/ARCHITECTURAL_DECISIONS.md) — D-A104 (wallet), D-A105 (live map). Task record: [`../../changes/2026-12-06-wallet-debit-live-map-web.md`](../../changes/2026-12-06-wallet-debit-live-map-web.md).

The web client already calls the routes below. Until they exist, the server answers `404`/`405`. The web reads that as «الخدمة غير متاحة حالياً» and never shows a success.

Conventions are those of R1: `/api/v1`, problem details, bearer token, and `Idempotency-Key` with the R1 semantics.

---

## 1. Wallet operations (Finance slice)

### 1.1 Rules the server must own

| Rule | Detail |
|---|---|
| Recharge limit | **At most 5,000 fils per recharge transaction** (owner, 2026-12-06, D-A104). Several recharges are allowed; there is **no cap on the resulting balance**. This supersedes the D-A84 "resulting balance ≤ 5,000 fils" clause. |
| Debit limit | A manual debit is `> 0` and `≤` the current balance. The balance never goes negative because of a manual debit. |
| Meaning of a debit | A manual debit is an **Admin adjustment**, not SHAHM revenue. It must never count towards commission or profit reports. |
| Money format | Integer fils only (`bigint`). No decimals on the wire. |
| Atomicity | One DB transaction does all of these: lock the wallet row (`SELECT … FOR UPDATE`, or an optimistic `xmin`/row-version check), check the rule, append the ledger entry, and update the balance. |
| Ledger | Append-only. Each entry stores `balanceBeforeFils` and `balanceAfterFils`, the actor (Admin user id), `createdAt` (server time) and the idempotency key. Entries are never edited or deleted. |
| Idempotency | Required UUID `Idempotency-Key`, scoped per actor and command. A replay of the same key and body returns the stored entry (`Idempotent-Replayed: true`). The same key with a different body gives `409 idempotency_conflict`. The same key while the first request is still processing gives `409 concurrent_update`. |
| Authorization | Admin role only. A Captain can never recharge or debit themselves. |
| Audit | Admin audit row per operation (actor, captain, kind, amount, before/after). No free-text reason: the owner removed «مرجع السبب». |

### 1.2 Routes

| Route | Body | Success | Errors |
|---|---|---|---|
| `POST /api/v1/admin/captains/{captainId}/recharges` | `{ "amountFils": 2500 }` | `201` `WalletEntryDto` | `400 amount_invalid`, `422 amount_over_limit`, `404 captain_not_found`, `400 invalid_idempotency_key`, `409 idempotency_conflict`, `409 concurrent_update` |
| `POST /api/v1/admin/captains/{captainId}/debits` | `{ "amountFils": 1000 }` | `201` `WalletEntryDto` | `400 amount_invalid`, `422 insufficient_balance` (with `errors.balanceFils: ["<current balance>"]`), `404 captain_not_found`, idempotency codes as above |
| `GET /api/v1/admin/captains` (exists, R2) | — | `AdminCaptainDto[]` with `walletBalanceFils` | — |

```jsonc
// WalletEntryDto
{
  "entryId": "uuid",
  "type": "recharge" | "admin_debit",   // a delivery commission would be "commission_debit" (not this route)
  "amountFils": 1000,                    // always positive; the type gives the direction
  "balanceBeforeFils": 2500,
  "balanceAfterFils": 1500,
  "recordedAt": "2026-12-06T10:00:00Z"
}
```

Web mapping: [`captainWalletsApi.ts`](../../../web_frontend/src/infrastructure/data/api/modules/wallets/captainWalletsApi.ts) parses strictly, and [`captainWalletRepository.ts`](../../../web_frontend/src/infrastructure/data/repositories/captainWalletRepository.ts) maps the codes. The web also accepts `balance_ceiling_exceeded` and `idempotency_payload_mismatch` as aliases; please settle on one name per code.

### 1.3 Suggested tests (server)

- 5,000 is accepted and 5,001 is refused.
- A balance of 9,000 + 5,000 is accepted, because there is no balance cap.
- A debit equal to the balance is accepted and leaves 0; balance + 1 is refused with the balance unchanged.
- A replay of the same key does not post a second entry.
- Two concurrent debits on one wallet both run; the second sees the first's balance.
- A debit never appears in commission or revenue totals.

---

## 2. Admin live-map snapshot (Tracking slice)

### 2.1 Rules

- Positions come **only** from the Captain app (`PUT /captain/location`, catalogued): every 60 s while Available with no order, and every 30 s during a delivery (D-A57).
- The Admin snapshot lists each Captain's last received sample. The server attaches its **receive time**.
- The web shows on the map only Captains who are **active, Available and without an active order** (D-A105), and treats a sample older than 90 s as stale (listed, not pinned).
  - The server may filter the same way. The flags below let the web do it if the server returns everyone.
- No simulated, seeded or interpolated positions. Coordinates: WGS-84 `double`.
- Admin role only. Merchants never receive this DTO (D-A96).

### 2.2 Route

`GET /api/v1/admin/tracking` → `200 AdminCaptainPositionDto[]`

```jsonc
{
  "captainUserId": "uuid",
  "fullName": "string",
  "isActive": true,
  "isAvailable": true,
  "hasActiveOrder": false,
  "latitude": 31.95,     // null when no sample yet; both or neither
  "longitude": 35.91,
  "receivedAt": "2026-12-06T10:00:00Z"   // null when no sample yet
}
```

The web reads it once a minute plus a manual refresh. A realtime push (SignalR) can replace the polling later without changing the DTO; see [`../REALTIME_AND_BACKGROUND_JOBS.md`](../REALTIME_AND_BACKGROUND_JOBS.md).

---

## 3. Commission and revenue (read side)

The web no longer computes commission or «أرباح شهم». It shows «بانتظار ربط الخدمة» until the server offers these:

- `GET /api/v1/admin/finance/commission` → `{ rateBp }`
- `PUT …` (Admin, idempotent, audited)
- `GET /api/v1/admin/finance/revenue?from&to` → realised `commission_debit` totals only. Recharges and manual debits are excluded.

The names are suggestions; the catalogue's Finance rows apply.

---

## 4. Not proposed here (needs an owner decision first)

**Customer location on the order.** The new prompt asks for a Google map for the customer location. This conflicts with D-A88, which removed the customer pin on 2026-12-02. Also, areas have no boundaries (D-A94), so "the pin must lie inside the selected area" cannot be checked.

No DTO is proposed until the owner decides:

- whether the pin returns;
- whether it is optional;
- what validates it.
