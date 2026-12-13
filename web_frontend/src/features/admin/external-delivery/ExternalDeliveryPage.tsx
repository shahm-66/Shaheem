import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AdminMerchantView, ExternalOrderDraft, ExternalOrderReceipt, OrderableAreaView } from '@/application/adminMerchants';
import { merchantBlocker, validateExternalDraft, type ExternalDeliveryDraft, type ExternalDraftErrors } from '@/application/externalDelivery';
import { useBackend } from '@/app/backend';
import { REAL_ADMIN } from '@/app/routes';
import { formatMoney } from '@/domain/money';
import { normalizePhone } from '@/domain/phone';
import { Button, Card, ConfirmDialog, Field, FormSection, PageHeader } from '@/shared/components/ui';
import { fieldMessageId } from '@/shared/components/ui/Field';
import { formatDateTime } from '@/shared/lib/format';
import { CustomerSection } from './CustomerSection';
import { DestinationSection } from './DestinationSection';
import { ExternalOrderReview } from './ExternalOrderReview';
import { MerchantCombobox } from './MerchantCombobox';
import { OrderableAreaPicker } from './OrderableAreaPicker';
import { useExternalOrderForm } from './useExternalOrderForm';

const EMPTY_DRAFT: ExternalDeliveryDraft = { destination: null, buildingDetails: '', areaId: '', zoneConfirmed: false, customerPhone: '', notes: '' };
const QUOTE_WAIT = 'انتظر سعر التوصيل للمنطقة أو أعد طلبه.';

/**
 * «طلب كابتن خارجي» on the real API (R7, D-A114/D-A116): the Admin creates an immediate order on a
 * registered branch's behalf. The branch's pickup and the server's quote for the chosen area are used;
 * the order enters the shared distribution queue. While a sent order's outcome is unknown the form is
 * locked and only the same request can be retried (`useExternalOrderForm`).
 */
