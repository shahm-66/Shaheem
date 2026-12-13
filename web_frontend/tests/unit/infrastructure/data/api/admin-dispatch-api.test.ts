// The Admin dispatch API module and repository (Slice C1, D-A117; review fix 2026-12-12): strict
// queue and candidate parsing (a malformed answer is a failure, never a guessed row), the status
// filter sent to the server, the private offer with its Idempotency-Key, and the C1 refusals.
import { describe, expect, it, vi } from 'vitest';
import { createAdminDispatchApi, parseOfferCandidates, parseQueueOrder } from '@/infrastructure/data/api/modules/adminDispatch/adminDispatchApi';
import { createAdminDispatchRepository } from '@/infrastructure/data/repositories/adminDispatchRepository';
import type { ApiResult } from '@/infrastructure/data/api/transport';

export const queueDto = (over: Record<string, unknown> = {}) => ({
  orderId: 'o-1', orderNumber: 'SH-7', status: 'pending_dispatch', merchantId: 'm-1', storeName: 'مطعم', destinationLabel: 'عبدون',
  deliveryFeeFils: 2500, goodsAmountFils: null, createdAt: '2026-12-12T08:00:00Z', openOffer: null, origin: 'admin_external', ...over,
});
const offer = { offerId: 'f-1', captainUserId: 'c-1', captainName: 'كابتن أول', createdAt: '2026-12-12T08:01:00Z', expiresAt: '2026-12-12T08:03:00Z', remainingSeconds: 120 };
const candidate = (over: Record<string, unknown> = {}) => ({
  captainUserId: 'c-1', username: 'cap.one', fullName: 'كابتن أول', eligible: true, reasons: [],
  locationAgeSeconds: 10, distanceMeters: 1200, ...over,
});
const page = (items: unknown[], over: Record<string, unknown> = {}) => ({ items, page: 1, pageSize: 10, returnedCount: items.length, total: items.length, ...over });
const ok = (body: unknown, headers = new Headers()): ApiResult => ({ ok: true, status: 200, headers, body });
const refused = (status: number, code: string, fieldErrors: Record<string, string[]> = {}): ApiResult =>
  ({ ok: false, failure: { kind: 'problem', status, code, fieldErrors, retryAfterSeconds: null } } as unknown as ApiResult);

describe('admin dispatch API module', () => {
  it('reads both origins and both statuses, and requires the status and the live offer to agree', () => {
    expect(parseQueueOrder(queueDto())).toMatchObject({ origin: 'admin_external', openOffer: null });
    expect(parseQueueOrder(queueDto({ status: 'offered_privately', openOffer: offer, origin: 'merchant_portal', goodsAmountFils: 12350 })))
      .toMatchObject({ status: 'offered_privately', openOffer: { captainName: 'كابتن أول' }, goodsAmountFils: 12350 });
    for (const bad of [
      { status: 'offered_privately' }, { openOffer: offer }, { status: 'accepted' }, { origin: 'other' }, { deliveryFeeFils: 0 },
      { deliveryFeeFils: '2500' }, { createdAt: 'yesterday' }, { goodsAmountFils: -1 }, { openOffer: { ...offer, remainingSeconds: -1 } },
    ]) expect(parseQueueOrder(queueDto(bad))).toBeUndefined();
  });

  it('reads candidates strictly: a verdict that contradicts its reasons is malformed', () => {
    const body = { orderId: 'o-1', orderNumber: 'SH-7', status: 'pending_dispatch', offerable: true, candidates: [candidate(), candidate({ captainUserId: 'c-2', eligible: false, reasons: ['location_stale'], locationAgeSeconds: null, distanceMeters: null })], page: 1, pageSize: 10, returnedCount: 2, total: 2, eligibleTotal: 1 };
    expect(parseOfferCandidates(body)?.candidates.map((c) => c.reasons)).toEqual([[], ['location_stale']]);
    expect(parseOfferCandidates({ ...body, returnedCount: 1, total: 1, candidates: [candidate({ eligible: true, reasons: ['not_available'] })] })).toBeUndefined();
    expect(parseOfferCandidates({ ...body, returnedCount: 1, total: 1, candidates: [candidate({ eligible: false, reasons: [] })] })).toBeUndefined();
    expect(parseOfferCandidates({ ...body, returnedCount: 1, total: 1, candidates: [candidate({ locationAgeSeconds: -1 })] })).toBeUndefined();
    expect(parseOfferCandidates({ ...body, returnedCount: 1, total: 1, candidates: [candidate({ locationAgeSeconds: undefined })] })).toBeUndefined();
  });

  it('sends the filter to the server, encodes the reference, and posts the offer with its key', async () => {
    const request = vi.fn(async () => ok(page([queueDto()])));
    const api = createAdminDispatchApi({ request });
    await api.queue({ status: 'offered_privately', page: '2' });
    expect(request).toHaveBeenLastCalledWith('/admin/orders/directory', { query: { status: 'offered_privately', page: '2' } });
    request.mockResolvedValueOnce(ok(queueDto({ status: 'offered_privately', openOffer: offer })));
    await api.privateOffer('SH-7', 'c-1', 'key-1');
    expect(request).toHaveBeenLastCalledWith('/admin/orders/SH-7/private-offer', { method: 'POST', body: { captainUserId: 'c-1' }, headers: { 'Idempotency-Key': 'key-1' } });
    request.mockResolvedValueOnce(ok(page([queueDto(), { broken: true }])));
    expect(await api.queue({ page: '1' })).toMatchObject({ ok: false, failure: { kind: 'malformed' } });
  });
});

