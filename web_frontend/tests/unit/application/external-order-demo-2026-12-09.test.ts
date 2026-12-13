// D-A114 demo «طلب كابتن خارجي» (demo parity, D-A115): the Admin creates an immediate demo order on
// behalf of one Merchant branch; it is priced and dispatched like any Merchant order. These prove the
// prototype's rules only, not the planned server contract.
import { describe, expect, it } from 'vitest';
import type { ExternalOrderInput } from '@/application/store';
import { failureOf, newStore, valueOf } from './storeHarness';

const POINT = { lat: 31.99, lng: 35.84 };
const input = (over: Partial<ExternalOrderInput> = {}): ExternalOrderInput => ({
  areaId: 'a-khalda',
  destination: { position: POINT, address: 'شارع وصفي التل، خلدا', placeId: null },
  buildingDetails: 'عمارة 12، الطابق 3',
  zoneConfirmed: true,
  customerPhone: '0791234567',
  deliveryNotes: 'اتصل عند الوصول',
  ...over,
});

describe('demo external captain request', () => {
  it('creates an admin_external order with the branch pickup, the area price and the exact point, then dispatches it', () => {
    const s = newStore();
    const before = s.state().orders.length;
    const { id, reference } = valueOf(s.state().createExternalOrder('m-sanabel', input()));
    const order = s.state().orders.find((o) => o.id === id)!;
    const merchant = s.state().merchants.find((m) => m.id === 'm-sanabel')!;
    const price = s.state().prices.find((p) => p.merchantId === 'm-sanabel' && p.areaId === 'a-khalda')!;
    expect(s.state().orders).toHaveLength(before + 1);
    expect(reference).toMatch(/^SH-\d+$/);
    expect(order.origin).toBe('admin_external');
    expect(order.pickup.position).toEqual(merchant.pickup);
    expect(order.deliveryPrice).toBe(price.price);
    expect(order.areaId).toBe('a-khalda');
    expect(order.destination.position).toBeUndefined(); // area-priced; the Captain view of the point is open (D-P61)
    expect(order.externalDestination).toMatchObject({ position: POINT, address: 'شارع وصفي التل، خلدا', buildingDetails: 'عمارة 12، الطابق 3' });
    expect(order.customerPhone).toBe('0791234567');
    expect(order.deliveryInstructions).toBe('اتصل عند الوصول');
    expect(order.mealValue).toBeUndefined(); // no goods amount from this route (D-P59)
    expect(order.history[0]).toMatchObject({ actor: { role: 'admin' } });
    // Normal dispatch: the seed has public broadcast on, so the first round offers it.
    expect(order.status).toBe('awaiting_captain');
    expect(s.state().offers.some((o) => o.orderId === id && o.status === 'pending')).toBe(true);
  });

  it('a Captain accepts it like any order and the commission is snapshotted on the fee (D-A84)', () => {
    const s = newStore();
    const { id } = valueOf(s.state().createExternalOrder('m-sanabel', input()));
    const offer = s.state().offers.find((o) => o.orderId === id && o.status === 'pending')!;
    valueOf(s.state().acceptOffer(offer.id, offer.captainId));
    const order = s.state().orders.find((o) => o.id === id)!;
    expect(order.captainId).toBe(offer.captainId);
    expect(order.commissionFils).toBeGreaterThan(0);
    expect(order.commissionBp).toBe(s.state().settings.commissionBp);
  });

  it('with public broadcast off it waits in the Admin queue', () => {
    const s = newStore();
    valueOf(s.state().setPublicBroadcast(false));
    const { id } = valueOf(s.state().createExternalOrder('m-sanabel', input()));
    expect(s.state().orders.find((o) => o.id === id)!.status).toBe('pending_dispatch');
  });

  it('refuses invalid input and creates nothing', () => {
    const s = newStore();
    const before = s.state().orders.length;
    const cases: [Partial<ExternalOrderInput>, string][] = [
      [{ destination: null }, 'destination_point_invalid'],
      [{ destination: { position: { lat: 0, lng: 0 }, address: 'x', placeId: null } }, 'destination_point_invalid'],
      [{ destination: { position: POINT, address: '', placeId: null }, buildingDetails: '  ' }, 'destination_address_invalid'],
      // D-A116: the 20-character address + 481 = 501 stored characters (the «، » separator is not counted).
      [{ buildingDetails: 'x'.repeat(481) }, 'destination_address_invalid'],
      [{ areaId: '' }, 'no_area'],
      [{ zoneConfirmed: false }, 'zone_review_required'],
      [{ customerPhone: '0812345678' }, 'customer_phone_invalid'],
      [{ deliveryNotes: 'x'.repeat(501) }, 'delivery_notes_too_long'],
      [{ expectedFee: 1 }, 'fee_changed'],
    ];
    for (const [over, code] of cases) {
      const result = s.state().createExternalOrder('m-sanabel', input(over));
      failureOf(result);
      expect(result.ok ? null : result.code, JSON.stringify(over)).toBe(code);
    }
    expect(failureOf(s.state().createExternalOrder('missing', input()))).toBe('اختر التاجر.');
    expect(s.state().orders).toHaveLength(before);
  });

  it('accepts address plus building details of exactly 500 stored characters (D-A116)', () => {
    const s = newStore();
    expect(s.state().createExternalOrder('m-sanabel', input({ buildingDetails: 'x'.repeat(480) })).ok).toBe(true);
  });

  it('refuses an uncovered or unpriced area and a stopped branch', () => {
    const s = newStore();
    const uncovered = s.state().areas.find((a) => !s.state().coverage.some((c) => c.merchantId === 'm-sanabel' && c.areaId === a.id))!;
    const r1 = s.state().createExternalOrder('m-sanabel', input({ areaId: uncovered.id }));
    expect(r1.ok ? null : r1.code).not.toBeNull();
    valueOf(s.state().setMerchantStatus('m-sanabel', false));
    const r2 = s.state().createExternalOrder('m-sanabel', input());
    expect(r2.ok ? null : r2.code).toBe('merchant_inactive');
  });
});
