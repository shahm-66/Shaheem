// Every Admin Merchants repository method over a scripted `request` (2026-12-08): the route, method,
// body and headers sent, the view model returned, off-contract answers and failures.
import { describe, expect, it, vi } from 'vitest';
import {
  createAdminMerchantsApi, parseAccountStatus, parseAreas, parseCategories, parseCopyPlan, parseCopyReceipt, parseCoverageReceipt,
  parseDirectory, parseGovernorates, parseOrderPage, parsePasswordReset, parsePricing, parsePricingRow,
} from '@/infrastructure/data/api/modules/adminMerchants/adminMerchantsApi';
import { adminReadFailureOf, createAdminMerchantsRepository } from '@/infrastructure/data/repositories/adminMerchantsRepository';
import type { ApiRequest, ApiResult } from '@/infrastructure/data/api/transport';

const merchant = {
  merchantId: 'm-1', userId: 'u-1', username: 'b', storeName: 'متجر', categoryCode: 'restaurant', categorySelectable: true, storePhoneNumber: '0791234567',
  merchantActive: true, loginActive: true, pickup: null, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z',
  categoryLabel: 'مطاعم', pickupAreaLabel: null, pickupGovernorateName: null, orderCount: 0, openOrderCount: 0,
};
const row = { areaId: 'd-1', governorateId: 'g-1', parentAreaId: null, label: 'عبدون', areaActive: true, covered: true, deliveryFeeFils: 2500, priceActive: true, orderable: true };
const plan = (mode: string) => ({
  sourceMerchantId: 'm-2', targetMerchantId: 'm-1', new: 1, updated: 0, unchanged: 0, kept: 1, mode, planVersion: 'v1',
  rows: [{ areaId: 'd-1', label: 'عبدون', sourceFeeFils: 3000, sourceActive: true, targetFeeFils: 2500, targetActive: true, change: 'kept' }],
});

/** Answers by "METHOD path". */
const ANSWERS: Record<string, unknown> = {
  'GET /admin/merchants/m-1': merchant,
  'PATCH /admin/merchants/m-1': merchant,
  'PATCH /admin/merchants/m-1/pickup': merchant,
  'PUT /admin/merchants/m-1/username': { ...merchant, username: 'new' },
  'POST /admin/accounts/u-1/status': { userId: 'u-1', isActive: false, changed: true, changedAt: '2026-12-01T10:00:00Z', revokedSessions: 2 },
  'POST /admin/accounts/u-1/password-reset': { userId: 'u-1', changedAt: '2026-12-01T10:00:00Z', revokedSessions: 1 },
  'GET /admin/merchants/m-1/orders': { merchantId: 'm-1', items: [{ orderId: 'o-1', orderNumber: 'SH-10001', status: 'pending_dispatch', orderKind: 'instant', destinationLabel: 'عبدون', deliveryFeeFils: 2500, createdAt: '2026-12-01T10:00:00Z' }], total: 1, open: 1, page: 1, pageSize: 20 },
  'GET /admin/merchant-categories': [{ code: 'restaurant', nameAr: 'مطاعم', sortOrder: 1, isSelectable: true }],
  'GET /admin/governorates': [{ governorateId: 'g-1', nameAr: 'عمّان', nameEn: null, isActive: true, areaCount: 2, createdAt: 'x', updatedAt: 'x' }],
  'GET /admin/areas': [{ areaId: 'a-1', governorateId: 'g-1', parentAreaId: null, nameAr: 'خلدا', isActive: true }],
  'GET /admin/merchants/m-1/pricing': { merchantId: 'm-1', counters: { destinations: 1, activeDestinations: 1, covered: 1, priced: 1, orderable: 1 }, rows: [row] },
  'PUT /admin/merchants/m-1/pricing/d-1': row,
  'PUT /admin/merchants/m-1/coverage': { merchantId: 'm-1', added: 1, removed: 0, coveredCount: 3 },
  'POST /admin/merchants/m-1/pricing/copy/preview': plan('fill_missing'),
  'POST /admin/merchants/m-1/pricing/copy': { sourceMerchantId: 'm-2', targetMerchantId: 'm-1', new: 1, updated: 0, unchanged: 0, kept: 1, mode: 'fill_missing' },
  'GET /admin/merchants/m-1/pricing/copy-history': [{ copiedAt: '2026-12-01T10:00:00Z', sourceMerchantId: 'm-2', sourceStoreName: 'مصدر', actorUsername: 'admin', new: 1, updated: 0, unchanged: 0, mode: 'overwrite', kept: 0 }],
};

