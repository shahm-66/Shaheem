// Unit tests for the real Admin API adapter (D-A103): browser session transport (in-memory token,
// HttpOnly refresh cookie, CSRF header, one refresh + one retry) and the registration review port.
import { describe, expect, it, vi } from 'vitest';
import { createBackendAdminClient, createCaptainRegistrationReviewApi } from '@/infrastructure/shahmApi';
import adapterSource from '@/infrastructure/shahmApi.ts?raw';

const BASE = 'http://localhost:5147/';
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const tokens = (accessToken = 'at-1', role = 'Admin') =>
  json(200, { tokenType: 'Bearer', accessToken, user: { userId: 'u-1', username: 'admin', role, fullName: 'مدير', clientType: 'admin_web' } });

type Call = { url: string; init: RequestInit };
/** A scripted fetch: each call takes the next answer (a Response or an Error to throw). */
function scripted(...answers: Array<Response | Error>) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = answers.shift();
    if (!next) throw new Error('unexpected call');
    if (next instanceof Error) throw next;
    return next;
  });
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}
const header = (c: Call, name: string) => (c.init.headers as Record<string, string> | undefined)?.[name];

describe('backend Admin session', () => {
  it('signs in as admin_web with credentials included; the token stays in memory', async () => {
    const { calls, fetchImpl } = scripted(tokens(), json(200, []));
    const client = createBackendAdminClient(BASE, fetchImpl);
    const seen: unknown[] = [];
    client.onChange((a) => seen.push(a));

    const out = await client.signIn('admin', 'secret pass');
    expect(out).toEqual({ ok: true, admin: { userId: 'u-1', username: 'admin', fullName: 'مدير' } });
    expect(calls[0].url).toBe('http://localhost:5147/api/v1/auth/login');
    expect(calls[0].init.credentials).toBe('include');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ username: 'admin', password: 'secret pass', clientType: 'admin_web' });
    expect(client.currentAdmin()?.username).toBe('admin');
    expect(seen).toHaveLength(1);

    await client.request('/admin/x');
    expect(header(calls[1], 'Authorization')).toBe('Bearer at-1');
    expect(calls[1].init.credentials).toBe('include');
    // The adapter never touches web storage: tokens live in memory only.
    const code = adapterSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/localStorage|sessionStorage|document\.cookie/);
  });

  it.each([
    [json(401, { code: 'invalid_credentials' }), 'invalid_credentials'],
    [json(400, { code: 'validation_failed' }), 'invalid_credentials'],
    [json(403, { code: 'csrf_failed' }), 'forbidden_origin'],
    [json(429, { code: 'rate_limited' }), 'rate_limited'],
    [json(503, { code: 'service_unavailable' }), 'unavailable'],
    [json(418, {}), 'unexpected'],
    [new TypeError('offline'), 'network'],
    [tokens('at', 'Captain'), 'invalid_credentials'],
    [json(200, { nope: true }), 'invalid_credentials'],
  ])('sign-in failure %#', async (answer, failure) => {
    const client = createBackendAdminClient(BASE, scripted(answer).fetchImpl);
    expect(await client.signIn('a', 'b')).toEqual({ ok: false, failure });
    expect(client.currentAdmin()).toBeNull();
  });

  it('a 401 refreshes once with X-Shahm-Csrf, then retries with the new token', async () => {
    const { calls, fetchImpl } = scripted(tokens('old'), json(401, { code: 'invalid_session' }), tokens('new'), json(200, []));
    const client = createBackendAdminClient(BASE, fetchImpl);
    await client.signIn('admin', 'p');
    const response = await client.request('/admin/x');
    expect(response.status).toBe(200);
    expect(calls[2].url).toBe('http://localhost:5147/api/v1/auth/refresh');
    expect(header(calls[2], 'X-Shahm-Csrf')).toBe('1');
    expect(calls[2].init.body).toBeUndefined();
    expect(header(calls[3], 'Authorization')).toBe('Bearer new');
  });

  it('a refused refresh ends the session; a 5xx refresh keeps nothing but does not loop', async () => {
    const refused = scripted(tokens(), json(401, {}), json(401, { code: 'invalid_refresh_token' }));
    const client = createBackendAdminClient(BASE, refused.fetchImpl);
    await client.signIn('admin', 'p');
    expect((await client.request('/admin/x')).status).toBe(401);
    expect(client.currentAdmin()).toBeNull();

    const down = scripted(tokens(), json(401, {}), json(503, {}));
    const other = createBackendAdminClient(BASE, down.fetchImpl);
    await other.signIn('admin', 'p');
    expect((await other.request('/admin/x')).status).toBe(401);
    expect(down.calls).toHaveLength(3);
  });

  it('a second 401 after a successful refresh ends the session', async () => {
    const { fetchImpl } = scripted(tokens(), json(401, {}), tokens('t2'), json(401, {}));
    const client = createBackendAdminClient(BASE, fetchImpl);
    await client.signIn('admin', 'p');
    await client.request('/admin/x');
    expect(client.currentAdmin()).toBeNull();
  });

  it('restore uses the refresh cookie once; concurrent restores share one refresh', async () => {
    const { calls, fetchImpl } = scripted(tokens('restored'));
    const client = createBackendAdminClient(BASE, fetchImpl);
    const [a, b] = await Promise.all([client.restore(), client.restore()]);
    expect(a?.username).toBe('admin');
    expect(b?.username).toBe('admin');
    expect(calls).toHaveLength(1);
    expect(await client.restore()).toEqual(a); // already signed in: no call
    expect(calls).toHaveLength(1);

    const none = createBackendAdminClient(BASE, scripted(new TypeError('offline')).fetchImpl);
    expect(await none.restore()).toBeNull();
  });

  it('sign-out clears locally first and sends Bearer + CSRF; a network error is ignored', async () => {
    const { calls, fetchImpl } = scripted(tokens(), new TypeError('offline'));
    const client = createBackendAdminClient(BASE, fetchImpl);
    await client.signIn('admin', 'p');
    await client.signOut();
    expect(client.currentAdmin()).toBeNull();
    expect(calls[1].url).toBe('http://localhost:5147/api/v1/auth/logout');
    expect(header(calls[1], 'X-Shahm-Csrf')).toBe('1');
    expect(header(calls[1], 'Authorization')).toBe('Bearer at-1');
    await client.signOut(); // no token: no call
    expect(calls).toHaveLength(2);
  });
});

