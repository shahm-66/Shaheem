// Sign-in, refresh and sign-out that overlap (2026-12-13): a closed session never comes back, no request
// continues as another user, and two tabs never present the same single-use refresh credential.
import { describe, expect, it } from 'vitest';
import { createCredentialLock, CREDENTIAL_LOCK_NAME } from '@/infrastructure/data/api/credentialLock';
import { createAuthApi } from '@/infrastructure/data/api/modules/auth/authApi';
import { createBackendSession } from '@/infrastructure/data/api/session';
import { createApiTransport } from '@/infrastructure/data/api/transport';
import { header, json, ORIGIN, problem, scripted, type Call } from './support';

const token = (accessToken: string, userId = 'u-1', role = 'Admin') =>
  json(200, { accessToken, user: { userId, username: userId, role, fullName: userId } });
const build = (fetchImpl: typeof fetch, lock?: ReturnType<typeof createCredentialLock>) => {
  const transport = createApiTransport(ORIGIN, { fetchImpl });
  return createBackendSession(transport, createAuthApi(transport), lock);
};
const path = (c: Call) => c.url.replace(`${ORIGIN}/api/v1`, '');
/** An answer the test releases when it wants to. */
const held = () => {
  let release!: (r: Response) => void;
  const answer = new Promise<Response>((resolve) => (release = resolve));
  return { answer: () => answer, release };
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('late answers', () => {
  it('a refresh that finishes after sign-out does not bring the session back', async () => {
    const late = held();
    const { calls, fetchImpl } = scripted(token('a1'), problem(401, 'invalid_session'), late.answer, json(200, {}));
    const session = build(fetchImpl);
    await session.signIn('a', 'p');
    const request = session.request('/admin/x');
    await settle();
    const signedOut = session.signOut();
    late.release(token('a2'));
    expect(await request).toEqual({ ok: false, failure: { kind: 'aborted' } });
    await signedOut;
    expect(session.currentUser()).toBeNull();
    // Revocation waited for the refresh, so the cookie it set is cleared too; the request was not retried.
    expect(calls.map(path)).toEqual(['/auth/login', '/admin/x', '/auth/refresh', '/auth/logout']);
  });

  it('a request of the previous user is neither retried nor answered as the new one', async () => {
    const refused = held();
    const answered = held();
    const { calls, fetchImpl } = scripted(token('a1', 'a'), refused.answer, answered.answer, json(200, {}), token('b1', 'b'));
    const session = build(fetchImpl);
    await session.signIn('a', 'p');
    const first = session.request('/admin/one', { method: 'POST', headers: { 'Idempotency-Key': 'k' } });
    const second = session.request('/admin/two');
    await session.signOut();
    await session.signIn('b', 'p');
    refused.release(problem(401, 'invalid_session'));
    answered.release(json(200, { secretOf: 'a' }));
    expect(await first).toEqual({ ok: false, failure: { kind: 'aborted' } });
    expect(await second).toEqual({ ok: false, failure: { kind: 'aborted' } });
    expect(session.currentUser()?.userId).toBe('b');
    expect(calls).toHaveLength(5);
  });

  it('a 401 for a token that was already replaced retries with the new one and no second refresh', async () => {
    const slow = held();
    const { calls, fetchImpl } = scripted(token('a1'), slow.answer, problem(401, 'invalid_session'), token('a2'), json(200, 1), json(200, 2));
    const session = build(fetchImpl);
    await session.signIn('a', 'p');
    const late = session.request('/admin/slow');
    await session.request('/admin/quick');
    slow.release(problem(401, 'invalid_session'));
    expect(await late).toMatchObject({ ok: true, body: 2 });
    expect(calls.filter((c) => path(c) === '/auth/refresh')).toHaveLength(1);
    expect(header(calls[5], 'Authorization')).toBe('Bearer a2');
  });

  it('several requests refused together share one refresh, and one refusal ends the session once', async () => {
    const answers = { refresh: () => token('a2') as Response };
    let refreshes = 0;
    const fetchImpl = (async (url: RequestInfo | URL, init?: RequestInit) => {
      const at = String(url);
      if (at.endsWith('/auth/login')) return token('a1');
      if (at.endsWith('/auth/refresh')) { refreshes += 1; await settle(); return answers.refresh(); }
      return (init?.headers as Record<string, string>).Authorization === 'Bearer a2' ? json(200, at) : problem(401, 'invalid_session');
    }) as typeof fetch;
    const session = build(fetchImpl);
    await session.signIn('a', 'p');
    const all = await Promise.all([1, 2, 3].map((n) => session.request(`/admin/${n}`)));
    expect(all.every((r) => r.ok)).toBe(true);
    expect(refreshes).toBe(1);

    answers.refresh = () => problem(401, 'invalid_refresh_token');
    const refused = build(fetchImpl);
    await refused.signIn('a', 'p');
    const ended: unknown[] = [];
    refused.onChange((u) => ended.push(u));
    const out = await Promise.all([1, 2, 3].map((n) => refused.request(`/admin/${n}`)));
    expect(out.every((r) => !r.ok && r.failure.kind === 'problem' && r.failure.status === 401)).toBe(true);
    expect(refreshes).toBe(2);
    expect(ended).toEqual([null]);
  });

  it('a refresh that renews the same user does not notify the screens', async () => {
    const { fetchImpl } = scripted(token('a1'), problem(401, 'invalid_session'), token('a2'), json(200, 1));
    const session = build(fetchImpl);
    await session.signIn('a', 'p');
    const before = session.currentUser();
    const seen: unknown[] = [];
    session.onChange((u) => seen.push(u));
    await session.request('/admin/x');
    expect(seen).toEqual([]);
    expect(session.currentUser()).toBe(before);
  });

  it.each([[403, 'forbidden'], [404, 'not_found'], [503, 'service_unavailable']])('a %i is returned as it is: no refresh, session kept', async (status, code) => {
    const { calls, fetchImpl } = scripted(token('a1'), problem(status, code));
    const session = build(fetchImpl);
    await session.signIn('a', 'p');
    expect(await session.request('/admin/x')).toMatchObject({ ok: false, failure: { status } });
    expect(calls).toHaveLength(2);
    expect(session.currentUser()).not.toBeNull();
  });

  it('a request cancelled while the refresh runs is not sent again', async () => {
    const late = held();
    const { calls, fetchImpl } = scripted(token('a1'), problem(401, 'invalid_session'), late.answer);
    const session = build(fetchImpl);
    await session.signIn('a', 'p');
    const cancel = new AbortController();
    const request = session.request('/admin/x', { signal: cancel.signal });
    await settle();
    cancel.abort();
    late.release(token('a2'));
    expect(await request).toEqual({ ok: false, failure: { kind: 'aborted' } });
    await settle();
    expect(calls).toHaveLength(3);
    expect(session.currentUser()).not.toBeNull();
  });
});

describe('sign-out with an expired access token', () => {
  it('renews once only to revoke, and never keeps the new token', async () => {
    const { calls, fetchImpl } = scripted(token('old'), problem(401, 'invalid_session'), token('new'), json(200, {}));
    const session = build(fetchImpl);
    await session.signIn('a', 'p');
    const seen: unknown[] = [];
    session.onChange((u) => seen.push(u));
    await session.signOut();
    expect(calls.slice(1).map(path)).toEqual(['/auth/logout', '/auth/refresh', '/auth/logout']);
    expect(header(calls[3], 'Authorization')).toBe('Bearer new');
    expect(session.currentUser()).toBeNull();
    expect(seen).toEqual([null]);
  });

  it('leaves the session of another account alone', async () => {
    const { calls, fetchImpl } = scripted(token('old', 'a'), problem(401, 'invalid_session'), token('other', 'b'));
    const session = build(fetchImpl);
    await session.signIn('a', 'p');
    await session.signOut();
    expect(calls).toHaveLength(3);
    expect(session.currentUser()).toBeNull();
  });
});

/** The server's refresh rules: each credential works once, and a used one revokes the session. */
function server() {
  let cookie: string | null = null;
  let generation = 0;
  let owner = 'a';
  let revoked = false;
  const valid = new Set<string>();
  const log: string[] = [];
  const issue = () => { const t = `t${++generation}`; valid.add(t); cookie = t; return token(t, owner); };
  const fetchImpl = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const at = String(url).replace(`${ORIGIN}/api/v1`, '');
    log.push(at);
    const presented = cookie; // the browser attaches the cookie when the request is sent
    await settle();
    if (at === '/auth/login') { owner = (JSON.parse(String(init?.body)) as { username: string }).username; revoked = false; return issue(); }
    if (at === '/auth/refresh') {
      if (revoked || presented === null || presented !== cookie) { revoked = true; valid.clear(); return problem(401, 'invalid_refresh_token'); }
      return issue();
    }
    const bearer = (init?.headers as Record<string, string>).Authorization?.replace('Bearer ', '');
    return bearer && valid.has(bearer) ? json(200, { at }) : problem(401, 'invalid_session');
  }) as typeof fetch;
  return { fetchImpl, log, expireAccessTokens: () => valid.clear() };
}

