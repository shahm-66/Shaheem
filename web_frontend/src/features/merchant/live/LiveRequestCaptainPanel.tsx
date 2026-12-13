import { useRef, type ReactNode } from 'react';
import { AlertTriangle, Info, Lock, MapPin, RotateCcw, Send } from 'lucide-react';
import type { MerchantOrderView } from '@/application/merchantPortal';
import { formatMoney } from '@/domain/money';
import { Button, Card, Field, Input, PhoneField, PHONE_HINT, Select, Textarea } from '@/shared/components/ui';
import { toast } from '@/shared/components/toast';
import { OrderReviewDialog } from '../request-captain/OrderReviewDialog';
import { useLiveMerchant } from './LiveMerchantContext';
import { blockerMessage, DISPATCH_BY_SHAHM_TEAM, merchantReadMessage, ORDER_OUTCOME_UNKNOWN_NOTICE } from './messages';
import { useLiveOrderForm } from './useLiveOrderForm';
import { useMerchantRead } from './useMerchantRead';

const FIELD_ID = { areaId: 'live-delivery-area', customerPhone: 'live-customer-phone', goodsTotal: 'live-goods-total' } as const;

/**
 * «طلب كابتن» on the real API (Slice B). Eligibility comes from `GET /merchant/destinations`; the fee
 * shown is the server's quote for the selected area, and that fee is charged while the quote is
 * valid even if an Admin changes the price meanwhile (owner decision 2026-12-06). Immediate orders
 * only. The order is stored on the server and waits until the SHAHM team offers it to a Captain
 * (Slice C1); the success message never implies that a Captain accepted. No step falls back to demo data.
 * While a sent order's outcome is unknown (lost answer) the form says so, and confirming reopens that
 * order's review to retry it unchanged instead of starting a second order (fix 2026-12-07).
 */
