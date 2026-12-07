import { useMemo, useState } from 'react';
import { RotateCcw, Tags } from 'lucide-react';
import { useAppStore } from '@/app/state';
import { merchantZoneOptions } from '@/application/queries';
import { filterMerchantsByPricing, parseCountRange } from '@/application/merchantPricingFilters';
import { areaLabel } from '@/domain/regions';
import { Button, Card, EmptyState, Field, Input, PageHeader, SearchField, Select } from '@/shared/components/ui';
import { cn } from '@/shared/lib/cn';
import { MerchantPricingCard } from './MerchantPricingCard';

const BOUND_INPUT = 'rtl:text-right';

/**
 * Merchant Pricing landing (FU-1.2 §8.1): a card per Merchant; a card opens that Merchant's price list.
 * Filters: name search, a destination the Merchant has a price for, and «عدد المناطق المسعّرة» (from / to,
 * both optional). Parsing and matching live in `application/merchantPricingFilters.ts`; an invalid range
 * is explained under its group and not applied.
 */
export function MerchantPricingPage() {
  const merchants = useAppStore((s) => s.merchants);
  const areas = useAppStore((s) => s.areas);
  const prices = useAppStore((s) => s.prices);
  const coverage = useAppStore((s) => s.coverage);
  const [q, setQ] = useState('');
  const [areaId, setAreaId] = useState('');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');

  const areaOptions = useMemo(() => areas.map((a) => ({ id: a.id, label: areaLabel(a, areas) })).sort((a, b) => a.label.localeCompare(b.label, 'ar')), [areas]);
  const range = parseCountRange(min, max);
  const visible = filterMerchantsByPricing({ merchants, prices }, { needle: q, areaId, range });
  const rangeMessage = range.minError ?? range.maxError ?? range.rangeError;
  const filtering = !!(areaId || min || max);
  // Clears the pricing filters (area + range) and their errors; the name search is separate.
  const reset = () => {
    setAreaId('');
    setMin('');
    setMax('');
  };

  return (
    <>
      <PageHeader title="أسعار التجار حسب المنطقة" description="اختر تاجراً لعرض رسوم التوصيل الخاصة به لكل منطقة. لكل تاجر جدول رسوم مستقل." />
      <Card className="mb-4 space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-ink">تصفية الأسعار والمناطق</h2>
          <p className="text-sm text-ink-muted" aria-live="polite">{visible.length} من {merchants.length} تاجر</p>
        </div>
        <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.1fr)_auto]">
          <Field label="بحث عن تاجر" htmlFor="pricing-search">
            <SearchField id="pricing-search" label="بحث عن تاجر" placeholder="ابحث باسم التاجر أو موقعه" value={q} onChange={(e) => setQ(e.target.value)} />
          </Field>
          <Field label="له سعر في منطقة" htmlFor="pricing-area">
            <Select id="pricing-area" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
              <option value="">كل المناطق</option>
              {areaOptions.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </Select>
          </Field>
          <fieldset className="min-w-0 space-y-1.5" aria-describedby={rangeMessage ? 'pricing-range-msg' : undefined}>
            <legend className="mb-1.5 text-sm font-bold text-ink">عدد المناطق المسعّرة</legend>
            <div className="grid grid-cols-2 gap-2">
              <label className="relative block">
                <span className="sr-only">من</span>
                <span className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-xs font-bold text-ink-muted" aria-hidden>من</span>
                <Input
                  inputMode="numeric"
                  dir="ltr"
                  value={min}
                  onChange={(e) => setMin(e.target.value)}
                  placeholder="—"
                  aria-invalid={!!(range.minError || range.rangeError)}
                  aria-describedby={rangeMessage ? 'pricing-range-msg' : undefined}
                  className={cn(BOUND_INPUT, 'rtl:pr-9 ltr:pl-9')}
                />
              </label>
              <label className="relative block">
                <span className="sr-only">إلى</span>
                <span className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-xs font-bold text-ink-muted" aria-hidden>إلى</span>
                <Input
                  inputMode="numeric"
                  dir="ltr"
                  value={max}
                  onChange={(e) => setMax(e.target.value)}
                  placeholder="—"
                  aria-invalid={!!(range.maxError || range.rangeError)}
                  aria-describedby={rangeMessage ? 'pricing-range-msg' : undefined}
                  className={cn(BOUND_INPUT, 'rtl:pr-9 ltr:pl-9')}
                />
              </label>
            </div>
            {rangeMessage && (
              <p id="pricing-range-msg" className="text-[13px] font-medium text-red-700" role="alert">{rangeMessage}</p>
            )}
          </fieldset>
          <div className="flex md:col-span-2 xl:col-span-1 xl:pt-7">
            <Button variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={reset} disabled={!filtering}>مسح الفلاتر</Button>
          </div>
        </div>
      </Card>
      {visible.length === 0 ? (
        <Card>
          <EmptyState icon={<Tags className="h-6 w-6" />} title={merchants.length === 0 ? 'لا يوجد تجار' : 'لا يوجد تجار مطابقون'} />
        </Card>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((m) => (
            <li key={m.id}>
              <MerchantPricingCard merchant={m} activeZones={merchantZoneOptions({ areas, prices, coverage }, m.id).length} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
