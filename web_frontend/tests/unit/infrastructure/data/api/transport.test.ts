// The shared transport: request shape, and the typed separation of transport failures, API problems
// and unreadable answers.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTeamAccessDenied, parseRetryAfter } from '@/infrastructure/data/api/errors';
import { createApiTransport } from '@/infrastructure/data/api/transport';
import { header, json, ORIGIN, problem, scripted } from './support';
import transportSource from '@/infrastructure/data/api/transport.ts?raw';

afterEach(() => vi.useRealTimers());

describe('createApiTransport', () => {
  it('sends JSON to /api/v1<path> with credentials included and no team token', async () => {
    const { calls, fetchImpl } = scripted(json(200, { ok: true }));
    const result = await createApiTransport(ORIGIN, { fetchImpl }).send('/auth/login', { method: 'POST', body: { a: 1 }, headers: { 'Idempotency-Key': 'k' } });
    expect(result).toMatchObject({ ok: true, status: 200, body: { ok: true } });
    expect(calls[0].url).toBe('http://localhost:5147/api/v1/auth/login');
    expect(calls[0].init.credentials).toBe('include');
    expect(header(calls[0], 'Content-Type')).toBe('application/json');
    expect(header(calls[0], 'Accept')).toBe('application/json');
    expect(header(calls[0], 'Idempotency-Key')).toBe('k');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ a: 1 });
    expect(transportSource).not.toMatch(/X-Shahm-Team-Access|localStorage|sessionStorage|document\.cookie/);
  });

  it('a problem keeps status, code, field codes, trace id and Retry-After', async () => {
    const { fetchImpl } = scripted(problem(400, 'validation_failed', { traceId: '00-abc', errors: { username: ['username_unavailable'], phoneNumber: 'phone_invalid' } }, { 'Retry-After': '9' }));
    const result = await createApiTransport(ORIGIN, { fetchImpl }).send('/x');
    expect(result).toEqual({
      ok: false,
      failure: { kind: 'problem', status: 400, code: 'validation_failed', fieldErrors: { username: ['username_unavailable'], phoneNumber: ['phone_invalid'] }, traceId: '00-abc', retryAfterSeconds: 9 },
    });
  });

  it('a non-JSON error page is a problem without a code', async () => {
    const { fetchImpl } = scripted(new Response('<html>Bad gateway</html>', { status: 502 }));
    expect(await createApiTransport(ORIGIN, { fetchImpl }).send('/x')).toEqual({
      ok: false,
      failure: { kind: 'problem', status: 502, code: null, fieldErrors: {}, traceId: null, retryAfterSeconds: null },
    });
  });

  it('network failure, malformed body and empty body', async () => {
    expect(await createApiTransport(ORIGIN, { fetchImpl: scripted(new TypeError('offline')).fetchImpl }).send('/x')).toEqual({ ok: false, failure: { kind: 'network' } });
    expect(await createApiTransport(ORIGIN, { fetchImpl: scripted(new Response('not json', { status: 200 })).fetchImpl }).send('/x')).toEqual({ ok: false, failure: { kind: 'malformed', status: 200 } });
    expect(await createApiTransport(ORIGIN, { fetchImpl: scripted(new Response(null, { status: 204 })).fetchImpl }).send('/x')).toMatchObject({ ok: true, status: 204, body: null });
  });

  it('times out with the client limit, and reports a caller cancellation as aborted', async () => {
    const hang = (c: { init: RequestInit }) =>
      new Promise<Response>((_, reject) => c.init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    const timed = createApiTransport(ORIGIN, { fetchImpl: scripted(hang).fetchImpl, timeoutMs: 5 });
    expect(await timed.send('/x')).toEqual({ ok: false, failure: { kind: 'timeout' } });

    const controller = new AbortController();
    const pending = createApiTransport(ORIGIN, { fetchImpl: scripted(hang).fetchImpl }).send('/x', { signal: controller.signal });
    controller.abort();
    expect(await pending).toEqual({ ok: false, failure: { kind: 'aborted' } });
  });

  it('recognises the Staging team gate and reads Retry-After dates', () => {
    expect(isTeamAccessDenied({ kind: 'problem', status: 403, code: 'team_access_denied', fieldErrors: {}, traceId: null, retryAfterSeconds: null })).toBe(true);
    expect(isTeamAccessDenied({ kind: 'problem', status: 403, code: 'forbidden', fieldErrors: {}, traceId: null, retryAfterSeconds: null })).toBe(false);
    expect(parseRetryAfter('Sun, 06 Dec 2026 10:00:30 GMT', Date.UTC(2026, 11, 6, 10))).toBe(30);
    expect(parseRetryAfter('soon')).toBeNull();
    expect(parseRetryAfter(null)).toBeNull();
  });
});
