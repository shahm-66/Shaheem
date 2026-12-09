import { useMemo, useState } from 'react';
import { Timer, TriangleAlert } from 'lucide-react';
import { useAppStore } from '@/app/state';
import { useEligibleCaptainCount, useNow } from '@/shared/hooks/application';
import { dispatchQueues } from '@/application/dispatchQueues';
import type { DeliveryOrder } from '@/domain/types';
import { describeQueueReason } from '@/domain/dispatch';
import { formatMoney } from '@/domain/money';
import { destinationText } from '@/domain/destination';
import { Badge, PageHeader } from '@/shared/components/ui';
import { OrderStatusBadge } from '@/shared/components/StatusBadge';
import { formatRelative } from '@/shared/lib/format';
import { OrderActions } from '../OrderActions';
import { OrderDetailDrawer } from '../OrderDetailDrawer';
import { DispatchSection } from './DispatchSection';
import { OfferRound } from './OfferRound';
import { ScheduledQueueCard } from './ScheduledQueueCard';

/**
 * Demo Distribution Center (`/demo/admin/dispatch`, D-A111; Omar's 2026-12-08 owner spec): three equal columns — «العروض القائمة», «الطلبات المؤجلة»,
 * «بحاجة لتدخل الإدارة» (two on tablets, one on phones). No KPI cards or explanatory banners; the
 * counts live on the dashboard. Queue membership comes from application/dispatchQueues.ts; immediate
 * orders not offered yet (`waiting`) are listed under «بحاجة لتدخل الإدارة» with their own status
 * badge, after the expired ones, because only an Admin action moves them on.
 */
export function DispatchPage() {
  const now = useNow(1000);
  const orders = useAppStore((s) => s.orders);
  const merchants = useAppStore((s) => s.merchants);
  const eligibleNow = useEligibleCaptainCount();
  const [detailId, setDetailId] = useState<string | null>(null);
  const { scheduled, intervention, waiting, offering } = useMemo(() => dispatchQueues(orders), [orders]);
  const needsAdmin = useMemo(() => [...intervention, ...waiting], [intervention, waiting]);
  const merchantName = (id: string) => merchants.find((m) => m.id === id)?.businessName ?? '—';

  const summary = (o: DeliveryOrder) => (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <button className="font-mono font-bold text-primary hover:underline" dir="ltr" onClick={() => setDetailId(o.id)}>
          {o.reference}
        </button>
        <OrderStatusBadge status={o.status} scheduled={o.requestType === 'scheduled'} />
        {o.dispatchMode === 'private' && <Badge tone="info">خاص</Badge>}
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        <b>{merchantName(o.merchantId)}</b> ← {destinationText(o)}
      </p>
      <p className="text-xs text-ink-muted">
        {formatMoney(o.deliveryPrice)} · ينتظر منذ {formatRelative(o.createdAt, now)}
      </p>
      {o.queueReason && <p className="mt-1 text-xs font-bold text-red-800">السبب: {describeQueueReason(o.queueReason, eligibleNow)}</p>}
    </div>
  );

  return (
    <>
      <PageHeader title="مركز التوزيع" />

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        <DispatchSection title="العروض القائمة" icon={<Timer className="h-5 w-5" />} count={offering.length} emptyText="لا توجد عروض قائمة حالياً">
          {offering.map((o) => (
            <li key={o.id} className="space-y-3 px-5 py-4">
              {summary(o)}
              <OfferRound order={o} now={now} />
              <OrderActions order={o} />
            </li>
          ))}
        </DispatchSection>

        <ScheduledQueueCard orders={scheduled} now={now} onOpen={setDetailId} />

        <DispatchSection title="بحاجة لتدخل الإدارة" icon={<TriangleAlert className="h-5 w-5" />} count={needsAdmin.length} emptyText="لا توجد طلبات بحاجة لتدخل الإدارة حالياً">
          {needsAdmin.map((o) => (
            <li key={o.id} className="space-y-3 px-5 py-4">
              {summary(o)}
              <OrderActions order={o} />
            </li>
          ))}
        </DispatchSection>
      </div>

      <OrderDetailDrawer orderId={detailId} onClose={() => setDetailId(null)} />
    </>
  );
}
