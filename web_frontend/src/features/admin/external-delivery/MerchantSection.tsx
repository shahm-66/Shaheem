import { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { directoryFailureMessage, filterMerchants, isEligibleMerchant, merchantBlocker, type ExternalDestinationOption, type ExternalMerchantOption } from '@/application/externalDelivery';
import { Button, Field, FormRow, FormSection, SearchField, Select } from '@/shared/components/ui';
import type { DirectoryLoad } from './useExternalDeliveryDirectory';

interface Props {
  merchants: DirectoryLoad<ExternalMerchantOption[]>;
  destinations: DirectoryLoad<ExternalDestinationOption[]>;
  merchantId: string;
  error?: string;
  onSelect: (merchantId: string) => void;
  onBlur: () => void;
  onRetry: () => void;
}

/**
 * Section A: a registered Merchant from the server and its pickup branch. A Merchant is one branch
 * with one pickup point (D-A94), so the branch follows from the Merchant and can never belong to
 * another one. Without a server answer the selects stay empty — no sample Merchants.
 */
export function MerchantSection({ merchants, destinations, merchantId, error, onSelect, onBlur, onRetry }: Props) {
  const [query, setQuery] = useState('');
  const all = merchants.status === 'ready' ? merchants.value : [];
  const selected = all.find((m) => m.merchantId === merchantId) ?? null;
  const shown = useMemo(() => {
    const list = filterMerchants(all, query);
    // The chosen Merchant stays an option even when the search no longer matches it.
    return selected && !list.includes(selected) ? [selected, ...list] : list;
  }, [all, query, selected]);
  const ready = merchants.status === 'ready' && all.length > 0;

  return (
    <FormSection title="أ. التاجر والفرع">
      <DirectoryNotice merchants={merchants} onRetry={onRetry} />
      <FormRow>
        <Field label="بحث عن تاجر" optional>
          <SearchField label="بحث عن تاجر" placeholder="اسم المتجر" value={query} onChange={(e) => setQuery(e.target.value)} disabled={!ready} />
        </Field>
        <Field label="التاجر" required error={error} hint={ready ? 'التجار المسجّلون على خادم شهم فقط. التاجر الموقوف أو دون نقطة استلام لا يُختار.' : undefined}>
          <Select value={merchantId} onChange={(e) => onSelect(e.target.value)} onBlur={onBlur} disabled={!ready} aria-invalid={!!error}>
            <option value="">{ready ? 'اختر التاجر' : '—'}</option>
            {shown.map((m) => {
              const blocker = merchantBlocker(m);
              return (
                <option key={m.merchantId} value={m.merchantId} disabled={!isEligibleMerchant(m)}>
                  {blocker ? `${m.storeName} — ${blocker}` : m.storeName}
                </option>
              );
            })}
          </Select>
        </Field>
      </FormRow>
      <FormRow>
        <Field label="الفرع (نقطة الاستلام)" hint="كل تاجر في شهم فرع مستقل بنقطة استلام واحدة؛ لا يمكن اختيار فرع تاجر آخر.">
          <Select value={selected ? selected.merchantId : ''} disabled onChange={() => {}}>
            {selected
              ? <option value={selected.merchantId}>{`${selected.storeName} — نقطة الاستلام`}</option>
              : <option value="">يُحدَّد بعد اختيار التاجر</option>}
          </Select>
        </Field>
        <PickupAddress merchant={selected} destinations={destinations} />
      </FormRow>
    </FormSection>
  );
}

/** Read-only pickup address: the pickup area's server label and the stored coordinates. */
function PickupAddress({ merchant, destinations }: { merchant: ExternalMerchantOption | null; destinations: DirectoryLoad<ExternalDestinationOption[]> }) {
  const pickup = merchant?.pickup ?? null;
  const area = pickup && destinations.status === 'ready' ? destinations.value.find((d) => d.areaId === pickup.areaId)?.label : undefined;
  return (
    <div className="grid min-w-0 content-start gap-y-1.5 md:row-span-3 md:grid-rows-subgrid">
      <p className="self-end text-sm font-bold text-ink" id="pickup-address-label">عنوان الاستلام</p>
      <p aria-labelledby="pickup-address-label" className="flex min-h-10 items-center rounded-xl border border-cream-dark bg-cream/60 px-3 text-sm text-ink-soft">
        {!pickup ? '—' : (
          <span>
            {area ?? (destinations.status === 'loading' ? 'جارٍ قراءة المنطقة…' : 'منطقة نقطة الاستلام')}
            <span className="text-ink-muted"> · </span>
            <span dir="ltr">{pickup.latitude.toFixed(5)}, {pickup.longitude.toFixed(5)}</span>
          </span>
        )}
      </p>
      <p className="text-xs text-ink-muted">من نقطة الاستلام المحفوظة للتاجر على الخادم؛ للقراءة فقط.</p>
    </div>
  );
}

function DirectoryNotice({ merchants, onRetry }: { merchants: DirectoryLoad<ExternalMerchantOption[]>; onRetry: () => void }) {
  if (merchants.status === 'unconnected') {
    return (
      <p role="status" className="rounded-xl border border-cream-deep bg-cream/60 px-4 py-3 text-sm text-ink-soft">
        قائمة التجار تُقرأ من خادم شهم فقط، والربط بالخادم غير مهيأ هنا (<span dir="ltr">VITE_SHAHM_API_BASE_URL</span>). لا تُعرض بيانات تجريبية.
      </p>
    );
  }
  if (merchants.status === 'loading') return <p role="status" className="text-sm text-ink-muted">جارٍ تحميل التجار من الخادم…</p>;
  if (merchants.status === 'failed') {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        <span>تعذّر تحميل التجار: {directoryFailureMessage(merchants.failure)}</span>
        <Button variant="ghost" size="sm" icon={<RefreshCw className="h-4 w-4" />} onClick={onRetry}>إعادة المحاولة</Button>
      </div>
    );
  }
  if (merchants.status === 'ready' && merchants.value.length === 0) {
    return <p role="status" className="rounded-xl border border-cream-deep bg-cream/60 px-4 py-3 text-sm text-ink-soft">لا يوجد تجار مسجّلون على الخادم بعد. أضف التاجر أولاً من صفحة التجار.</p>;
  }
  return null;
}
