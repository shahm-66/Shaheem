// Owner 2026-12-07: Admin external delivery — form rules, existing Merchant/pricing reads, no creation.
import { describe, expect, it, vi } from 'vitest';
import {
  CUSTOMER_PHONE_ERROR,
} from '@/domain/phone';
import {
  DESTINATION_ADDRESS_MAX,
  DESTINATION_DESCRIPTION_REQUIRED,
  DESTINATION_REQUIRED,
  EMPTY_EXTERNAL_DRAFT,
  destinationBlocker,
  destinationText,
  filterMerchants,
  isEligibleMerchant,
  isListedMerchant,
  merchantBlocker,
  validateExternalDraft,
  type ExternalDestinationOption,
  type ExternalMerchantOption,
} from '@/application/externalDelivery';
import { createAdminMerchantsApi, parseAdminMerchant, parsePricingRow } from '@/infrastructure/data/api/modules/merchants/adminMerchantsApi';
import { createExternalDeliveryDirectoryRepository, directoryFailureOf } from '@/infrastructure/data/repositories/externalDeliveryDirectoryRepository';

const merchant = (over: Partial<ExternalMerchantOption> = {}): ExternalMerchantOption => ({
  merchantId: 'm1',
  storeName: 'مطعم الريم',
  merchantActive: true,
  loginActive: true,
  pickup: { areaId: 'a1', latitude: 31.95, longitude: 35.91, isActive: true },
  ...over,
});
const dest = (over: Partial<ExternalDestinationOption> = {}): ExternalDestinationOption => ({
  areaId: 'a2', label: 'خلدا', orderable: true, covered: true, areaActive: true, deliveryFeeFils: 1_500, ...over,
});
const POINT = { lat: 31.98, lng: 35.87 };
const complete = { ...EMPTY_EXTERNAL_DRAFT, merchantId: 'm1', destination: { position: POINT, address: 'خلدا، شارع وصفي التل', placeId: 'gp1' }, areaId: 'a2', zoneConfirmed: true };

describe('external delivery form rules (map destination, owner 2026-12-08)', () => {
  it('requires merchant, a map destination, area and the Admin zone confirmation', () => {
    expect(Object.keys(validateExternalDraft(EMPTY_EXTERNAL_DRAFT)).sort()).toEqual(['areaId', 'destination', 'merchantId']);
    expect(validateExternalDraft({ ...complete, zoneConfirmed: false })).toEqual({ zoneConfirmed: 'أكّد مراجعة المنطقة من الإدارة.' });
    expect(validateExternalDraft(complete)).toEqual({});
  });

  it('never accepts a destination without valid coordinates, including (0,0)', () => {
    expect(validateExternalDraft({ ...complete, destination: null }).destination).toBe(DESTINATION_REQUIRED);
    expect(validateExternalDraft({ ...complete, destination: { position: { lat: 0, lng: 0 }, address: 'x', placeId: null } }).destination).toBe(DESTINATION_REQUIRED);
    expect(validateExternalDraft({ ...complete, destination: { position: { lat: 95, lng: 35 }, address: 'x', placeId: null } }).destination).toBe(DESTINATION_REQUIRED);
  });

  it('a map tap without a Google address needs building details', () => {
    const tapped = { ...complete, destination: { position: POINT, address: '', placeId: null } };
    expect(validateExternalDraft(tapped).buildingDetails).toBe(DESTINATION_DESCRIPTION_REQUIRED);
    expect(validateExternalDraft({ ...tapped, buildingDetails: 'عمارة 12' })).toEqual({});
  });

  it('a merchant whose pickup point is unusable blocks the order', () => {
    expect(validateExternalDraft(complete, 'لا توجد نقطة استلام').merchantId).toMatch(/^لا توجد نقطة استلام: لا يمكن إنشاء الطلب/);
  });

  it('keeps the customer phone optional but checks a supplied one', () => {
    expect(validateExternalDraft({ ...complete, customerPhone: '' })).toEqual({});
    expect(validateExternalDraft({ ...complete, customerPhone: '0791234567' })).toEqual({});
    expect(validateExternalDraft({ ...complete, customerPhone: '12345' }).customerPhone).toBe(CUSTOMER_PHONE_ERROR);
  });

  it('joins the destination as one provider-neutral line and bounds its length', () => {
    expect(destinationText({ destination: { position: POINT, address: ' خلدا ', placeId: null }, buildingDetails: 'عمارة 12' })).toBe('خلدا، عمارة 12');
    expect(validateExternalDraft({ ...complete, buildingDetails: 'x'.repeat(DESTINATION_ADDRESS_MAX) }).buildingDetails).toBeDefined();
  });

  it('bounds the notes', () => {
    expect(validateExternalDraft({ ...complete, notes: 'n'.repeat(1001) }).notes).toBeDefined();
  });

  it('lists only active merchants with an active login', () => {
    expect(isListedMerchant(merchant())).toBe(true);
    expect(isListedMerchant(merchant({ pickup: null }))).toBe(true);
    expect(isListedMerchant(merchant({ merchantActive: false }))).toBe(false);
    expect(isListedMerchant(merchant({ loginActive: false }))).toBe(false);
  });

  it('only eligible merchants (active, login active, active pickup) can be chosen, with a reason otherwise', () => {
    expect(isEligibleMerchant(merchant())).toBe(true);
    expect(merchantBlocker(merchant({ merchantActive: false }))).toBe('التاجر غير مفعّل');
    expect(merchantBlocker(merchant({ loginActive: false }))).toBe('حساب الدخول موقوف');
    expect(merchantBlocker(merchant({ pickup: null }))).toBe('لا توجد نقطة استلام');
    expect(isEligibleMerchant(merchant({ pickup: { areaId: 'a1', latitude: 1, longitude: 1, isActive: false } }))).toBe(false);
  });

  it('explains a non-orderable destination from the server flags only', () => {
    expect(destinationBlocker(dest())).toBeNull();
    expect(destinationBlocker(dest({ orderable: false, areaActive: false }))).toBe('المنطقة موقوفة');
    expect(destinationBlocker(dest({ orderable: false, covered: false }))).toBe('غير مغطاة لهذا التاجر');
    expect(destinationBlocker(dest({ orderable: false }))).toBe('لا يوجد سعر مفعّل');
  });

  it('filters merchants by store name', () => {
    const list = [merchant(), merchant({ merchantId: 'm2', storeName: 'حلويات السلطان' })];
    expect(filterMerchants(list, ' حلويات ').map((m) => m.merchantId)).toEqual(['m2']);
    expect(filterMerchants(list, '')).toHaveLength(2);
  });
});

