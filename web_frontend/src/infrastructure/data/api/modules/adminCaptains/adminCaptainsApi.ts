import { CAPTAIN_NUMBER_PATTERN } from '@/domain/captainNumber';
import { EXACT_FILS_PATTERN } from '@/domain/money';
import type { TablePage } from '@/application/tablePage';
import type { BackendSession } from '../../session';
import { parseTablePage } from '../../tablePage';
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

/** A row of the live Captain table: the wallet row plus the registration number and the current rating (null = not rated). */
export interface AdminCaptainRowDto extends AdminCaptainDto {
  captainNumber: string;
  rating: number | null;
}

/** `GET /admin/captains/{captainId}`, also the answer of the profile and rating writes. */
export interface AdminCaptainDetailDto extends AdminCaptainRowDto {
  ratedAt: string | null;
  adminNotes: string | null;
  createdAt: string;
}

export interface CaptainEligibilityDto { eligible: boolean; reasons: string[]; checkedAt: string }

const instant = (v: unknown): v is string => str(v) && !Number.isNaN(Date.parse(v));
const ratingValue = (v: unknown): v is number | null => v === null || (typeof v === 'number' && v >= 0 && v <= 5);

export function parseAdminCaptainRow(v: unknown): AdminCaptainRowDto | null {
  const base = parseAdminCaptain(v);
  if (!base) return null;
  const { rating, captainNumber } = v as Record<string, unknown>;
  return ratingValue(rating) && str(captainNumber) && CAPTAIN_NUMBER_PATTERN.test(captainNumber) ? { ...base, captainNumber, rating } : null;
}

export function parseAdminCaptainDetail(v: unknown): AdminCaptainDetailDto | null {
  const row = parseAdminCaptainRow(v);
  const r = v as Record<string, unknown>;
  if (!row || !instant(r.createdAt) || !(r.ratedAt === null || instant(r.ratedAt)) || !(r.adminNotes === null || str(r.adminNotes))) return null;
  return { ...row, ratedAt: r.ratedAt, adminNotes: r.adminNotes, createdAt: r.createdAt };
}

/** Only the scope this client understands is read; an answer about something else is off-contract. */
export function parseCaptainEligibility(v: unknown): CaptainEligibilityDto | null {
  const r = v as Record<string, unknown> | null;
  if (!r || r.scope !== 'private_offer' || !bool(r.eligible) || !instant(r.checkedAt)) return null;
  if (!Array.isArray(r.reasons) || !r.reasons.every(str) || r.eligible !== (r.reasons.length === 0)) return null;
  return { eligible: r.eligible, reasons: r.reasons, checkedAt: r.checkedAt };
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

function typed<T>(result: ApiResult, parse: (body: unknown) => T | null): ApiResult<T> {
  if (!result.ok) return result;
  const value = parse(result.body);
  return value === null ? { ok: false, failure: { kind: 'malformed', status: result.status } } : { ...result, body: value };
}

const receipt = (result: ApiResult) => typed(result, parseWalletReceipt);

export const parseCaptainDirectory = (v: unknown): TablePage<AdminCaptainRowDto> | null => parseTablePage(v, parseAdminCaptainRow);

export function createAdminCaptainsApi(session: Pick<BackendSession, 'request'>) {
  const write = (key: string) => ({ 'Idempotency-Key': key });
  const path = (captainUserId: string, op: 'recharges' | 'debits') => `/admin/captains/${encodeURIComponent(captainUserId)}/${op}`;
  const captain = (captainId: string) => `/admin/captains/${encodeURIComponent(captainId)}`;
  return {
    async directory(query: Record<string, string>, signal?: AbortSignal): Promise<ApiResult<TablePage<AdminCaptainRowDto>>> {
      return typed(await session.request('/admin/captains/directory', { query, signal }), parseCaptainDirectory);
    },
    async detail(captainId: string): Promise<ApiResult<AdminCaptainDetailDto>> {
      return typed(await session.request(captain(captainId)), parseAdminCaptainDetail);
    },
    async eligibility(captainId: string): Promise<ApiResult<CaptainEligibilityDto>> {
      return typed(await session.request(`${captain(captainId)}/offer-eligibility`), parseCaptainEligibility);
    },
    /** Name, username and phone only (D-A101); the server has no password field here. */
    async updateProfile(captainId: string, body: { username: string; fullName: string; phoneNumber: string }, key: string): Promise<ApiResult<AdminCaptainDetailDto>> {
      return typed(await session.request(captain(captainId), { method: 'PATCH', body, headers: write(key) }), parseAdminCaptainDetail);
    },
    /** Both fields are always sent: the server sets exactly what it receives. */
    async setRating(captainId: string, body: { rating: number | null; adminNotes: string | null }, key: string): Promise<ApiResult<AdminCaptainDetailDto>> {
      return typed(await session.request(`${captain(captainId)}/rating`, { method: 'PUT', body, headers: write(key) }), parseAdminCaptainDetail);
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