describe('two tabs', () => {
  it('refresh one after the other, so neither is taken for a stolen credential', async () => {
    const api = server();
    const lock = createCredentialLock(); // stands for the browser-wide lock
    const [one, two] = [build(api.fetchImpl, lock), build(api.fetchImpl, lock)];
    await one.signIn('a', 'p');
    expect(await two.restore()).toMatchObject({ status: 'restored' });
    api.expireAccessTokens();
    const out = await Promise.all([one.request('/admin/one'), two.request('/admin/two')]);
    expect(out.every((r) => r.ok)).toBe(true);
    expect(one.currentUser()).not.toBeNull();
    expect(two.currentUser()).not.toBeNull();

    // The same two tabs without a shared lock lose the session: the race this protects from.
    const unsafe = server();
    const [three, four] = [build(unsafe.fetchImpl, createCredentialLock(null)), build(unsafe.fetchImpl, createCredentialLock(null))];
    await three.signIn('a', 'p');
    await four.restore();
    unsafe.expireAccessTokens();
    const lost = await Promise.all([three.request('/admin/one'), four.request('/admin/two')]);
    expect(lost.some((r) => !r.ok)).toBe(true);
  });

  it('a tab whose browser now belongs to another account ends instead of continuing as it', async () => {
    const api = server();
    const lock = createCredentialLock();
    const [one, two] = [build(api.fetchImpl, lock), build(api.fetchImpl, lock)];
    await one.signIn('a', 'p');
    await two.signIn('b', 'p');
    api.expireAccessTokens();
    expect(await one.request('/admin/x')).toMatchObject({ ok: false, failure: { kind: 'problem', status: 401 } });
    expect(one.currentUser()).toBeNull();
    expect(await two.request('/admin/y')).toMatchObject({ ok: true });
    expect(two.currentUser()?.userId).toBe('b');
  });

  it('uses the browser-wide Web Lock when there is one, and goes on after a failed task', async () => {
    const names: string[] = [];
    const locks = { request: (name: string, task: () => Promise<unknown>) => { names.push(name); return task(); } } as unknown as LockManager;
    expect(await createCredentialLock(locks)(() => Promise.resolve(1))).toBe(1);
    expect(names).toEqual([CREDENTIAL_LOCK_NAME]);
    const local = createCredentialLock(null);
    await expect(local(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(await local(() => Promise.resolve(2))).toBe(2);
  });
});

describe('identical reads in flight', () => {
  const ready = async (...answers: Parameters<typeof scripted>) => {
    const s = scripted(token('a1'), ...answers);
    const session = build(s.fetchImpl);
    await session.signIn('a', 'p');
    return { ...s, session };
  };

  it('share one request whatever the order of the query, and nothing is kept afterwards', async () => {
    const { calls, session } = await ready(json(200, 1), json(200, 2), json(200, 3));
    const [a, b, other] = await Promise.all([
      session.request('/admin/m', { query: { q: 'x', page: '1' } }),
      session.request('/admin/m', { query: { page: '1', q: 'x' } }),
      session.request('/admin/m', { query: { q: 'x', page: '2' } }),
    ]);
    expect([a, b, other]).toMatchObject([{ body: 1 }, { body: 1 }, { body: 2 }]);
    expect(await session.request('/admin/m', { query: { q: 'x', page: '1' } })).toMatchObject({ body: 3 });
    expect(calls).toHaveLength(4);
  });

  it('cancel the request only when the last caller leaves', async () => {
    const slow = held();
    const { calls, session } = await ready(slow.answer);
    const [one, two] = [new AbortController(), new AbortController()];
    const a = session.request('/admin/m', { signal: one.signal });
    const b = session.request('/admin/m', { signal: two.signal });
    one.abort();
    expect(await a).toEqual({ ok: false, failure: { kind: 'aborted' } });
    expect(calls[1].init.signal?.aborted).toBe(false);
    two.abort();
    expect(await b).toEqual({ ok: false, failure: { kind: 'aborted' } });
    expect(calls[1].init.signal?.aborted).toBe(true);
    const already = new AbortController();
    already.abort();
    expect(await session.request('/admin/m', { signal: already.signal })).toEqual({ ok: false, failure: { kind: 'aborted' } });
    expect(calls).toHaveLength(2);
  });

  it('a read after a write never joins one started before it', async () => {
    const before = held();
    const { calls, session } = await ready(before.answer, json(200, {}), json(200, 'after'));
    const old = session.request('/admin/m');
    await session.request('/admin/m/1', { method: 'PUT', body: {} });
    expect(await session.request('/admin/m')).toMatchObject({ body: 'after' });
    before.release(json(200, 'before'));
    expect(await old).toMatchObject({ body: 'before' });
    expect(calls).toHaveLength(4);
  });
});
