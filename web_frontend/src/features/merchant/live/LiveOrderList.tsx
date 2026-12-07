import { Link } from 'react-router-dom';
import type { MerchantOrderView } from '@/application/merchantPortal';
import { formatMoney } from '@/domain/money';
import { formatAmmanDateTime } from '@/domain/time';
import { OrderStatusBadge } from '@/shared/components/StatusBadge';

/**
 * The branch's own orders from `GET /merchant/orders`, as stored on the server: display number,
 * merchant-facing status, destination, creation time (Amman), the fee snapshot and the goods amount
 * when one was entered (0 is shown as 0; a missing amount is «غير مضاف»).
 */
export function LiveOrderList({ orders, compact = false }: { orders: MerchantOrderView[]; compact?: boolean }) {
  return (
    <ul className="divide-y divide-cream-dark">
      {orders.map((o) => (
        <li key={o.orderId} className="px-5 py-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-extrabold text-ink" dir="ltr">{o.orderNumber}</span>
            <OrderStatusBadge status={o.status} audience="merchant" />
          </div>
          <p className="mt-1 text-ink-soft">{o.destinationLabel}{o.customerName ? ` · ${o.customerName}` : ''}</p>
          <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
            <div className="whitespace-nowrap"><dt className="inline">أُنشئ: </dt><dd className="inline">{formatAmmanDateTime(o.createdAt)}</dd></div>
            <div className="whitespace-nowrap"><dt className="inline">رسوم التوصيل: </dt><dd className="inline font-bold text-ink">{formatMoney(o.fee)}</dd></div>
            {!compact && (
              <div className="whitespace-nowrap"><dt className="inline">مجموع الطلب: </dt><dd className="inline">{o.goodsAmount !== null ? formatMoney(o.goodsAmount) : 'غير مضاف'}</dd></div>
            )}
          </dl>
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
