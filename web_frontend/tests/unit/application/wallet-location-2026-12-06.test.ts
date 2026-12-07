// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AMOUNT_INVALID,
  DEBIT_OVER_BALANCE,
  MAX_RECHARGE_FILS,
  RECHARGE_OVER_LIMIT,
  debitAmountError,
  isRetryableWalletFailure,
  previewBalance,
  rechargeAmountError,
} from '@/application/captainWallets';
import { liveMapCaptains, type ServerCaptainPosition } from '@/application/captainLocations';
import { IDLE_STALE_AFTER_SEC } from '@/domain/location';
import type { ApiFailure, ApiProblem } from '@/infrastructure/data/api/errors';
import type { ApiResult } from '@/infrastructure/data/api/transport';
import { createCaptainWalletsApi, parseWalletEntry } from '@/infrastructure/data/api/modules/wallets/captainWalletsApi';
import { createTrackingApi, parseCaptainPosition } from '@/infrastructure/data/api/modules/tracking/trackingApi';
import { createCaptainWalletRepository, walletFailureOf } from '@/infrastructure/data/repositories/captainWalletRepository';
import { createCaptainLocationsRepository, locationsFailureOf } from '@/infrastructure/data/repositories/captainLocationsRepository';
import { loadGoogleMaps, parseGoogleMapsKey, resetGoogleMapsLoaderForTests } from '@/infrastructure/maps/googleMaps';

const problem = (status: number, code: string | null = null, fieldErrors: Record<string, string[]> = {}): ApiProblem => ({
  kind: 'problem', status, code, fieldErrors, traceId: null, retryAfterSeconds: null,
});

/** A fake admin session: records each call and answers with the queued result. */
function fakeSession(answer: ApiResult) {
  const calls: { path: string; init?: unknown }[] = [];
  const request = vi.fn(async (path: string, init?: unknown) => {
    calls.push({ path, init });
    return answer;
  });
  return { calls, session: { request } as never };
}
const ok = (body: unknown): ApiResult => ({ ok: true, status: 200, body } as ApiResult);
const fail = (failure: ApiFailure): ApiResult => ({ ok: false, failure } as ApiResult);

describe('wallet input rules (owner 2026-12-06)', () => {
  it('a recharge is at most 5 JOD per transaction, not a balance cap', () => {
    expect(MAX_RECHARGE_FILS).toBe(5_000);
    expect(rechargeAmountError(5_000)).toBeNull();
    expect(rechargeAmountError(5_001)).toBe(RECHARGE_OVER_LIMIT);
    // The current balance plays no part: a Captain holding 9 JOD may still receive 5 JOD.
    expect(previewBalance(9_000, 'recharge', 5_000)).toBe(14_000);
  });

  it('refuses empty, zero, negative and fractional-fils amounts', () => {
    for (const bad of [null, 0, -1, 1.5]) expect(rechargeAmountError(bad)).toBe(AMOUNT_INVALID);
    for (const bad of [null, 0, -1, 1.5]) expect(debitAmountError(bad, 3_000)).toBe(AMOUNT_INVALID);
  });

  it('a debit can never exceed the current balance', () => {
    expect(debitAmountError(3_000, 3_000)).toBeNull();
    expect(debitAmountError(3_001, 3_000)).toBe(DEBIT_OVER_BALANCE);
    expect(debitAmountError(1, 0)).toBe(DEBIT_OVER_BALANCE);
    expect(debitAmountError(1, -500)).toBe(DEBIT_OVER_BALANCE);
    expect(previewBalance(3_000, 'debit', 1_250)).toBe(1_750);
  });

  it('only failures without a definitive answer keep the same idempotency key', () => {
    expect(isRetryableWalletFailure({ kind: 'network' })).toBe(true);
    expect(isRetryableWalletFailure({ kind: 'busy' })).toBe(true);
    expect(isRetryableWalletFailure({ kind: 'insufficient_balance', balanceFils: 10 })).toBe(false);
    expect(isRetryableWalletFailure({ kind: 'not_available' })).toBe(false);
  });
});