describe('admin dispatch repository', () => {
  it('maps rows, candidates and the C1 refusals; a lost answer stays retryable', async () => {
    const request = vi.fn();
    const port = createAdminDispatchRepository(createAdminDispatchApi({ request }));
    request.mockResolvedValueOnce(ok(page([queueDto({ status: 'offered_privately', openOffer: offer })], { total: 11 })));
    const queue = await port.queue({ page: 1 });
    expect(request).toHaveBeenLastCalledWith('/admin/orders/directory', { query: { page: '1' } });
    expect(queue).toMatchObject({ ok: true, value: { total: 11, items: [{ orderNumber: 'SH-7', fee: 2500, createdAt: Date.parse('2026-12-12T08:00:00Z'), openOffer: { expiresAt: Date.parse(offer.expiresAt) } }] } });

    request.mockResolvedValueOnce(ok({ orderId: 'o-1', orderNumber: 'SH-7', status: 'pending_dispatch', offerable: true, candidates: [candidate()], page: 1, pageSize: 10, returnedCount: 1, total: 1, eligibleTotal: 1 }));
    expect(await port.candidates('SH-7', { page: 1 })).toMatchObject({ ok: true, value: { offerable: true, candidates: [{ distanceMeters: 1200, locationAgeSeconds: 10 }] } });

    request.mockResolvedValueOnce(ok(queueDto({ status: 'offered_privately', openOffer: offer }), new Headers({ 'Idempotent-Replayed': 'true' })));
    expect(await port.privateOffer('SH-7', 'c-1', 'k')).toMatchObject({ ok: true, replayed: true, value: { status: 'offered_privately' } });
    request.mockResolvedValueOnce(refused(409, 'captain_not_eligible', { reasons: ['location_stale', 'wallet_blocked'] }));
    expect(await port.privateOffer('SH-7', 'c-1', 'k')).toEqual({ ok: false, failure: { kind: 'captain_not_eligible', reasons: ['location_stale', 'wallet_blocked'] } });
    request.mockResolvedValueOnce(refused(409, 'order_not_dispatchable', { status: ['offered_privately'] }));
    expect(await port.privateOffer('SH-7', 'c-1', 'k')).toEqual({ ok: false, failure: { kind: 'order_not_dispatchable', status: 'offered_privately' } });
    request.mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } });
    expect(await port.privateOffer('SH-7', 'c-1', 'k')).toEqual({ ok: false, failure: { kind: 'network' } });
  });
});
