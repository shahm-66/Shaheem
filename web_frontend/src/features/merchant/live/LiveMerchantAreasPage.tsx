import { useState } from 'react';
import { Printer, RotateCcw } from 'lucide-react';
import { formatMoney } from '@/domain/money';
import { Logo } from '@/shared/components/Logo';
import { Button, Card, EmptyState, SearchField } from '@/shared/components/ui';
import { formatDate } from '@/shared/lib/format';
import { useLiveMerchant } from './LiveMerchantContext';
import { blockerMessage, merchantReadMessage } from './messages';
import { useMerchantRead } from './useMerchantRead';

/**
 * The Merchant's own orderable destinations and fees from `GET /merchant/destinations`, read-only,
 * with the print layout. Only enabled and priced destinations appear; editing stays with Admin.
 * A failed read is an error with a retry, never an empty list.
 */
export function LiveMerchantAreasPage() {
  const { backend, merchant, account } = useLiveMerchant();
  const { state, reload } = useMerchantRead(() => backend.merchant.destinations(), merchant.userId);
  const [q, setQ] = useState('');

  const destinations = state.status === 'ok' ? state.value.destinations : [];
  const needle = q.trim().toLowerCase();
  const visible = destinations.filter((d) => !needle || d.label.toLowerCase().includes(needle)).sort((a, b) => a.label.localeCompare(b.label, 'ar'));

  return (
    <div className="mx-auto max-w-4xl space-y-4 print:max-w-none">
      <header className="hidden items-center justify-between border-b border-ink/20 pb-3 print:flex">
        <Logo className="h-14" />
        <div className="text-end">
          <p className="text-lg font-extrabold">{account.storeName}</p>
          <p className="text-sm">مناطق التوصيل والأسعار · {formatDate(Date.now())}</p>
        </div>
      </header>

      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-extrabold text-ink">مناطق التوصيل والأسعار</h1>
          <p className="mt-1 text-sm text-ink-muted">المناطق المفعّلة لحسابك ورسوم توصيلها. يحددها فريق شهم؛ للتعديل تواصل مع الإدارة.</p>
        </div>
        <Button variant="outline" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()} disabled={destinations.length === 0}>
          طباعة القائمة
        </Button>
      </div>

      {state.status === 'loading' ? (
        <Card><p role="status" className="px-5 py-10 text-center text-sm text-ink-muted">جارٍ تحميل مناطق التوصيل…</p></Card>
      ) : state.status === 'failed' ? (
        <Card className="space-y-3 p-5">
          <p role="alert" className="text-sm text-red-800">{merchantReadMessage(state.failure)}</p>
          <Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={reload}>إعادة المحاولة</Button>
        </Card>
      ) : destinations.length === 0 ? (
        <Card>
          <EmptyState
            compact
            title={state.value.blockers.includes('no_orderable_destination') || state.value.blockers.length === 0 ? 'لا توجد مناطق مسعّرة لحسابك بعد. يحددها فريق شهم وتظهر هنا تلقائياً.' : blockerMessage(state.value.blockers[0])}
          />
        </Card>
      ) : (
        <>
          <SearchField label="بحث في مناطقك" className="max-w-sm print:hidden" placeholder="ابحث عن منطقة أو تفرع" value={q} onChange={(e) => setQ(e.target.value)} />
          {!state.value.orderingAvailable && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 print:hidden">
              {state.value.blockers.map(blockerMessage).join(' ')}
            </p>
          )}
          {visible.length === 0 ? (
            <Card><EmptyState compact title="لا توجد منطقة مطابقة" /></Card>
          ) : (
            <Card className="overflow-hidden print:rounded-none print:shadow-none print:ring-1 print:ring-ink/20">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-muted">
                  <tr>
                    <th scope="col" className="px-5 py-2 text-start font-bold">منطقة التوصيل</th>
                    <th scope="col" className="w-36 px-5 py-2 text-end font-bold">رسوم التوصيل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-dark">
                  {visible.map((d) => (
                    <tr key={d.areaId} className="break-inside-avoid">
                      <td className="px-5 py-2.5 font-medium">{d.label}</td>
                      <td className="px-5 py-2.5 text-end font-bold" dir="ltr">{formatMoney(d.fee)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          <p className="text-xs text-ink-muted">عدد المناطق: {visible.length} · الأسعار الحالية لحسابك فقط.</p>
        </>
      )}
    </div>
  );
}
