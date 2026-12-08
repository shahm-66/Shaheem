import { RefreshCw, ShieldCheck } from 'lucide-react';
import { destinationBlocker, directoryFailureMessage, type ExternalDestinationOption, type ExternalDraftErrors } from '@/application/externalDelivery';
import { formatMoney } from '@/domain/money';
import { Badge, Button, Field, FormRow, FormSection, Select } from '@/shared/components/ui';
import type { DirectoryLoad } from './useExternalDeliveryDirectory';

interface Props {
  destinations: DirectoryLoad<ExternalDestinationOption[]>;
  merchantChosen: boolean;
  areaId: string;
  confirmed: boolean;
  errors: ExternalDraftErrors;
  onArea: (areaId: string) => void;
  onConfirm: (confirmed: boolean) => void;
  onBlur: (field: 'areaId' | 'zoneConfirmed') => void;
  onRetry: () => void;
}

/**
 * Section C: «مراجعة المنطقة من الإدارة» (D-A107, wording 2026-12-08). The Admin — never the
 * Merchant — compares the customer's map location with one of this Merchant's configured
 * destinations and confirms it. Areas have no boundaries (D-A94), so nothing is checked
 * geographically and the screen says so; the server re-checks eligibility and price on creation.
 */
export function ZoneReviewSection({ destinations, merchantChosen, areaId, confirmed, errors, onArea, onConfirm, onBlur, onRetry }: Props) {
  const rows = destinations.status === 'ready' ? destinations.value : [];
  const orderable = rows.filter((d) => d.orderable);
  const blocked = rows.filter((d) => !d.orderable);
  const chosen = rows.find((d) => d.areaId === areaId) ?? null;

  return (
    <FormSection title="ج. مراجعة المنطقة من الإدارة">
      <div className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
        <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden />
        <span>الإدارة وحدها تراجع منطقة العميل؛ التاجر لا يتحقق منها.</span>
        <Badge tone="neutral">لا يوجد تحقق جغرافي آلي</Badge>
      </div>

      {!merchantChosen ? (
        <p className="text-sm text-ink-muted">اختر التاجر أولاً؛ تظهر هنا مناطقه المغطاة والمسعّرة.</p>
      ) : destinations.status === 'loading' ? (
        <p role="status" className="text-sm text-ink-muted">جارٍ تحميل مناطق التاجر من الخادم…</p>
      ) : destinations.status === 'failed' ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span>تعذّر تحميل مناطق التاجر: {directoryFailureMessage(destinations.failure)}</span>
          <Button variant="ghost" size="sm" icon={<RefreshCw className="h-4 w-4" />} onClick={onRetry}>إعادة المحاولة</Button>
        </div>
      ) : destinations.status === 'ready' && orderable.length === 0 ? (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          لا توجد منطقة مغطاة ومسعّرة لهذا التاجر. اضبط التغطية والأسعار من صفحة أسعار التجار.
        </p>
      ) : destinations.status === 'ready' ? (
        <>
          <FormRow>
            <Field label="منطقة التوصيل" required error={errors.areaId} hint="المناطق المغطاة لهذا التاجر وذات السعر المفعّل، كما يضبطها الخادم.">
              <Select value={areaId} onChange={(e) => onArea(e.target.value)} onBlur={() => onBlur('areaId')} aria-invalid={!!errors.areaId}>
                <option value="">اختر المنطقة</option>
                {orderable.map((d) => <option key={d.areaId} value={d.areaId}>{d.label}</option>)}
                {blocked.length > 0 && (
                  <optgroup label="غير متاحة لهذا التاجر">
                    {blocked.map((d) => <option key={d.areaId} value={d.areaId} disabled>{`${d.label} — ${destinationBlocker(d)}`}</option>)}
                  </optgroup>
                )}
              </Select>
            </Field>
            <div className="grid min-w-0 content-start gap-y-1.5 md:row-span-3 md:grid-rows-subgrid">
              <p className="self-end text-sm font-bold text-ink">السعر المضبوط للمنطقة</p>
              <p className="flex min-h-10 items-center text-base font-extrabold text-ink" aria-live="polite">
                {chosen?.deliveryFeeFils != null && chosen.orderable ? formatMoney(chosen.deliveryFeeFils) : <span className="text-sm font-normal text-ink-muted">—</span>}
              </p>
            </div>
          </FormRow>
          <div>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-bold text-ink has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[#8C2335]"
                checked={confirmed}
                disabled={!areaId}
                onChange={(e) => onConfirm(e.target.checked)}
                onBlur={() => onBlur('zoneConfirmed')}
                aria-invalid={!!errors.zoneConfirmed}
                aria-describedby={errors.zoneConfirmed ? 'zone-confirm-msg' : undefined}
              />
              راجعتُ موقع العميل على الخريطة وأؤكد المنطقة المختارة
            </label>
            {errors.zoneConfirmed && <p id="zone-confirm-msg" role="alert" className="text-[13px] font-medium text-red-700">{errors.zoneConfirmed}</p>}
            {areaId && confirmed && <Badge tone="info" dot className="mt-1">تم تأكيد المراجعة من الإدارة</Badge>}
          </div>
        </>
      ) : null}
    </FormSection>
  );
}
