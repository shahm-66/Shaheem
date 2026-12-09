// The signed-in Merchant's API: Slice A reads (strict DTO parsing, the session's bearer token, failure
// mapping — a failure is never an empty list) and Slice B writes (quotes, idempotent order creation that
// never sends a fee, own orders with the goods amount kept as entered, and the refusal codes).
import { describe, expect, it } from 'vitest';
import { asStoredCategory, hasMappablePickup } from '@/application/merchantPortal';
import { createAuthApi } from '@/infrastructure/data/api/modules/auth/authApi';
import {
  createMerchantApi, parseDeliveryQuote, parseMerchantAccount, parseMerchantDestinations, parseMerchantOrder, parseMerchantOrders,
} from '@/infrastructure/data/api/modules/merchant/merchantApi';
import { createBackendSession } from '@/infrastructure/data/api/session';
import { createApiTransport } from '@/infrastructure/data/api/transport';
import { createMerchantPortalRepository, merchantReadFailureOf, merchantWriteFailureOf } from '@/infrastructure/data/repositories/merchantPortalRepository';
import { header, json, ORIGIN, problem, scripted, tokens } from './support';

const ACCOUNT = {
  merchantId: 'm-1',
  username: 'branch.one',
  storeName: 'مطعم الفرع الأول',
  categoryCode: 'restaurant',
  storePhoneNumber: '0791234567',
  merchantActive: true,
  pickup: { areaId: 'a-1', governorateId: 'g-amman', latitude: 31.99, longitude: 35.86, isActive: true, updatedAt: '2026-12-06T10:00:00Z' },
  userNumber: 'U-1001',
};
const QUOTE = { quoteId: 'q-1', destinationAreaId: 'a-2', destinationLabel: 'خلدا › الحي الشرقي', deliveryFeeFils: 2500, expiresAt: '2026-12-06T10:15:00Z' };
const ORDER = {
  orderId: 'o-1', orderNumber: 'SH-10001', status: 'pending_dispatch', orderKind: 'instant', destinationAreaId: 'a-2', destinationLabel: 'خلدا › الحي الشرقي',
  customerName: null, customerPhone: '0791112223', deliveryNotes: null, deliveryFeeFils: 2500, goodsAmountFils: 12350, createdAt: '2026-12-06T10:01:00Z',
};
const DESTINATIONS = {
  orderingAvailable: true,
  blockers: [],
  destinations: [{ areaId: 'a-2', label: 'خلدا › الحي الشرقي', deliveryFeeFils: 2500 }],
};

const signedIn = async (...answers: Parameters<typeof scripted>) => {
  const script = scripted(tokens('m-at', 'Merchant'), ...answers);
  const transport = createApiTransport(ORIGIN, { fetchImpl: script.fetchImpl });
  const session = createBackendSession(transport, createAuthApi(transport));
  await session.signIn('branch.one', 'pw', 'merchant');
  return { ...script, repo: createMerchantPortalRepository(createMerchantApi(session)) };
};

describe('parsing', () => {
  it('reads the account with and without a pickup; anything off-contract is malformed', () => {
    expect(parseMerchantAccount(ACCOUNT)?.pickup?.latitude).toBe(31.99);
    expect(parseMerchantAccount({ ...ACCOUNT, pickup: null })?.pickup).toBeNull();
    expect(parseMerchantAccount({ ...ACCOUNT, categoryCode: null })?.categoryCode).toBeNull();
    expect(parseMerchantAccount({ ...ACCOUNT, merchantActive: 'yes' })).toBeNull();
    expect(parseMerchantAccount({ ...ACCOUNT, pickup: { areaId: 'a-1' } })).toBeNull();
    expect(parseMerchantAccount(null)).toBeNull();
  });

  it('reads destinations; a non-positive or fractional fee or a bad blocker list is malformed', () => {
    expect(parseMerchantDestinations(DESTINATIONS)?.destinations[0].deliveryFeeFils).toBe(2500);
    expect(parseMerchantDestinations({ orderingAvailable: false, blockers: ['pickup_missing'], destinations: [] })?.blockers).toEqual(['pickup_missing']);
    for (const fee of [0, -500, 12.5, '2500']) {
      expect(parseMerchantDestinations({ ...DESTINATIONS, destinations: [{ ...DESTINATIONS.destinations[0], deliveryFeeFils: fee }] })).toBeNull();
    }
    expect(parseMerchantDestinations({ ...DESTINATIONS, blockers: [1] })).toBeNull();
  });
});

