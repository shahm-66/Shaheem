# Merchant portal (`/merchant/*`)

| Route | Files | Rules |
|---|---|---|
| `/merchant` | `features/merchant/request-captain/*`, `orders/MerchantOrderItems.tsx` | Request: «طلب فوري/مؤجل», **required area**, optional customer name, phone (10 digits, 07…) and delivery notes, optional goods total (information only). Fee read-only from Merchant + area. Active orders show the Captain's **first name only** (no phone link) and «إلغاء الطلب» only before the Captain's first arrival |
| `/merchant/orders` | `orders/*`, `MerchantOrderDetail.tsx` | History of own branch; details show statuses only (no internal notes), first name only |
| `/merchant/areas` | `areas/MerchantAreasPage.tsx` | Read-only coverage/prices |
| `/merchant/settings` | `MerchantSettingsPage.tsx` | Read-only profile; sign-out |

Privacy projection: `domain/merchantPrivacy.ts` (`merchantCaptainView`, `merchantMayTrackCaptain`). The portal shows **no Captain map at all**, which is stricter than the approved policy (location allowed only on the pickup leg). The server contract is in [`../../backend/API_CONTRACTS.md`](../../backend/API_CONTRACTS.md).

Cancellation: `features/orders/CancelOrderDialog.tsx` with `merchantId` → store `merchantCancelOrder` → `domain/cancellation.ts`. A cancellation never moves money.

Customer location: the area only. The customer map pin and place search were removed from the form (D-A88, `d905f2a`, 2026-12-02); older orders keep their stored pin. The **Merchant pickup point** is separate and stays required.

## Live portal on the real API (Slice A + Slice B, 2026-12-06, tasks [A](../../changes/2026-12-06-merchant-portal-slice-a.md), [B](../../changes/2026-12-06-merchant-slice-b.md))

This portal sits alongside the demo portal above and never shares data with it. It is wired in `app/backend.ts` (`merchant`: `GET /merchant/account`, `GET /merchant/destinations`, `POST /merchant/delivery-quotes`, `POST /merchant/orders`, `GET /merchant/orders/directory`) and lives in `features/merchant/live/`. Without `VITE_SHAHM_API_BASE_URL`, `/merchant/connect` explains that the server is not configured.

| Route | Files | Rules |
|---|---|---|
| `/merchant/connect` | `MerchantConnectPage.tsx` | Real sign-in (`merchant_web`). Restores an existing session once. A failed sign-in clears the password. An Admin or Captain account is refused (its token is revoked). Since 2026-12-07, `/login` is the real Admin sign-in and links here as «دخول التجار». This page links back to it («دخول الإدارة») and to the demo at `/demo/login` («النسخة التجريبية») |
| `/merchant/live` | `LiveMerchantLayout.tsx`, `LiveMerchantHome.tsx`, `LiveRequestCaptainPanel.tsx`, `useLiveOrderForm.ts`, `LiveOrderList.tsx` | Guarded. On reload, the shared restore (`useBackendRestore`) decides what happens: an absent session goes to `/merchant/connect`; an unavailable server keeps the portal closed with «إعادة المحاولة» (2026-12-07). Account read with retry. **Request Captain (Slice B, immediate only):** the server's destinations (labels only) and blockers; selecting an area requests a **quote**, and the quoted fee is the only fee shown and the fee charged while the quote is valid (D-A104). Optional name, phone (07…), delivery notes and «مجموع الطلب» (exact fils; shown to the assigned Captain as the amount to collect, never fee/commission/wallet — D-A105). Review dialog (it shows the frozen payload that will be sent) → one `POST /merchant/orders`. The first confirm creates one attempt (key + exact payload); until its outcome is known every retry replays it — also after closing and reopening the review and after the quote's expiry — and a lost answer reads «تعذّر التأكد من حفظ الطلب…» with «إعادة المحاولة», never «لم يُنشأ الطلب» (fix 2026-12-07, [task](../../changes/2026-12-07-merchant-order-retry-fix.md)). While unresolved, the form shows «التحقق من الطلب السابق». An expired or used quote → new quote and review again with the old fee when it changed; a refused destination re-reads destinations; server field errors land on the fields. Toast «تم إنشاء الطلب SH-…» + «الطلب بانتظار التوزيع. لم يُسند إلى كابتن بعد.»; a notice says dispatch is not connected. «التوصيلات النشطة» and «بانتظار كابتن» list real orders by status; never demo orders |
| `/merchant/live/orders` | `LiveMerchantOrdersPage.tsx` | All the branch's orders, newest first, in numbered pages of ten (D-A119) (order number, effective status, area, fee, goods amount). An order the Admin created shows «أنشأه فريق شهم» (R7). «إلغاء الطلب» works until the Captain's first arrival (C2). Distinct empty and failed states |
| `/merchant/live/areas` | `LiveMerchantAreasPage.tsx` | The server's orderable destinations (search, print). Failed, empty and blocked states are distinct |
| `/merchant/live/settings` | `LiveMerchantSettingsPage.tsx` | Read-only account, including «رقم المستخدم» (`U-…`, D-A106). The pickup area name is not sent by the server yet, so the row says so. Map only for a real point. Sign-out behind «تأكيد تسجيل الخروج» |

**Home lists (D-A119).** Active deliveries and orders waiting for a Captain are two server queries (`?group=`), so an old active delivery is never hidden behind newer orders. Active deliveries are paged; the home previews the five newest waiting orders with their full count.

**«دعم شهم» (2026-12-08, [task](../../changes/2026-12-08-live-merchant-support.md)).** The live portal keeps its «دعم شهم» entry and the «تواصل مع شهم» dialog.
- The dialog shows the neutral «قنوات التواصل مع شهم غير متاحة بعد» state (`features/support/SupportContactsUnavailable.tsx`). The API serves no verified support contacts yet.
- It never reads the prototype store, so contacts configured in the demo never appear here.
- The demo portal (`MerchantLayout`, `SupportContactList`) still shows the demo's configured contacts, and shows the same unavailable state when it has none.

One backend session per browser: signing in here replaces an Admin backend session in the same browser (shared refresh cookie). Open items (a stopped pickup area does not block, no pickup label, quote lifetime, goods amount shown with 2 decimals, transitions after arrival): see the task records.
