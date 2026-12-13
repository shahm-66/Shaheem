// @vitest-environment jsdom
// No password reaches or stays in the saved demo data (D-A118): older saves are cleaned during load,
// every later save is clean, and an old password never works again. All credentials are synthetic.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApplicationStore } from '@/application/store';
import { FIXTURE_PASSWORD } from '@/application/demoCredentials';
import { browserRepository, STORAGE_KEY } from '@/infrastructure/browserState';
import { createEmptyData, createSeedData } from '@/infrastructure/seed';
import { captainInput, merchantInput, valueOf } from '../application/storeHarness';

const OLD = { merchant: 'OldShop11_', captain: 'OldCap22_', request: 'OldReq33_' };
const NEW = 'SilverLantern73_';
const bytes = () => localStorage.getItem(STORAGE_KEY) ?? '';
/** Everything both browser stores hold, so a password cannot hide under another key. */
const allBytes = () => [localStorage, sessionStorage].flatMap((s) => Object.keys(s).map((k) => `${k}=${s.getItem(k)}`)).join('\n');
/** A page load: a new store with nothing in memory. */
const openPage = (seed = createSeedData) => createApplicationStore(seed, browserRepository);

/** A save as the app wrote it before 2026-12-13: passwords on accounts and on the registration queue. */
function oldState() {
  const { merchants, captains, ...rest } = createSeedData();
  return {
    ...rest,
    merchants: merchants.map(({ credentialRef: _ref, ...m }) => ({ ...m, password: OLD.merchant })),
    captains: captains.map(({ credentialRef: _ref, ...c }) => ({ ...c, password: OLD.captain })),
    registrationRequests: [
      { id: 'reg-1', fullName: 'سامر', phone: '0791112233', username: 'samer.k', password: OLD.request, status: 'pending', submittedAt: 5 },
      { id: 'reg-2', fullName: 'رامي', phone: '0791112234', username: 'rami.k', password: OLD.request, status: 'rejected', submittedAt: 4, decidedAt: 6 },
    ],
  };
}
const seedSave = (state: unknown, version = 1) => localStorage.setItem(STORAGE_KEY, JSON.stringify({ state, version }));
const expectClean = () => {
  for (const value of [...Object.values(OLD), NEW, FIXTURE_PASSWORD]) expect(allBytes()).not.toContain(value);
  expect(allBytes()).not.toMatch(/"[^"]*password[^"]*":/i); // field names; the audit kind is a value
};

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(() => vi.restoreAllMocks());

describe('an existing save is cleaned during load', () => {
  it('rewrites the stored bytes at once, keeps every other value, and stays clean after a reload', () => {
    const old = oldState();
    seedSave(old);
    localStorage.setItem('another-app', '{"password":"not ours"}');

    const store = openPage();
    const first = bytes();
    expect(first).not.toMatch(/password"|OldShop|OldCap|OldReq/);
    // Only the passwords are gone.
    const strip = (rows: Array<Record<string, unknown>>) => rows.map(({ password: _p, ...row }) => row);
    expect(JSON.parse(first)).toEqual(JSON.parse(JSON.stringify({
      version: 1,
      state: { ...old, merchants: strip(old.merchants), captains: strip(old.captains), registrationRequests: strip(old.registrationRequests) },
    })));
    expect(JSON.stringify(store.getState())).not.toMatch(/OldShop|OldCap|OldReq/);
    expect(localStorage.getItem('another-app')).toBe('{"password":"not ours"}');

    const write = vi.spyOn(Storage.prototype, 'setItem');
    openPage();
    expect(bytes()).toBe(first);
    expect(write).not.toHaveBeenCalled(); // a clean save is left alone, so tabs do not echo each other
  });

  it('an old password never works again, before or after approval, and the account is still reachable', () => {
    seedSave(oldState());
    const s = openPage().getState;
    const { username, id } = s().merchants[0];
    expect(s().authenticate(username, OLD.merchant).ok).toBe(false);
    expect(s().authenticate(username, FIXTURE_PASSWORD).ok).toBe(false);
    expect(s().authenticate(username, '').ok).toBe(false);
    expect(s().authenticate(username, undefined as never).ok).toBe(false);
    expect(s().enterDemoAccount({ role: 'merchant', id })).toEqual({ ok: true, value: { role: 'merchant', id } });

    const { captainId } = valueOf(s().decideCaptainRegistration('reg-1', 'approve'));
    expect(s().authenticate('samer.k', OLD.request).ok).toBe(false);
    expect(s().enterDemoAccount({ role: 'captain', id: captainId! }).ok).toBe(true);
    valueOf(s().resetAccountPassword({ role: 'captain', id: captainId! }, NEW));
    expect(s().authenticate('samer.k', NEW).ok).toBe(true);
    expectClean();
  });

  it('cleans credential fields of any name and depth', () => {
    seedSave({ ...oldState(), demo: { ...createSeedData().demo, last: { temporaryPassword: 'x1', passwordHash: 'x2', pwd: 'x3', clientSecret: 'x4', kept: 'yes' } } });
    openPage();
    expect(JSON.parse(bytes()).state.demo.last).toEqual({ kept: 'yes' });
  });

  it('cleans a save from before the audit trail and the registration queue, and upgrades it', () => {
    const { adminAudit: _a, registrationRequests: _r, ...older } = oldState();
    seedSave(older);
    const s = openPage().getState();
    expect(s.adminAudit).toEqual([]);
    expect(s.orders).toHaveLength(older.orders.length);
    expectClean();
  });

  it('earlier storage versions are removed, never read; other keys stay', () => {
    for (const v of [5, 8, 9]) localStorage.setItem(`shahm-demo-v${v}`, JSON.stringify({ version: 1, state: oldState() }));
    localStorage.setItem('shahm-demo-tick-leader', 'keep');
    const s = openPage(createEmptyData).getState();
    expect(s.merchants).toEqual([]);
    expect(Object.keys(localStorage)).toEqual(['shahm-demo-tick-leader']);
  });

  it.each([
    ['broken JSON', () => `{"state":{"merchants":[{"password":"${OLD.merchant}"}`],
    ['another format version', () => JSON.stringify({ state: oldState(), version: 2 })],
    ['an incomplete state', () => JSON.stringify({ state: { merchants: oldState().merchants }, version: 1 })],
    ['null', () => 'null'],
    ['an empty entry', () => ''],
  ])('discards %s and starts fresh', (_label, payload) => {
    localStorage.setItem(STORAGE_KEY, payload());
    localStorage.setItem('another-app', 'keep');
    expect(openPage(createEmptyData).getState().merchants).toEqual([]);
    expect(Object.keys(localStorage)).toEqual(['another-app']);
  });

  it('removes the old entry when the browser refuses the cleaned one, and keeps the data in memory', () => {
    seedSave(oldState());
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('quota'); });
    const s = openPage().getState;
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(s().merchants).toHaveLength(createSeedData().merchants.length);
    valueOf(s().setPublicBroadcast(!s().settings.publicBroadcast));
    expect(bytes()).toContain(s().merchants[0].username);
    expectClean();
  });
});

