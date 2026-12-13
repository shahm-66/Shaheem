// The Admin Captains API module and wallet repository (D-A109, D-A110): exact balances from the
// server's signed base-10 text (legacy bigints included), per-row unavailability instead of a failed
// list, the server's balance-check flag, typed read failures (never an empty list), and the two R5
// writes (recharge without a transfer method, debit with a reason) with their strict receipt.
import { describe, expect, it, vi } from 'vitest';
import { createAdminCaptainsApi, parseAdminCaptain, parseWalletReceipt } from '@/infrastructure/data/api/modules/adminCaptains/adminCaptainsApi';
import { createAdminCaptainWalletsRepository } from '@/infrastructure/data/repositories/adminCaptainWalletsRepository';
import type { ApiResult } from '@/infrastructure/data/api/transport';

const dto = (over: Record<string, unknown> = {}) => ({
  userId: 'c-1', captainNumber: 'KP-0001', username: 'cap.one', fullName: 'كابتن', phoneNumber: '0791234567', isActive: true, isAvailable: false,
  walletBalanceFils: -2000, walletBalanceFilsExact: '-2000', walletAllowsNewWork: false, rating: null, ratedAt: null, createdAt: '2026-12-09T10:00:00Z', ...over,
});
const answer = (body: unknown): ApiResult => ({ ok: true, status: 200, headers: new Headers(), body });

const page = <T>(items: T[]) => ({ items, total: items.length, returnedCount: items.length, page: 1, pageSize: 10 });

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
    const request = vi.fn(async () => answer(page([
      dto(),
      dto({ userId: 'c-2', walletBalanceFils: 9007199254741000, walletBalanceFilsExact: '9007199254741000', walletAllowsNewWork: true }),
      dto({ userId: 'c-3', walletBalanceFils: -9223372036854775808, walletBalanceFilsExact: '-9223372036854775808' }),
    ])));
    const repo = createAdminCaptainWalletsRepository(createAdminCaptainsApi({ request }));
    expect(await repo.list(1)).toEqual({ ok: true, value: page([
      { userId: 'c-1', username: 'cap.one', fullName: 'كابتن', phone: '0791234567', active: true, available: false, balanceExact: '-2000', allowsNewWork: false },
      expect.objectContaining({ userId: 'c-2', balanceExact: '9007199254741000', allowsNewWork: true }),
      expect.objectContaining({ userId: 'c-3', balanceExact: '-9223372036854775808', allowsNewWork: false }),
    ]) });
    expect(request).toHaveBeenCalledWith('/admin/captains/directory', { query: { page: '1' } });

    const malformed = createAdminCaptainWalletsRepository(createAdminCaptainsApi({ request: vi.fn(async () => answer(page([dto(), dto({ walletAllowsNewWork: null })]))) }));
    expect(await malformed.list(1)).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    const notArray = createAdminCaptainWalletsRepository(createAdminCaptainsApi({ request: vi.fn(async () => answer({ items: [] })) }));
    expect(await notArray.list(1)).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    const forbidden = createAdminCaptainWalletsRepository(createAdminCaptainsApi({
      request: vi.fn(async (): Promise<ApiResult> => ({ ok: false, failure: { kind: 'problem', status: 403, code: 'forbidden', fieldErrors: {}, traceId: null, retryAfterSeconds: null } })),
    }));
    expect(await forbidden.list(1)).toEqual({ ok: false, failure: { kind: 'forbidden' } });
  });
});

const receiptDto = (over: Record<string, unknown> = {}) => ({
  entryId: 'e-1', captainUserId: 'c-1', kind: 'recharge_credit', amountFils: 7500, deltaFils: 7500,
  balanceBeforeFils: 4000, balanceAfterFils: 11500, balanceBeforeFilsExact: '4000', balanceAfterFilsExact: '11500',
  walletAllowsNewWork: true, amountNeededForWorkFils: 0, rechargeId: 'r-1', recordedAt: '2026-12-09T12:00:00Z', ...over,
});
const created = (body: unknown, replayed = false): ApiResult =>
  ({ ok: true, status: 201, headers: new Headers(replayed ? { 'Idempotent-Replayed': 'true' } : {}), body });