describe('wallet API + repository', () => {
  const entry = { entryId: 'e1', type: 'admin_debit', amountFils: 500, balanceBeforeFils: 2_000, balanceAfterFils: 1_500, recordedAt: '2026-12-06T10:00:00Z' };

  it('posts the amount with an Idempotency-Key to the debit route and returns the server balances', async () => {
    const { calls, session } = fakeSession(ok(entry));
    const repo = createCaptainWalletRepository(createCaptainWalletsApi(session));
    const out = await repo.apply('cap/1', 'debit', 500, 'key-1');
    expect(calls[0].path).toBe('/admin/captains/cap%2F1/debits');
    expect(calls[0].init).toEqual({ method: 'POST', headers: { 'Idempotency-Key': 'key-1' }, body: { amountFils: 500 } });
    expect(out).toEqual({ ok: true, value: { entryId: 'e1', kind: 'debit', amountFils: 500, balanceBeforeFils: 2_000, balanceAfterFils: 1_500, recordedAt: entry.recordedAt } });
  });

  it('a recharge goes to the recharges route', async () => {
    const { calls, session } = fakeSession(ok({ ...entry, type: 'recharge' }));
    await createCaptainWalletRepository(createCaptainWalletsApi(session)).apply('c1', 'recharge', 500, 'k');
    expect(calls[0].path).toBe('/admin/captains/c1/recharges');
  });

  it('a success body that is not a ledger entry is never shown as success', async () => {
    expect(parseWalletEntry({ ...entry, balanceAfterFils: 1.5 })).toBeNull();
    expect(parseWalletEntry({ ...entry, type: 'commission' })).toBeNull();
    const { session } = fakeSession(ok({ done: true }));
    const out = await createCaptainWalletRepository(createCaptainWalletsApi(session)).apply('c1', 'recharge', 500, 'k');
    expect(out).toEqual({ ok: false, failure: { kind: 'unexpected' } });
  });

  it('lists balances from the server, sorted by name', async () => {
    const row = (userId: string, fullName: string, walletBalanceFils: number) => ({ userId, username: userId, fullName, isActive: true, isAvailable: false, walletBalanceFils, phone: 'x' });
    const { session } = fakeSession(ok([row('b', 'سامي', 100), row('a', 'أحمد', 2_500)]));
    const out = await createCaptainWalletRepository(createCaptainWalletsApi(session)).list();
    expect(out.ok && out.value.map((r) => [r.captainUserId, r.balanceFils])).toEqual([['a', 2_500], ['b', 100]]);
  });

  it('maps server failures: missing route → not available, codes before statuses', () => {
    expect(walletFailureOf(problem(404))).toEqual({ kind: 'not_available' });
    expect(walletFailureOf(problem(405))).toEqual({ kind: 'not_available' });
    expect(walletFailureOf(problem(404, 'captain_not_found'))).toEqual({ kind: 'not_found' });
    expect(walletFailureOf(problem(422, 'insufficient_balance', { balanceFils: ['1200'] }))).toEqual({ kind: 'insufficient_balance', balanceFils: 1_200 });
    expect(walletFailureOf(problem(422, 'amount_over_limit'))).toEqual({ kind: 'amount_over_limit' });
    expect(walletFailureOf(problem(409, 'idempotency_payload_mismatch'))).toEqual({ kind: 'idempotency_conflict' });
    expect(walletFailureOf(problem(409, 'concurrent_update'))).toEqual({ kind: 'busy' });
    expect(walletFailureOf(problem(401))).toEqual({ kind: 'session' });
    expect(walletFailureOf(problem(403))).toEqual({ kind: 'forbidden' });
    expect(walletFailureOf(problem(403, 'team_access_denied'))).toEqual({ kind: 'unavailable' });
    expect(walletFailureOf(problem(503))).toEqual({ kind: 'unavailable' });
    expect(walletFailureOf({ kind: 'timeout' })).toEqual({ kind: 'network' });
  });

  it('a network failure during a write reports network, never success', async () => {
    const { session } = fakeSession(fail({ kind: 'network' }));
    const out = await createCaptainWalletRepository(createCaptainWalletsApi(session)).apply('c1', 'debit', 100, 'k');
    expect(out).toEqual({ ok: false, failure: { kind: 'network' } });
  });
});

