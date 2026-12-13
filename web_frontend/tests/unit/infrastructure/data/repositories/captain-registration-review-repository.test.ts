// The review port over the registrations API module: DTO → row, and API failure → review failure.
import { describe, expect, it, vi } from 'vitest';
import { createCaptainRegistrationsApi } from '@/infrastructure/data/api/modules/captainRegistrations/captainRegistrationsApi';
import type { ApiRequest, ApiResult } from '@/infrastructure/data/api/transport';
import { createCaptainRegistrationReviewRepository } from '@/infrastructure/data/repositories/captainRegistrationReviewRepository';
import { problemOf } from '@/infrastructure/data/api/errors';
import { json, problem } from '../api/support';

const page = (items: unknown[]) => ({ items, page: 1, pageSize: 10, returnedCount: items.length, total: items.length });
const row = { requestId: 'r-1', fullName: 'كابتن', phoneNumber: '0791234567', username: 'cap.one', status: 'pending', submittedAt: '2026-12-06T09:00:00Z', decidedAt: null };

/** A fake session whose `request` answers with the given responses (or transport failures). */
function repository(...answers: Array<Response | ApiResult>) {
  const request = vi.fn(async (_path: string, _req?: ApiRequest): Promise<ApiResult> => {
    const next = answers.shift()!;
    if (!(next instanceof Response)) return next;
    if (!next.ok) return { ok: false, failure: await problemOf(next) };
    return { ok: true, status: next.status, headers: next.headers, body: await next.json() };
  });
  return { request, repo: createCaptainRegistrationReviewRepository(createCaptainRegistrationsApi({ request })) };
}

describe('captain registration review repository', () => {
  it('lists the pending queue and keeps only review fields', async () => {
    const { request, repo } = repository(json(200, page([{ ...row, passwordHash: 'x', proofDigest: 'y' }])));
    const out = await repo.listPending(1);
    expect(request).toHaveBeenCalledWith('/admin/captain-registration-requests/directory', { query: { status: 'pending', page: '1' } });
    expect(out).toEqual({ ok: true, value: page([row]) });
    expect(JSON.stringify(out)).not.toMatch(/passwordHash|proofDigest/);
  });

  it('counts the pending requests without reading a row; a bad count is a failure, never zero', async () => {
    const { request, repo } = repository(json(200, { pending: 14 }));
    expect(await repo.pendingCount()).toEqual({ ok: true, value: 14 });
    expect(request).toHaveBeenCalledWith('/admin/captain-registration-requests/summary');
    for (const bad of [{}, { pending: -1 }, { pending: '3' }, { pending: 1.5 }])
      expect(await repository(json(200, bad)).repo.pendingCount()).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    expect(await repository(problem(403, 'forbidden')).repo.pendingCount()).toEqual({ ok: false, failure: { kind: 'forbidden' } });
  });

  it('a malformed list is unexpected, never an empty queue', async () => {
    expect(await repository(json(200, { items: [] })).repo.listPending(1)).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    expect(await repository(json(200, page([{ requestId: 1 }]))).repo.listPending(1)).toEqual({ ok: false, failure: { kind: 'unexpected' } });
  });

  it('decides with POST, the encoded id and the Idempotency-Key header', async () => {
    const { request, repo } = repository(json(200, { requestId: 'r/1', status: 'approved', changed: true, decidedAt: '2026-12-06T10:00:00Z', reviewedByUserId: 'u-1', captainUserId: 'c-9' }));
    const out = await repo.decide('r/1', 'approve', 'key-1');
    expect(request).toHaveBeenCalledWith('/admin/captain-registration-requests/r%2F1/approve', { method: 'POST', headers: { 'Idempotency-Key': 'key-1' } });
    expect(out).toEqual({ ok: true, value: { requestId: 'r/1', status: 'approved', changed: true, decidedAt: '2026-12-06T10:00:00Z', captainUserId: 'c-9' } });
  });

  it.each([
    [problem(409, 'registration_already_decided', { errors: { status: ['approved'] } }), { kind: 'already_decided', status: 'approved' }],
    [problem(409, 'registration_already_decided', { errors: { status: 'weird' } }), { kind: 'already_decided', status: null }],
    [problem(404, 'not_found'), { kind: 'not_found' }],
    [problem(401, 'invalid_session'), { kind: 'session' }],
    [problem(403, 'forbidden'), { kind: 'forbidden' }],
    [problem(403, 'team_access_denied'), { kind: 'unavailable' }],
    [problem(409, 'concurrent_update'), { kind: 'busy' }],
    [problem(409, 'idempotency_conflict'), { kind: 'unexpected' }],
    [problem(429, 'rate_limited', {}, { 'Retry-After': '7' }), { kind: 'rate_limited', retryAfterSeconds: 7 }],
    [problem(429, 'rate_limited'), { kind: 'rate_limited', retryAfterSeconds: null }],
    [problem(503, 'service_unavailable'), { kind: 'unavailable' }],
    [new Response('nope', { status: 400 }), { kind: 'unexpected' }],
    [{ ok: false, failure: { kind: 'network' } } as ApiResult, { kind: 'network' }],
    [{ ok: false, failure: { kind: 'timeout' } } as ApiResult, { kind: 'network' }],
    [{ ok: false, failure: { kind: 'aborted' } } as ApiResult, { kind: 'network' }],
    [json(200, { requestId: 'r-1', status: 'maybe', changed: true }), { kind: 'unexpected' }],
  ])('decision failure %#', async (answer, failure) => {
    expect(await repository(answer).repo.decide('r-1', 'reject', 'k')).toEqual({ ok: false, failure });
  });
});
