import { RefreshCw, ShieldCheck } from 'lucide-react';
import { destinationBlocker, directoryFailureMessage, type ExternalDestinationOption, type ExternalDraftErrors } from '@/application/externalDelivery';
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
 * Section C: «مراجعة منطقة التوصيل — للإدارة فقط» (owner, 2026-12-07). The Admin — never the
 * Merchant — maps the typed destination to one of this Merchant's configured destinations and
 * confirms it. Options and their orderable flag come from the server's pricing read; the browser
 * infers nothing from the text and never shows the choice as validated: that check belongs to the
 * server when order creation is connected.
 */
export function ZoneReviewSection({ destinations, merchantChosen, areaId, confirmed, errors, onArea, onConfirm, onBlur, onRetry }: Props) {
  const rows = destinations.status === 'ready' ? destinations.value : [];
  const orderable = rows.filter((d) => d.orderable);
  const blocked = rows.filter((d) => !d.orderable);
  const ready = destinations.status === 'ready' && rows.length > 0;

  return (
    <FormSection title="ج. مراجعة منطقة التوصيل — للإدارة فقط">
      <div className="flex items-start gap-2 rounded-xl bg-primary-50/60 px-4 py-3 text-sm text-ink-soft">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
        <p>الإدارة وحدها تراجع منطقة العميل وتؤكدها؛ التاجر لا يتحقق منها في التوصيل الخارجي. يعيد خادم شهم التحقق عند ربط إنشاء الطلب.</p>
      </div>
      <FormRow>
        <Field label="منطقة التوصيل المضبوطة للتاجر" required error={errors.areaId} hint={hintFor(destinations, merchantChosen, orderable.length)}>
          <Select value={areaId} onChange={(e) => onArea(e.target.value)} onBlur={() => onBlur('areaId')} disabled={!ready} aria-invalid={!!errors.areaId}>
            <option value="">{ready ? 'اختر المنطقة' : '—'}</option>
            {orderable.map((d) => <option key={d.areaId} value={d.areaId}>{d.label}</option>)}
            {blocked.length > 0 && (
              <optgroup label="غير متاحة لهذا التاجر">
                {blocked.map((d) => <option key={d.areaId} value={d.areaId} disabled>{`${d.label} — ${destinationBlocker(d)}`}</option>)}
              </optgroup>
            )}
          </Select>
        </Field>
        <div className="grid min-w-0 content-start gap-y-1.5 md:row-span-3 md:grid-rows-subgrid">
          <p className="self-end text-sm font-bold text-ink">حالة المراجعة</p>
          <div className="flex min-h-10 flex-wrap items-center gap-2" aria-live="polite">
            {areaId && confirmed ? <Badge tone="info" dot>اختيار يدوي من الإدارة</Badge> : <Badge tone="neutral">لم تُراجَع بعد</Badge>}
            <Badge tone="warning">تحقق الخادم: بانتظار الربط</Badge>
          </div>
        </div>
      </FormRow>
      {destinations.status === 'failed' && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span>تعذّر تحميل مناطق التاجر: {directoryFailureMessage(destinations.failure)}</span>
          <Button variant="ghost" size="sm" icon={<RefreshCw className="h-4 w-4" />} onClick={onRetry}>إعادة المحاولة</Button>
        </div>
      )}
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
          راجعتُ عنوان العميل وأؤكد أنه يقع في المنطقة المختارة
        </label>
        {errors.zoneConfirmed && <p id="zone-confirm-msg" role="alert" className="text-[13px] font-medium text-red-700">{errors.zoneConfirmed}</p>}
      </div>
    </FormSection>
  );
}

function hintFor(load: DirectoryLoad<ExternalDestinationOption[]>, merchantChosen: boolean, orderableCount: number): string {
  if (load.status === 'unconnected') return 'تُقرأ مناطق التاجر من الخادم بعد الربط.';
  if (!merchantChosen) return 'اختر التاجر أولاً؛ تظهر المناطق المغطاة والمسعّرة له فقط.';
  if (load.status === 'loading') return 'جارٍ تحميل مناطق التاجر من الخادم…';
  if (load.status === 'ready' && orderableCount === 0) return 'لا توجد منطقة مغطاة ومسعّرة لهذا التاجر. اضبط التغطية والأسعار من صفحة أسعار التجار.';
  return 'المناطق المغطاة لهذا التاجر وذات السعر المفعّل، كما يضبطها الخادم.';
}
