import type { CaptainWalletPort, WalletFailure, WalletOutcome } from '@/application/captainWallets';
import { isTeamAccessDenied, type ApiFailure } from '../api/errors';
import type { CaptainWalletsApi } from '../api/modules/wallets/captainWalletsApi';
import type { ApiResult } from '../api/transport';

/** Codes of a missing Captain, as opposed to a missing route. */
const NOT_FOUND_CODES = new Set(['account_not_found', 'captain_not_found', 'not_found']);

/**
 * Shared API failures → wallet failures: stable codes first, then the status. A `404` without a
 * known code, or a `405`, means the route is not on this server yet → `not_available`.
 */
export function walletFailureOf(failure: ApiFailure): WalletFailure {
  if (failure.kind === 'network' || failure.kind === 'timeout' || failure.kind === 'aborted') return { kind: 'network' };
  if (failure.kind === 'malformed') return { kind: 'unexpected' };
  switch (failure.code) {
    case 'amount_invalid': return { kind: 'amount_invalid' };
    case 'amount_over_limit':
    case 'balance_ceiling_exceeded': return { kind: 'amount_over_limit' };
    case 'insufficient_balance': {
      const raw = Number(failure.fieldErrors.balanceFils?.[0]);
      return { kind: 'insufficient_balance', balanceFils: Number.isSafeInteger(raw) ? raw : null };
    }
    case 'idempotency_conflict':
    case 'idempotency_payload_mismatch': return { kind: 'idempotency_conflict' };
    case 'concurrent_update': return { kind: 'busy' };
  }
  if (isTeamAccessDenied(failure)) return { kind: 'unavailable' };
  if (failure.status === 404) return failure.code && NOT_FOUND_CODES.has(failure.code) ? { kind: 'not_found' } : { kind: 'not_available' };
  if (failure.status === 405 || failure.status === 501) return { kind: 'not_available' };
  if (failure.status === 401) return { kind: 'session' };
  if (failure.status === 403) return { kind: 'forbidden' };
  if (failure.status === 409) return { kind: 'busy' };
  if (failure.status === 422 || failure.status === 400) return { kind: 'amount_invalid' };
  if (failure.status === 429) return { kind: 'rate_limited', retryAfterSeconds: failure.retryAfterSeconds && failure.retryAfterSeconds > 0 ? failure.retryAfterSeconds : null };
  if (failure.status >= 500) return { kind: 'unavailable' };
  return { kind: 'unexpected' };
}

const outcome = <T, U>(result: ApiResult<T>, map: (value: T) => U): WalletOutcome<U> =>
  result.ok ? { ok: true, value: map(result.body) } : { ok: false, failure: walletFailureOf(result.failure) };

/** The wallet port over the wallet API module. Balances come only from server answers. */
export function createCaptainWalletRepository(api: CaptainWalletsApi): CaptainWalletPort {
  return {
    list: async () =>
      outcome(await api.list(), (rows) =>
        rows
          .map((r) => ({ captainUserId: r.userId, fullName: r.fullName, username: r.username, isActive: r.isActive, isAvailable: r.isAvailable, balanceFils: r.walletBalanceFils }))
          .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ar')),
      ),
    apply: async (captainUserId, kind, amountFils, idempotencyKey) =>
      outcome(await api.apply(captainUserId, kind === 'recharge' ? 'recharges' : 'debits', amountFils, idempotencyKey), (e) => ({
        entryId: e.entryId,
        kind: e.type === 'recharge' ? 'recharge' : 'debit',
        amountFils: e.amountFils,
        balanceBeforeFils: e.balanceBeforeFils,
        balanceAfterFils: e.balanceAfterFils,
        recordedAt: e.recordedAt,
      })),
  };
}
