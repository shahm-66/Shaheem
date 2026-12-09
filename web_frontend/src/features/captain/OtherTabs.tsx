import { useMemo, useState } from 'react';
import { History, Wallet } from 'lucide-react';
import { useAppStore } from '@/app/state';
import type { CaptainView } from '@/shared/hooks/application';
import type { Captain } from '@/domain/types';
import { formatMoney } from '@/domain/money';
import { FINAL_STATUSES } from '@/domain/orderStatus';
import { EmptyState, SimTag, Tabs } from '@/shared/components/ui';
import { formatPercentBp } from '@/domain/commission';
import { captainDeliveryStats } from '@/domain/wallet';
import { OrderStatusBadge } from '@/shared/components/StatusBadge';
import { formatDateTime } from '@/shared/lib/format';
import { SupportContactList } from '@/features/support/SupportContacts';

export function HistoryTab({ captainId }: { captainId: string }) {
  const orders = useAppStore((s) => s.orders);
  const merchants = useAppStore((s) => s.merchants);
  const [filter, setFilter] = useState<'all' | 'delivered' | 'cancelled'>('all');
  const mine = useMemo(
    () =>
      orders
        .filter((o) => o.captainId === captainId && FINAL_STATUSES.includes(o.status))
        .filter((o) => filter === 'all' || o.status === filter)
        .sort((a, b) => (b.deliveredAt ?? b.updatedAt) - (a.deliveredAt ?? a.updatedAt)),
    [orders, captainId, filter],
  );
  return (
    <div className="space-y-3 p-4">
      <h2 className="font-extrabold">الطلبات السابقة</h2>
      <Tabs value={filter} onChange={setFilter} items={[{ value: 'all', label: 'الكل' }, { value: 'delivered', label: 'مُسلّمة' }, { value: 'cancelled', label: 'ملغاة' }]} />
      {mine.length === 0 ? (
        <EmptyState icon={<History className="h-6 w-6" />} title="لا توجد طلبات سابقة" />
      ) : (
        <ul className="space-y-2">
          {mine.map((o) => (
            <li key={o.id} className="rounded-2xl bg-white p-3 shadow-card">
              <div className="flex items-center justify-between">
                <span className="font-mono text-sm font-bold" dir="ltr">{o.reference}</span>
                <OrderStatusBadge status={o.status} scheduled={o.requestType === 'scheduled'} />
              </div>
              <p className="mt-1 text-sm">{merchants.find((m) => m.id === o.merchantId)?.businessName} ← {o.areaName}</p>
              <div className="mt-1 flex items-center justify-between text-xs text-ink-muted">
                <span>{formatDateTime(o.deliveredAt ?? o.updatedAt)}</span>
                <span className="font-bold text-ink">{formatMoney(o.deliveryPrice)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-center text-[11px] text-ink-muted">المبلغ المعروض هو رسوم التوصيل كاملة للطلب. صافي الأرباح يظهر في المحفظة.</p>
    </div>
  );
}

/** The 7-day display window for the commission-debit history (owner D-A76; the ledger keeps everything). */
const DEBIT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Captain wallet (owner decisions D-A74–D-A76 and 2026-12-02): one balance, two lifetime cards
 * (delivered orders, net earnings since starting work) and the commission debits of the last 7
 * days. No hold, no available-after-hold, no recharge request and no recharge history for the
 * Captain — Admin keeps the full recharge record. Earnings = Σ(fee − locked commission) of the
 * orders this Captain completed; shown as unavailable when a historical snapshot is missing.
 */
export function WalletTab({ view }: { view: CaptainView }) {
  const walletTx = useAppStore((s) => s.walletTx);
  const orders = useAppStore((s) => s.orders);
  const commissionBp = useAppStore((s) => s.settings.commissionBp);
  const [now] = useState(() => Date.now());
  const stats = captainDeliveryStats(orders, view.captain.id);
  const reference = (orderId?: string) => orders.find((o) => o.id === orderId)?.reference ?? '—';
  const debits = walletTx
    .filter((t) => t.captainId === view.captain.id && t.type === 'commission_debit' && now - t.createdAt <= DEBIT_WINDOW_MS)
    .sort((a, b) => b.createdAt - a.createdAt);
  return (
    <div className="space-y-3 p-4">
      <div className="rounded-2xl bg-secondary p-5 text-white shadow-card">
        <p className="flex items-center gap-2 text-sm text-white/80"><Wallet className="h-4 w-4" /> رصيد المحفظة</p>
        <p className="mt-1 text-4xl font-extrabold">{formatMoney(view.balance)}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl bg-white p-3 shadow-card">
          <p className="text-xs text-ink-muted">الطلبات المسلّمة منذ البدء</p>
          <p className="mt-1 text-2xl font-extrabold">{stats.deliveredCount}</p>
        </div>
        <div className="rounded-2xl bg-white p-3 shadow-card">
          <p className="text-xs text-ink-muted">إجمالي الأرباح منذ البدء</p>
          {stats.earnings !== null ? (
            <p className="mt-1 text-2xl font-extrabold">{formatMoney(stats.earnings)}</p>
          ) : (
            <p className="mt-1 text-sm font-bold text-amber-800">غير متاح — {stats.missingSnapshots} طلب دون عمولة مثبتة</p>
          )}
        </div>
      </div>
      <p className="text-center text-xs text-ink-muted">شحن المحفظة يتم من إدارة شهم فقط.</p>
      <h3 className="pt-1 font-bold">سجل خصم العمولة (آخر 7 أيام)</h3>
      {debits.length === 0 ? (
        <EmptyState title="لا توجد خصومات خلال آخر 7 أيام" />
      ) : (
        <ul className="space-y-2">
          {debits.map((t) => (
            <li key={t.id} className="flex items-center gap-3 rounded-xl bg-white p-3 shadow-card">
              <div className="flex-1">
                <p className="text-sm font-bold">عمولة شهم — الطلب {reference(t.orderId)}</p>
                <p className="text-xs text-ink-muted">{formatDateTime(t.createdAt)}</p>
              </div>
              <span className="font-extrabold text-primary" dir="ltr">−{formatMoney(Math.abs(t.amount))}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-center"><SimTag>حركات المحفظة محاكاة</SimTag></div>
      <p className="rounded-xl bg-cream p-3 text-xs text-ink-soft">عمولة شهم {formatPercentBp(commissionBp)} من رسوم توصيل كل طلب، تُخصم مرة واحدة عند تأكيد التسليم. لا يُحجز أي مبلغ عند القبول.</p>
    </div>
  );
}

/** Captain account: full name, phone and the current Admin-set rating (Admin notes are never shown). */
export function ProfileTab({ captain }: { captain: Captain }) {
  return (
    <div className="space-y-4 p-4">
      <section className="space-y-1 rounded-2xl bg-white p-4 shadow-card text-sm">
        <h2 className="mb-2 font-extrabold">حسابي</h2>
        <p><span className="text-ink-muted">الاسم:</span> {captain.fullName}</p>
        <p><span className="text-ink-muted">الهاتف:</span> <span dir="ltr">{captain.phone}</span></p>
        <p>
          <span className="text-ink-muted">التقييم:</span>{' '}
          {captain.rating !== undefined ? <b>{captain.rating} من 5</b> : <span className="text-ink-muted">لم يُقيَّم بعد</span>}
        </p>
        <p className="pt-2 text-xs text-ink-muted">تعديل البيانات يتم من خلال إدارة شهم.</p>
      </section>
      <section className="space-y-3">
        <h2 className="font-extrabold">الدعم والتواصل مع شهم</h2>
        <SupportContactList compact />
      </section>
    </div>
  );
}
