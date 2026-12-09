# Merchant portal (`/merchant/*`)

| Route | Files | Rules |
|---|---|---|
| `/merchant` | `features/merchant/request-captain/*`, `orders/MerchantOrderItems.tsx` | Request: «طلب فوري/مؤجل», **required area**, optional customer name, phone (10 digits, 07…) and delivery notes, optional goods total (information only). Fee read-only from Merchant + area. Active orders show the Captain's **first name only** (no phone link) and «إلغاء الطلب» only before the Captain's first arrival |
| `/merchant/orders` | `orders/*`, `MerchantOrderDetail.tsx` | History of own branch; details show statuses only (no internal notes), first name only |
| `/merchant/areas` | `areas/MerchantAreasPage.tsx` | Read-only coverage/prices |
| `/merchant/settings` | `MerchantSettingsPage.tsx` | Read-only profile; sign-out |

Privacy projection: `domain/merchantPrivacy.ts` (`merchantCaptainView`, `merchantMayTrackCaptain`). The portal shows **no Captain map at all**, which is stricter than the approved policy (location allowed only on the pickup leg). The server contract is in [`../../backend/API_CONTRACTS.md`](../../backend/API_CONTRACTS.md).

Cancellation: `features/orders/CancelOrderDialog.tsx` with `merchantId` → store `merchantCancelOrder` → `domain/cancellation.ts`. A cancellation never moves money.

Still present by design until the owner confirms (F-1): an **optional** customer map pin/place search, which works only for legacy areas that have a boundary. It is never required.