export function LiveRequestCaptainPanel({ onCreated }: { onCreated?: (order: MerchantOrderView) => void }) {
  const { backend, merchant, account } = useLiveMerchant();
  const { state, reload } = useMerchantRead(() => backend.merchant.destinations(), merchant.userId);
  const form = useLiveOrderForm(backend.merchant, {
    onCreated: (order) => {
      toast.success(`تم إنشاء الطلب ${order.orderNumber}`, { description: 'الطلب بانتظار التوزيع. لم يُسند إلى كابتن بعد.' });
      onCreated?.(order);
    },
    onDestinationsChanged: reload,
  });
  const formRef = useRef<HTMLFormElement>(null);
  const dispatchNoteId = 'live-dispatch-note';
  const { fields, errors, quote } = form;
  const destinations = state.status === 'ok' ? state.value.destinations : [];
  const fee = quote.status === 'ok' ? quote.quote.fee : null;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const invalid = form.openReview();
    if (invalid) formRef.current?.querySelector<HTMLElement>(`#${FIELD_ID[invalid]}`)?.focus();
  };

  return (
    <Card className="overflow-visible">
      <div className="border-b border-cream-dark px-5 py-4">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
          <Send className="h-5 w-5 text-primary" /> طلب كابتن
        </h2>
        <p className="flex items-center gap-1.5 text-sm text-ink-muted">
          <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden /> الاستلام من {account.storeName} · طلب فوري
        </p>
      </div>

      {state.status === 'loading' ? (
        <p role="status" className="px-5 py-8 text-center text-sm text-ink-muted">جارٍ تحميل مناطق التوصيل…</p>
      ) : state.status === 'failed' ? (
        <div className="space-y-3 px-5 py-5">
          <Notice tone="danger">{merchantReadMessage(state.failure)}</Notice>
          <Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={reload}>إعادة المحاولة</Button>
        </div>
      ) : (
        <form ref={formRef} noValidate onSubmit={submit}>
          {!state.value.orderingAvailable && (
            <div className="space-y-2 px-5 pt-5">
              {(state.value.blockers.length ? state.value.blockers : (['unknown'] as const)).map((b) => (
                <Notice key={b} tone="danger">{blockerMessage(b)}</Notice>
              ))}
            </div>
          )}
          <fieldset disabled={!state.value.orderingAvailable} className="space-y-4 px-5 py-5 disabled:opacity-60">
            <Field label="منطقة التوصيل" htmlFor={FIELD_ID.areaId} required error={errors.areaId} hint="الرسوم ثابتة لأي عنوان داخل المنطقة.">
              <Select id={FIELD_ID.areaId} value={fields.areaId} onChange={(e) => form.selectArea(e.target.value)} aria-invalid={!!errors.areaId}>
                <option value="">اختر منطقة التوصيل</option>
                {destinations.map((d) => (
                  <option key={d.areaId} value={d.areaId}>{d.label}</option>
                ))}
              </Select>
            </Field>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-3">
                <p className="flex items-center gap-1 text-sm text-ink-soft">
                  <Lock className="h-3.5 w-3.5" aria-hidden /> رسوم التوصيل{quote.status === 'ok' ? ` إلى ${quote.quote.label}` : ''}
                </p>
                <p className="text-lg font-extrabold text-ink" aria-live="polite">
                  {quote.status === 'loading' ? 'جارٍ احتساب الرسوم…' : fee !== null ? formatMoney(fee) : '—'}
                </p>
              </div>
              {quote.status === 'failed' ? (
                <Notice tone="danger">{quote.message}</Notice>
              ) : (
                <p className="text-xs text-ink-muted">
                  {fee !== null ? 'هذه الرسوم تُثبَّت على الطلب إذا أكدته خلال صلاحية العرض.' : 'اختر منطقة التوصيل لعرض الرسوم المحددة من شهم.'}
                </p>
              )}
            </div>
            <Field label="اسم العميل" htmlFor="live-customer-name" optional>
              <Input id="live-customer-name" autoComplete="off" maxLength={100} value={fields.customerName} onChange={(e) => form.set('customerName', e.target.value)} />
            </Field>
            <Field label="رقم هاتف العميل" htmlFor={FIELD_ID.customerPhone} optional error={errors.customerPhone} hint={PHONE_HINT}>
              <PhoneField id={FIELD_ID.customerPhone} value={fields.customerPhone} onChange={(v) => form.set('customerPhone', v)} onBlur={form.validatePhone} aria-invalid={!!errors.customerPhone} />
            </Field>
            <Field label="ملاحظات التوصيل" htmlFor="live-delivery-notes" optional hint="تعليمات للوصول إلى العميل، وليست تعليمات الاستلام من المتجر.">
              <Textarea id="live-delivery-notes" maxLength={500} value={fields.deliveryNotes} onChange={(e) => form.set('deliveryNotes', e.target.value)} />
            </Field>
            <Field label="مجموع الطلب" htmlFor={FIELD_ID.goodsTotal} optional error={errors.goodsTotal} hint="قيمة البضاعة بالدينار كما يدفعها العميل للكابتن. يظهر للكابتن المسند فقط ولا يؤثر على رسوم التوصيل.">
              <div className="relative">
                <Input
                  id={FIELD_ID.goodsTotal}
                  dir="ltr"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.000"
                  value={fields.goodsTotal}
                  onChange={(e) => form.set('goodsTotal', e.target.value)}
                  onBlur={form.validateGoods}
                  aria-invalid={!!errors.goodsTotal}
                  className="pl-12 rtl:text-right"
                />
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-bold text-ink-muted" aria-hidden>د.أ</span>
              </div>
            </Field>
            {form.unresolved && !form.review && (
              <div className="space-y-2">
                <Notice tone="danger">{ORDER_OUTCOME_UNKNOWN_NOTICE}</Notice>
                <Button type="button" variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={() => form.openReview()}>التحقق من الطلب السابق</Button>
              </div>
            )}
            <Notice tone="info" id={dispatchNoteId}>{DISPATCH_BY_SHAHM_TEAM}</Notice>
            <Button type="submit" size="lg" className="w-full" disabled={quote.status === 'loading'} aria-describedby={dispatchNoteId} icon={<Send className="h-4 w-4" />}>
              تأكيد طلب كابتن{fee !== null ? ` · ${formatMoney(fee)}` : ''}
            </Button>
          </fieldset>
        </form>
      )}

      <OrderReviewDialog
        review={form.review && {
          fee: form.review.quote.fee,
          requestType: 'immediate',
          changedFrom: form.review.changedFrom,
          orderTotal: form.review.draft.goodsAmount,
          outcomeUnknown: form.review.outcomeUnknown,
        }}
        details={{
          pickupName: account.storeName,
          pickupAddress: 'موقع الاستلام المسجّل لدى شهم',
          areaName: form.review?.quote.label ?? '',
          // The review shows the frozen payload that a confirm sends, not the live draft.
          customerName: form.review?.draft.customerName,
          customerPhone: form.review?.draft.customerPhone,
          deliveryNotes: form.review?.draft.deliveryNotes,
        }}
        submitting={form.submitting}
        error={form.submitError}
        onClose={form.closeReview}
        onConfirm={() => void form.confirm()}
      />
    </Card>
  );
}

function Notice({ tone, id, children }: { tone: 'danger' | 'info'; id?: string; children: ReactNode }) {
  const danger = tone === 'danger';
  return (
    <p
      id={id}
      role={danger ? 'alert' : undefined}
      className={danger ? 'flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800' : 'flex items-start gap-2 rounded-xl border border-cream-deep bg-cream p-3 text-sm text-ink-soft'}
    >
      {danger ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />} {children}
    </p>
  );
}
