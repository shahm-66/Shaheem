// The Admin Merchants API module and repository (2026-12-08): strict parsing, query and header shape,
// and the mapping of server refusals to typed write failures.
import { describe, expect, it, vi } from 'vitest';
import { createAdminMerchantsApi, parseAdminMerchant, parseCopyHistory } from '@/infrastructure/data/api/modules/adminMerchants/adminMerchantsApi';
import { adminWriteFailureOf, createAdminMerchantsRepository } from '@/infrastructure/data/repositories/adminMerchantsRepository';
import type { ApiFailure } from '@/infrastructure/data/api/errors';
import type { ApiResult } from '@/infrastructure/data/api/transport';

const dto = (over: Record<string, unknown> = {}) => ({
  merchantId: 'm-1', userId: 'u-1', username: 'branch.one', storeName: 'متجر', categoryCode: 'cafe', categorySelectable: false,
  storePhoneNumber: '0791234567', merchantActive: true, loginActive: false,
  pickup: { areaId: 'a-1', governorateId: 'g-1', latitude: 31.95, longitude: 35.9, isActive: true, updatedAt: '2026-12-01T10:00:00Z' },
  createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00.123456+00:00', categoryLabel: 'مقهى', pickupAreaLabel: 'خلدا', pickupGovernorateName: 'عمّان',
  orderCount: 3, openOrderCount: 1, ...over,
});
const problem = (status: number, code: string, fieldErrors: Record<string, string[]> = {}): ApiFailure =>
  ({ kind: 'problem', status, code, fieldErrors, traceId: null, retryAfterSeconds: null });
const answer = (body: unknown, headers: Record<string, string> = {}): ApiResult => ({ ok: true, status: 200, headers: new Headers(headers), body });

describe('admin merchants API module', () => {
  it('parses the detail strictly, keeping null labels and refusing missing totals', () => {
    expect(parseAdminMerchant(dto())).toMatchObject({ categoryLabel: 'مقهى', loginActive: false, orderCount: 3 });
    expect(parseAdminMerchant(dto({ pickup: null, pickupAreaLabel: null, pickupGovernorateName: null, categoryCode: null, categoryLabel: null })))
      .toMatchObject({ pickup: null, categoryCode: null, categoryLabel: null });
    expect(parseAdminMerchant(dto({ orderCount: undefined }))).toBeNull();
    expect(parseAdminMerchant(dto({ pickup: { areaId: 'a' } }))).toBeNull();
    expect(parseAdminMerchant({ ...dto(), password: 'x' })).not.toHaveProperty('password');
  });

  it('reads older copy-history rows without a mode', () => {
    expect(parseCopyHistory({ page: 1, pageSize: 10, returnedCount: 1, total: 1, items: [{ copiedAt: '2026-12-01T10:00:00Z', sourceMerchantId: null, sourceStoreName: null, actorUsername: null, new: 1, updated: 0, unchanged: 0, mode: null, kept: null }] }))
      .toMatchObject({ total: 1, items: [{ mode: null, kept: null }] });
  });

  it('sends the directory query and the Idempotency-Key on writes', async () => {
    const request = vi.fn(async () => answer({ items: [dto()], returnedCount: 1, total: 1, allMerchants: 5, provisioningEnabled: false, page: 2, pageSize: 10 }));
    const repo = createAdminMerchantsRepository(createAdminMerchantsApi({ request }));
    const out = await repo.directory({ q: '  خلدا ', categoryCode: 'review', status: 'inactive', page: 2, pageSize: 10 });
    expect(out).toMatchObject({ ok: true, value: { total: 1, allMerchants: 5, provisioningEnabled: false, items: [{ merchantId: 'm-1', pickup: { lat: 31.95, lng: 35.9 } }] } });
    expect(request).toHaveBeenCalledWith('/admin/merchants/directory', { query: { page: '2', pageSize: '10', q: 'خلدا', categoryCode: 'review', status: 'inactive' } });

    request.mockResolvedValueOnce(answer(dto(), { 'Idempotent-Replayed': 'true' }));
    const created = await repo.create({ storeName: 'س', categoryCode: 'restaurant', phone: '0791234567', username: 'u.x', password: 'p', pickup: { areaId: 'a', lat: 31.9, lng: 35.9, source: 'photon' } }, 'key-1');
    expect(created).toMatchObject({ ok: true, replayed: true });
    expect(request).toHaveBeenLastCalledWith('/admin/merchants', expect.objectContaining({
      method: 'POST', headers: { 'Idempotency-Key': 'key-1' },
      body: { storeName: 'س', categoryCode: 'restaurant', phoneNumber: '0791234567', username: 'u.x', password: 'p', pickup: { areaId: 'a', latitude: 31.9, longitude: 35.9, source: 'photon' } },
    }));
  });

  it('maps refusals to typed write failures', () => {
    expect(adminWriteFailureOf(problem(409, 'concurrent_update', { expectedUpdatedAt: ['merchant_changed'] }))).toEqual({ kind: 'stale' });
    expect(adminWriteFailureOf(problem(409, 'concurrent_update'))).toEqual({ kind: 'in_progress' });
    expect(adminWriteFailureOf(problem(409, 'username_unavailable'))).toEqual({ kind: 'username_unavailable' });
    expect(adminWriteFailureOf(problem(422, 'password_policy_violation', { password: ['password_too_short'] }))).toEqual({ kind: 'password_policy', codes: ['password_too_short'] });
    expect(adminWriteFailureOf(problem(409, 'preview_outdated'))).toEqual({ kind: 'preview_outdated' });
    expect(adminWriteFailureOf(problem(405, 'method_not_allowed'))).toEqual({ kind: 'not_available' });
    expect(adminWriteFailureOf(problem(400, 'validation_failed', { 'pickup.areaId': ['area_inactive'] }))).toEqual({ kind: 'invalid', fields: { 'pickup.areaId': 'area_inactive' } });
    expect(adminWriteFailureOf(problem(403, 'team_access_denied'))).toEqual({ kind: 'unavailable' });
    expect(adminWriteFailureOf({ kind: 'timeout' })).toEqual({ kind: 'network' });
    expect(adminWriteFailureOf(problem(401, 'invalid_session'))).toEqual({ kind: 'session' });
  });
});