describe('repository over the session', () => {
  it('reads the own account with the Merchant bearer token and maps it to the view', async () => {
    const { calls, repo } = await signedIn(json(200, ACCOUNT));
    const out = await repo.account();
    expect(calls[1].url).toBe('http://localhost:5147/api/v1/merchant/account');
    expect(header(calls[1], 'Authorization')).toBe('Bearer m-at');
    expect(out).toEqual({
      ok: true,
      value: {
        merchantId: 'm-1', username: 'branch.one', storeName: 'مطعم الفرع الأول', category: 'restaurant', storePhone: '0791234567', active: true,
        pickup: { areaId: 'a-1', governorateId: 'g-amman', lat: 31.99, lng: 35.86, active: true },
        userNumber: 'U-1001',
      },
    });
  });

  it('reads destinations; unknown blocker codes stay visible as unknown', async () => {
    const { calls, repo } = await signedIn(json(200, { orderingAvailable: false, blockers: ['merchant_inactive', 'new_rule'], destinations: [] }));
    expect(await repo.destinations()).toEqual({ ok: true, value: { orderingAvailable: false, blockers: ['merchant_inactive', 'unknown'], destinations: [] } });
    expect(calls[1].url).toBe('http://localhost:5147/api/v1/merchant/destinations');
  });

  it('a failed read is a typed failure, never an empty list', async () => {
    const { repo } = await signedIn(problem(503, 'service_unavailable'));
    expect(await repo.destinations()).toEqual({ ok: false, failure: { kind: 'unavailable' } });
    const malformed = await signedIn(json(200, { destinations: 'none' }));
    expect(await malformed.repo.destinations()).toEqual({ ok: false, failure: { kind: 'unexpected' } });
  });
});

describe('Slice B parsing', () => {
  it('reads quotes and orders strictly; the goods amount keeps null apart from 0', () => {
    expect(parseDeliveryQuote(QUOTE)?.deliveryFeeFils).toBe(2500);
    expect(parseDeliveryQuote({ ...QUOTE, deliveryFeeFils: 0 })).toBeNull();
    expect(parseDeliveryQuote({ ...QUOTE, expiresAt: 'soon' })).toBeNull();
    expect(parseMerchantOrder(ORDER)?.goodsAmountFils).toBe(12350);
    expect(parseMerchantOrder({ ...ORDER, goodsAmountFils: 0 })?.goodsAmountFils).toBe(0);
    expect(parseMerchantOrder({ ...ORDER, goodsAmountFils: null })?.goodsAmountFils).toBeNull();
    for (const goods of [-1, 1.5, '100']) expect(parseMerchantOrder({ ...ORDER, goodsAmountFils: goods })).toBeNull();
    expect(parseMerchantOrder({ ...ORDER, customerName: 5 })).toBeNull();
    expect(parseMerchantOrders([ORDER, { ...ORDER, orderId: '' }])).toBeNull();
    expect(parseMerchantAccount({ ...ACCOUNT, userNumber: undefined })?.userNumber).toBeNull();
  });
});

