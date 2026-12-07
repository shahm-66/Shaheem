import { Coins, PlugZap } from 'lucide-react';
import { Card } from '@/shared/components/ui';

/**
 * «أرباح شهم» (owner, 2026-12-06): realised commission revenue is computed by the server from
 * delivered orders only — never in the browser, never from recharges or manual debits. Until the
 * server exposes it, the card says so instead of showing a number that could be mistaken for real.
 */
export function RevenueCard() {
  return (
    <section aria-labelledby="revenue-title">
      <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <div className="shrink-0 rounded-xl bg-secondary-50 p-2.5 text-secondary"><Coins className="h-6 w-6" aria-hidden /></div>
          <div className="min-w-0">
            <h2 id="revenue-title" className="text-sm font-extrabold text-ink">أرباح شهم</h2>
            <p className="text-xs text-ink-muted">العمولات المحصلة من الطلبات المسلّمة — تُحسب على خادم شهم فقط.</p>
          </div>
        </div>
        <p className="inline-flex items-center gap-1.5 rounded-xl bg-cream px-3 py-2 text-sm font-bold text-ink-soft" role="status">
          <PlugZap className="h-4 w-4" aria-hidden /> بانتظار ربط الخدمة
        </p>
      </Card>
    </section>
  );
}
