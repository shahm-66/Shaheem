import { useState } from 'react';
import { CalendarClock, Navigation } from 'lucide-react';
import { useAppStore } from '@/app/state';
import type { CaptainView } from '@/shared/hooks/application';
import { formatAmmanDateTime } from '@/domain/time';
import { formatMoney } from '@/domain/money';
import { Badge, Button } from '@/shared/components/ui';
import { reportResult } from '@/shared/components/toast';

/**
 * The Captain's confirmed scheduled commitments (owner decision 2026-12-02). Admin confirmed them
 * after coordinating outside the system; there is no second acceptance and the scheduled time never
 * starts a trip automatically. «بدء الذهاب للاستلام» asks the store to start it: the store refuses if
 * the Captain already has an active delivery, otherwise the order becomes the active delivery in
 * `heading_to_pickup`. A commitment is never counted as an active delivery before that.
 */
export function ScheduledCommitments({ view }: { view: CaptainView }) {
  const orders = useAppStore((s) => s.orders);
  const merchants = useAppStore((s) => s.merchants);
  const start = useAppStore((s) => s.startScheduledPickup);
  const [busy, setBusy] = useState<string | null>(null);

  const mine = orders
    .filter((o) => {
      const c = o.scheduledCommitment;
      return c && c.captainId === view.captain.id && !c.activatedAt && !c.endedAt && o.status !== 'cancelled' && o.status !== 'delivered';
    })
    .sort((a, b) => (a.scheduledPickupAt ?? 0) - (b.scheduledPickupAt ?? 0));
  if (mine.length === 0) return null;

  return (
    <section aria-labelledby="scheduled-commitments" className="space-y-2">
      <h3 id="scheduled-commitments" className="flex items-center gap-1.5 text-sm font-extrabold text-ink">
        <CalendarClock className="h-4 w-4 text-primary" aria-hidden /> طلبات مؤجلة مؤكدة لك
      </h3>
      {mine.map((o) => {
        const merchant = merchants.find((m) => m.id === o.merchantId);
        return (
          <article key={o.id} className="space-y-2 rounded-2xl bg-white p-4 shadow-card ring-1 ring-cream-deep">
            <div className="flex items-center justify-between gap-2">
              <Badge tone="info">التزام مؤجل</Badge>
              <span className="font-mono text-xs text-ink-muted" dir="ltr">{o.reference}</span>
            </div>
            <p className="text-sm font-bold">{merchant?.businessName ?? '—'}</p>
            <p className="text-xs text-ink-muted">إلى {o.areaName} · {formatMoney(o.deliveryPrice)}</p>
            {o.scheduledPickupAt !== undefined && <p className="text-xs font-bold text-primary">موعد الاستلام {formatAmmanDateTime(o.scheduledPickupAt)}</p>}
            <Button
              className="w-full"
              icon={<Navigation className="h-4 w-4" />}
              loading={busy === o.id}
              onClick={() => {
                setBusy(o.id);
                reportResult(start(o.id, view.captain.id), 'بدأت رحلة الاستلام — توجّه إلى المتجر');
                setBusy(null);
              }}
            >
              بدء الذهاب للاستلام
            </Button>
          </article>
        );
      })}
    </section>
  );
}
