import { Clock, RotateCcw, Truck } from 'lucide-react';
import type { MerchantOrderView } from '@/application/merchantPortal';
import { Button, Card, CardHeader, EmptyState } from '@/shared/components/ui';
import { useLiveMerchant } from './LiveMerchantContext';
import { AllOrdersLink, LiveOrderList } from './LiveOrderList';
import { LiveRequestCaptainPanel } from './LiveRequestCaptainPanel';
import { merchantReadMessage, NO_ACTIVE_DELIVERIES } from './messages';
import { useMerchantRead } from './useMerchantRead';

/** Statuses with an assigned Captain on the way or delivering. */
const ACTIVE = new Set<MerchantOrderView['status']>(['accepted', 'heading_to_pickup', 'picked_up', 'on_the_way']);
/** Open orders without a Captain yet. */
const WAITING = new Set<MerchantOrderView['status']>(['pending_dispatch', 'awaiting_captain', 'offered_privately', 'dispatch_expired']);

/**
 * The live Merchant main screen: the request panel first, then active deliveries and orders waiting
 * for a Captain, both from `GET /merchant/orders`. Creating an order re-reads the list. Dispatch is not
 * connected, so active deliveries stay empty and say why; a failed read offers a retry, never demo data.
 */
export function LiveMerchantHome() {
  const { backend, merchant, account } = useLiveMerchant();
  const { state, reload } = useMerchantRead(() => backend.merchant.orders(), merchant.userId);
  const orders = state.status === 'ok' ? state.value : [];
  const active = orders.filter((o) => ACTIVE.has(o.status));
  const waiting = orders.filter((o) => WAITING.has(o.status)).slice(0, 5);

  const section = (list: MerchantOrderView[], empty: string) =>
    state.status === 'loading' ? (
      <p role="status" className="px-5 py-6 text-center text-sm text-ink-muted">جارٍ تحميل الطلبات…</p>
    ) : state.status === 'failed' ? (
      <div className="space-y-3 px-5 py-5 text-sm">
        <p role="alert" className="text-red-800">{merchantReadMessage(state.failure)}</p>
        <Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={reload}>إعادة المحاولة</Button>
      </div>
    ) : list.length ? (
      <LiveOrderList orders={list} compact />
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
            {section(active, NO_ACTIVE_DELIVERIES)}
          </Card>
          <Card>
            <CardHeader title="بانتظار كابتن" icon={<Clock className="h-5 w-5" />} />
            {section(waiting, 'لا توجد طلبات بانتظار كابتن.')}
            {state.status === 'ok' && orders.length > 0 && <AllOrdersLink />}
          </Card>
        </div>
      </div>
    </>
  );
}
