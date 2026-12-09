<<<<<<< HEAD
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useBackend } from '@/app/backend';
import { PageHeader } from '@/shared/components/ui';
import { BackendAdminGate } from '../backend/BackendAdminGate';
import { ExternalDeliveryForm } from './ExternalDeliveryForm';

/**
 * «إنشاء توصيل خارجي» (owner, 2026-12-07): an Admin opens a delivery on behalf of a registered
 * Merchant who asked over WhatsApp or another channel. With the SHAHM API configured, the screen
 * sits behind the real Admin session like other server screens; without it, the form is still shown
 * for review with empty, clearly labelled reads — never sample Merchants.
 */
export function ExternalDeliveryPage() {
  const backend = useBackend();
  return (
    <>
      <PageHeader
        title="إنشاء توصيل خارجي"
        description="إنشاء طلب توصيل نيابةً عن تاجر مسجّل تواصل عبر واتساب أو قناة أخرى."
        actions={
          <Link to="/admin/orders" className="inline-flex items-center gap-2 rounded-xl px-3 text-sm font-bold text-ink-soft hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300">
            <ArrowRight className="h-4 w-4" aria-hidden />
            العودة إلى الطلبات
          </Link>
        }
      />
      {backend ? (
        <BackendAdminGate purpose="صفحة التوصيل الخارجي">{(b) => <ExternalDeliveryForm port={b.merchantDirectory ?? null} />}</BackendAdminGate>
      ) : (
        <ExternalDeliveryForm port={null} />
      )}
=======
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AdminMerchantView } from '@/application/adminMerchants';
import { merchantBlocker, validateExternalDraft, type ExternalDeliveryDraft } from '@/application/externalDelivery';
import { useBackend } from '@/app/backend';
import { REAL_ADMIN } from '@/app/routes';
import { formatMoney } from '@/domain/money';
import { Button, Card, Field, FormSection, PageHeader, Select } from '@/shared/components/ui';
import { fieldMessageId } from '@/shared/components/ui/Field';
import { readFailureMessage } from '../live/merchants/messages';
import { useAdminRead } from '../live/merchants/useAdminRead';
import { CustomerSection } from './CustomerSection';
import { DestinationSection } from './DestinationSection';
import { MerchantCombobox } from './MerchantCombobox';

const EMPTY_DRAFT: ExternalDeliveryDraft = { destination: null, buildingDetails: '', areaId: '', zoneConfirmed: false, customerPhone: '', notes: '' };

/** Review-only view for an Admin who is preparing a request on behalf of a registered branch. */
export default function ExternalDeliveryPage() {
  const port = useBackend()!.adminMerchants;
  const [merchant, setMerchant] = useState<AdminMerchantView | null>(null);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [checkTick, setCheckTick] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const areaId = useId();
  const unavailableId = useId();
  const confirmationId = useId();
  const merchantId = merchant?.merchantId ?? '';
  const blocker = merchant ? merchantBlocker(merchant) : null;
  const eligible = !!merchantId && !blocker;
  const { state: prices, reload } = useAdminRead(async () => {
    if (!eligible) return { ok: true as const, value: { merchantId, rows: [] } };
    const result = await port.pricing(merchantId);
    return result.ok ? { ok: true as const, value: { merchantId, rows: result.value.rows } } : result;
  }, eligible ? merchantId : '');
  const rows = prices.status === 'ok' && prices.value.merchantId === merchantId && eligible ? prices.value.rows : [];
  const options = rows.filter((row) => row.orderable && row.fee !== null);
  const area = options.find((row) => row.areaId === draft.areaId);
  const errors = checkTick ? validateExternalDraft(draft, merchant, area) : {};
  const complete = checkTick > 0 && Object.keys(errors).length === 0;

  useEffect(() => {
    if (checkTick) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [checkTick]);

  const update = (patch: Partial<ExternalDeliveryDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setCheckTick(0);
  };

  return (
    <>
      <PageHeader title="معاينة التوصيل الخارجي" description="راجع فرع التاجر وموقع العميل ومنطقة التوصيل قبل إتاحة إرسال الطلب." />
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,20rem)]">
        <Card className="min-w-0 p-4 sm:p-5">
          <form ref={form} aria-label="معاينة التوصيل الخارجي" noValidate onSubmit={(e) => e.preventDefault()} className="space-y-6">
            <FormSection title="التاجر ونقطة الاستلام">
              <MerchantCombobox
                merchant={merchant}
                error={errors.merchantId}
                onChoose={(choice) => { setMerchant(choice); update({ areaId: '', zoneConfirmed: false }); }}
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
                setDraft((current) => current.destination?.position === position
                  ? { ...current, destination: { ...current.destination, address } } : current);
              }}
              onBuilding={(buildingDetails) => update({ buildingDetails })}
            />
            <FormSection title="مراجعة منطقة التوصيل">
              {!eligible ? <p className="text-sm text-ink-muted">اختر تاجراً له موقع استلام متاح.</p> :
                prices.status === 'failed' ? (
                  <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-800">
                    {readFailureMessage(prices.failure)}
                    <Button variant="ghost" size="sm" onClick={() => reload()}>إعادة المحاولة</Button>
                  </div>
                ) : prices.status === 'loading' || prices.value.merchantId !== merchantId ? (
                  <p role="status" className="text-sm">جارٍ تحميل المناطق والأسعار…</p>
                ) : options.length === 0 ? (
                  <p role="status" className="text-sm">لا توجد مناطق مغطاة بأسعار مفعّلة لهذا التاجر.</p>
                ) : (
                  <>
                    <Field label="منطقة التوصيل" required htmlFor={areaId} error={errors.areaId}>
                      <Select id={areaId} value={draft.areaId} onChange={(e) => update({ areaId: e.target.value, zoneConfirmed: false })} aria-invalid={!!errors.areaId} aria-describedby={errors.areaId ? fieldMessageId(areaId) : undefined}>
                        <option value="">اختر المنطقة</option>
                        {options.map((row) => <option key={row.areaId} value={row.areaId}>{row.label}</option>)}
                      </Select>
                    </Field>
                    <Field label="تأكيد المراجعة" htmlFor={confirmationId} error={errors.zoneConfirmed}>
                      <label className="flex min-h-11 items-center gap-2 text-sm">
                        <input id={confirmationId} type="checkbox" className="h-4 w-4 accent-primary" checked={draft.zoneConfirmed} disabled={!area || !draft.destination}
                          aria-invalid={!!errors.zoneConfirmed} aria-describedby={errors.zoneConfirmed ? fieldMessageId(confirmationId) : undefined} onChange={(e) => update({ zoneConfirmed: e.target.checked })} />
                        راجعت موقع العميل وأؤكد المنطقة المختارة
                      </label>
                    </Field>
                    <p className="text-xs text-ink-muted">تُراجع المنطقة يدوياً من الإدارة.</p>
                  </>
                )}
            </FormSection>
            <CustomerSection customerPhone={draft.customerPhone} notes={draft.notes} errors={errors}
              onPhone={(customerPhone) => update({ customerPhone })} onNotes={(notes) => update({ notes })} />
            <p id={unavailableId} className="text-sm text-ink-muted">إنشاء الطلب وإرساله للتوزيع غير متاح في هذه المعاينة.</p>
            {complete && <p role="status" className="text-sm text-secondary">مدخلات المعاينة مكتملة.</p>}
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" onClick={() => setCheckTick((current) => current + 1)}>التحقق من المدخلات</Button>
              <Button disabled aria-describedby={unavailableId}>إنشاء الطلب وإرساله للتوزيع</Button>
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
            <div><dt className="font-bold">أجرة التوصيل المهيأة</dt><dd>{area?.fee != null ? formatMoney(area.fee) : '—'}</dd></div>
            <div><dt className="font-bold">عمولة شهم ومستحق الكابتن</dt><dd>بانتظار ربط خدمة العمولة</dd></div>
          </dl>
        </Card>
      </div>
>>>>>>> origin/merge/yousef-omar
    </>
  );
}