function scripted() {
  const request = vi.fn(async (path: string, req: ApiRequest = {}): Promise<ApiResult> => {
    const body = ANSWERS[`${req.method ?? 'GET'} ${path}`];
    return body === undefined ? { ok: false, failure: { kind: 'network' } } : { ok: true, status: 200, headers: new Headers(), body };
  });
  return { request, repo: createAdminMerchantsRepository(createAdminMerchantsApi({ request })) };
}

describe('admin merchants repository', () => {
  it('maps every read', async () => {
    const { repo, request } = scripted();
    expect(await repo.merchant('m-1')).toMatchObject({ ok: true, value: { merchantId: 'm-1', category: 'restaurant', pickup: null } });
    expect(await repo.orders('m-1', 1, 20)).toMatchObject({ ok: true, value: { total: 1, items: [{ orderNumber: 'SH-10001', status: 'pending_dispatch', fee: 2500 }] } });
    expect(request).toHaveBeenLastCalledWith('/admin/merchants/m-1/orders', { query: { page: '1', pageSize: '20' } });
    expect(await repo.categories()).toEqual({ ok: true, value: [{ code: 'restaurant', label: 'مطاعم', selectable: true }] });
    expect(await repo.governorates()).toEqual({ ok: true, value: [{ governorateId: 'g-1', name: 'عمّان', active: true }] });
    expect(await repo.areas('g-1')).toEqual({ ok: true, value: [{ areaId: 'a-1', governorateId: 'g-1', parentAreaId: null, name: 'خلدا', active: true }] });
    expect(request).toHaveBeenLastCalledWith('/admin/areas', { query: { governorateId: 'g-1' } });
    expect(await repo.pricing('m-1')).toMatchObject({ ok: true, value: { counters: { orderable: 1 }, rows: [{ areaId: 'd-1', fee: 2500, covered: true }] } });
    expect(await repo.copyHistory('m-1')).toMatchObject({ ok: true, value: [{ sourceStoreName: 'مصدر', mode: 'overwrite', counts: { kept: 0 } }] });
    expect(request).toHaveBeenLastCalledWith('/admin/merchants/m-1/pricing/copy-history', { query: { limit: '20' } });
    expect(await repo.directory({ page: 1, pageSize: 25 })).toEqual({ ok: false, failure: { kind: 'network' } });
  });

  it('sends every write with its key and maps the receipt', async () => {
    const { repo, request } = scripted();
    const last = () => request.mock.calls.at(-1)!;
    expect(await repo.updateProfile('m-1', { storeName: 'س', categoryCode: null, phone: '0791234567', active: false, expectedUpdatedAt: 't' }, 'k1')).toMatchObject({ ok: true });
    expect(last()[1]).toEqual({ method: 'PATCH', headers: { 'Idempotency-Key': 'k1' }, body: { storeName: 'س', categoryCode: null, phoneNumber: '0791234567', isActive: false, expectedUpdatedAt: 't' } });
    expect(await repo.updatePickup('m-1', { areaId: 'a-1', lat: 31.9, lng: 35.9 }, 'k2')).toMatchObject({ ok: true });
    expect(last()[1]).toMatchObject({ body: { areaId: 'a-1', latitude: 31.9, longitude: 35.9 } });
    expect(await repo.rename('m-1', 'new', 'k3')).toMatchObject({ ok: true, value: { username: 'new' } });
    expect(await repo.setLoginActive('u-1', false, 'k4')).toEqual({ ok: true, value: { active: false, revokedSessions: 2 }, replayed: false });
    expect(await repo.resetPassword('u-1', 'pass phrase', 'k5')).toEqual({ ok: true, value: { revokedSessions: 1 }, replayed: false });
    expect(last()[1]).toMatchObject({ body: { newPassword: 'pass phrase' }, headers: { 'Idempotency-Key': 'k5' } });
    expect(await repo.setPrice('m-1', 'd-1', 2500, true, 'k6')).toMatchObject({ ok: true, value: { fee: 2500 } });
    expect(await repo.setCoverage('m-1', 'enable_all_active', [], 'k7')).toEqual({ ok: true, value: { added: 1, removed: 0, covered: 3 }, replayed: false });
    expect(await repo.previewCopy('m-1', 'm-2', 'fill_missing')).toMatchObject({ ok: true, value: { mode: 'fill_missing', counts: { kept: 1 }, rows: [{ change: 'kept', sourceFee: 3000 }] } });
    expect(last()[1]).toEqual({ method: 'POST', body: { sourceMerchantId: 'm-2', mode: 'fill_missing' } });
    expect(await repo.commitCopy('m-1', 'm-2', 'fill_missing', 'v1', 'k8')).toEqual({ ok: true, value: { new: 1, update: 0, same: 0, kept: 1, mode: 'fill_missing' }, replayed: false });
  });

  it('off-contract answers are unexpected, never partial data', async () => {
    const request = vi.fn(async (): Promise<ApiResult> => ({ ok: true, status: 200, headers: new Headers(), body: { nope: true } }));
    const repo = createAdminMerchantsRepository(createAdminMerchantsApi({ request }));
    for (const out of [await repo.merchant('m'), await repo.pricing('m'), await repo.orders('m', 1, 1), await repo.categories(), await repo.copyHistory('m')])
      expect(out).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    for (const out of [await repo.setPrice('m', 'a', 500, true, 'k'), await repo.previewCopy('m', 's', 'overwrite'), await repo.commitCopy('m', 's', 'overwrite', 'v', 'k')])
      expect(out).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    // An order status this client does not know, or an unknown copy mode, is not guessed.
    request.mockResolvedValueOnce({ ok: true, status: 200, headers: new Headers(), body: { ...(ANSWERS['GET /admin/merchants/m-1/orders'] as object), items: [{ orderId: 'o', orderNumber: 'SH-1', status: 'teleported', orderKind: 'instant', destinationLabel: 'x', deliveryFeeFils: 500, createdAt: '2026-12-01T10:00:00Z' }] } });
    expect(await repo.orders('m', 1, 1)).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    request.mockResolvedValueOnce({ ok: true, status: 200, headers: new Headers(), body: plan('replace_all') });
    expect(await repo.previewCopy('m', 's', 'overwrite')).toEqual({ ok: false, failure: { kind: 'unexpected' } });
  });

  it('read failures keep their meaning', () => {
    const p = (status: number, code = 'x') => ({ kind: 'problem' as const, status, code, fieldErrors: {}, traceId: null, retryAfterSeconds: status === 429 ? 7 : null });
    expect(adminReadFailureOf(p(404))).toEqual({ kind: 'not_found' });
    expect(adminReadFailureOf(p(403))).toEqual({ kind: 'forbidden' });
    expect(adminReadFailureOf(p(429))).toEqual({ kind: 'rate_limited', retryAfterSeconds: 7 });
    expect(adminReadFailureOf(p(503))).toEqual({ kind: 'unavailable' });
    expect(adminReadFailureOf(p(418))).toEqual({ kind: 'unexpected' });
    expect(adminReadFailureOf({ kind: 'malformed', status: 200 })).toEqual({ kind: 'unexpected' });
  });
});

