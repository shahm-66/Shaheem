/**
 * Opt-in live acceptance for the live Merchant portal (Slices A and B) against a running **local**
 * SHAHM API on an isolated database. Skipped unless `SHAHM_LIVE_API` is set. It provisions synthetic data
 * through the Admin routes (a governorate, two areas, two Merchant branches, coverage and a price),
 * so never point it at a hosted environment.
 *
 *   SHAHM_LIVE_API=http://localhost:5147 SHAHM_LIVE_ADMIN_USER=<admin> SHAHM_LIVE_ADMIN_PASSWORD_FILE=<file> \
 *   SHAHM_LIVE_MERCHANT_PASSWORD_FILE=<file with a synthetic password that meets D-P53> npx vitest run tests/live
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createBackendWiring, type BackendWiring } from '@/app/backend';
import { browserLikeFetch } from './browser';

const API = process.env.SHAHM_LIVE_API;
const ADMIN_USER = process.env.SHAHM_LIVE_ADMIN_USER ?? '';
const read = (env: string) => readFileSync(process.env[env] ?? '', 'utf8').trim();

/** An Admin command through the real session (bearer + Idempotency-Key); returns the parsed body. */
async function admin(wiring: BackendWiring, path: string, method: 'POST' | 'PUT' | 'PATCH', body: unknown) {
  const out = await wiring.client.request(path, { method, body, headers: { 'Idempotency-Key': randomUUID() } });
  if (!out.ok) throw new Error(`${method} ${path} failed: ${JSON.stringify(out.failure)}`);
  return out.body as Record<string, unknown>;
}

