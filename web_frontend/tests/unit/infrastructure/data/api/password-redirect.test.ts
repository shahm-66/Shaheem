// A request that carries a password never follows a redirect (D-A118). Real `fetch` against loopback
// servers with synthetic credentials: a 307/308 would otherwise repeat the body at the new address.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createAuthApi } from '@/infrastructure/data/api/modules/auth/authApi';
import { createAdminMerchantsApi } from '@/infrastructure/data/api/modules/adminMerchants/adminMerchantsApi';
import { createAdminCaptainsApi } from '@/infrastructure/data/api/modules/adminCaptains/adminCaptainsApi';
import { createAdminCaptainsRepository } from '@/infrastructure/data/repositories/adminCaptainsRepository';
import { createAdminMerchantsRepository } from '@/infrastructure/data/repositories/adminMerchantsRepository';
import { createBackendSession as createSession } from '@/infrastructure/data/api/session';
import { createApiTransport, type ApiTransport } from '@/infrastructure/data/api/transport';
import { json, scripted } from './support';

const PASSWORD = 'SilverLantern73_';
const DRAFT = { storeName: 'س', categoryCode: 'restaurant', phone: '0791234567', username: 'u.x', password: PASSWORD, pickup: { areaId: 'a', lat: 31.9, lng: 35.9 } };

/** Every Web operation whose request carries a password. A new one is added here. */
const OPERATIONS: Array<[string, string, (t: ApiTransport) => Promise<unknown>]> = [
  ['Admin sign-in', '/auth/login', (t) => createSession(t, createAuthApi(t)).signIn('admin', PASSWORD, 'admin')],
  ['Merchant sign-in', '/auth/login', (t) => createSession(t, createAuthApi(t)).signIn('shop', PASSWORD, 'merchant')],
  ['Merchant account creation', '/admin/merchants', (t) => merchants(t).create(DRAFT as never, 'key-1')],
  ['account password reset', '/admin/accounts/u-1/password-reset', (t) => merchants(t).resetPassword('u-1', PASSWORD, 'key-2')],
  ['Captain password reset', '/admin/accounts/c-1/password-reset', (t) => captains(t).resetPassword('c-1', PASSWORD, 'key-3')],
];
/** The merchants repository over the bare transport: these tests are about the request, not the session. */
const merchants = (t: ApiTransport) => createAdminMerchantsRepository(createAdminMerchantsApi({ request: (path, request) => t.send(path, request) }));
const captains = (t: ApiTransport) => {
  const session = { request: (path: string, request?: Parameters<ApiTransport['send']>[1]) => t.send(path, request) };
  return createAdminCaptainsRepository(createAdminCaptainsApi(session), createAdminMerchantsApi(session));
};

interface Hit { server: string; url: string; body: string }
const hits: Hit[] = [];
let redirect: { status: number; location: string };
let first: Server, second: Server;
const originOf = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

/** Answers every `/api` request with the redirect and `/stolen` with a success; records everything. */
const listen = (name: string) => new Promise<Server>((resolve) => {
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      hits.push({ server: name, url: req.url ?? '', body });
      if (req.url?.startsWith('/stolen')) res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
      else res.writeHead(redirect.status, { location: redirect.location }).end();
    });
  });
  server.listen(0, '127.0.0.1', () => resolve(server));
});

beforeAll(async () => { [first, second] = await Promise.all([listen('first'), listen('second')]); });
afterAll(() => { first.close(); second.close(); });
beforeEach(() => { hits.length = 0; });

describe.each([307, 308])('HTTP %i', (status) => {
  describe.each(['same origin', 'another origin'])('to the %s', (target) => {
    beforeEach(() => { redirect = { status, location: `${originOf(target === 'same origin' ? first : second)}/stolen` }; });

    it.each(OPERATIONS)('%s stops at the first server with a safe failure', async (_name, path, run) => {
      const outcome = await run(createApiTransport(originOf(first)));
      expect(hits.map((h) => [h.server, h.url])).toEqual([['first', `/api/v1${path}`]]);
      expect(hits[0].body).toContain(PASSWORD); // the intended server did get it
      expect(outcome).toEqual({ ok: false, failure: path === '/auth/login' ? 'network' : { kind: 'network' } });
      expect(JSON.stringify(outcome)).not.toContain(PASSWORD);
    });

    it('a request without a password still follows it', async () => {
      const result = await createApiTransport(originOf(first)).send('/admin/accounts/u-1/status', { method: 'POST', body: { isActive: true } });
      expect(result).toMatchObject({ ok: true, status: 200 });
      expect(hits.map((h) => h.server)).toEqual(['first', target === 'same origin' ? 'first' : 'second']);
    });
  });
});

describe('the Fetch option', () => {
  it.each(OPERATIONS)('%s sends redirect: error', async (_name, _path, run) => {
    const { calls, fetchImpl } = scripted(new TypeError('redirected'));
    await run(createApiTransport('https://api.example.test', { fetchImpl }));
    expect(calls).toHaveLength(1);
    expect(calls[0].init.redirect).toBe('error');
  });

  it('is left alone for requests without a password', async () => {
    const { calls, fetchImpl } = scripted(json(200, {}), json(200, {}));
    const transport = createApiTransport('https://api.example.test', { fetchImpl });
    await createAuthApi(transport).refresh();
    await transport.send('/admin/merchants');
    for (const call of calls) expect(call.init).not.toHaveProperty('redirect');
  });

  it('also covers an operation that names a password field without declaring it', async () => {
    const { calls, fetchImpl } = scripted(json(200, {}));
    await createApiTransport('https://api.example.test', { fetchImpl }).send('/new', { method: 'POST', body: { currentPassword: 'x' } });
    expect(calls[0].init.redirect).toBe('error');
  });

  it('every operation written with a password declares it', () => {
    const sources = import.meta.glob('/src/infrastructure/data/api/modules/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const lines = Object.values(sources).flatMap((source) => source.split('\n')).filter((line) => /body: \{[^}]*password/i.test(line));
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const line of lines) expect(line).toContain('carriesPassword: true');
  });
});
