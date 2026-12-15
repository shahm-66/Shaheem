// The Admin commission API module and repository: strict parsing (never a default rate), the exact
// request of a change, and typed failures including the lost edit guard.
import { describe, expect, it, vi } from 'vitest';
import type { ApiFailure } from '@/infrastructure/data/api/errors';
import { createAdminCommissionApi, parseCommissionRate, parseCommissionRateChange } from '@/infrastructure/data/api/modules/adminCommission/adminCommissionApi';
import { createAdminCommissionRepository } from '@/infrastructure/data/repositories/adminCommissionRepository';
import type { ApiResult } from '@/infrastructure/data/api/transport';

const AT = '2026-12-12T08:00:00.123456+00:00';
const rate = (over: Record<string, unknown> = {}) => ({ commissionRateBps: 2000, updatedAt: AT, ...over });
const change = (over: Record<string, unknown> = {}) => ({
  changedAt: AT, previousRateBps: 2000, newRateBps: 2500, adminUserId: 'u-1', adminUsername: 'admin', adminFullName: 'مدير', ...over,
});
const answer = (body: unknown, headers = {}): ApiResult => ({ ok: true, status: 200, headers: new Headers(headers), body });
const problem = (status: number, code: string, fieldErrors: Record<string, string[]> = {}): ApiResult =>
  ({ ok: false, failure: { kind: 'problem', status, code, fieldErrors, traceId: null, retryAfterSeconds: null } as unknown as ApiFailure });
const repo = (result: ApiResult) => {
  const request = vi.fn(async () => result);
  return { request, port: createAdminCommissionRepository(createAdminCommissionApi({ request })) };
};

describe('admin commission API module', () => {
  it('refuses a malformed rate or change instead of guessing', () => {
    expect(parseCommissionRate(rate())).toEqual(rate());
    expect(parseCommissionRate(rate({ commissionRateBps: 0 }))).not.toBeNull();
    for (const bad of [{ commissionRateBps: '2000' }, { commissionRateBps: 12.5 }, { commissionRateBps: 10_001 }, { commissionRateBps: null }, { updatedAt: 'soon' }])
      expect(parseCommissionRate(rate(bad))).toBeNull();
    for (const bad of [{ previousRateBps: -1 }, { newRateBps: undefined }, { adminUserId: null }, { adminUsername: 5 }, { changedAt: null }])
      expect(parseCommissionRateChange(change(bad))).toBeNull();
  });

  it('reads the rate, keeping the raw version text', async () => {
    const { request, port } = repo(answer(rate()));
    expect(await port.rate()).toEqual({ ok: true, value: { rateBp: 2000, updatedAt: AT } });
    expect(request).toHaveBeenCalledWith('/admin/commission');
    expect(await repo(answer({})).port.rate()).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    expect(await repo(problem(403, 'forbidden')).port.rate()).toEqual({ ok: false, failure: { kind: 'forbidden' } });
  });

  it('reads the history with the best available Admin name', async () => {
    const { request, port } = repo(answer([change(), change({ adminFullName: null }), change({ adminFullName: null, adminUsername: null })]));
    const out = await port.history(5);
    expect(request).toHaveBeenCalledWith('/admin/commission/history?limit=5');
    expect(out.ok && out.value.map((c) => [c.previousBp, c.nextBp, c.adminName])).toEqual([[2000, 2500, 'مدير'], [2000, 2500, 'admin'], [2000, 2500, null]]);
    expect(await repo(answer([change(), null])).port.history(5)).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    expect(await repo(problem(503, 'service_unavailable')).port.history(5)).toEqual({ ok: false, failure: { kind: 'unavailable' } });
  });

  it('sends integer basis points, the version and the key, and never an Admin identity', async () => {
    const { request, port } = repo(answer(rate({ commissionRateBps: 2550 }), { 'Idempotent-Replayed': 'true' }));
    expect(await port.changeRate({ rateBp: 2550, expectedUpdatedAt: AT }, 'k-1')).toEqual({ ok: true, value: { rateBp: 2550, updatedAt: AT }, replayed: true });
    expect(request).toHaveBeenCalledWith('/admin/commission', {
      method: 'PATCH', body: { commissionRateBps: 2550, expectedUpdatedAt: AT }, headers: { 'Idempotency-Key': 'k-1' },
    });
  });

  it('tells a lost edit guard from a still-running request and keeps field codes', async () => {
    const send = async (r: ApiResult) => {
      const out = await repo(r).port.changeRate({ rateBp: 2550, expectedUpdatedAt: AT }, 'k-1');
      return out.ok ? null : out.failure;
    };
    expect(await send(problem(409, 'concurrent_update', { expectedUpdatedAt: ['commission_changed'] }))).toEqual({ kind: 'stale' });
    expect(await send(problem(409, 'concurrent_update'))).toEqual({ kind: 'in_progress' });
    expect(await send(problem(400, 'validation_failed', { commissionRateBps: ['commission_rate_unchanged'] })))
      .toEqual({ kind: 'invalid', fields: { commissionRateBps: 'commission_rate_unchanged' } });
  });
});
