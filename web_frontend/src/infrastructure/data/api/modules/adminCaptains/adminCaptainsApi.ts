import { EXACT_FILS_PATTERN } from '@/domain/money';
import type { BackendSession } from '../../session';
import type { ApiResult } from '../../transport';

/**
 * Admin Captain reads for the live wallet screen (D-A109): `GET /admin/captains`. Raw call with
 * strict DTO parsing; the mapping to the port lives in the repository.
 *
 * Balances: the exact value is `walletBalanceFilsExact` (signed base-10 text of the stored bigint).
 * A preserved legacy balance can lie beyond `Number.MAX_SAFE_INTEGER`, where the numeric
 * `walletBalanceFils` can no longer be read exactly by `JSON.parse`. Without the text (an older
 * server) a safe integer is used; otherwise that row's balance is `null` (unavailable) while the
 * row and every other row stay visible — never rounded, clamped or guessed.
 *
 * Writes (R5, D-A109): `POST /admin/captains/{captainId}/recharges` `{amountFils}` (no transfer method, D-A110) and
 * `/debits` `{amountFils, reason}`, each with an `Idempotency-Key`. `amountFils` is sent as a plain
 * JSON integer (a safe integer, so `JSON.stringify` writes it exactly). The receipt is read strictly;
 * its balance after the write is taken from `balanceAfterFilsExact`.
 */
export interface AdminCaptainDto {
  userId: string;
  username: string;
  fullName: string;
  phoneNumber: string;
  isActive: boolean;
  isAvailable: boolean;
  /** Exact signed base-10 fils, or `null` when this row's balance cannot be represented exactly. */
  walletBalanceExact: string | null;
  walletAllowsNewWork: boolean;
}

const str = (v: unknown): v is string => typeof v === 'string';
const bool = (v: unknown): v is boolean => typeof v === 'boolean';

/** The exact text when well-formed, else a safe integer's digits, else `null` for this row only. */
function exactBalance(text: unknown, value: number): string | null {
  if (str(text)) return EXACT_FILS_PATTERN.test(text) && text !== '-0' ? text : null;
  return Number.isSafeInteger(value) ? String(value) : null;
}

/** Strict row read: unknown fields are dropped, a missing or wrongly typed field → `null`. */
export function parseAdminCaptain(v: unknown): AdminCaptainDto | null {
  const r = v as Record<string, unknown> | null;
  if (!r || !str(r.userId) || !str(r.username) || !str(r.fullName) || !str(r.phoneNumber)) return null;
  if (!bool(r.isActive) || !bool(r.isAvailable) || !bool(r.walletAllowsNewWork)) return null;
  if (typeof r.walletBalanceFils !== 'number') return null;
  return {
    userId: r.userId, username: r.username, fullName: r.fullName, phoneNumber: r.phoneNumber,
    isActive: r.isActive, isAvailable: r.isAvailable, walletBalanceExact: exactBalance(r.walletBalanceFilsExact, r.walletBalanceFils), walletAllowsNewWork: r.walletAllowsNewWork,
  };
}

/** R5 wallet operation receipt, reduced to the fields the screen uses. */
export interface WalletReceiptDto {
  entryId: string;
  captainUserId: string;
  kind: 'recharge_credit' | 'manual_adjustment';
  amountFils: number;
  balanceAfterFilsExact: string;
  walletAllowsNewWork: boolean;
  amountNeededForWorkFils: number;
  recordedAt: string;
}

const safe = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

/** Strict receipt read: the exact after-balance text is required (R5 always sends it). */
export function parseWalletReceipt(v: unknown): WalletReceiptDto | null {
  const r = v as Record<string, unknown> | null;
  if (!r || !str(r.entryId) || !str(r.captainUserId) || !str(r.recordedAt)) return null;
  if (r.kind !== 'recharge_credit' && r.kind !== 'manual_adjustment') return null;
  if (!safe(r.amountFils) || r.amountFils <= 0 || !safe(r.amountNeededForWorkFils) || r.amountNeededForWorkFils < 0 || !bool(r.walletAllowsNewWork)) return null;
  if (!str(r.balanceAfterFilsExact) || !EXACT_FILS_PATTERN.test(r.balanceAfterFilsExact) || r.balanceAfterFilsExact === '-0') return null;
  return {
    entryId: r.entryId, captainUserId: r.captainUserId, kind: r.kind, amountFils: r.amountFils, balanceAfterFilsExact: r.balanceAfterFilsExact,
    walletAllowsNewWork: r.walletAllowsNewWork, amountNeededForWorkFils: r.amountNeededForWorkFils, recordedAt: r.recordedAt,
  };
}

function receipt(result: ApiResult): ApiResult<WalletReceiptDto> {
  if (!result.ok) return result;
  const value = parseWalletReceipt(result.body);
  return value === null ? { ok: false, failure: { kind: 'malformed', status: result.status } } : { ...result, body: value };
}

export function createAdminCaptainsApi(session: Pick<BackendSession, 'request'>) {
  const write = (key: string) => ({ 'Idempotency-Key': key });
  const path = (captainUserId: string, op: 'recharges' | 'debits') => `/admin/captains/${encodeURIComponent(captainUserId)}/${op}`;
  return {
    async list(): Promise<ApiResult<AdminCaptainDto[]>> {
      const result = await session.request('/admin/captains');
      if (!result.ok) return result;
      const body: unknown = result.body;
      const rows = Array.isArray(body) ? body.map(parseAdminCaptain) : null;
      return rows && rows.every((r): r is AdminCaptainDto => r !== null)
        ? { ...result, body: rows }
        : { ok: false, failure: { kind: 'malformed', status: result.status } };
    },
    async recharge(captainUserId: string, body: { amountFils: number }, key: string): Promise<ApiResult<WalletReceiptDto>> {
      return receipt(await session.request(path(captainUserId, 'recharges'), { method: 'POST', body, headers: write(key) }));
    },
    async debit(captainUserId: string, body: { amountFils: number; reason: string }, key: string): Promise<ApiResult<WalletReceiptDto>> {
      return receipt(await session.request(path(captainUserId, 'debits'), { method: 'POST', body, headers: write(key) }));
    },
  };
}

export type AdminCaptainsApi = ReturnType<typeof createAdminCaptainsApi>;
