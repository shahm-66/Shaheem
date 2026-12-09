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
 * row and every other row stay visible — never rounded, clamped or guessed. Wallet writes are not wired here yet: they stay off until the
 * Finance slice passes its isolated API and Swagger verification.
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

export function createAdminCaptainsApi(session: Pick<BackendSession, 'request'>) {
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
  };
}

export type AdminCaptainsApi = ReturnType<typeof createAdminCaptainsApi>;