describe('admin merchants parsers refuse off-contract shapes', () => {
  it.each([
    ['directory', () => parseDirectory({ items: [], total: -1, allMerchants: 0, page: 1, pageSize: 1 })],
    ['directory item', () => parseDirectory({ items: [{}], total: 1, allMerchants: 1, page: 1, pageSize: 1 })],
    ['order page', () => parseOrderPage({ items: [{ orderId: 'o' }], total: 1, open: 0, page: 1, pageSize: 1 })],
    ['order page counts', () => parseOrderPage({ items: [], total: 'x' })],
    ['categories', () => parseCategories([{ code: 'r' }])],
    ['governorates', () => parseGovernorates([{ governorateId: 'g' }])],
    ['areas', () => parseAreas([{ areaId: 'a', governorateId: 'g', nameAr: 'n', isActive: true, parentAreaId: 5 }])],
    ['pricing row fee', () => parsePricingRow({ ...row, deliveryFeeFils: 1.5 })],
    ['pricing row active', () => parsePricingRow({ ...row, priceActive: 'yes' })],
    ['pricing counters', () => parsePricing({ counters: { destinations: 1 }, rows: [] })],
    ['coverage receipt', () => parseCoverageReceipt({ added: 1 })],
    ['copy plan row', () => parseCopyPlan({ ...plan('overwrite'), rows: [{ areaId: 'd' }] })],
    ['copy plan target fee', () => parseCopyPlan({ ...plan('overwrite'), rows: [{ ...plan('overwrite').rows[0], targetFeeFils: 'x' }] })],
    ['copy plan target active', () => parseCopyPlan({ ...plan('overwrite'), rows: [{ ...plan('overwrite').rows[0], targetActive: 1 }] })],
    ['copy plan counts', () => parseCopyPlan({ ...plan('overwrite'), kept: -1 })],
    ['copy receipt', () => parseCopyReceipt({ mode: 'overwrite', new: 1 })],
    ['account status', () => parseAccountStatus({ isActive: 'no' })],
    ['password reset', () => parsePasswordReset({})],
    ['not an array', () => parseCategories({})],
  ])('%s', (_, parse) => expect(parse()).toBeNull());

  it('accepts nullable price fields', () => {
    expect(parsePricingRow({ ...row, deliveryFeeFils: null, priceActive: null })).toMatchObject({ deliveryFeeFils: null, priceActive: null });
  });
});