describe('existing Admin reads (GET /admin/merchants, /admin/merchants/{id}/pricing)', () => {
  const apiMerchant = { merchantId: 'm1', userId: 'u', username: 'reem', storeName: 'مطعم الريم', merchantActive: true, loginActive: true, pickup: { areaId: 'a1', governorateId: 'g1', latitude: 31.9, longitude: 35.9, isActive: true, updatedAt: 'x' } };
  const row = { areaId: 'a2', governorateId: 'g1', parentAreaId: null, label: 'خلدا', areaActive: true, covered: true, deliveryFeeFils: 1500, priceActive: true, orderable: true };

  it('parses DTOs strictly', () => {
    expect(parseAdminMerchant(apiMerchant)?.pickup?.areaId).toBe('a1');
    expect(parseAdminMerchant({ ...apiMerchant, pickup: null })?.pickup).toBeNull();
    expect(parseAdminMerchant({ ...apiMerchant, pickup: { areaId: 'a1' } })).toBeNull();
    expect(parseAdminMerchant({ ...apiMerchant, storeName: 3 })).toBeNull();
    expect(parsePricingRow({ ...row, deliveryFeeFils: null, priceActive: null })?.deliveryFeeFils).toBeNull();
    expect(parsePricingRow({ ...row, deliveryFeeFils: 1.5 })).toBeNull();
    expect(parsePricingRow({ ...row, orderable: 'yes' })).toBeNull();
  });

  it('calls only the existing read routes and maps them; an inactive price is never offered', async () => {
    const request = vi.fn(async (path: string) =>
      path === '/admin/merchants'
        ? { ok: true as const, status: 200, headers: new Headers(), body: [apiMerchant, { ...apiMerchant, merchantId: 'm0', storeName: 'أفران' }] }
        : { ok: true as const, status: 200, headers: new Headers(), body: { merchantId: 'm1', counters: {}, rows: [row, { ...row, areaId: 'a3', priceActive: false, orderable: false }] } },
    );
    const repo = createExternalDeliveryDirectoryRepository(createAdminMerchantsApi({ request }));
    const merchants = await repo.merchants();
    expect(merchants.ok && merchants.value.map((m) => m.storeName)).toEqual(['أفران', 'مطعم الريم']);
    const destinations = await repo.destinations('m 1');
    expect(destinations.ok && destinations.value.map((d) => d.deliveryFeeFils)).toEqual([1500, null]);
    expect(request.mock.calls.map((c) => c[0])).toEqual(['/admin/merchants', '/admin/merchants/m%201/pricing']);
    expect(request.mock.calls.every((c) => (c as unknown[]).length === 1)).toBe(true);
  });

  it('reports a malformed answer and maps failures without inventing data', async () => {
    const repo = createExternalDeliveryDirectoryRepository(createAdminMerchantsApi({ request: async () => ({ ok: true, status: 200, headers: new Headers(), body: { rows: 'x' } }) }));
    expect(await repo.merchants()).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    const problem = (status: number, code: string | null = null) => ({ kind: 'problem' as const, status, code, fieldErrors: {}, traceId: null, retryAfterSeconds: null });
    expect(directoryFailureOf({ kind: 'network' })).toEqual({ kind: 'network' });
    expect(directoryFailureOf(problem(404))).toEqual({ kind: 'not_available' });
    expect(directoryFailureOf(problem(404, 'not_found'))).toEqual({ kind: 'not_found' });
    expect(directoryFailureOf(problem(401))).toEqual({ kind: 'session' });
    expect(directoryFailureOf(problem(403))).toEqual({ kind: 'forbidden' });
    expect(directoryFailureOf(problem(403, 'team_access_denied'))).toEqual({ kind: 'unavailable' });
    expect(directoryFailureOf(problem(429))).toEqual({ kind: 'rate_limited' });
    expect(directoryFailureOf(problem(503))).toEqual({ kind: 'unavailable' });
    expect(directoryFailureOf(problem(418))).toEqual({ kind: 'unexpected' });
  });
});