describe('normal use saves no password', () => {
  it('create, register, approve, reject and reset: each works in this page and after a reload needs no password', () => {
    const s = openPage().getState;
    const merchantId = valueOf(s().createMerchant(merchantInput() as never));
    expectClean();
    valueOf(s().createCaptain(captainInput()));
    const approved = valueOf(s().submitCaptainRegistration(captainInput({ username: 'reg.ok' })));
    const rejected = valueOf(s().submitCaptainRegistration(captainInput({ username: 'reg.no' })));
    expectClean();
    const { captainId } = valueOf(s().decideCaptainRegistration(approved, 'approve'));
    valueOf(s().decideCaptainRegistration(rejected, 'reject'));
    valueOf(s().resetAccountPassword({ role: 'captain', id: 'c-omar' }, NEW));
    expectClean();
    for (const name of ['newshop', 'newcap', 'reg.ok', s().captains.find((c) => c.id === 'c-omar')!.username]) expect(s().authenticate(name, NEW).ok, name).toBe(true);
    expect(s().authenticate('reg.no', NEW).ok).toBe(false);

    const r = openPage().getState; // reload
    expectClean();
    expect(r().authenticate('newshop', NEW).ok).toBe(false);
    expect(r().authenticate('newshop', undefined as never).ok).toBe(false);
    expect(r().enterDemoAccount({ role: 'merchant', id: merchantId }).ok).toBe(true);
    expect(r().enterDemoAccount({ role: 'captain', id: captainId! }).ok).toBe(true);
    expect(r().enterDemoAccount({ role: 'merchant', id: 'nobody' }).ok).toBe(false);
    // The fictional fixture accounts keep their built-in password, except the one that was reset.
    expect(r().authenticate('merchant1', FIXTURE_PASSWORD).ok).toBe(true);
    expect(r().authenticate(r().captains.find((c) => c.id === 'c-omar')!.username, FIXTURE_PASSWORD).ok).toBe(false);
  });

  it('a reset in another tab stops the password this tab still holds', () => {
    const a = openPage();
    const merchantId = valueOf(a.getState().createMerchant(merchantInput() as never));
    const b = openPage();
    valueOf(b.getState().resetAccountPassword({ role: 'merchant', id: merchantId }, 'OtherTab55_'));
    a.setState(browserRepository.load()!); // what enableCrossTabSync does
    expect(a.getState().authenticate('newshop', NEW).ok).toBe(false);
  });

  it('a failed save changes neither the data nor the password', () => {
    const s = openPage().getState;
    valueOf(s().createMerchant(merchantInput() as never));
    const { id } = s().merchants.find((m) => m.username === 'newshop')!;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('quota'); });
    expect(s().resetAccountPassword({ role: 'merchant', id }, 'OtherTab55_').ok).toBe(false);
    expect(s().authenticate('newshop', NEW).ok).toBe(true);
    expect(s().authenticate('newshop', 'OtherTab55_').ok).toBe(false);
  });

  it('a record that still carries a password is cleaned by the save itself', () => {
    const data = createSeedData();
    Object.assign(data.merchants[0], { password: NEW });
    browserRepository.save(data);
    expectClean();
  });

  it('«مسح كل البيانات» forgets the passwords of the removed accounts', () => {
    const s = openPage(createEmptyData).getState;
    valueOf(s().submitCaptainRegistration(captainInput()));
    s().resetDemo();
    expect(s().authenticate('newcap', NEW).ok).toBe(false);
    expectClean();
  });
});
