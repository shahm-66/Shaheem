import { History, RotateCcw } from 'lucide-react';
import { Button, Card, EmptyState, PageHeader } from '@/shared/components/ui';
import { useLiveMerchant } from './LiveMerchantContext';
import { LiveOrderList } from './LiveOrderList';
import { merchantReadMessage } from './messages';
import { useMerchantRead } from './useMerchantRead';

/** The branch's latest orders from the server (`GET /merchant/orders`, newest first, up to 50). */
export function LiveMerchantOrdersPage() {
  const { backend, merchant } = useLiveMerchant();
  const { state, reload } = useMerchantRead(() => backend.merchant.orders(), merchant.userId);
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="الطلبات" description="آخر طلبات متجرك المحفوظة في خادم شهم." />
      <Card>
        {state.status === 'loading' ? (
          <p role="status" className="px-5 py-8 text-center text-sm text-ink-muted">جارٍ تحميل الطلبات…</p>
        ) : state.status === 'failed' ? (
          <div className="space-y-3 px-5 py-5 text-sm">
            <p role="alert" className="text-red-800">{merchantReadMessage(state.failure)}</p>
            <Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={reload}>إعادة المحاولة</Button>
          </div>
        ) : state.value.length ? (
          <LiveOrderList orders={state.value} />
        ) : (
          <EmptyState icon={<History className="h-6 w-6" />} title="لا توجد طلبات بعد" description="الطلبات التي ترسلها من «طلب كابتن» تظهر هنا." />
        )}
      </Card>
    </div>
  );
}
