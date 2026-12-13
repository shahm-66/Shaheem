import { useState } from 'react';
import { RotateCcw, Send } from 'lucide-react';
import { useBackend } from '@/app/backend';
import { eligibilityReasonLabel, type OfferCandidatesView, type OfferCandidateView, type QueueOrderView } from '@/application/adminDispatch';
import type { AdminWriteFailure } from '@/application/adminMerchants';
import { formatMoney } from '@/domain/money';
import { Badge, Button, Dialog, SearchField } from '@/shared/components/ui';
import { TablePagination } from '@/shared/components/ui/TablePagination';
import { usePageClamp } from '@/shared/hooks/usePageClamp';
import { useSearchTerm } from '@/shared/hooks/useSearchTerm';
import { toast } from '@/shared/components/toast';
import { cn } from '@/shared/lib/cn';
import { readFailureMessage, writeFailureMessage } from '../merchants/messages';
import { useAdminRead } from '../merchants/useAdminRead';
import { useWriteAttempt } from '../merchants/useWriteAttempt';

/** The exact private-offer request: the order and the one Captain. Kept with its key until the answer is known. */
type OfferBody = { orderRef: string; captainUserId: string };

const distanceText = (m: number | null) =>
  m === null ? null : m < 1000 ? `على بعد ${m} م` : `على بعد ${(m / 1000).toFixed(1)} كم`;

function failureMessage(f: AdminWriteFailure): string {
  if (f.kind === 'invalid') return 'لم يعد هذا الكابتن موجوداً على الخادم. حُدّثت القائمة؛ اختر كابتناً آخر.';
  if (f.kind === 'not_found') return 'لم يعد هذا الطلب موجوداً. حدّث قائمة التوزيع.';
  if (f.kind === 'forbidden') return 'هذا الحساب لا يملك صلاحية التوزيع.';
  return writeFailureMessage(f);
}

/**
 * «عرض خاص» on the live `/admin/dispatch` (Slice C1, D-A117): choose one Captain from the server's
 * candidate list, review, then confirm one `POST /admin/orders/{orderRef}/private-offer`.
 *
 * - The list is paged and searched on the server (ten Captains, eligible then nearest first, D-A119). The choice
 *   is kept while browsing other pages and is named when it is not on the page shown.
 * - Eligibility and its reasons come from the server; an ineligible Captain cannot be chosen, and
 *   the server re-checks the chosen one under its order lock anyway.
 * - The `Idempotency-Key` and the exact body are kept until the answer is known (`useWriteAttempt`).
 *   A lost answer locks the choice and «إعادة المحاولة» sends the same key, so the order is never
 *   offered twice. While a request runs, the confirm button is busy, so a double click sends nothing more.
 * - Success comes only from the server's answer: the order's new queue row is handed to the page
 *   (`onOffered`) so that row is refreshed at once. A refusal says why, and either re-reads the
 *   candidates (`captain_not_eligible`) or asks the page to re-read the queue (`order_not_dispatchable`).
 */
export function LivePrivateOfferDialog({
  order,
  onClose,
  onOffered,
  onQueueStale,
}: {
  order: QueueOrderView;
  onClose: () => void;
  onOffered: (row: QueueOrderView) => void;
  onQueueStale: () => void;
}) {
  const backend = useBackend()!;
  const port = backend.adminDispatch;
  const [page, setPage] = useState(1);
  const search = useSearchTerm({ onApply: () => setPage(1) });
  const q = search.term;
  const read = useAdminRead((signal) => port.candidates(order.orderNumber, { q: q || undefined, page }, signal), `${order.orderId}:${page}:${q}`, order.orderId);
  const attempt = useWriteAttempt<OfferBody>();
  const [selected, setSelected] = useState<OfferCandidateView | null>(null);
  const [step, setStep] = useState<'choose' | 'review'>('choose');
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [orderGone, setOrderGone] = useState(false);

  const pendingBody = attempt.unresolved();
  const locked = pendingBody !== null;
  const data = read.state.status === 'ok' ? read.state.value : null;
  usePageClamp(data, page, setPage);

  const close = () => {
    if (saving) return;
    attempt.reset();
    onClose();
  };

  const confirm = async () => {
    if (saving) return;
    const body = pendingBody ?? (selected ? { orderRef: order.orderNumber, captainUserId: selected.captainUserId } : null);
    if (!body) return;
    setSaving(true);
    setFailure(null);
    const out = await attempt.run(body, (b, key) => port.privateOffer(b.orderRef, b.captainUserId, key));
    setSaving(false);
    if (out.ok) {
      toast.success('أُرسل العرض الخاص', { description: `${order.orderNumber}: ${out.value.openOffer?.captainName ?? selected?.fullName ?? ''} — صالح لمدة دقيقتين` });
      attempt.reset();
      onOffered(out.value);
      onClose();
      return;
    }
    const f = out.failure;
    if (f.kind === 'session') void backend.client.signOut();
    setFailure(failureMessage(f));
    if (f.kind === 'captain_not_eligible' || f.kind === 'invalid') {
      setSelected(null);
      setStep('choose');
      read.reload(true);
    }
    if (f.kind === 'order_not_dispatchable' || f.kind === 'not_found') {
      setOrderGone(true);
      onQueueStale();
    }
  };

  const chosenName = selected?.fullName ?? data?.candidates.find((c) => c.captainUserId === pendingBody?.captainUserId)?.fullName ?? '';
  const reviewing = step === 'review' || locked;

  return (
    <Dialog
      open
      onClose={close}
      size="lg"
      title={`عرض خاص — ${order.orderNumber}`}
      description={`${order.storeName} ← ${order.destinationLabel} · أجرة التوصيل ${formatMoney(order.fee)}`}
      footer={
        reviewing ? (
          <>
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => (locked ? close() : setStep('choose'))} disabled={saving}>{locked ? 'إغلاق' : 'رجوع'}</Button>
            <Button variant="primary" className="flex-1 sm:flex-none" icon={<Send className="h-4 w-4" />} onClick={() => void confirm()} loading={saving} disabled={orderGone}>
              {locked ? 'إعادة المحاولة' : 'تأكيد إرسال العرض'}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={close}>إلغاء</Button>
            <Button variant="primary" className="flex-1 sm:flex-none" onClick={() => { setFailure(null); setStep('review'); }} disabled={!selected || !data?.offerable || orderGone}>مراجعة العرض</Button>
          </>
        )
      }
    >
      {reviewing ? (
        <div className="space-y-3 text-sm">
          <p className="rounded-xl bg-cream px-4 py-3">
            سيُعرض الطلب <span dir="ltr" className="font-mono font-bold">{order.orderNumber}</span> على الكابتن <strong>{chosenName}</strong> وحده لمدة دقيقتين بتوقيت الخادم. لا يُسند الطلب إلا إذا قبله الكابتن من تطبيقه.
          </p>
          {!locked && <p className="text-ink-soft">يتحقق الخادم من أهلية الكابتن مرة أخرى عند الإرسال.</p>}
        </div>
      ) : (
        <>
          <SearchField className="mb-3" label="بحث عن كابتن" placeholder="الاسم، اسم المستخدم أو رقم الهاتف" maxLength={100} value={search.text} onChange={(e) => search.setText(e.target.value)} />
          <CandidateList read={read} searching={q !== ''} selected={selected} onSelect={(c) => { setSelected(c); setFailure(null); }} onPage={setPage} />
        </>
      )}
      {failure && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{failure}</p>}
    </Dialog>
  );
}

