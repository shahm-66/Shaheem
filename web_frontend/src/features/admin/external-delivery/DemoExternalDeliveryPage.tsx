import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useAppStore } from '@/app/state';
import { DEMO_ADMIN } from '@/app/routes';
import { DELIVERY_NOTES_MAX, DELIVERY_NOTES_TOO_LONG, externalDestinationError, type DestinationPoint, type ExternalDraftErrors } from '@/application/externalDelivery';
import { merchantZoneOptions } from '@/application/queries';
import { isValidLatLng } from '@/domain/geo';
import { formatMoney } from '@/domain/money';
import { CUSTOMER_PHONE_ERROR, isValidOptionalPhone } from '@/domain/phone';
import type { LatLng, Merchant } from '@/domain/types';
import { reportResult } from '@/shared/components/toast';
import { Button, Card, ConfirmDialog, Field, FormSection, Input, OpenDecision, PageHeader, Select } from '@/shared/components/ui';
import { CUSTOMER_POINT_LABELS, PickupPointPicker } from '../merchants/PickupPointPicker';
import { CustomerSection } from './CustomerSection';

interface Draft {
  merchantId: string;
  point: LatLng | null;
  address: string;
  buildingDetails: string;
  areaId: string;
  zoneConfirmed: boolean;
  customerPhone: string;
  notes: string;
}

const EMPTY: Draft = { merchantId: '', point: null, address: '', buildingDetails: '', areaId: '', zoneConfirmed: false, customerPhone: '', notes: '' };

/** Why the demo store would refuse an order for this branch, or null (D-A114 R3). */
function demoMerchantBlocker(m: Merchant): string | null {
  if (m.status !== 'active') return 'استقبال الطلبات موقوف';
  if (!isValidLatLng(m.pickup) || (m.pickup.lat === 0 && m.pickup.lng === 0)) return 'نقطة الاستلام غير صالحة';
  return null;
}

/**
 * Demo «طلب كابتن خارجي» (D-A114; demo parity, D-A115). The Admin creates an **immediate** demo
 * order on behalf of one Merchant branch:
 * - pickup = the branch's stored point;
 * - area required, fee = the branch's price for that area (D-A94/D-A95);
 * - exact customer point from a search result or a map tap (Google with a key, otherwise OpenStreetMap);
 * - optional phone and notes.
 * `createExternalOrder` sends it to the normal demo dispatch: it shows in the Distribution Center and
 * a Captain can accept it in the simulator, where the commission is snapshotted at acceptance (D-A84).
 * Demo route only: it never links to `/admin`.
 */