export default function ExternalDeliveryPage() {
  const backend = useBackend()!;
  const port = backend.adminMerchants;
  const signOut = useCallback(() => { void backend.client.signOut(); }, [backend]);
  const flow = useExternalOrderForm(port, signOut);
  const [merchant, setMerchant] = useState<AdminMerchantView | null>(null);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [checkTick, setCheckTick] = useState(0);
  const [serverErrors, setServerErrors] = useState<ExternalDraftErrors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [review, setReview] = useState<ExternalOrderDraft | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [created, setCreated] = useState<ExternalOrderReceipt | null>(null);
  const form = useRef<HTMLFormElement>(null);
  // Kept apart from the list: the choice stays while the Admin searches or pages through other areas.
  const [area, setArea] = useState<OrderableAreaView | null>(null);
  const [areasVersion, setAreasVersion] = useState(0);
  const confirmationId = useId();
  const merchantId = merchant?.merchantId ?? '';
  const blocker = merchant ? merchantBlocker(merchant) : null;
  const eligible = !!merchantId && !blocker;
  const quote = flow.quote.status === 'ok' && flow.quote.quote.areaId === draft.areaId ? flow.quote.quote : null;
  const errors: ExternalDraftErrors = { ...serverErrors };
  if (checkTick) {
    Object.assign(errors, validateExternalDraft(draft, merchant, area));
    if (!errors.areaId && !quote) errors.areaId = QUOTE_WAIT;
  }
  const { requestQuote, clearQuote, locked } = flow;

  useEffect(() => {
    if (checkTick) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [checkTick]);

  // The quote follows the chosen branch and area; never while a sent order's outcome is unknown.
  useEffect(() => {
    if (locked) return;
    if (eligible && draft.areaId) void requestQuote(merchantId, draft.areaId);
    else clearQuote();
  }, [eligible, merchantId, draft.areaId, locked, requestQuote, clearQuote]);

  const update = (patch: Partial<ExternalDeliveryDraft>) => {
    if (locked) return;
    setDraft((current) => ({ ...current, ...patch }));
    setCheckTick(0);
    setServerErrors({});
    setNotice(null);
  };

  const chooseArea = (choice: OrderableAreaView | null) => {
    if (locked) return;
    setArea(choice);
    update({ areaId: choice?.areaId ?? '', zoneConfirmed: false });
  };

  /** The exact payload: trimmed text, blank as null, the normalized phone, coordinates from the chosen point. */
  const payload = (): ExternalOrderDraft | null => {
    if (!merchant || !quote || !draft.destination) return null;
    const blank = (v: string) => v.trim() || null;
    return {
      merchantId: merchant.merchantId, quoteId: quote.quoteId, areaId: quote.areaId,
      lat: draft.destination.position.lat, lng: draft.destination.position.lng,
      addressText: blank(draft.destination.address), placeId: draft.destination.placeId?.trim() || null,
      buildingDetails: blank(draft.buildingDetails), customerPhone: draft.customerPhone.trim() ? normalizePhone(draft.customerPhone) : null,
      deliveryNotes: blank(draft.notes),
    };
  };

  const openReview = async () => {
    if (locked) { setReviewError(null); setReview(flow.pending()); return; }
    setCheckTick((n) => n + 1);
    if (Object.keys(validateExternalDraft(draft, merchant, area)).length > 0 || !quote) return;
    if (Date.now() >= quote.expiresAt) {
      // The fee shown is no longer held: fetch a new quote and let the Admin see it before confirming.
      await requestQuote(merchantId, draft.areaId, quote.fee);
      setNotice('انتهت صلاحية سعر التوصيل وطُلب سعر جديد. راجعه ثم أنشئ الطلب.');
      return;
    }
    setReviewError(null);
    setReview(payload());
  };

  const confirm = async () => {
    if (!review) return true;
    const outcome = await flow.submit(review);
    if (outcome.kind === 'created') { setCreated(outcome.receipt); return true; }
    if (outcome.kind === 'unknown') { setReviewError(outcome.message); return false; }
    if (outcome.reloadAreas) {
      // The branch or the area stopped taking orders: choose again from a fresh list, with a new quote.
      setArea(null);
      setDraft((current) => ({ ...current, areaId: '', zoneConfirmed: false }));
      setAreasVersion((n) => n + 1);
    }
    setServerErrors(outcome.fields);
    setNotice(outcome.message);
    return true;
  };

  const startOver = () => {
    flow.reset();
    setCreated(null);
    setMerchant(null);
    setArea(null);
    setDraft(EMPTY_DRAFT);
    setCheckTick(0);
    setServerErrors({});
    setNotice(null);
  };

  if (created) {
    return (
      <>
        <PageHeader title="طلب كابتن خارجي" />
        <Card className="max-w-xl space-y-3 p-5">
          <p role="status" className="font-bold text-secondary">أُنشئ الطلب <span dir="ltr" className="font-mono">{created.orderNumber}</span> باسم {merchant?.storeName}.</p>
          <p className="text-sm">{created.dispatchState === 'queued' ? 'الطلب في قائمة التوزيع بانتظار كابتن.' : 'الطلب محفوظ، والتوزيع غير متاح بعد.'} لم يقبله أي كابتن بعد.</p>
          <p className="text-sm">{created.destinationLabel} · أجرة التوصيل {formatMoney(created.fee)}</p>
          <div className="flex flex-wrap gap-3">
            <Button onClick={startOver}>طلب خارجي جديد</Button>
            <Link to={REAL_ADMIN} className="self-center text-sm font-bold text-primary underline">رجوع إلى لوحة التحكم</Link>
          </div>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader title="طلب كابتن خارجي" description="أنشئ طلباً فورياً باسم فرع مسجّل: يُستلم من موقع الفرع، وأجرة التوصيل هي سعر الفرع للمنطقة المختارة، ثم يدخل قائمة التوزيع." />
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,20rem)]">
        <Card className="min-w-0 p-4 sm:p-5">
          <form ref={form} aria-label="طلب كابتن خارجي" noValidate onSubmit={(e) => e.preventDefault()} className="space-y-6">
            {locked && <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">تعذّر التأكد من إنشاء الطلب. النموذج مقفل حتى تُعرف النتيجة: «إعادة المحاولة» ترسل الطلب نفسه فلا يتكرر.</p>}
            {notice && !locked && <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">{notice}</p>}
            <fieldset disabled={locked} className="m-0 min-w-0 space-y-6 border-0 p-0">
            <FormSection title="التاجر ونقطة الاستلام">
              <MerchantCombobox
                merchant={merchant}
                error={errors.merchantId}
                onChoose={(choice) => { if (locked) return; setMerchant(choice); chooseArea(null); }}
              />
              {merchant && (
                <div className="rounded-xl bg-cream px-3 py-2 text-sm">
                  <p className="font-bold">{merchant.storeName}</p>
                  <p>{merchant.pickupAreaLabel ?? 'موقع الاستلام غير محدد'}</p>
                  {blocker && (
                    <p role="alert" className="text-amber-800">{blocker}. <Link to={`${REAL_ADMIN}/merchants`} className="underline">إدارة التجار</Link></p>
                  )}
                </div>
              )}
            </FormSection>
            <DestinationSection
              destination={draft.destination}
              buildingDetails={draft.buildingDetails}
              errors={errors}
              onDestination={(destination) => update({ destination, zoneConfirmed: false })}
              onAddress={(position, address) => {
                if (locked) return;
                setDraft((current) => current.destination?.position === position
                  ? { ...current, destination: { ...current.destination, address } } : current);
              }}
              onBuilding={(buildingDetails) => update({ buildingDetails })}
              addressLookup={backend.pointAddress}
              branchId={merchantId}
              locked={locked}
            />
            <FormSection title="مراجعة منطقة التوصيل">
              {!eligible ? <p className="text-sm text-ink-muted">اختر تاجراً له موقع استلام متاح.</p> :
                (
                  <>
                    <OrderableAreaPicker key={`${merchantId}:${areasVersion}`} merchantId={merchantId} selected={area} onChoose={chooseArea} error={errors.areaId} />
                    <Field label="تأكيد المراجعة" htmlFor={confirmationId} error={errors.zoneConfirmed}>
                      <label className="flex min-h-11 items-center gap-2 text-sm">
                        <input id={confirmationId} type="checkbox" className="h-4 w-4 accent-primary" checked={draft.zoneConfirmed} disabled={!area || !draft.destination}
                          aria-invalid={!!errors.zoneConfirmed} aria-describedby={errors.zoneConfirmed ? fieldMessageId(confirmationId) : undefined} onChange={(e) => update({ zoneConfirmed: e.target.checked })} />
                        راجعت موقع العميل وأؤكد المنطقة المختارة
                      </label>
                    </Field>
                    <p className="text-xs text-ink-muted">تُراجع المنطقة يدوياً من الإدارة.</p>
                    {flow.quote.status === 'loading' && <p role="status" className="text-sm">جارٍ طلب سعر التوصيل…</p>}
                    {flow.quote.status === 'failed' && (
                      <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-800">
                        {flow.quote.message}
                        <Button variant="ghost" size="sm" onClick={() => void requestQuote(merchantId, draft.areaId)}>إعادة طلب السعر</Button>
                      </div>
                    )}
                    {flow.quote.status === 'ok' && flow.quote.changedFrom !== undefined && (
                      <p role="status" className="text-sm text-amber-800">تغيّر سعر التوصيل من {formatMoney(flow.quote.changedFrom)} إلى {formatMoney(flow.quote.quote.fee)}.</p>
                    )}
                  </>
                )}
            </FormSection>
            <CustomerSection customerPhone={draft.customerPhone} notes={draft.notes} errors={errors}
              onPhone={(customerPhone) => update({ customerPhone })} onNotes={(notes) => update({ notes })} />
            </fieldset>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => void openReview()}>{locked ? 'إعادة المحاولة' : 'مراجعة وإنشاء الطلب'}</Button>
              <Link to={REAL_ADMIN} className="text-sm font-bold text-primary underline">رجوع إلى لوحة التحكم</Link>
            </div>
          </form>
        </Card>
        <Card className="min-w-0 break-words p-4">
          <h2 className="mb-3 font-bold">ملخص التوصيل</h2>
          <dl className="grid gap-3 text-sm">
            <div><dt className="font-bold">التاجر</dt><dd>{merchant?.storeName ?? 'غير محدد'}</dd></div>
            <div><dt className="font-bold">موقع العميل</dt><dd>{draft.destination?.address || (draft.destination ? 'نقطة محددة على الخريطة' : 'غير محدد')}</dd></div>
            <div><dt className="font-bold">المنطقة</dt><dd>{area?.label ?? 'غير محددة'}</dd></div>
            <div>
              <dt className="font-bold">أجرة التوصيل</dt>
              <dd>{quote ? <>{formatMoney(quote.fee)} <span className="text-xs text-ink-muted">(محجوزة حتى <span className="whitespace-nowrap">{formatDateTime(quote.expiresAt)}</span>)</span></> : '—'}</dd>
            </div>
            <div><dt className="font-bold">عمولة شهم ومستحق الكابتن</dt><dd>بانتظار ربط خدمة العمولة</dd></div>
            <div><dt className="font-bold">دافع أجرة التوصيل ومستلمها</dt><dd>لم يُحدَّد بعد</dd></div>
          </dl>
        </Card>
      </div>
      <ConfirmDialog
        open={!!review}
        onClose={() => { setReview(null); setReviewError(null); }}
        onConfirm={confirm}
        title="إنشاء طلب كابتن خارجي؟"
        confirmLabel={locked ? 'إعادة المحاولة' : 'إنشاء الطلب'}
      >
        {review && merchant && quote && <ExternalOrderReview storeName={merchant.storeName} draft={review} quote={quote} error={reviewError} />}
      </ConfirmDialog>
    </>
  );
}
