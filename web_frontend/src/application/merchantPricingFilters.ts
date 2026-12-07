import type { ID, Merchant } from '@/domain/types';
import type { AppData } from './data';
import { pricedAreaIds } from './queries';

export const COUNT_BOUND_ERROR = 'أدخل عدداً صحيحاً (0 أو أكثر)';
export const COUNT_RANGE_ERROR = 'الحد الأدنى يجب أن يكون أقل من أو يساوي الحد الأعلى.';

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** One bound of «عدد المناطق المسعّرة»: blank = no limit; otherwise a whole number ≥ 0 (Arabic digits accepted). */
export function parseCountBound(raw: string): { ok: true; value: number | null } | { ok: false; error: string } {
  const text = raw.trim().replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
  if (!text) return { ok: true, value: null };
  return /^\d{1,4}$/.test(text) ? { ok: true, value: Number(text) } : { ok: false, error: COUNT_BOUND_ERROR };
}

export interface CountRange {
  lo: number | null;
  hi: number | null;
  minError?: string;
  maxError?: string;
  rangeError?: string;
  /** Only a valid range is applied; an invalid one is shown and ignored. */
  valid: boolean;
}

export function parseCountRange(min: string, max: string): CountRange {
  const lo = parseCountBound(min);
  const hi = parseCountBound(max);
  const minError = lo.ok ? undefined : lo.error;
  const maxError = hi.ok ? undefined : hi.error;
  const loValue = lo.ok ? lo.value : null;
  const hiValue = hi.ok ? hi.value : null;
  const rangeError = loValue !== null && hiValue !== null && loValue > hiValue ? COUNT_RANGE_ERROR : undefined;
  return { lo: loValue, hi: hiValue, minError, maxError, rangeError, valid: !minError && !maxError && !rangeError };
}

export interface MerchantPricingFilter {
  /** Name or address text. */
  needle: string;
  /** Has a configured price for this destination; '' = any. */
  areaId: ID | '';
  range: CountRange;
}

/**
 * Merchants matching the pricing filters. «Priced areas» = distinct destinations with an active,
 * positive price (`pricedAreaIds`). An invalid count range is never applied.
 */
export function filterMerchantsByPricing(data: Pick<AppData, 'merchants' | 'prices'>, filter: MerchantPricingFilter): Merchant[] {
  const needle = filter.needle.trim();
  const { lo, hi, valid } = filter.range;
  return data.merchants.filter((m) => {
    if (needle && !m.businessName.includes(needle) && !m.address.includes(needle)) return false;
    const priced = pricedAreaIds(data, m.id);
    if (filter.areaId && !priced.has(filter.areaId)) return false;
    if (valid && lo !== null && priced.size < lo) return false;
    if (valid && hi !== null && priced.size > hi) return false;
    return true;
  });
}
