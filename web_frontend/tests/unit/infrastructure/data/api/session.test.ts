// The backend browser session (Admin review, live Merchant portal; one per browser): in-memory
// token, HttpOnly refresh cookie, CSRF header, one coalesced refresh, one refresh + one retry, and
// which failures end the session.
import { describe, expect, it } from 'vitest';
import { createAuthApi } from '@/infrastructure/data/api/modules/auth/authApi';
import { createBackendAdminSession } from '@/infrastructure/data/api/session';
import { createApiTransport } from '@/infrastructure/data/api/transport';
import sessionSource from '@/infrastructure/data/api/session.ts?raw';
import authSource from '@/infrastructure/data/api/modules/auth/authApi.ts?raw';
import { header, json, ORIGIN, problem, scripted, tokens } from './support';

const build = (fetchImpl: typeof fetch) => {
  const transport = createApiTransport(ORIGIN, { fetchImpl });
  return createBackendAdminSession(transport, createAuthApi(transport));
};

describe('roles (one session per browser)', () => {
  it('signs in as merchant_web and exposes the Merchant, not an Admin', async () => {
    const { calls, fetchImpl } = scripted(tokens('m-at', 'Merchant'), json(200, {}));
    const session = build(fetchImpl);
    const out = await session.signIn('branch.one', 'pw', 'merchant');
    expect(out).toEqual({ ok: true, user: { userId: 'u-1', username: 'admin', fullName: 'مدير', role: 'merchant' } });
    expect(JSON.parse(String(calls[0].init.body)).clientType).toBe('merchant_web');
    expect(session.currentMerchant()?.role).toBe('merchant');
    expect(session.currentAdmin()).toBeNull();
    await session.request('/merchant/account');
    expect(header(calls[1], 'Authorization')).toBe('Bearer m-at');
  });

  it('a token for another role is refused, revoked on the server and never kept', async () => {
    const { calls, fetchImpl } = scripted(tokens('m-at', 'Merchant'), new Response(null, { status: 204 }));
    const session = build(fetchImpl);
    expect(await session.signIn('admin', 'pw', 'admin')).toEqual({ ok: false, failure: 'invalid_credentials' });
    expect(session.currentUser()).toBeNull();
    expect(calls[1].url).toBe('http://localhost:5147/api/v1/auth/logout');
    expect(header(calls[1], 'Authorization')).toBe('Bearer m-at');
  });

  it('signing in as the other role replaces the session and notifies listeners', async () => {
    const { fetchImpl } = scripted(tokens('a-at', 'Admin'), tokens('m-at', 'Merchant'));
    const session = build(fetchImpl);
    const seen: Array<string | null> = [];
    session.onChange((u) => seen.push(u?.role ?? null));
    await session.signIn('admin', 'pw');
    await session.signIn('branch', 'pw', 'merchant');
    expect(seen).toEqual(['admin', 'merchant']);
    expect(session.currentAdmin()).toBeNull();
  });
});