describe('live map: who is shown (owner 2026-12-06)', () => {
  const NOW = Date.parse('2026-12-06T12:00:00Z');
  const at = (secondsAgo: number) => new Date(NOW - secondsAgo * 1000).toISOString();
  const base: ServerCaptainPosition = { captainUserId: 'c1', fullName: 'أحمد', isActive: true, isAvailable: true, hasActiveOrder: false, position: { lat: 32.0, lng: 35.9 }, receivedAt: at(10) };

  it('shows only active, available captains without an active order and with a real position', () => {
    const rows: ServerCaptainPosition[] = [
      base,
      { ...base, captainUserId: 'unavailable', isAvailable: false },
      { ...base, captainUserId: 'busy', hasActiveOrder: true },
      { ...base, captainUserId: 'suspended', isActive: false },
      { ...base, captainUserId: 'no-position', position: null },
      { ...base, captainUserId: 'null-island', position: { lat: 0, lng: 0 } },
      { ...base, captainUserId: 'never-received', receivedAt: null },
      { ...base, captainUserId: 'bad-time', receivedAt: 'yesterday' },
    ];
    expect(liveMapCaptains(rows, NOW).map((c) => c.captainUserId)).toEqual(['c1']);
  });

  it('marks a position older than the freshness limit as stale', () => {
    const [fresh] = liveMapCaptains([{ ...base, receivedAt: at(IDLE_STALE_AFTER_SEC) }], NOW);
    const [old] = liveMapCaptains([{ ...base, receivedAt: at(IDLE_STALE_AFTER_SEC + 1) }], NOW);
    expect(fresh.stale).toBe(false);
    expect(old.stale).toBe(true);
  });

  it('parses the tracking snapshot strictly and drops half coordinates', async () => {
    const dto = { captainUserId: 'c1', fullName: 'أحمد', isActive: true, isAvailable: true, hasActiveOrder: false, latitude: 32, longitude: null, receivedAt: null };
    expect(parseCaptainPosition(dto)).toMatchObject({ latitude: null, longitude: null });
    expect(parseCaptainPosition({ ...dto, isAvailable: 'yes' })).toBeNull();
    const { calls, session } = fakeSession(ok([{ ...dto, longitude: 35.9, receivedAt: '2026-12-06T11:59:00Z' }]));
    const out = await createCaptainLocationsRepository(createTrackingApi(session)).snapshot();
    expect(calls[0].path).toBe('/admin/tracking');
    expect(out.ok && out.value[0].position).toEqual({ lat: 32, lng: 35.9 });
  });

  it('a missing tracking route reads as not available', async () => {
    expect(locationsFailureOf(problem(404))).toEqual({ kind: 'not_available' });
    expect(locationsFailureOf(problem(401))).toEqual({ kind: 'session' });
    const { session } = fakeSession(ok({ captains: [] }));
    expect(await createCaptainLocationsRepository(createTrackingApi(session)).snapshot()).toEqual({ ok: false, failure: { kind: 'unexpected' } });
  });
});

describe('Google Maps adapter', () => {
  afterEach(() => {
    resetGoogleMapsLoaderForTests();
    document.head.querySelectorAll('script[data-shahm-maps]').forEach((s) => s.remove());
    delete (window as { google?: unknown }).google;
  });

  it('accepts only a plausible key', () => {
    expect(parseGoogleMapsKey(undefined)).toBeNull();
    expect(parseGoogleMapsKey('   ')).toBeNull();
    expect(parseGoogleMapsKey('short')).toBeNull();
    expect(parseGoogleMapsKey('has spaces in the key value')).toBeNull();
    expect(parseGoogleMapsKey(' AIzaSyA-valid_key_123456789 ')).toBe('AIzaSyA-valid_key_123456789');
  });

  it('without a key it rejects and adds no script (the current map stays)', async () => {
    await expect(loadGoogleMaps(null)).rejects.toThrow('not configured');
    expect(document.head.querySelector('script[data-shahm-maps]')).toBeNull();
  });

  it('with a key it adds one script tag (Arabic, Jordan) shared by every caller', async () => {
    const first = loadGoogleMaps('AIzaSyA-valid_key_123456789');
    const second = loadGoogleMaps('AIzaSyA-valid_key_123456789');
    expect(second).toBe(first);
    const scripts = document.head.querySelectorAll<HTMLScriptElement>('script[data-shahm-maps]');
    expect(scripts).toHaveLength(1);
    const url = new URL(scripts[0].src);
    expect(url.origin).toBe('https://maps.googleapis.com');
    expect(url.searchParams.get('language')).toBe('ar');
    expect(url.searchParams.get('region')).toBe('JO');
    const maps = {} as typeof google.maps;
    (window as unknown as { google: { maps: typeof google.maps } }).google = { maps };
    (window as unknown as { __shahmGoogleMapsReady: () => void }).__shahmGoogleMapsReady();
    await expect(first).resolves.toBe(maps);
  });

  it('a failed script load rejects and allows a later retry', async () => {
    const attempt = loadGoogleMaps('AIzaSyA-valid_key_123456789');
    document.head.querySelector<HTMLScriptElement>('script[data-shahm-maps]')!.onerror!(new Event('error'));
    await expect(attempt).rejects.toThrow('failed');
    expect(loadGoogleMaps('AIzaSyA-valid_key_123456789')).not.toBe(attempt);
  });
});
