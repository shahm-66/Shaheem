// The Admin Captains API module and wallet repository (D-A109, read-only): exact balances from the
// server's signed base-10 text (legacy bigints included), per-row unavailability instead of a failed
// list, the server's balance-check flag, and typed read failures (never an empty list).
import { describe, expect, it, vi } from 'vitest';
import { createAdminCaptainsApi, parseAdminCaptain } from '@/infrastructure/data/api/modules/adminCaptains/adminCaptainsApi';
import { createAdminCaptainWalletsRepository } from '@/infrastructure/data/repositories/adminCaptainWalletsRepository';
import type { ApiResult } from '@/infrastructure/data/api/transport';

const dto = (over: Record<string, unknown> = {}) => ({
  userId: 'c-1', username: 'cap.one', fullName: 'كابتن', phoneNumber: '0791234567', isActive: true, isAvailable: false,
  walletBalanceFils: -2000, walletBalanceFilsExact: '-2000', walletAllowsNewWork: false, rating: null, ratedAt: null, createdAt: '2026-12-09T10:00:00Z', ...over,
});
const answer = (body: unknown): ApiResult => ({ ok: true, status: 200, headers: new Headers(), body });

describe('admin captains API module', () => {
  it('takes the exact text for signed, zero and legacy balances beyond the safe range', () => {
    expect(parseAdminCaptain(dto())).toMatchObject({ walletBalanceExact: '-2000', walletAllowsNewWork: false });
    expect(parseAdminCaptain(dto({ walletBalanceFils: 0, walletBalanceFilsExact: '0', walletAllowsNewWork: true }))?.walletBalanceExact).toBe('0');
    // JSON.parse has already rounded the number; the text keeps the stored bigint exactly.
    expect(parseAdminCaptain(dto({ walletBalanceFils: 9223372036854775807, walletBalanceFilsExact: '9223372036854775807' }))?.walletBalanceExact).toBe('9223372036854775807');
    expect(parseAdminCaptain(dto({ walletBalanceFils: -9223372036854775808, walletBalanceFilsExact: '-9223372036854775808' }))?.walletBalanceExact).toBe('-9223372036854775808');
    expect(parseAdminCaptain(dto())).not.toHaveProperty('rating');
  });

  it('without the text (older server) uses a safe integer, else marks only this balance unavailable', () => {
    expect(parseAdminCaptain(dto({ walletBalanceFilsExact: undefined, walletBalanceFils: 4000 }))?.walletBalanceExact).toBe('4000');
    expect(parseAdminCaptain(dto({ walletBalanceFilsExact: undefined, walletBalanceFils: 2 ** 60 }))).toMatchObject({ walletBalanceExact: null, username: 'cap.one' });
    expect(parseAdminCaptain(dto({ walletBalanceFilsExact: undefined, walletBalanceFils: 10.5 }))?.walletBalanceExact).toBeNull();
    for (const bad of ['1.5', '1e3', '-0', '', ' 12', '00', '+5']) expect(parseAdminCaptain(dto({ walletBalanceFilsExact: bad }))?.walletBalanceExact).toBeNull();
  });

  it('refuses a row without its identity, the numeric field or the balance-check flag', () => {
    for (const bad of [{ walletBalanceFils: undefined }, { walletBalanceFils: '-2000' }, { walletAllowsNewWork: undefined }, { walletAllowsNewWork: 'false' }, { userId: 7 }])
      expect(parseAdminCaptain(dto(bad))).toBeNull();
  });

  it('keeps ordinary rows next to legacy ones, and turns a malformed row or a refusal into a typed failure', async () => {
    const request = vi.fn(async () => answer([
      dto(),
      dto({ userId: 'c-2', walletBalanceFils: 9007199254741000, walletBalanceFilsExact: '9007199254741000', walletAllowsNewWork: true }),
      dto({ userId: 'c-3', walletBalanceFils: -9223372036854775808, walletBalanceFilsExact: '-9223372036854775808' }),
    ]));
    const repo = createAdminCaptainWalletsRepository(createAdminCaptainsApi({ request }));
    expect(await repo.list()).toEqual({ ok: true, value: [
      { userId: 'c-1', username: 'cap.one', fullName: 'كابتن', phone: '0791234567', active: true, available: false, balanceExact: '-2000', allowsNewWork: false },
      expect.objectContaining({ userId: 'c-2', balanceExact: '9007199254741000', allowsNewWork: true }),
      expect.objectContaining({ userId: 'c-3', balanceExact: '-9223372036854775808', allowsNewWork: false }),
    ] });
    expect(request).toHaveBeenCalledWith('/admin/captains');

    const malformed = createAdminCaptainWalletsRepository(createAdminCaptainsApi({ request: vi.fn(async () => answer([dto(), dto({ walletAllowsNewWork: null })])) }));
    expect(await malformed.list()).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    const notArray = createAdminCaptainWalletsRepository(createAdminCaptainsApi({ request: vi.fn(async () => answer({ items: [] })) }));
    expect(await notArray.list()).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    const forbidden = createAdminCaptainWalletsRepository(createAdminCaptainsApi({
      request: vi.fn(async (): Promise<ApiResult> => ({ ok: false, failure: { kind: 'problem', status: 403, code: 'forbidden', fieldErrors: {}, traceId: null, retryAfterSeconds: null } })),
    }));
    expect(await forbidden.list()).toEqual({ ok: false, failure: { kind: 'forbidden' } });
  });
});