describe('admin captain wallet writes (R5, D-A110)', () => {
  it('reads the receipt strictly: exact after-balance text, known kind, positive safe amount', () => {
    expect(parseWalletReceipt(receiptDto())).toMatchObject({ entryId: 'e-1', kind: 'recharge_credit', balanceAfterFilsExact: '11500', walletAllowsNewWork: true });
    expect(parseWalletReceipt(receiptDto({ kind: 'manual_adjustment', balanceAfterFilsExact: '-2000', walletAllowsNewWork: false, amountNeededForWorkFils: 1001 })))
      .toMatchObject({ balanceAfterFilsExact: '-2000', amountNeededForWorkFils: 1001 });
    for (const bad of [{ balanceAfterFilsExact: undefined }, { balanceAfterFilsExact: '1.5' }, { balanceAfterFilsExact: '-0' }, { kind: 'order_commission' },
      { amountFils: 0 }, { amountFils: 2 ** 60 }, { walletAllowsNewWork: 'true' }, { entryId: undefined }, { amountNeededForWorkFils: -1 }])
      expect(parseWalletReceipt(receiptDto(bad))).toBeNull();
  });

  it('posts a recharge with the amount only and a debit with its reason, each with the idempotency key', async () => {
    const request = vi.fn(async () => created(receiptDto()));
    const api = createAdminCaptainsApi({ request });
    await api.recharge('c/1', { amountFils: 7500 }, 'k-1');
    expect(request).toHaveBeenLastCalledWith('/admin/captains/c%2F1/recharges', { method: 'POST', body: { amountFils: 7500 }, headers: { 'Idempotency-Key': 'k-1' } });
    await api.debit('c-1', { amountFils: 2000, reason: 'تسوية' }, 'k-2');
    expect(request).toHaveBeenLastCalledWith('/admin/captains/c-1/debits', { method: 'POST', body: { amountFils: 2000, reason: 'تسوية' }, headers: { 'Idempotency-Key': 'k-2' } });
  });

  it('maps receipts, replays, field refusals, a malformed receipt and a missing Captain through the repository', async () => {
    const repoOf = (r: ApiResult) => createAdminCaptainWalletsRepository(createAdminCaptainsApi({ request: vi.fn(async () => r) }));
    expect(await repoOf(created(receiptDto(), true)).recharge('c-1', { amountFils: 7500 }, 'k')).toEqual({ ok: true, replayed: true, value: {
      entryId: 'e-1', kind: 'recharge_credit', amountFils: 7500, balanceAfterExact: '11500', allowsNewWork: true, amountNeededForWorkFils: 0, recordedAt: '2026-12-09T12:00:00Z',
    } });
    const refused: ApiResult = { ok: false, failure: { kind: 'problem', status: 422, code: 'validation_failed', fieldErrors: { reason: ['reason_required'] }, traceId: null, retryAfterSeconds: null } };
    expect(await repoOf(refused).debit('c-1', { amountFils: 1, reason: '' }, 'k')).toEqual({ ok: false, failure: { kind: 'invalid', fields: { reason: 'reason_required' } } });
    expect(await repoOf(created({ entryId: 'e-1' })).debit('c-1', { amountFils: 1, reason: 'x' }, 'k')).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    const missing: ApiResult = { ok: false, failure: { kind: 'problem', status: 404, code: 'not_found', fieldErrors: {}, traceId: null, retryAfterSeconds: null } };
    expect(await repoOf(missing).recharge('c-9', { amountFils: 1 }, 'k')).toMatchObject({ ok: false, failure: { kind: 'not_found' } });
  });
});
