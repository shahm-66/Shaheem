import { Link } from 'react-router-dom';
import { canMerchantCancel } from '@/domain/cancellation';
import type { MerchantOrderView } from '@/application/merchantPortal';
import { formatMoney } from '@/domain/money';
import { formatAmmanDateTime } from '@/domain/time';
import { OrderStatusBadge } from '@/shared/components/StatusBadge';
import { Badge, Button } from '@/shared/components/ui';

/**
 * The branch's own orders from `GET /merchant/orders/directory`, as stored on the server: display number,
 * merchant-facing status, destination, creation time (Amman), the fee snapshot and the goods amount
 * when one was entered (0 is shown as 0; a missing amount is «غير مضاف»). Once a Captain holds the
 * order, only the Captain's first name is shown (D-A96). With `onCancel`, an order the Merchant may
 * still cancel (before the Captain's first arrival, `canMerchantCancel`) gets «إلغاء الطلب»; the
 * server re-checks it under the order lock (Slice C2).
 */
export function LiveOrderList({
  orders,
  compact = false,
  onCancel,
}: {
  orders: MerchantOrderView[];
  compact?: boolean;
  onCancel?: (order: MerchantOrderView) => void;
}) {
  return (
    <ul className="divide-y divide-cream-dark">
      {orders.map((o) => (
        <li key={o.orderId} className="px-5 py-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex flex-wrap items-center gap-2">
              <span className="font-extrabold text-ink" dir="ltr">{o.orderNumber}</span>
              {o.createdByShahmTeam && <Badge tone="info">أنشأه فريق شهم</Badge>}
            </span>
            <OrderStatusBadge status={o.status} audience="merchant" />
          </div>
          <p className="mt-1 text-ink-soft">{o.destinationLabel}{o.customerName ? ` · ${o.customerName}` : ''}</p>
          <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
            <div className="whitespace-nowrap"><dt className="inline">أُنشئ: </dt><dd className="inline">{formatAmmanDateTime(o.createdAt)}</dd></div>
            <div className="whitespace-nowrap"><dt className="inline">رسوم التوصيل: </dt><dd className="inline font-bold text-ink">{formatMoney(o.fee)}</dd></div>
            {!compact && (
              <div className="whitespace-nowrap"><dt className="inline">مجموع الطلب: </dt><dd className="inline">{o.goodsAmount !== null ? formatMoney(o.goodsAmount) : 'غير مضاف'}</dd></div>
            )}
            {o.captainFirstName && (
              <div className="whitespace-nowrap"><dt className="inline">الكابتن: </dt><dd className="inline font-bold text-ink">{o.captainFirstName}</dd></div>
            )}
            {o.pickupArrivedAt !== undefined && (
              <div className="whitespace-nowrap"><dt className="inline">وصل الكابتن إلى المتجر: </dt><dd className="inline">{formatAmmanDateTime(o.pickupArrivedAt)}</dd></div>
            )}
          </dl>
          {onCancel && canMerchantCancel(o) && (
            <div className="mt-2">
              <Button variant="outline" size="sm" onClick={() => onCancel(o)} aria-label={`إلغاء الطلب ${o.orderNumber}`}>
                إلغاء الطلب
              </Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Link to the full order history, under a compact list. */
export function AllOrdersLink() {
  return (
    <div className="border-t border-cream-dark px-5 py-3 text-sm">
      <Link to="/merchant/live/orders" className="font-bold text-primary hover:underline">عرض كل الطلبات</Link>
    </div>
  );
}