describe('sign-in', () => {
  it('signs in as admin_web with credentials included; the token stays in memory', async () => {
    const { calls, fetchImpl } = scripted(tokens(), json(200, []));
    const session = build(fetchImpl);
    const seen: unknown[] = [];
    session.onChange((a) => seen.push(a));

    expect(await session.signIn('admin', 'secret pass')).toEqual({ ok: true, user: { userId: 'u-1', username: 'admin', fullName: 'مدير', role: 'admin' } });
    expect(calls[0].url).toBe('http://localhost:5147/api/v1/auth/login');
    expect(calls[0].init.credentials).toBe('include');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ username: 'admin', password: 'secret pass', clientType: 'admin_web' });
    expect(session.currentAdmin()?.username).toBe('admin');
    expect(seen).toHaveLength(1);

    await session.request('/admin/x');
    expect(header(calls[1], 'Authorization')).toBe('Bearer at-1');
    // Tokens live in memory only: no web storage or cookie access anywhere in the session code.
    for (const source of [sessionSource, authSource]) {
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      expect(code).not.toMatch(/localStorage|sessionStorage|document\.cookie/);
    }
  });

  it.each([
    [problem(401, 'invalid_credentials'), 'invalid_credentials'],
    [problem(400, 'validation_failed'), 'invalid_credentials'],
    [problem(403, 'csrf_failed'), 'forbidden_origin'],
    [problem(403, 'team_access_denied'), 'team_access'],
    [problem(429, 'rate_limited'), 'rate_limited'],
    [problem(503, 'service_unavailable'), 'unavailable'],
    [json(418, {}), 'unexpected'],
    [new TypeError('offline'), 'network'],
    [tokens('at', 'Captain'), 'invalid_credentials'],
    [json(200, { nope: true }), 'unexpected'],
  ])('sign-in failure %#', async (answer, failure) => {
    const session = build(scripted(answer).fetchImpl);
    expect(await session.signIn('a', 'b')).toEqual({ ok: false, failure });
    expect(session.currentAdmin()).toBeNull();
  });
});

