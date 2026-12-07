// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApplicationStore } from '@/application/store';
import type { AppData } from '@/application/data';
import { OUT_OF_RANGE_REASON, MAX_DISPATCH_ROUNDS } from '@/domain/dispatch';
import { ORDER_TOTAL_ERROR } from '@/domain/orderTotal';
import type { Captain } from '@/domain/types';
import { createSeedData } from '@/infrastructure/seed';
import { browserRepository, migrateAppData, STORAGE_KEY } from '@/infrastructure/browserState';
import { failureOf, memoryRepository, newStore, valueOf } from './storeHarness';

const PICKUP = { lat: 32.02, lng: 35.86 }; // m-sanabel
const M_PER_DEG_LAT = 111_195;
/** A Captain `km` north of the Merchant, eligible, with 5 JOD in the wallet. */
const captainAt = (id: string, km: number): Captain => ({
  id, fullName: id, phone: '0790000000', username: id, password: 'secret1', status: 'active', availability: 'available', gpsSignal: 'ok', createdAt: 0,
  lastLocation: { position: { lat: PICKUP.lat + (km * 1000) / M_PER_DEG_LAT, lng: PICKUP.lng }, recordedAt: Date.now(), source: 'demo_idle' },
});

/** Seed data with only the given Captains (each funded), so distances are exact. */
function storeWith(kms: Record<string, number>) {
  const seed = (): AppData => {
    const d = createSeedData();
    d.captains = Object.entries(kms).map(([id, km]) => captainAt(id, km));
    d.walletTx = d.captains.map((c, i) => ({ id: `tx-${i}`, captainId: c.id, type: 'recharge', amount: 5_000, createdAt: 0, actor: { role: 'admin', name: 'admin' } }));
    return d;
  };
  const store = createApplicationStore(seed, memoryRepository());
  return { state: () => store.getState() };
}
const newOrder = (s: { state: () => ReturnType<ReturnType<typeof newStore>['state']> }) =>
  valueOf(s.state().createOrder('m-sanabel', { areaId: 'a-khalda' })).id;
const pending = (s: ReturnType<typeof storeWith>, id: string) => s.state().offers.filter((o) => o.orderId === id && o.status === 'pending');
const expireRound = (s: ReturnType<typeof storeWith>, id: string) => {
  const until = Math.max(...pending(s, id).map((o) => o.expiresAt));
  s.state().tick(until + 1);
};

afterEach(() => vi.useRealTimers());

describe('2 · public rounds from the Merchant pickup', () => {
  it('round 1 → 3 nearest within 5 km; round 2 → next 3 within 10 km; round 3 → the rest within 10 km; never beyond', () => {
    const s = storeWith({ c1: 1, c2: 2, c3: 3, c4: 4, c5: 6, c6: 7, c7: 9, c8: 9.5, far: 12 });
    const id = newOrder(s);
    expect(pending(s, id).map((o) => o.captainId)).toEqual(['c1', 'c2', 'c3']);
    expireRound(s, id);
    expect(pending(s, id).map((o) => [o.captainId, o.attempt])).toEqual([['c4', 2], ['c5', 2], ['c6', 2]]);
    expireRound(s, id);
    expect(pending(s, id).map((o) => [o.captainId, o.attempt])).toEqual([['c7', 3], ['c8', 3]]);
    expireRound(s, id);
    const order = s.state().orders.find((o) => o.id === id)!;
    expect(order.status).toBe('dispatch_expired');
    const offered = s.state().offers.filter((o) => o.orderId === id).map((o) => o.captainId);
    expect(offered).not.toContain('far');
    expect(new Set(offered).size).toBe(offered.length);
  });

  it('a round with nobody new in range is skipped, not waited out', () => {
    const s = storeWith({ c5: 6, c6: 8 });
    const id = newOrder(s);
    expect(pending(s, id).map((o) => [o.captainId, o.attempt])).toEqual([['c5', 2], ['c6', 2]]);
    expect(s.state().orders.find((o) => o.id === id)!.history.some((h) => h.note?.includes('الجولة 1 من 3: لا يوجد مستلم جديد'))).toBe(true);
  });

  it('only Captains beyond 10 km → straight to the Admin queue with the range reason', () => {
    const s = storeWith({ far: 12 });
    const id = newOrder(s);
    const order = s.state().orders.find((o) => o.id === id)!;
    expect(order).toMatchObject({ status: 'dispatch_expired', queueReason: OUT_OF_RANGE_REASON, dispatchAttempt: MAX_DISPATCH_ROUNDS });
    expect(s.state().offers.some((o) => o.orderId === id)).toBe(false);
  });

  it('the first acceptance ends the rounds; broadcast OFF withdraws open public offers and starts none', () => {
    const s = storeWith({ c1: 1, c2: 2, c3: 3, c4: 4 });
    const a = newOrder(s);
    const [first, second] = pending(s, a);
    valueOf(s.state().acceptOffer(first.id, first.captainId));
    expect(failureOf(s.state().acceptOffer(second.id, second.captainId))).toBe('لم يعد هذا العرض متاحاً');
    const b = newOrder(s);
    valueOf(s.state().setPublicBroadcast(false));
    expect(pending(s, b)).toHaveLength(0);
    s.state().tick(Date.now() + 5 * 60_000);
    expect(pending(s, b)).toHaveLength(0);
    expect(s.state().orders.find((o) => o.id === b)!.status).toBe('pending_dispatch');
  });
});

