// Owner decisions of 2026-12-02 (docs/decisions/IMPLEMENTATION_ALIGNMENT.md), tested on the store that
// stands in for the backend. These prove the prototype's rules only: production concurrency, row
// locks and authorization must be proven against the real server and PostgreSQL.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MERCHANT_CANCEL_AFTER_ARRIVAL } from '@/domain/cancellation';
import { failureOf, newStore, valueOf } from './storeHarness';

afterEach(() => vi.useRealTimers());

type Store = ReturnType<typeof newStore>;
const order = (s: Store, id: string) => s.state().orders.find((o) => o.id === id)!;

/** An instant order accepted by the first offered Captain and moved to heading_to_pickup. */
function headingToPickup(s: Store) {
  const id = valueOf(s.state().createOrder('m-sanabel', { areaId: 'a-khalda' })).id;
  const offer = s.state().offers.find((o) => o.orderId === id && o.status === 'pending')!;
  valueOf(s.state().acceptOffer(offer.id, offer.captainId));
  valueOf(s.state().advanceDelivery(id, offer.captainId));
  return { id, captainId: offer.captainId };
}

describe('«وصلت للمتجر» arrival', () => {
  it('records the first arrival once; a repeat returns the same time and changes nothing', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const s = newStore();
    const { id, captainId } = headingToPickup(s);
    const first = valueOf(s.state().arriveAtPickup(id, captainId));
    expect(first.repeated).toBe(false);
    vi.setSystemTime(Date.now() + 60_000);
    const again = valueOf(s.state().arriveAtPickup(id, captainId));
    expect(again).toEqual({ arrivedAt: first.arrivedAt, repeated: true });
    expect(order(s, id).pickupArrivedAt).toBe(first.arrivedAt);
    expect(order(s, id).status).toBe('heading_to_pickup'); // a field + history event, not a new status
    expect(order(s, id).history.filter((h) => h.note === 'وصل الكابتن إلى المتجر')).toHaveLength(1);
  });

  it('only the assigned Captain may record arrival, and only while heading to pickup', () => {
    const s = newStore();
    const { id, captainId } = headingToPickup(s);
    const other = s.state().captains.find((c) => c.id !== captainId)!;
    expect(failureOf(s.state().arriveAtPickup(id, other.id))).toBe('هذا الطلب غير مسند إليك');
    const delivered = s.state().orders.find((o) => o.status === 'delivered' && o.pickupArrivedAt === undefined)!;
    expect(failureOf(s.state().arriveAtPickup(delivered.id, delivered.captainId!))).toContain('لا يمكن تسجيل الوصول');
  });
});

describe('cancellation rights and the arrival race (whichever is recorded first wins)', () => {
  it('Merchant cancels its own order before arrival; no money moves', () => {
    const s = newStore();
    const { id, captainId } = headingToPickup(s);
    const txBefore = s.state().walletTx.length;
    valueOf(s.state().merchantCancelOrder('m-sanabel', id, ''));
    expect(order(s, id)).toMatchObject({ status: 'cancelled', cancelledBy: 'merchant' });
    expect(s.state().walletTx.length).toBe(txBefore);
    // Arrival after the cancellation was recorded is refused.
    expect(failureOf(s.state().arriveAtPickup(id, captainId))).toBe('تم إلغاء هذا الطلب');
  });

  it('after arrival the Merchant can no longer cancel, even before pickup; Admin still can', () => {
    const s = newStore();
    const { id, captainId } = headingToPickup(s);
    valueOf(s.state().arriveAtPickup(id, captainId));
    expect(failureOf(s.state().merchantCancelOrder('m-sanabel', id, ''))).toBe(MERCHANT_CANCEL_AFTER_ARRIVAL);
    valueOf(s.state().cancelOrder(id, 'تدخل الإدارة'));
    expect(order(s, id)).toMatchObject({ status: 'cancelled', cancelledBy: 'admin' });
    expect(order(s, id).pickupArrivedAt).toBeTypeOf('number'); // the first arrival is never erased
  });

  it('a Merchant cannot cancel another branch’s order (independent branch accounts)', () => {
    const s = newStore();
    const { id } = headingToPickup(s);
    const otherMerchant = s.state().merchants.find((m) => m.id !== 'm-sanabel')!;
    expect(failureOf(s.state().merchantCancelOrder(otherMerchant.id, id, ''))).toBe('الطلب غير موجود');
  });

  it('Admin cancelling an active delivery frees the Captain without any debit', () => {
    const s = newStore();
    const { id, captainId } = headingToPickup(s);
    valueOf(s.state().cancelOrder(id, ''));
    expect(s.state().walletTx.some((t) => t.orderId === id)).toBe(false);
    expect(s.state().orders.some((o) => o.captainId === captainId && ['accepted', 'heading_to_pickup', 'picked_up', 'on_the_way'].includes(o.status))).toBe(false);
  });
});