const tag = () => randomBytes(3).toString('hex');
const phone = () => `079${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;

describe.skipIf(!API)('live Merchant portal against a local API (opt-in)', () => {
  it('two branches: own account, eligibility from coverage + price, isolation, reload, role separation, sign-out', async () => {
    const merchantPassword = read('SHAHM_LIVE_MERCHANT_PASSWORD_FILE');

    // Admin tab: provision a catalogue and two branches whose pickup is in area A.
    const adminTab = createBackendWiring(API!, browserLikeFetch().impl);
    expect((await adminTab.client.signIn(ADMIN_USER, read('SHAHM_LIVE_ADMIN_PASSWORD_FILE'))).ok).toBe(true);
    const t = tag();
    const gov = await admin(adminTab, '/admin/governorates', 'POST', { nameAr: `محافظة ${t}` });
    const areaA = await admin(adminTab, '/admin/areas', 'POST', { governorateId: gov.governorateId, nameAr: `منطقة الاستلام ${t}` });
    const areaB = await admin(adminTab, '/admin/areas', 'POST', { governorateId: gov.governorateId, nameAr: `منطقة التوصيل ${t}` });
    const branch = async (n: number) =>
      admin(adminTab, '/admin/merchants', 'POST', {
        storeName: `فرع ${n} ${t}`, categoryCode: 'restaurant', phoneNumber: phone(), username: `live_m${n}_${t}`, password: merchantPassword,
        pickup: { areaId: areaA.areaId, latitude: 31.95 + n / 1000, longitude: 35.9 },
      });
    const one = await branch(1);
    const two = await branch(2);

    // Merchant tab 1: own account; nothing orderable yet (the branch has no coverage or price).
    const tab1 = browserLikeFetch();
    const m1 = createBackendWiring(API!, tab1.impl);
    expect(await m1.client.signIn(String(one.username), 'definitely wrong', 'merchant')).toEqual({ ok: false, failure: 'invalid_credentials' });
    expect((await m1.client.signIn(String(one.username), merchantPassword, 'merchant')).ok).toBe(true);
    expect(tab1.jar.has('__Host-shahm_refresh')).toBe(true);
    const acc1 = await m1.merchant.account();
    expect(acc1).toMatchObject({ ok: true, value: { merchantId: one.merchantId, storeName: `فرع 1 ${t}`, category: 'restaurant', active: true, pickup: { areaId: areaA.areaId, active: true } } });
    expect(await m1.merchant.destinations()).toEqual({ ok: true, value: { orderingAvailable: false, blockers: ['no_orderable_destination'], destinations: [] } });

    // Coverage alone is not orderable (coverage ≠ price, D-A95).
    await admin(adminTab, `/admin/merchants/${one.merchantId}/coverage`, 'PUT', { action: 'enable', areaIds: [areaB.areaId] });
    expect(await m1.merchant.destinations()).toMatchObject({ ok: true, value: { orderingAvailable: false, destinations: [] } });
    // Coverage + a positive active price → orderable with that fee.
    await admin(adminTab, `/admin/merchants/${one.merchantId}/pricing/${areaB.areaId}`, 'PUT', { deliveryFeeFils: 2500 });
    const dest1 = await m1.merchant.destinations();
    expect(dest1).toMatchObject({ ok: true, value: { orderingAvailable: true, blockers: [] } });
    if (dest1.ok) expect(dest1.value.destinations).toEqual([{ areaId: areaB.areaId, label: `منطقة التوصيل ${t}`, fee: 2500 }]);

    // Merchant tab 2: the other branch sees only its own data.
    const m2 = createBackendWiring(API!, browserLikeFetch().impl);
    expect((await m2.client.signIn(String(two.username), merchantPassword, 'merchant')).ok).toBe(true);
    expect(await m2.merchant.account()).toMatchObject({ ok: true, value: { merchantId: two.merchantId, storeName: `فرع 2 ${t}` } });
    expect(await m2.merchant.destinations()).toMatchObject({ ok: true, value: { orderingAvailable: false, destinations: [] } });

    // Role separation: a Merchant cannot sign in as admin_web, and its token cannot read Admin routes.
    const asAdmin = createBackendWiring(API!, browserLikeFetch().impl);
    expect(await asAdmin.client.signIn(String(one.username), merchantPassword, 'admin')).toEqual({ ok: false, failure: 'invalid_credentials' });
    expect(await m1.registrations.listPending(1)).toEqual({ ok: false, failure: { kind: 'forbidden' } });
    expect(m1.client.currentAdmin()).toBeNull();

    // Admin deactivates branch 1 commercially: ordering is blocked (no destinations, never a stale
    // list) while the account stays readable and shows the inactive state. Note: stopping the pickup
    // *area* does not block today — `pickup_inactive` follows the pickup row's own flag, which no
    // route changes yet (reported as an open item in the Slice A record).
    await admin(adminTab, `/admin/merchants/${one.merchantId}`, 'PATCH', {
      storeName: `فرع 1 ${t}`, categoryCode: 'restaurant', phoneNumber: String(one.storePhoneNumber), isActive: false,
    });
    expect(await m1.merchant.destinations()).toEqual({ ok: true, value: { orderingAvailable: false, blockers: ['merchant_inactive'], destinations: [] } });
    expect(await m1.merchant.account()).toMatchObject({ ok: true, value: { active: false, pickup: { active: true } } });

    // Reload: a new wiring on the same cookie jar restores the Merchant (not an Admin).
    const reloaded = createBackendWiring(API!, tab1.impl);
    expect(await reloaded.client.restore()).toMatchObject({ status: 'restored', user: { role: 'merchant', username: one.username } });
    expect(await reloaded.merchant.account()).toMatchObject({ ok: true, value: { merchantId: one.merchantId } });

    // Sign-out revokes the server session: the cookie no longer restores anything.
    await reloaded.client.signOut();
    expect(reloaded.client.currentUser()).toBeNull();
    expect(await createBackendWiring(API!, tab1.impl).client.restore()).toEqual({ status: 'absent' });
  });

  it('Slice B: the quoted fee survives an Admin price change, goods amounts are kept as entered, quotes stay with their branch', async () => {
    const merchantPassword = read('SHAHM_LIVE_MERCHANT_PASSWORD_FILE');
    const adminTab = createBackendWiring(API!, browserLikeFetch().impl);
    expect((await adminTab.client.signIn(ADMIN_USER, read('SHAHM_LIVE_ADMIN_PASSWORD_FILE'))).ok).toBe(true);
    const t = tag();
    const gov = await admin(adminTab, '/admin/governorates', 'POST', { nameAr: `محافظة ب ${t}` });
    const pickup = await admin(adminTab, '/admin/areas', 'POST', { governorateId: gov.governorateId, nameAr: `استلام ب ${t}` });
    const dest = await admin(adminTab, '/admin/areas', 'POST', { governorateId: gov.governorateId, nameAr: `توصيل ب ${t}` });
    const branch = async (n: number) => {
      const created = await admin(adminTab, '/admin/merchants', 'POST', {
        storeName: `فرع ب${n} ${t}`, categoryCode: 'restaurant', phoneNumber: phone(), username: `live_b${n}_${t}`, password: merchantPassword,
        pickup: { areaId: pickup.areaId, latitude: 31.95, longitude: 35.9 },
      });
      await admin(adminTab, `/admin/merchants/${created.merchantId}/coverage`, 'PUT', { action: 'enable', areaIds: [dest.areaId] });
      await admin(adminTab, `/admin/merchants/${created.merchantId}/pricing/${dest.areaId}`, 'PUT', { deliveryFeeFils: 2500 });
      const wiring = createBackendWiring(API!, browserLikeFetch().impl);
      expect((await wiring.client.signIn(String(created.username), merchantPassword, 'merchant')).ok).toBe(true);
      return { id: String(created.merchantId), wiring };
    };
    const one = await branch(1);
    const two = await branch(2);
    const areaId = String(dest.areaId);

    // Quote 2.500, Admin raises the price to 3.500, the original order is still charged 2.500.
    const quote = await one.wiring.merchant.quote(areaId);
    expect(quote).toMatchObject({ ok: true, value: { fee: 2500 } });
    if (!quote.ok) return;
    await admin(adminTab, `/admin/merchants/${one.id}/pricing/${areaId}`, 'PUT', { deliveryFeeFils: 3500 });
    // Another branch cannot use this quote.
    expect(await two.wiring.merchant.createOrder({ quoteId: quote.value.quoteId, areaId }, randomUUID())).toMatchObject({ ok: false, failure: { kind: 'invalid', fields: { quoteId: 'quote_invalid' } } });
    const key = randomUUID();
    const honored = await one.wiring.merchant.createOrder({ quoteId: quote.value.quoteId, areaId, goodsAmount: 12350 }, key);
    expect(honored).toMatchObject({ ok: true, value: { fee: 2500, goodsAmount: 12350, status: 'pending_dispatch' } });
    if (!honored.ok) return;
    expect(honored.value.orderNumber).toMatch(/^SH-\d+$/);
    // Same key after a lost answer: the same order, not a second one.
    expect(await one.wiring.merchant.createOrder({ quoteId: quote.value.quoteId, areaId, goodsAmount: 12350 }, key)).toMatchObject({ ok: true, value: { orderId: honored.value.orderId } });
    // A new key on a used quote is refused.
    expect(await one.wiring.merchant.createOrder({ quoteId: quote.value.quoteId, areaId }, randomUUID())).toEqual({ ok: false, failure: { kind: 'quote_used' } });

    // A new order uses the current price; zero and omitted goods amounts stay apart.
    const fresh = await one.wiring.merchant.quote(areaId);
    expect(fresh).toMatchObject({ ok: true, value: { fee: 3500 } });
    if (!fresh.ok) return;
    expect(await one.wiring.merchant.createOrder({ quoteId: fresh.value.quoteId, areaId, goodsAmount: 0 }, randomUUID())).toMatchObject({ ok: true, value: { fee: 3500, goodsAmount: 0 } });
    const third = await one.wiring.merchant.quote(areaId);
    if (!third.ok) throw new Error('quote failed');
    expect(await one.wiring.merchant.createOrder({ quoteId: third.value.quoteId, areaId }, randomUUID())).toMatchObject({ ok: true, value: { goodsAmount: null } });

    // Own-branch lists: three orders for branch one, none for branch two; numbers are distinct.
    const mine = await one.wiring.merchant.orders({ page: 1 });
    expect(mine.ok && mine.value.total).toBe(3);
    if (mine.ok) expect(new Set(mine.value.items.map((o) => o.orderNumber)).size).toBe(3);
    expect(await two.wiring.merchant.orders({ page: 1 })).toMatchObject({ ok: true, value: { total: 0, items: [] } });
    // The user number appears in the own account view.
    expect(await one.wiring.merchant.account()).toMatchObject({ ok: true, value: { userNumber: expect.stringMatching(/^U-\d+$/) } });
  });
});
