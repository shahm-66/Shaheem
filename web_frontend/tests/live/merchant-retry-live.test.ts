// @vitest-environment jsdom
/**
 * Opt-in live check of the order retry fix (2026-12-07) against a running **local** SHAHM API on an
 * isolated database. Skipped unless `SHAHM_LIVE_API` is set. It provisions a synthetic governorate,
 * two areas and one Merchant branch through the Admin routes, so never point it at a hosted API.
 *
 * The real `useLiveOrderForm` hook talks to the real API through a fetch that lets the first
 * `POST /merchant/orders` reach the server and then drops its answer, as a lost connection would.
 * The Merchant closes and reopens the review and retries: the server must replay the original order,
 * and the branch must hold exactly one order.
 *
 *   SHAHM_LIVE_API=http://localhost:5147 SHAHM_LIVE_ADMIN_USER=<admin> SHAHM_LIVE_ADMIN_PASSWORD_FILE=<file> \
 *   SHAHM_LIVE_MERCHANT_PASSWORD_FILE=<file with a synthetic password that meets D-P53> npx vitest run tests/live
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createBackendWiring, type BackendWiring } from '@/app/backend';
import type { MerchantOrderView } from '@/application/merchantPortal';
import { useLiveOrderForm } from '@/features/merchant/live/useLiveOrderForm';
import { browserLikeFetch } from './browser';

const API = process.env.SHAHM_LIVE_API;
const ADMIN_USER = process.env.SHAHM_LIVE_ADMIN_USER ?? '';
const read = (env: string) => readFileSync(process.env[env] ?? '', 'utf8').trim();

async function admin(wiring: BackendWiring, path: string, method: 'POST' | 'PUT', body: unknown) {
  const out = await wiring.client.request(path, { method, body, headers: { 'Idempotency-Key': randomUUID() } });
  if (!out.ok) throw new Error(`${method} ${path} failed: ${JSON.stringify(out.failure)}`);
  return out.body as Record<string, unknown>;
}

/** One browser tab whose first order submission is saved by the server but whose answer is lost. */
function lossyTab() {
  const tab = browserLikeFetch();
  let dropped = 0;
  const bodies: string[] = [];
  const keys: string[] = [];
  const impl: typeof fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const isOrder = init?.method === 'POST' && /\/merchant\/orders$/.test(url);
    if (isOrder) {
      bodies.push(String(init?.body));
      keys.push(new Headers(init?.headers).get('Idempotency-Key') ?? '');
    }
    const response = await tab.impl(input, init);
    if (isOrder && dropped === 0) {
      dropped++;
      await response.text(); // The server finished and answered; the client never sees it.
      throw new TypeError('Failed to fetch');
    }
    return response;
  };
  return { impl, bodies, keys };
}

describe.skipIf(!API)('order retry fix against a local API (opt-in)', () => {
  it('saved, answer lost, review closed and reopened: the retry replays the original order and one row exists', async () => {
    const merchantPassword = read('SHAHM_LIVE_MERCHANT_PASSWORD_FILE');
    const adminTab = createBackendWiring(API!, browserLikeFetch().impl);
    expect((await adminTab.client.signIn(ADMIN_USER, read('SHAHM_LIVE_ADMIN_PASSWORD_FILE'))).ok).toBe(true);
    const t = randomBytes(3).toString('hex');
    const gov = await admin(adminTab, '/admin/governorates', 'POST', { nameAr: `محافظة إعادة ${t}` });
    const pickup = await admin(adminTab, '/admin/areas', 'POST', { governorateId: gov.governorateId, nameAr: `استلام إعادة ${t}` });
    const dest = await admin(adminTab, '/admin/areas', 'POST', { governorateId: gov.governorateId, nameAr: `توصيل إعادة ${t}` });
    const created = await admin(adminTab, '/admin/merchants', 'POST', {
      storeName: `فرع إعادة ${t}`, categoryCode: 'restaurant', phoneNumber: `079${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`,
      username: `live_retry_${t}`, password: merchantPassword, pickup: { areaId: pickup.areaId, latitude: 31.95, longitude: 35.9 },
    });
    await admin(adminTab, `/admin/merchants/${created.merchantId}/coverage`, 'PUT', { action: 'enable', areaIds: [dest.areaId] });
    await admin(adminTab, `/admin/merchants/${created.merchantId}/pricing/${dest.areaId}`, 'PUT', { deliveryFeeFils: 2500 });

    const lossy = lossyTab();
    const merchant = createBackendWiring(API!, lossy.impl);
    expect((await merchant.client.signIn(String(created.username), merchantPassword, 'merchant')).ok).toBe(true);

    const created$: MerchantOrderView[] = [];
    const { result } = renderHook(() => useLiveOrderForm(merchant.merchant, { onCreated: (o) => created$.push(o), onDestinationsChanged: vi.fn() }));
    act(() => result.current.selectArea(String(dest.areaId)));
    await waitFor(() => expect(result.current.quote.status).toBe('ok'));
    act(() => {
      result.current.set('customerName', 'عميل تجريبي');
      result.current.set('goodsTotal', '12.350');
    });
    act(() => void result.current.openReview());
    await act(() => result.current.confirm());
    // The answer was lost: the outcome is unknown and the attempt is kept.
    expect(result.current.unresolved).toBe(true);
    expect(result.current.review?.outcomeUnknown).toBe(true);
    act(() => result.current.closeReview());
    act(() => void result.current.openReview());
    expect(result.current.review?.outcomeUnknown).toBe(true);
    await act(() => result.current.confirm());

    expect(created$).toHaveLength(1);
    expect(result.current.unresolved).toBe(false);
    expect(lossy.keys).toHaveLength(2);
    expect(lossy.keys[1]).toBe(lossy.keys[0]);
    expect(lossy.bodies[1]).toBe(lossy.bodies[0]);
    // Exactly one stored order, and it is the one the retry returned.
    const mine = await merchant.merchant.orders({ page: 1 });
    expect(mine.ok && mine.value.items.map((o) => o.orderNumber)).toEqual([created$[0].orderNumber]);
    expect(created$[0]).toMatchObject({ fee: 2500, goodsAmount: 12350 });
  });
});
