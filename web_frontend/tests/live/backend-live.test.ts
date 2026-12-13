/**
 * Opt-in live acceptance for the React backend wiring (D-A103 review + browser session) against a
 * running **local** SHAHM API. Skipped unless `SHAHM_LIVE_API` is set, so `npm test` never needs a
 * server. Never point it at a hosted environment: it creates synthetic registration requests.
 *
 *   SHAHM_LIVE_API=http://localhost:5147 SHAHM_LIVE_ADMIN_USER=<admin> \
 *   SHAHM_LIVE_ADMIN_PASSWORD_FILE=<file> npx vitest run tests/live
 *
 * Node's fetch keeps no cookies, so a tiny jar plays the browser: it stores the HttpOnly refresh
 * cookie and sends `Origin` like a page served from the Vite dev origin would.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createBackendWiring } from '@/app/backend';
import { browserLikeFetch } from './browser';

const API = process.env.SHAHM_LIVE_API;
const ADMIN_USER = process.env.SHAHM_LIVE_ADMIN_USER ?? '';
const PASSWORD_FILE = process.env.SHAHM_LIVE_ADMIN_PASSWORD_FILE ?? '';
/** Submits one synthetic registration request directly (the Flutter app's call). */
async function submitRegistration(tag: string) {
  const username = `live_${tag}_${randomBytes(3).toString('hex')}`;
  const phone = `079${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
  const response = await fetch(`${API}/api/v1/captain/registration-requests`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
      'X-Shahm-Registration-Proof': randomBytes(32).toString('base64url'),
    },
    body: JSON.stringify({ fullName: `كابتن ${tag}`, phoneNumber: phone, username, password: 'SyntheticLive2026_' }),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { requestId: string };
  return { requestId: body.requestId, username };
}

describe.skipIf(!API)('React backend wiring against a local API (opt-in)', () => {
  const password = () => readFileSync(PASSWORD_FILE, 'utf8').trim();

  it('signs in, restores from the cookie, reviews, and signs out', async () => {
    const tab = browserLikeFetch();
    const first = createBackendWiring(API!, tab.impl);

    expect(await first.client.signIn(ADMIN_USER, 'definitely wrong password')).toEqual({ ok: false, failure: 'invalid_credentials' });
    expect(first.client.currentAdmin()).toBeNull();

    const signedIn = await first.client.signIn(ADMIN_USER, password());
    expect(signedIn.ok).toBe(true);
    expect(tab.jar.has('__Host-shahm_refresh')).toBe(true);

    // A page reload: new wiring, same cookie jar → restored without a password.
    const reloaded = createBackendWiring(API!, tab.impl);
    expect(await reloaded.client.restore()).toMatchObject({ status: 'restored', user: { username: ADMIN_USER } });

    const approveMe = await submitRegistration('approve');
    const rejectMe = await submitRegistration('reject');
    // The queue is paged (D-A119): walk every page, as other pending requests may be older.
    const pendingIds: string[] = [];
    for (let page = 1, last = 1; page <= last; page++) {
      const pending = await reloaded.registrations.listPending(page);
      if (!pending.ok) throw new Error('pending list failed');
      pendingIds.push(...pending.value.items.map((r) => r.requestId));
      last = Math.ceil(pending.value.total / pending.value.pageSize);
    }
    expect(pendingIds).toEqual(expect.arrayContaining([approveMe.requestId, rejectMe.requestId]));

    const key = randomUUID();
    const approved = await reloaded.registrations.decide(approveMe.requestId, 'approve', key);
    expect(approved).toMatchObject({ ok: true, value: { status: 'approved', changed: true } });
    // A retry after a lost answer: same key, same payload → the recorded result, not a new decision.
    const replay = await reloaded.registrations.decide(approveMe.requestId, 'approve', key);
    expect(replay).toMatchObject({ ok: true, value: { status: 'approved' } });

    // D-A120: the approved Captain has one number, the same in the table, by exact code and in the details.
    const found = await reloaded.adminCaptains.list({ q: approveMe.username, page: 1 });
    if (!found.ok) throw new Error(JSON.stringify(found.failure));
    const { userId, captainNumber } = found.value.items[0];
    expect(captainNumber).toMatch(/^KP-\d{4,}$/);
    expect(await reloaded.adminCaptains.list({ q: captainNumber.toLowerCase(), page: 1 })).toMatchObject({ ok: true, value: { total: 1, items: [{ userId, captainNumber }] } });
    expect(await reloaded.adminCaptains.detail(userId)).toMatchObject({ ok: true, value: { captainNumber } });

    expect(await reloaded.registrations.decide(rejectMe.requestId, 'reject', randomUUID())).toMatchObject({ ok: true, value: { status: 'rejected' } });
    expect(await reloaded.registrations.decide(rejectMe.requestId, 'approve', randomUUID())).toEqual({
      ok: false,
      failure: { kind: 'already_decided', status: 'rejected' },
    });

    await reloaded.client.signOut();
    expect(reloaded.client.currentAdmin()).toBeNull();
    // The revoked session cannot be restored by another tab using the same jar.
    expect(await createBackendWiring(API!, tab.impl).client.restore()).toEqual({ status: 'absent' });
  });

  it('a refused refresh credential ends the session (no cookie → no restore)', async () => {
    const fresh = browserLikeFetch();
    expect(await createBackendWiring(API!, fresh.impl).client.restore()).toEqual({ status: 'absent' });
    fresh.jar.set('__Host-shahm_refresh', 'not-a-real-refresh-token');
    const wiring = createBackendWiring(API!, fresh.impl);
    expect(await wiring.client.restore()).toEqual({ status: 'absent' });
    expect(wiring.client.currentAdmin()).toBeNull();
  });
});
