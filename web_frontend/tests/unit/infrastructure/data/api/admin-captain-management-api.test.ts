// The live Captain management calls: exact requests, strict answers and typed failures.
import { describe, expect, it } from 'vitest';
import { captainRowOf, checkRating, isServerUsername } from '@/application/adminCaptains';
import { createAdminCaptainsApi, parseAdminCaptainDetail, parseAdminCaptainRow, parseCaptainEligibility } from '@/infrastructure/data/api/modules/adminCaptains/adminCaptainsApi';
import { createAdminMerchantsApi } from '@/infrastructure/data/api/modules/adminMerchants/adminMerchantsApi';
import { createAdminCaptainsRepository } from '@/infrastructure/data/repositories/adminCaptainsRepository';
import { createApiTransport } from '@/infrastructure/data/api/transport';
import { json, scripted } from './support';

const ROW = {
  userId: 'c-1', captainNumber: 'KP-0001', username: 'captain.one', fullName: 'كابتن أول', phoneNumber: '0791234567', isActive: true, isAvailable: false,
  walletBalanceFils: 0, walletBalanceFilsExact: '0', walletAllowsNewWork: true, rating: 0,
};
const DETAIL = { ...ROW, ratedAt: '2026-12-12T08:00:00Z', adminNotes: null, createdAt: '2026-11-01T08:00:00Z' };
const ELIGIBILITY = { captainUserId: 'c-1', scope: 'private_offer', eligible: false, reasons: ['captain_unavailable'], checkedAt: '2026-12-13T08:00:00Z' };

function repository(...answers: Parameters<typeof scripted>) {
  const { calls, fetchImpl } = scripted(...answers);
  const transport = createApiTransport('https://api.example.test', { fetchImpl });
  const session = { request: (path: string, request?: Parameters<typeof transport.send>[1]) => transport.send(path, request) };
  return { calls, repo: createAdminCaptainsRepository(createAdminCaptainsApi(session), createAdminMerchantsApi(session)) };
}

describe('parsers', () => {
  it('keeps a rating of 0 apart from not rated, and needs the field', () => {
    expect(parseAdminCaptainRow(ROW)?.rating).toBe(0);
    expect(parseAdminCaptainRow({ ...ROW, rating: null })?.rating).toBeNull();
    expect(parseAdminCaptainRow({ ...ROW, rating: undefined })).toBeNull();
    expect(parseAdminCaptainRow({ ...ROW, rating: 6 })).toBeNull();
    expect(parseAdminCaptainRow(null)).toBeNull();
  });

  it('needs the registration number in the server format', () => {
    expect(parseAdminCaptainRow({ ...ROW, captainNumber: 'KP-10000' })?.captainNumber).toBe('KP-10000');
    for (const captainNumber of [undefined, null, 1, '', '0001', 'KP-1', 'kp-0001', 'KP-0001x']) expect(parseAdminCaptainRow({ ...ROW, captainNumber })).toBeNull();
  });

  it('drops any unexpected field, such as a hash, from a detail', () => {
    const parsed = parseAdminCaptainDetail({ ...DETAIL, passwordHash: 'nope' });
    expect(Object.keys(parsed!).sort()).toEqual(['adminNotes', 'captainNumber', 'createdAt', 'fullName', 'isActive', 'isAvailable', 'phoneNumber', 'ratedAt', 'rating', 'userId', 'username', 'walletAllowsNewWork', 'walletBalanceExact']);
    for (const bad of [{ createdAt: 'x' }, { ratedAt: 5 }, { adminNotes: 5 }, { userId: 1 }]) expect(parseAdminCaptainDetail({ ...DETAIL, ...bad })).toBeNull();
  });

  it('reads eligibility only for the private-offer scope and only when it agrees with itself', () => {
    expect(parseCaptainEligibility(ELIGIBILITY)).toEqual({ eligible: false, reasons: ['captain_unavailable'], checkedAt: ELIGIBILITY.checkedAt });
    for (const bad of [{ scope: 'public' }, { eligible: true }, { reasons: [1] }, { reasons: 'x' }, { checkedAt: 'x' }]) expect(parseCaptainEligibility({ ...ELIGIBILITY, ...bad })).toBeNull();
    expect(parseCaptainEligibility(null)).toBeNull();
  });
});

