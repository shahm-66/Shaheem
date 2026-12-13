import { useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import type { MerchantOrderView } from '@/application/merchantPortal';
import { toast } from '@/shared/components/toast';
import { Button, Card, EmptyState, PageHeader } from '@/shared/components/ui';
import { TablePagination } from '@/shared/components/ui/TablePagination';
import { usePageClamp } from '@/shared/hooks/usePageClamp';
import { useLiveMerchant } from './LiveMerchantContext';
import { LiveCancelOrderDialog } from './LiveCancelOrderDialog';
import { LiveOrderList } from './LiveOrderList';
import { merchantReadMessage } from './messages';
import { useMerchantRead } from './useMerchantRead';

/**
 * The branch's orders from the server (`GET /merchant/orders/directory`, newest first, ten per page, D-A119). An order
 * still cancellable offers «إلغاء الطلب» (Slice C2); a confirmed cancellation re-reads the list.
 */
export function LiveMerchantOrdersPage() {
  const { backend, merchant } = useLiveMerchant();
  const [page, setPage] = useState(1);
  const { state, busy, reload } = useMerchantRead((signal) => backend.merchant.orders({ page }, signal), merchant.userId, page);
  usePageClamp(state.status === 'ok' ? state.value : null, page, setPage);
  const [cancelling, setCancelling] = useState<MerchantOrderView | null>(null);
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="الطلبات" description="آخر طلبات متجرك المحفوظة في خادم شهم." />
      <Card aria-busy={(busy && state.status === 'ok') || undefined}>
        {state.status === 'loading' ? (
          <p role="status" className="px-5 py-8 text-center text-sm text-ink-muted">جارٍ تحميل الطلبات…</p>
        ) : state.status === 'failed' ? (
          <div className="space-y-3 px-5 py-5 text-sm">
            <p role="alert" className="text-red-800">{merchantReadMessage(state.failure)}</p>
            <Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={reload}>إعادة المحاولة</Button>
          </div>
        ) : state.value.items.length ? (
          <>
            <p aria-live="polite" className="border-b border-cream-dark px-5 py-2 text-sm text-ink-muted">{state.value.returnedCount} من {state.value.total} طلب</p>
            <LiveOrderList orders={state.value.items} onCancel={setCancelling} />
            <TablePagination label="صفحات الطلبات" page={state.value.page} total={state.value.total} pageSize={state.value.pageSize} onPageChange={setPage} />
          </>
        ) : (
          <EmptyState icon={<History className="h-6 w-6" />} title="لا توجد طلبات بعد" description="الطلبات التي ترسلها من «طلب كابتن» تظهر هنا." />
        )}
      </Card>
      <LiveCancelOrderDialog
        order={cancelling}
        cancel={(id, key) => backend.merchant.cancelOrder(id, key)}
        onClose={() => setCancelling(null)}
        onCancelled={(o) => {
          toast.success(`تم إلغاء الطلب ${o.orderNumber}`);
          reload();
        }}
      />
    </div>
  );
}