describe('8 · commission rate setting and password reset', () => {
  it('reset: new password works, old one stops, the audit never holds a password', () => {
    const { state } = newStore();
    const merchant = state().merchants[0];
    const old = merchant.password;
    expect(valueOf(state().resetAccountPassword({ role: 'merchant', id: merchant.id }, 'Tmp9xKq2Lm'))).toEqual({ name: merchant.businessName, username: merchant.username });
    expect(state().authenticate(merchant.username, 'Tmp9xKq2Lm').ok).toBe(true);
    expect(state().authenticate(merchant.username, old).ok).toBe(false);
    const entry = state().adminAudit[0];
    expect(entry).toMatchObject({ kind: 'password_reset', targetRole: 'merchant', targetId: merchant.id });
    expect(JSON.stringify(state().adminAudit)).not.toContain('Tmp9xKq2Lm');
    expect(JSON.stringify(state().adminAudit)).not.toContain(old);
  });

  it('reset: captains too; unknown accounts and short passwords are refused', () => {
    const { state } = newStore();
    const captain = state().captains[0];
    valueOf(state().resetAccountPassword({ role: 'captain', id: captain.id }, 'Abcdef2345'));
    expect(state().authenticate(captain.username, 'Abcdef2345').ok).toBe(true);
    expect(failureOf(state().resetAccountPassword({ role: 'captain', id: 'nobody' }, 'Abcdef2345'))).toBe('الحساب غير موجود');
    expect(state().resetAccountPassword({ role: 'merchant', id: state().merchants[0].id }, '123').ok).toBe(false);
  });
});

describe('9 · createOrder with «مجموع الطلب»', () => {
  it('stores a valid total, leaves a blank one absent and refuses an invalid one', () => {
    const { state } = newStore();
    const withTotal = valueOf(state().createOrder('m-sanabel', { areaId: 'a-khalda', orderTotal: 12_500 })).id;
    const blank = valueOf(state().createOrder('m-sanabel', { areaId: 'a-khalda' })).id;
    expect(state().orders.find((o) => o.id === withTotal)!.mealValue).toBe(12_500);
    expect(state().orders.find((o) => o.id === blank)!.mealValue).toBeUndefined();
    const bad = state().createOrder('m-sanabel', { areaId: 'a-khalda', orderTotal: -1 });
    expect(bad.ok === false && bad.code).toBe('invalid_total');
    expect(failureOf(state().createOrder('m-sanabel', { areaId: 'a-khalda', orderTotal: 1.5 }))).toBe(ORDER_TOTAL_ERROR);
  });

  // Superseded 2026-12-02 (D-A88): no customer pin in V1 — the area alone is the destination.
  it('a new order never stores customer coordinates', () => {
    const { state } = newStore();
    const id = (state().createOrder('m-sanabel', { areaId: 'a-khalda' }) as { ok: true; value: { id: string } }).value.id;
    expect(state().orders.find((o) => o.id === id)!.destination.position).toBeUndefined();
  });
});

describe('saved demo data from before this change is upgraded, not reset', () => {
  it('adds the audit trail and default rate and keeps every record', () => {
    const old = createSeedData() as unknown as Record<string, unknown>;
    delete old.adminAudit;
    old.settings = { publicBroadcast: false };
    const migrated = migrateAppData(old) as AppData;
    expect(migrated.adminAudit).toEqual([]);
    expect(migrated.settings).toEqual({ publicBroadcast: false, commissionBp: 2000 });
    expect(migrated.orders).toBe(old.orders);
    expect(migrated.walletTx).toBe(old.walletTx);
  });

  it('the browser repository loads such data instead of discarding it', () => {
    const old = createSeedData() as unknown as Record<string, unknown>;
    delete old.adminAudit;
    old.settings = { publicBroadcast: true };
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, state: old }));
    const loaded = browserRepository.load();
    expect(loaded?.settings.commissionBp).toBe(2000);
    expect(loaded?.orders).toHaveLength((old.orders as unknown[]).length);
    localStorage.clear();
  });
});