describe('repository', () => {
  it('uses the paged endpoint and rejects malformed rows or a mismatched count', async () => {
    const payload = { items: [ROW], page: 2, pageSize: 10, returnedCount: 1, total: 11 };
    const good = repository(json(200, payload));
    const query = { page: 2, q: 'cap', status: 'active' as const, availability: 'unavailable' as const };
    expect(await good.repo.list(query)).toEqual({ ok: true, value: {
      ...payload, items: [{ userId: 'c-1', captainNumber: 'KP-0001', username: 'captain.one', fullName: 'كابتن أول', phone: '0791234567', active: true, available: false, balanceExact: '0', allowsNewWork: true, rating: 0 }],
    } });
    expect(good.calls[0].url).toContain('/admin/captains/directory?');
    const params = new URL(good.calls[0].url).searchParams;
    expect(Object.fromEntries(params)).toEqual({ page: '2', q: 'cap', status: 'active', availability: 'unavailable' });
    expect((await repository(json(200, { ...payload, items: [{ ...ROW, phoneNumber: 1 }] })).repo.list(query)).ok).toBe(false);
    expect((await repository(json(200, { ...payload, returnedCount: 0 })).repo.list(query)).ok).toBe(false);
  });

  it('reads the detail and the eligibility by an encoded id', async () => {
    const { calls, repo } = repository(json(200, DETAIL), json(200, ELIGIBILITY));
    const detail = await repo.detail('c/1');
    expect(detail).toMatchObject({ ok: true, value: { notes: '', ratedAt: Date.parse(DETAIL.ratedAt), createdAt: Date.parse(DETAIL.createdAt) } });
    if (detail.ok) expect(captainRowOf(detail.value)).not.toHaveProperty('notes');
    expect(await repo.eligibility('c/1')).toEqual({ ok: true, value: { eligible: false, reasons: ['captain_unavailable'], checkedAt: Date.parse(ELIGIBILITY.checkedAt) } });
    expect(calls.map((c) => c.url)).toEqual(['https://api.example.test/api/v1/admin/captains/c%2F1', 'https://api.example.test/api/v1/admin/captains/c%2F1/offer-eligibility']);
  });

  it('sends each write once with its key and only its own fields', async () => {
    const { calls, repo } = repository(
      json(200, DETAIL), json(200, DETAIL, { 'Idempotent-Replayed': 'true' }),
      json(200, { userId: 'c-1', isActive: false, revokedSessions: 2 }), json(200, { userId: 'c-1', revokedSessions: 1 }),
    );
    expect(await repo.updateProfile('c-1', { fullName: 'ك', username: 'cap.1', phone: '0791234567' }, 'k1')).toMatchObject({ ok: true, replayed: false });
    expect(await repo.setRating('c-1', { rating: 0, notes: '' }, 'k2')).toMatchObject({ ok: true, replayed: true });
    expect(await repo.setAccountActive('c-1', false, 'k3')).toMatchObject({ ok: true, value: { active: false, revokedSessions: 2 } });
    expect(await repo.resetPassword('c-1', 'SilverLantern73_', 'k4')).toMatchObject({ ok: true, value: { revokedSessions: 1 } });
    expect(calls.map((c) => [c.init.method, new URL(c.url).pathname.replace('/api/v1', ''), JSON.parse(String(c.init.body)), new Headers(c.init.headers).get('Idempotency-Key')])).toEqual([
      ['PATCH', '/admin/captains/c-1', { username: 'cap.1', fullName: 'ك', phoneNumber: '0791234567' }, 'k1'],
      ['PUT', '/admin/captains/c-1/rating', { rating: 0, adminNotes: null }, 'k2'],
      ['POST', '/admin/accounts/c-1/status', { isActive: false }, 'k3'],
      ['POST', '/admin/accounts/c-1/password-reset', { newPassword: 'SilverLantern73_' }, 'k4'],
    ]);
  });

  it('names the active-delivery refusal', async () => {
    const { repo } = repository(json(409, { code: 'account_has_active_delivery' }));
    expect(await repo.setAccountActive('c-1', false, 'k')).toEqual({ ok: false, failure: { kind: 'active_delivery' } });
  });
});

describe('input rules', () => {
  it.each([['', null], ['0', 0], ['5', 5], ['4.25', 4.25], ['٣٫٥', 3.5], [' 2.0 ', 2]])('reads the rating «%s»', (raw, rating) => {
    expect(checkRating(raw)).toEqual({ ok: true, rating });
  });
  it.each(['5.01', '-1', '4.255', 'x', '1e1', '.'])('refuses the rating «%s»', (raw) => expect(checkRating(raw).ok).toBe(false));
  it('mirrors the server username rule', () => {
    expect(['cap.1', 'abcd', 'A_b.9'].every(isServerUsername)).toBe(true);
    expect(['abc', 'cap-1', 'كابتن', 'a'.repeat(31)].some(isServerUsername)).toBe(false);
  });
});