describe('refresh and retry', () => {
  it('a 401 refreshes once with X-Shahm-Csrf, then retries the same request with the new token', async () => {
    const { calls, fetchImpl } = scripted(tokens('old'), problem(401, 'invalid_session'), tokens('new'), json(200, []));
    const session = build(fetchImpl);
    await session.signIn('admin', 'p');
    const result = await session.request('/admin/thing', { method: 'POST', headers: { 'Idempotency-Key': 'op-1' }, body: { v: 1 } });
    expect(result.ok).toBe(true);
    expect(calls[2].url).toBe('http://localhost:5147/api/v1/auth/refresh');
    expect(header(calls[2], 'X-Shahm-Csrf')).toBe('1');
    expect(calls[2].init.body).toBeUndefined();
    // The retry repeats the operation: same idempotency key and payload, new token.
    expect(header(calls[1], 'Idempotency-Key')).toBe('op-1');
    expect(header(calls[3], 'Idempotency-Key')).toBe('op-1');
    expect(calls[3].init.body).toBe(calls[1].init.body);
    expect(header(calls[3], 'Authorization')).toBe('Bearer new');
  });

  it('a refused refresh ends the session and reports the original 401', async () => {
    const session = build(scripted(tokens(), problem(401, 'invalid_session'), problem(401, 'invalid_refresh_token')).fetchImpl);
    await session.signIn('admin', 'p');
    const result = await session.request('/admin/x');
    expect(result).toMatchObject({ ok: false, failure: { kind: 'problem', status: 401 } });
    expect(session.currentAdmin()).toBeNull();
  });

  it.each([
    [problem(503, 'service_unavailable'), { kind: 'problem', status: 503 }],
    [problem(403, 'team_access_denied'), { kind: 'problem', status: 403, code: 'team_access_denied' }],
    [new TypeError('offline'), { kind: 'network' }],
  ])('an outage during refresh keeps the session and reports the outage %#', async (refreshAnswer, failure) => {
    const { calls, fetchImpl } = scripted(tokens(), problem(401, 'invalid_session'), refreshAnswer);
    const session = build(fetchImpl);
    await session.signIn('admin', 'p');
    expect(await session.request('/admin/x')).toMatchObject({ ok: false, failure });
    expect(session.currentAdmin()?.username).toBe('admin');
    expect(calls).toHaveLength(3); // no loop
  });

  it('team_access_denied on a call never triggers a refresh or a sign-out', async () => {
    const { calls, fetchImpl } = scripted(tokens(), problem(403, 'team_access_denied'));
    const session = build(fetchImpl);
    await session.signIn('admin', 'p');
    expect(await session.request('/admin/x')).toMatchObject({ ok: false, failure: { code: 'team_access_denied' } });
    expect(calls).toHaveLength(2);
    expect(session.currentAdmin()).not.toBeNull();
  });

  it('a second 401 after a successful refresh ends the session', async () => {
    const session = build(scripted(tokens(), problem(401, 'invalid_session'), tokens('t2'), problem(401, 'invalid_session')).fetchImpl);
    await session.signIn('admin', 'p');
    await session.request('/admin/x');
    expect(session.currentAdmin()).toBeNull();
  });

  it('restore uses the refresh cookie once; concurrent restores share one refresh', async () => {
    const { calls, fetchImpl } = scripted(tokens('restored'));
    const session = build(fetchImpl);
    const [a, b] = await Promise.all([session.restore(), session.restore()]);
    expect(a).toMatchObject({ status: 'restored', user: { username: 'admin' } });
    expect(b).toEqual(a);
    expect(calls).toHaveLength(1);
    expect(await session.restore()).toEqual(a); // already signed in: no call
    expect(calls).toHaveLength(1);
    // A Merchant cookie restores a Merchant session (one session per browser).
    expect(await build(scripted(tokens('x', 'Merchant')).fetchImpl).restore()).toMatchObject({ status: 'restored', user: { role: 'merchant' } });
  });

  // Restore outcome (2026-12-07): absent sends to sign-in; unavailable keeps the session and asks for a retry.
  it.each<[string, () => Response]>([
    ['401 invalid refresh', () => problem(401, 'invalid_refresh_token')],
    ['400 missing cookie', () => problem(400, 'refresh_token_required')],
    ['403 csrf_failed', () => problem(403, 'csrf_failed')],
    ['a Captain token (never kept)', () => tokens('x', 'Captain')],
    ['an unreadable token answer', () => json(200, {})],
  ])('restore is absent for %s', async (_, answer) => {
    const session = build(scripted(answer()).fetchImpl);
    expect(await session.restore()).toEqual({ status: 'absent' });
    expect(session.currentUser()).toBeNull();
  });

  it.each<[string, () => Response | Error]>([
    ['a network failure', () => new TypeError('offline')],
    ['503', () => problem(503, 'service_unavailable')],
    ['500', () => json(500, {})],
    ['429', () => problem(429, 'rate_limited', {}, { 'Retry-After': '5' })],
    ['the Staging team gate', () => problem(403, 'team_access_denied')],
  ])('restore is unavailable for %s, and a later retry restores through the same coordinator', async (_, outage) => {
    const { calls, fetchImpl } = scripted(outage(), tokens('back'));
    const session = build(fetchImpl);
    expect(await session.restore()).toEqual({ status: 'unavailable' });
    expect(session.currentUser()).toBeNull(); // never access before the server confirms
    expect(await session.restore()).toMatchObject({ status: 'restored', user: { username: 'admin' } });
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.url.endsWith('/auth/refresh'))).toBe(true);
  });

  it('restore is unavailable after a timeout', async () => {
    const hang: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    const transport = createApiTransport(ORIGIN, { fetchImpl: hang, timeoutMs: 20 });
    const session = createBackendAdminSession(transport, createAuthApi(transport));
    expect(await session.restore()).toEqual({ status: 'unavailable' });
  });
});

describe('sign-out', () => {
  it('clears locally first and sends Bearer + CSRF; a failure is ignored', async () => {
    const { calls, fetchImpl } = scripted(tokens(), new TypeError('offline'));
    const session = build(fetchImpl);
    await session.signIn('admin', 'p');
    await session.signOut();
    expect(session.currentAdmin()).toBeNull();
    expect(calls[1].url).toBe('http://localhost:5147/api/v1/auth/logout');
    expect(header(calls[1], 'X-Shahm-Csrf')).toBe('1');
    expect(header(calls[1], 'Authorization')).toBe('Bearer at-1');
    await session.signOut(); // no token: no call
    expect(calls).toHaveLength(2);
  });
});