function CandidateList({
  read,
  searching,
  selected,
  onSelect,
  onPage,
}: {
  read: ReturnType<typeof useAdminRead<OfferCandidatesView>>;
  selected: OfferCandidateView | null;
  onSelect: (c: OfferCandidateView) => void;
  searching: boolean;
  onPage: (page: number) => void;
}) {
  if (read.state.status === 'loading') return <p role="status" className="py-6 text-center text-sm text-ink-muted">جارٍ تحميل الكباتن…</p>;
  if (read.state.status === 'failed') {
    return (
      <div role="alert" className="space-y-3 py-4 text-center text-sm">
        <p>تعذّر تحميل الكباتن. {readFailureMessage(read.state.failure)}</p>
        <Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={() => read.reload()}>إعادة المحاولة</Button>
      </div>
    );
  }
  const { candidates, offerable, page, pageSize, total, eligibleTotal } = read.state.value;
  if (!offerable) return <p role="note" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">لم يعد الطلب بانتظار التوزيع، فلا يمكن إرسال عرض جديد الآن.</p>;
  if (candidates.length === 0) return <p className="py-6 text-center text-sm text-ink-muted">{searching ? 'لا يوجد كابتن مطابق للبحث.' : 'لا يوجد كباتن مسجّلون بعد.'}</p>;
  return (
    <fieldset aria-busy={read.busy || undefined}>
      <legend className="mb-2 text-sm text-ink-soft">
        اختر كابتناً مؤهلاً ({eligibleTotal} من {total}). الأهلية وأسبابها من الخادم.
      </legend>
      {selected && !candidates.some((c) => c.captainUserId === selected.captainUserId) && (
        <p role="status" className="mb-2 rounded-xl bg-secondary-50 px-3 py-2 text-sm text-secondary">الكابتن المختار: <strong>{selected.fullName}</strong></p>
      )}
      <ul className="max-h-[50dvh] space-y-2 overflow-y-auto">
        {candidates.map((c) => {
          const id = `candidate-${c.captainUserId}`;
          const distance = distanceText(c.distanceMeters);
          return (
            <li key={c.captainUserId}>
              <label
                htmlFor={id}
                className={cn(
                  'flex items-start gap-3 rounded-xl border px-3 py-2.5',
                  c.eligible ? 'cursor-pointer border-cream-deep hover:bg-cream' : 'cursor-not-allowed border-cream-deep bg-cream/60 text-ink-soft',
                  selected?.captainUserId === c.captainUserId && 'border-secondary-400 bg-secondary-50',
                )}
              >
                <input
                  id={id}
                  type="radio"
                  name="offer-captain"
                  className="mt-1"
                  disabled={!c.eligible}
                  checked={selected?.captainUserId === c.captainUserId}
                  onChange={() => onSelect(c)}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-bold">{c.fullName}</span>
                    <span dir="ltr" className="text-xs text-ink-muted">{c.username}</span>
                    {c.eligible ? <Badge tone="success">مؤهل</Badge> : <Badge tone="neutral">غير مؤهل</Badge>}
                  </span>
                  <span className="mt-1 block text-xs text-ink-soft">
                    {[distance, c.locationAgeSeconds !== null ? `آخر موقع قبل ${c.locationAgeSeconds} ث` : null].filter(Boolean).join(' · ') || 'لا يوجد موقع حديث'}
                  </span>
                  {!c.eligible && (
                    <span className="mt-1 block text-xs">
                      {c.reasons.map(eligibilityReasonLabel).join('، ')}
                    </span>
                  )}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <TablePagination label="صفحات الكباتن" page={page} total={total} pageSize={pageSize} onPageChange={onPage} />
    </fieldset>
  );
}