describe('Slice B over the session', () => {
  it('quotes without an Idempotency-Key and creates with one, sending the quote and never a fee', async () => {
    const { calls, repo } = await signedIn(json(201, QUOTE), json(201, ORDER));
    const quote = await repo.quote('a-2');
    expect(quote).toEqual({ ok: true, value: { quoteId: 'q-1', areaId: 'a-2', label: 'خلدا › الحي الشرقي', fee: 2500, expiresAt: Date.parse(QUOTE.expiresAt) } });
    expect(calls[1].url).toBe('http://localhost:5147/api/v1/merchant/delivery-quotes');
    expect(header(calls[1], 'Idempotency-Key')).toBeUndefined();
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ destinationAreaId: 'a-2' });

    const created = await repo.createOrder({ quoteId: 'q-1', areaId: 'a-2', customerPhone: '0791112223', goodsAmount: 0 }, 'key-1');
    expect(created).toMatchObject({ ok: true, value: { orderNumber: 'SH-10001', fee: 2500, goodsAmount: 12350, status: 'pending_dispatch' } });
    expect(calls[2].url).toBe('http://localhost:5147/api/v1/merchant/orders');
    expect(header(calls[2], 'Idempotency-Key')).toBe('key-1');
    expect(header(calls[2], 'Authorization')).toBe('Bearer m-at');
    // Blank optional fields are left out; an explicit zero goods amount is sent; no fee field at all.
    expect(JSON.parse(String(calls[2].init.body))).toEqual({ quoteId: 'q-1', destinationAreaId: 'a-2', customerPhone: '0791112223', goodsAmountFils: 0 });
  });

  it('lists own orders; an unknown status is an unexpected answer, not a guess', async () => {
    const { repo } = await signedIn(json(200, [ORDER]));
    expect(await repo.orders()).toMatchObject({ ok: true, value: [{ orderId: 'o-1', createdAt: Date.parse(ORDER.createdAt) }] });
    const odd = await signedIn(json(200, [{ ...ORDER, status: 'teleported' }]));
    expect(await odd.repo.orders()).toEqual({ ok: false, failure: { kind: 'unexpected' } });
  });

  it('maps the refusal codes', async () => {
    const p = (status: number, code: string, fieldErrors: Record<string, string[]> = {}) =>
      merchantWriteFailureOf({ kind: 'problem', status, code, fieldErrors, traceId: null, retryAfterSeconds: null });
    expect(p(409, 'quote_expired')).toEqual({ kind: 'quote_expired' });
    expect(p(409, 'quote_already_used')).toEqual({ kind: 'quote_used' });
    expect(p(409, 'ordering_unavailable', { ordering: ['merchant_inactive', 'later_rule'] })).toEqual({ kind: 'ordering_unavailable', blockers: ['merchant_inactive', 'unknown'], destination: false });
    expect(p(409, 'ordering_unavailable', { destinationAreaId: ['destination_not_orderable'] })).toEqual({ kind: 'ordering_unavailable', blockers: [], destination: true });
    expect(p(400, 'validation_failed', { customerPhone: ['customer_phone_invalid'] })).toEqual({ kind: 'invalid', fields: { customerPhone: 'customer_phone_invalid' } });
    expect(p(503, 'service_unavailable')).toEqual({ kind: 'unavailable' });
    expect(merchantWriteFailureOf({ kind: 'network' })).toEqual({ kind: 'network' });
  });
});

describe('failure mapping', () => {
  it.each([
    [{ kind: 'network' } as const, 'network'],
    [{ kind: 'timeout' } as const, 'network'],
    [{ kind: 'malformed', status: 200 } as const, 'unexpected'],
  ])('%o → %s', (failure, kind) => expect(merchantReadFailureOf(failure).kind).toBe(kind));

  it.each([
    [403, 'team_access_denied', 'unavailable'],
    [401, 'invalid_session', 'session'],
    [403, 'forbidden', 'forbidden'],
    [429, 'rate_limited', 'rate_limited'],
    [500, 'internal_error', 'unavailable'],
    [409, 'conflict', 'unexpected'],
  ])('%i %s → %s', (status, code, kind) =>
    expect(merchantReadFailureOf({ kind: 'problem', status, code, fieldErrors: {}, traceId: null, retryAfterSeconds: null }).kind).toBe(kind));
});

describe('view helpers', () => {
  it('maps category codes and recognises a drawable pickup', () => {
    expect(asStoredCategory('sweets_shop')).toBe('sweets_shop');
    expect(asStoredCategory('bakery')).toBe('bakery');
    expect(asStoredCategory('spaceport')).toBeNull();
    expect(asStoredCategory(null)).toBeNull();
    const pickup = { areaId: 'a', governorateId: 'g', lat: 31.9, lng: 35.9, active: true };
    expect(hasMappablePickup(pickup)).toBe(true);
    expect(hasMappablePickup({ ...pickup, lat: 0, lng: 0 })).toBe(false);
    expect(hasMappablePickup({ ...pickup, lat: 95 })).toBe(false);
    expect(hasMappablePickup(null)).toBe(false);
  });
});