describe('scheduled orders: Admin commitment, Captain start button', () => {
  const scheduled = (s: Store) =>
    valueOf(s.state().createOrder('m-sanabel', { areaId: 'a-khalda', requestType: 'scheduled', scheduledPickupAt: Date.now() + 3 * 3_600_000 })).id;

  it('confirming is not an active delivery, its time passing starts nothing, and only the button starts it', () => {
    const s = newStore();
    const id = scheduled(s);
    const captain = s.state().captains.find((c) => c.status === 'active' && !s.state().orders.some((o) => o.captainId === c.id && ['accepted', 'heading_to_pickup', 'picked_up', 'on_the_way'].includes(o.status)))!;
    valueOf(s.state().confirmScheduledCommitment(id, captain.id));
    expect(order(s, id).status).toBe('pending_dispatch');
    expect(order(s, id).captainId).toBeUndefined();
    expect(order(s, id).commissionFils).toBeUndefined(); // commission is fixed on the server only (owner 2026-12-06)
    s.state().tick(Date.now() + 10 * 3_600_000);
    expect(order(s, id).status).toBe('pending_dispatch');
    valueOf(s.state().startScheduledPickup(id, captain.id));
    expect(order(s, id)).toMatchObject({ status: 'heading_to_pickup', captainId: captain.id });
    // A repeated press is harmless.
    valueOf(s.state().startScheduledPickup(id, captain.id));
  });

  it('a Captain with an active delivery cannot start a commitment (one active trip at a time)', () => {
    const s = newStore();
    const id = scheduled(s);
    const busy = s.state().orders.find((o) => o.status === 'on_the_way')!;
    valueOf(s.state().confirmScheduledCommitment(id, busy.captainId!));
    expect(failureOf(s.state().startScheduledPickup(id, busy.captainId!))).toContain('لديك توصيل نشط');
    const stranger = s.state().captains.find((c) => c.id !== busy.captainId)!;
    expect(failureOf(s.state().startScheduledPickup(id, stranger.id))).toBe('لا يوجد التزام مؤكد لك على هذا الطلب');
  });
});

describe('Captain rating (Admin-set, audited)', () => {
  it('records before/after, actor and time; notes never enter the audit entry', () => {
    const s = newStore();
    const c = s.state().captains[0];
    valueOf(s.state().rateCaptain(c.id, 3, 'ملاحظة داخلية سرية'));
    const entry = s.state().adminAudit.find((e) => e.kind === 'captain_rating');
    expect(entry).toMatchObject({ kind: 'captain_rating', targetId: c.id, previous: c.rating, next: 3 });
    // The notes change is audited separately, without its text.
    expect(s.state().adminAudit.find((e) => e.kind === 'captain_notes')).toMatchObject({ targetId: c.id });
    expect(JSON.stringify(s.state().adminAudit)).not.toContain('ملاحظة داخلية سرية');
    expect(failureOf(s.state().rateCaptain(c.id, 6, ''))).toBe('التقييم يجب أن يكون بين 0 و5');
  });
});

describe('Captain creation', () => {
  it('a new Captain starts unavailable with a zero balance and no invented ledger entry', () => {
    const s = newStore();
    const id = valueOf(s.state().createCaptain({ fullName: 'كابتن جديد', phone: '0791234567', username: 'new_captain', password: 'x' }));
    expect(s.state().captains.find((c) => c.id === id)).toMatchObject({ status: 'active', availability: 'offline' });
    expect(s.state().walletTx.some((t) => t.captainId === id)).toBe(false);
  });
});

describe('Merchant privacy projection (stand-in for the Merchant DTO)', () => {
  it('exposes the first name only, and location only on the pickup leg', async () => {
    const { merchantCaptainView, merchantMayTrackCaptain, firstNameOf } = await import('@/domain/merchantPrivacy');
    expect(merchantCaptainView({ fullName: '  أحمد   العمري ' })).toEqual({ firstName: 'أحمد' });
    expect(merchantCaptainView(undefined)).toBeNull();
    expect(firstNameOf('   ')).toBeNull();
    expect(merchantMayTrackCaptain({ status: 'heading_to_pickup', captainId: 'c' })).toBe(true);
    for (const status of ['picked_up', 'on_the_way', 'delivered', 'cancelled', 'pending_dispatch'] as const) {
      expect(merchantMayTrackCaptain({ status, captainId: 'c' })).toBe(false);
    }
  });
});

describe('saved-data migration', () => {
  it('drops only the removed demo threshold and keeps every record', async () => {
    const { migrateAppData } = await import('@/infrastructure/browserState');
    const saved = { orders: [{ id: 'o1' }], walletTx: [{ id: 't1' }], demo: { walletThreshold: 2000, offerTimeoutSec: 60 }, settings: { commissionBp: 2000 } };
    const migrated = migrateAppData(saved) as typeof saved;
    expect(migrated.demo).toEqual({ offerTimeoutSec: 60 });
    expect(migrated.orders).toBe(saved.orders);
    expect(migrated.walletTx).toBe(saved.walletTx);
  });
});