export function DemoExternalDeliveryPage() {
  const navigate = useNavigate();
  const merchants = useAppStore((s) => s.merchants);
  const areas = useAppStore((s) => s.areas);
  const prices = useAppStore((s) => s.prices);
  const coverage = useAppStore((s) => s.coverage);
  const createExternalOrder = useAppStore((s) => s.createExternalOrder);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [errors, setErrors] = useState<ExternalDraftErrors>({});
  const [reviewing, setReviewing] = useState(false);

  const merchant = merchants.find((m) => m.id === draft.merchantId) ?? null;
  const blocker = merchant ? demoMerchantBlocker(merchant) : null;
  const options = useMemo(
    () => (merchant && !blocker ? merchantZoneOptions({ areas, prices, coverage }, merchant.id) : []),
    [merchant, blocker, areas, prices, coverage],
  );
  const option = options.find((o) => o.area.id === draft.areaId);
  const destination: DestinationPoint | null = draft.point ? { position: draft.point, address: draft.address, placeId: null } : null;
  const update = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const validate = (): ExternalDraftErrors => {
    const next: ExternalDraftErrors = {};
    if (!merchant) next.merchantId = 'اختر التاجر.';
    else if (blocker) next.merchantId = blocker;
    const destinationError = externalDestinationError(destination, draft.buildingDetails);
    if (destinationError) next[destinationError.field] = destinationError.message;
    if (!option) next.areaId = 'اختر منطقة مغطاة ومُسعّرة.';
    else if (!draft.zoneConfirmed) next.zoneConfirmed = 'أكّد مراجعتك للمنطقة.';
    if (!isValidOptionalPhone(draft.customerPhone)) next.customerPhone = CUSTOMER_PHONE_ERROR;
    if (draft.notes.length > DELIVERY_NOTES_MAX) next.notes = DELIVERY_NOTES_TOO_LONG;
    return next;
  };

  const openReview = () => {
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length === 0) setReviewing(true);
  };

  const create = () => {
    if (!merchant || !option) return false;
    const result = createExternalOrder(merchant.id, {
      areaId: option.area.id,
      destination,
      buildingDetails: draft.buildingDetails,
      zoneConfirmed: draft.zoneConfirmed,
      customerPhone: draft.customerPhone,
      deliveryNotes: draft.notes,
      expectedFee: option.price,
    });
    if (!reportResult(result, result.ok ? `تم إنشاء الطلب ${result.value.reference} — بانتظار التوزيع` : undefined)) return false;
    setDraft(EMPTY);
    navigate(`${DEMO_ADMIN}/dispatch`);
    return true;
  };

  return (
    <>
      <PageHeader
        title="طلب كابتن خارجي"
        description="النسخة التجريبية: أنشئ طلب توصيل نيابةً عن تاجر مسجّل (طلب عبر واتساب أو الهاتف). يُرسل الطلب للتوزيع مثل أي طلب."
        actions={(
          <Link to={`${DEMO_ADMIN}/orders`} className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-bold text-ink-soft hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300">
            <ArrowRight className="h-4 w-4" aria-hidden /> العودة إلى الطلبات
          </Link>
        )}
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="p-4 sm:p-6">
          <form aria-label="طلب كابتن خارجي" noValidate onSubmit={(e) => { e.preventDefault(); openReview(); }} className="space-y-6">
            <FormSection title="التاجر ونقطة الاستلام">
              <Field label="التاجر" required htmlFor="ext-merchant" error={errors.merchantId}>
                <Select
                  id="ext-merchant"
                  value={draft.merchantId}
                  aria-invalid={!!errors.merchantId}
                  onChange={(e) => update({ merchantId: e.target.value, areaId: '', zoneConfirmed: false })}
                >
                  <option value="">اختر التاجر</option>
                  {merchants.map((m) => {
                    const reason = demoMerchantBlocker(m);
                    return <option key={m.id} value={m.id} disabled={!!reason}>{reason ? `${m.businessName} (${reason})` : m.businessName}</option>;
                  })}
                </Select>
              </Field>
              {merchant && !blocker && <p className="text-sm text-ink-muted">نقطة الاستلام: {merchant.address}</p>}
            </FormSection>

            <FormSection title="موقع العميل">
              <Field label="موقع العميل على الخريطة" required error={errors.destination} hint="اختر نتيجة من البحث أو اضغط على الخريطة؛ لا يُخمَّن الموقع من النص.">
                <div className="space-y-2" data-invalid={!!errors.destination}>
                  <PickupPointPicker
                    value={draft.point}
                    labels={CUSTOMER_POINT_LABELS}
                    fallbackName="نقطة محددة على الخريطة"
                    onChange={(point) => update({ point, zoneConfirmed: false })}
                    onAddress={(address) => update({ address: address ?? '' })}
                  />
                </div>
              </Field>
              <Field label="تفاصيل البناية" error={errors.buildingDetails} hint="اسم أو رقم البناية، الطابق، الشقة أو علامة قريبة. مطلوبة إن لم يُعرف عنوان الموقع.">
                <Input value={draft.buildingDetails} maxLength={500} onChange={(e) => update({ buildingDetails: e.target.value })} aria-invalid={!!errors.buildingDetails} />
              </Field>
            </FormSection>

            <FormSection title="منطقة التوصيل">
              {!merchant || blocker ? (
                <p className="text-sm text-ink-muted">اختر تاجراً له موقع استلام متاح.</p>
              ) : options.length === 0 ? (
                <p role="status" className="text-sm">لا توجد مناطق مغطاة بأسعار مفعّلة لهذا التاجر.</p>
              ) : (
                <>
                  <Field label="منطقة التوصيل" required htmlFor="ext-area" error={errors.areaId} hint="الرسوم من سعر التاجر لهذه المنطقة، ولا تتغير بموقع العميل.">
                    <Select id="ext-area" value={draft.areaId} aria-invalid={!!errors.areaId} onChange={(e) => update({ areaId: e.target.value, zoneConfirmed: false })}>
                      <option value="">اختر المنطقة</option>
                      {options.map((o) => <option key={o.area.id} value={o.area.id}>{o.label} — {formatMoney(o.price)}</option>)}
                    </Select>
                  </Field>
                  <Field label="تأكيد المراجعة" htmlFor="ext-zone" error={errors.zoneConfirmed}>
                    <label className="flex min-h-11 items-center gap-2 text-sm">
                      <input id="ext-zone" type="checkbox" className="h-4 w-4 accent-primary" checked={draft.zoneConfirmed} disabled={!option || !draft.point}
                        aria-invalid={!!errors.zoneConfirmed} onChange={(e) => update({ zoneConfirmed: e.target.checked })} />
                      راجعت موقع العميل وأؤكد المنطقة المختارة
                    </label>
                  </Field>
                </>
              )}
            </FormSection>

            <CustomerSection customerPhone={draft.customerPhone} notes={draft.notes} errors={errors}
              onPhone={(customerPhone) => update({ customerPhone })} onNotes={(notes) => update({ notes })} />

            <OpenDecision id="D-P59–D-P61">من يدفع الرسوم ويحصّلها، وما يراه الكابتن من موقع العميل وظهور الطلب للتاجر — قرارات مفتوحة؛ النسخة التجريبية تطبّق العمولة العادية ولا تعرض الموقع الدقيق للكابتن.</OpenDecision>
            <Button type="submit">مراجعة الطلب</Button>
          </form>
        </Card>
        <Card className="min-w-0 break-words p-4">
          <h2 className="mb-3 font-bold">ملخص التوصيل</h2>
          <dl className="grid gap-3 text-sm">
            <div><dt className="font-bold">التاجر</dt><dd>{merchant?.businessName ?? 'غير محدد'}</dd></div>
            <div><dt className="font-bold">موقع العميل</dt><dd>{draft.address || (draft.point ? 'نقطة محددة على الخريطة' : 'غير محدد')}</dd></div>
            <div><dt className="font-bold">المنطقة</dt><dd>{option?.label ?? 'غير محددة'}</dd></div>
            <div><dt className="font-bold">رسوم التوصيل</dt><dd>{option ? formatMoney(option.price) : '—'}</dd></div>
          </dl>
        </Card>
      </div>
      <ConfirmDialog
        open={reviewing}
        onClose={() => setReviewing(false)}
        onConfirm={create}
        title="مراجعة طلب الكابتن الخارجي"
        confirmLabel="إنشاء الطلب وإرساله للتوزيع"
        description="يُنشأ طلب فوري باسم التاجر ويدخل التوزيع مثل أي طلب. لا يعني ذلك أن كابتناً قبله."
      >
        <dl className="grid gap-2 text-sm">
          <div><dt className="font-bold">التاجر</dt><dd>{merchant?.businessName}</dd></div>
          <div><dt className="font-bold">المنطقة</dt><dd>{option?.label}</dd></div>
          <div><dt className="font-bold">رسوم التوصيل</dt><dd>{option ? formatMoney(option.price) : ''}</dd></div>
          <div><dt className="font-bold">موقع العميل</dt><dd>{[draft.address, draft.buildingDetails].filter((t) => t.trim()).join('، ') || 'نقطة على الخريطة'}</dd></div>
        </dl>
      </ConfirmDialog>
    </>
  );
}
