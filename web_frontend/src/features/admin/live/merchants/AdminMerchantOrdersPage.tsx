import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Inbox, RotateCcw } from 'lucide-react';
import { useBackend } from '@/app/backend';
import { REAL_ADMIN } from '@/app/routes';
import { formatMoney } from '@/domain/money';
import { Button, Card, DataTable, EmptyState, PageHeader } from '@/shared/components/ui';
import { OrderStatusBadge } from '@/shared/components/StatusBadge';
import { formatDateTime } from '@/shared/lib/format';
import { readFailureMessage } from './messages';
import { useAdminRead } from './useAdminRead';

export const ORDERS_PAGE_SIZE = 20;
const HEADERS = ['رقم الطلب', 'الحالة', 'التاريخ', 'منطقة التوصيل', 'رسوم التوصيل'];

/**
 * One branch's orders for the Admin (`/admin/merchants/:merchantId/orders`, 2026-12-08), read from
 * `GET /admin/merchants/{id}/orders`: newest first, 20 per page, the server's status, the destination
 * and fee as stored on each order. Read only; dispatch and a general orders console are separate work.
 */
export function AdminMerchantOrdersPage() {
  const { merchantId = '' } = useParams();
  const port = useBackend()!.adminMerchants;
  const [page, setPage] = useState(1);
  const merchant = useAdminRead(() => port.merchant(merchantId), merchantId);
  const orders = useAdminRead(() => port.orders(merchantId, page, ORDERS_PAGE_SIZE), `${merchantId}:${page}`);
  const data = orders.state.status === 'ok' ? orders.state.value : null;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const name = merchant.state.status === 'ok' ? merchant.state.value.storeName : null;

  return (
    <>
      <Link to={`${REAL_ADMIN}/merchants`} className="mb-3 inline-flex items-center gap-1 text-sm font-bold text-primary hover:underline">
        <ArrowRight className="h-4 w-4" aria-hidden /> التجار
      </Link>
      <PageHeader
        title={name ? `طلبات ${name}` : 'طلبات التاجر'}
        description={data ? `${data.total} طلب، منها ${data.open} مفتوح. الأسعار والمناطق كما سُجّلت وقت إنشاء كل طلب.` : undefined}
      />
      <Card>
        {orders.state.status === 'loading' && <p role="status" className="px-5 py-10 text-center text-sm text-ink-muted">جارٍ تحميل الطلبات…</p>}
        {orders.state.status === 'failed' && (
          <EmptyState icon={<RotateCcw className="h-6 w-6" />} title="تعذّر تحميل الطلبات" description={readFailureMessage(orders.state.failure)}
            action={<Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={() => orders.reload()}>إعادة المحاولة</Button>} />
        )}
        {data && data.items.length === 0 && <EmptyState icon={<Inbox className="h-6 w-6" />} title="لا توجد طلبات لهذا الفرع بعد" />}
        {data && data.items.length > 0 && (
          <>
            <DataTable headers={HEADERS} minWidth={720}>
              {data.items.map((o) => (
                <tr key={o.orderId}>
                  <td className="px-4 py-3"><span dir="ltr" className="font-mono font-bold">{o.orderNumber}</span></td>
                  <td className="px-4 py-3"><OrderStatusBadge status={o.status} /></td>
                  <td className="whitespace-nowrap px-4 py-3">{formatDateTime(o.createdAt)}</td>
                  <td className="px-4 py-3">{o.destinationLabel}</td>
                  <td className="whitespace-nowrap px-4 py-3 font-bold">{formatMoney(o.fee)}</td>
                </tr>
              ))}
            </DataTable>
            {pages > 1 && (
              <nav aria-label="صفحات الطلبات" className="flex items-center justify-between gap-2 border-t border-cream-deep px-4 py-3 text-sm">
                <Button size="sm" variant="outline" icon={<ChevronRight className="h-4 w-4" />} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>السابق</Button>
                <span aria-live="polite">صفحة {data.page} من {pages}</span>
                <Button size="sm" variant="outline" icon={<ChevronLeft className="h-4 w-4" />} disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>التالي</Button>
              </nav>
            )}
          </>
        )}
      </Card>
    </>
  );
}
