import { useState } from 'react';
import { Clock, RotateCcw, Truck } from 'lucide-react';
import { toast } from '@/shared/components/toast';
import type { MerchantOrderView } from '@/application/merchantPortal';
import { Button, Card, CardHeader, EmptyState } from '@/shared/components/ui';
import { TablePagination } from '@/shared/components/ui/TablePagination';
import { usePageClamp } from '@/shared/hooks/usePageClamp';
import { useLiveMerchant } from './LiveMerchantContext';
import { LiveCancelOrderDialog } from './LiveCancelOrderDialog';
import { AllOrdersLink, LiveOrderList } from './LiveOrderList';
import { LiveRequestCaptainPanel } from './LiveRequestCaptainPanel';
import { merchantReadMessage, NO_ACTIVE_DELIVERIES } from './messages';
import { useMerchantRead } from './useMerchantRead';

/** How many waiting orders the home screen previews; the orders page has them all. */
const WAITING_PREVIEW = 5;

/**
 * The live Merchant main screen: the request panel first, then active deliveries and orders waiting
 * for a Captain. Each list is its own server query (`GET /merchant/orders/directory?group=`), so an old active delivery
 * is never hidden behind newer orders (D-A119). Creating an order re-reads both. An order
 * becomes active once a Captain accepts the SHAHM team's private offer (Slice C1); until then it is
 * listed as waiting. Both lists can cancel before the Captain's first arrival (Slice C2). A failed read
 * offers a retry, never demo data.
 */
export function LiveMerchantHome() {
  const { backend, merchant, account } = useLiveMerchant();
  const [activePage, setActivePage] = useState(1);
  const activeRead = useMerchantRead((signal) => backend.merchant.orders({ group: 'active', page: activePage }, signal), merchant.userId, activePage);
  const waitingRead = useMerchantRead((signal) => backend.merchant.orders({ group: 'waiting', page: 1 }, signal), merchant.userId);
  const [cancelling, setCancelling] = useState<MerchantOrderView | null>(null);
  const active = activeRead.state.status === 'ok' ? activeRead.state.value : null;
  const waiting = waitingRead.state.status === 'ok' ? waitingRead.state.value : null;
  usePageClamp(active, activePage, setActivePage);
  const reload = () => { activeRead.reload(); waitingRead.reload(); };

  const section = ({ state, reload: retry }: typeof activeRead, empty: string, preview?: number) =>
    state.status === 'loading' ? (
      <p role="status" className="px-5 py-6 text-center text-sm text-ink-muted">جارٍ تحميل الطلبات…</p>
    ) : state.status === 'failed' ? (
      <div className="space-y-3 px-5 py-5 text-sm">
        <p role="alert" className="text-red-800">{merchantReadMessage(state.failure)}</p>
        <Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={retry}>إعادة المحاولة</Button>
      </div>
    ) : state.value.items.length ? (
      <LiveOrderList orders={state.value.items.slice(0, preview)} compact onCancel={setCancelling} />
    ) : (
      <EmptyState compact title={empty} />
    );

  return (
    <>
      <h1 className="sr-only">بوابة التاجر — {account.storeName}</h1>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] xl:items-start">
        <div className="min-w-0">
          <LiveRequestCaptainPanel onCreated={reload} />
        </div>
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="التوصيلات النشطة" icon={<Truck className="h-5 w-5" />} />
            {section(activeRead, NO_ACTIVE_DELIVERIES)}
            {active && <TablePagination label="صفحات التوصيلات النشطة" page={active.page} total={active.total} pageSize={active.pageSize} onPageChange={setActivePage} />}
          </Card>
          <Card>
            <CardHeader title="بانتظار كابتن" icon={<Clock className="h-5 w-5" />} />
            {section(waitingRead, 'لا توجد طلبات بانتظار كابتن.', WAITING_PREVIEW)}
            {waiting && waiting.total > WAITING_PREVIEW && <p className="px-5 pb-3 text-xs text-ink-muted">آخر {WAITING_PREVIEW} من {waiting.total} طلب بانتظار كابتن.</p>}
            {waiting && <AllOrdersLink />}
          </Card>
        </div>
      </div>
      <LiveCancelOrderDialog
        order={cancelling}
        cancel={(id, key) => backend.merchant.cancelOrder(id, key)}
        onClose={() => setCancelling(null)}
        onCancelled={(o) => {
          toast.success(`تم إلغاء الطلب ${o.orderNumber}`);
          reload();
        }}
      />
    </>
  );
}