describe('captain registration review port', () => {
  const row = { requestId: 'r-1', fullName: 'كابتن', phoneNumber: '0791234567', username: 'cap.one', status: 'pending', submittedAt: '2026-12-06T09:00:00Z', decidedAt: null };
  const port = (...answers: Array<Response | Error>) => {
    const request = vi.fn(async (_path: string, _init?: { method?: string; headers?: Record<string, string> }) => {
      const next = answers.shift()!;
      if (next instanceof Error) throw next;
      return next;
    });
    return { request, api: createCaptainRegistrationReviewApi({ request }) };
  };

  it('lists the pending queue and keeps only review fields', async () => {
    const { request, api } = port(json(200, [{ ...row, passwordHash: 'x', proofDigest: 'y' }]));
    const out = await api.listPending();
    expect(request).toHaveBeenCalledWith('/admin/captain-registration-requests?status=pending');
    expect(out).toEqual({ ok: true, value: [row] });
    expect(JSON.stringify(out)).not.toMatch(/passwordHash|proofDigest/);
  });

  it('a malformed list is unexpected, never an empty queue', async () => {
    expect(await port(json(200, { items: [] })).api.listPending()).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    expect(await port(json(200, [{ requestId: 1 }])).api.listPending()).toEqual({ ok: false, failure: { kind: 'unexpected' } });
  });

  it('decides with POST and the Idempotency-Key header', async () => {
    const { request, api } = port(json(200, { requestId: 'r/1', status: 'approved', changed: true, decidedAt: '2026-12-06T10:00:00Z', reviewedByUserId: 'u-1', captainUserId: 'c-9' }));
    const out = await api.decide('r/1', 'approve', 'key-1');
    expect(request).toHaveBeenCalledWith('/admin/captain-registration-requests/r%2F1/approve', { method: 'POST', headers: { 'Idempotency-Key': 'key-1' } });
    expect(out).toEqual({ ok: true, value: { requestId: 'r/1', status: 'approved', changed: true, decidedAt: '2026-12-06T10:00:00Z', captainUserId: 'c-9' } });
  });

  it.each([
    [json(409, { code: 'registration_already_decided', errors: { status: ['approved'] } }), { kind: 'already_decided', status: 'approved' }],
    [json(409, { code: 'registration_already_decided', errors: { status: 'weird' } }), { kind: 'already_decided', status: null }],
    [json(404, { code: 'not_found' }), { kind: 'not_found' }],
    [json(401, { code: 'invalid_session' }), { kind: 'session' }],
    [json(403, { code: 'forbidden' }), { kind: 'forbidden' }],
    [json(409, { code: 'concurrent_update' }), { kind: 'busy' }],
    [json(429, {}, { 'Retry-After': '7' }), { kind: 'rate_limited', retryAfterSeconds: 7 }],
    [json(429, {}), { kind: 'rate_limited', retryAfterSeconds: null }],
    [json(503, {}), { kind: 'unavailable' }],
    [new Response('nope', { status: 400 }), { kind: 'unexpected' }],
    [new TypeError('offline'), { kind: 'network' }],
    [json(200, { requestId: 'r-1', status: 'maybe', changed: true }), { kind: 'unexpected' }],
  ])('decision failure %#', async (answer, failure) => {
    expect(await port(answer).api.decide('r-1', 'reject', 'k')).toEqual({ ok: false, failure });
  });
});
