// Priced-zone filters on «أسعار التجار» (ported from origin/Omar-Shaheem a376dd1, 2026-12-06 selective
// integration). The one-step price copy tests from the same file were not ported: see the task record.
import { describe, expect, it } from 'vitest';
import { COUNT_BOUND_ERROR, COUNT_RANGE_ERROR, filterMerchantsByPricing, parseCountBound, parseCountRange } from '@/application/merchantPricingFilters';
import { pricedAreaIds } from '@/application/queries';
import { newStore } from './storeHarness';

describe('priced-zone filters', () => {
  it('bounds: blank = no limit, whole numbers only (Arabic digits ok)', () => {
    expect(parseCountBound('')).toEqual({ ok: true, value: null });
    expect(parseCountBound(' 3 ')).toEqual({ ok: true, value: 3 });
    expect(parseCountBound('٢')).toEqual({ ok: true, value: 2 });
    expect(parseCountBound('0')).toEqual({ ok: true, value: 0 });
    for (const bad of ['-1', '1.5', 'abc', '1e2']) expect(parseCountBound(bad)).toEqual({ ok: false, error: COUNT_BOUND_ERROR });
  });

  it('range: either bound alone is valid; min > max is invalid; empty is unbounded', () => {
    expect(parseCountRange('', '')).toMatchObject({ lo: null, hi: null, valid: true });
    expect(parseCountRange('2', '')).toMatchObject({ lo: 2, hi: null, valid: true });
    expect(parseCountRange('', '2')).toMatchObject({ lo: null, hi: 2, valid: true });
    expect(parseCountRange('2', '2').valid).toBe(true);
    expect(parseCountRange('3', '1')).toMatchObject({ rangeError: COUNT_RANGE_ERROR, valid: false });
    expect(parseCountRange('x', '1')).toMatchObject({ minError: COUNT_BOUND_ERROR, valid: false });
  });

  it('valid filters return the right merchants; an invalid range is not applied', () => {
    const { state } = newStore();
    const counts = Object.fromEntries(state().merchants.map((m) => [m.id, pricedAreaIds(state(), m.id).size]));
    const atLeast = (n: number) => state().merchants.filter((m) => counts[m.id] >= n).map((m) => m.id);
    const run = (min: string, max: string, areaId = '') => filterMerchantsByPricing(state(), { needle: '', areaId, range: parseCountRange(min, max) }).map((m) => m.id);
    expect(run('7', '')).toEqual(atLeast(7));
    expect(run('', '6')).toEqual(state().merchants.filter((m) => counts[m.id] <= 6).map((m) => m.id));
    expect(run('9', '1')).toEqual(state().merchants.map((m) => m.id)); // invalid → ignored, never an empty list
    expect(run('', '', 'a-abdoun')).not.toContain('m-sanabel'); // sanabel has no Abdoun price
    // Both bounds are inclusive: from = to = a Merchant's own count keeps exactly the Merchants with that count.
    const n = counts['m-sanabel'];
    expect(run(String(n), String(n))).toEqual(state().merchants.filter((m) => counts[m.id] === n).map((m) => m.id));
    expect(run(String(n), String(n))).toContain('m-sanabel');
  });
});
