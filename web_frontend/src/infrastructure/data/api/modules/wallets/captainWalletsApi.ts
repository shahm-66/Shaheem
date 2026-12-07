import type { BackendAdminSession } from '../../session';
import type { ApiResult } from '../../transport';

/**
 * Admin Captain wallet routes.
 * - `GET /admin/captains` (implemented, R2) — `AdminCaptainDto[]` including `walletBalanceFils`.
 * - `POST /admin/captains/{captainId}/recharges` and `/debits` — **proposed** in
 *   docs/backend/proposals/2026-12-06-wallet-location-contracts.md (Finance slice). Body
 *   `{ amountFils }` + `Idempotency-Key`; answer `WalletEntryDto`. Until the server maps them they
 *   answer 404/405, which the repository reports as "service not connected".
 * Raw calls and strict DTO parsing only; the mapping to the wallet port lives in the repository.
 */

/** The wallet fields of `AdminCaptainDto` (other fields are ignored). */
export interface AdminCaptainWalletDto {
  userId: string;
  username: string;
  fullName: string;
  isActive: boolean;
  isAvailable: boolean;
  walletBalanceFils: number;
}

export type WalletEntryTypeDto = 'recharge' | 'admin_debit';

/** `WalletEntryDto` (proposed): one appended ledger entry and the balances around it. */
export interface WalletEntryDto {
  entryId: string;
  type: WalletEntryTypeDto;
  amountFils: number;
  balanceBeforeFils: number;
  balanceAfterFils: number;
  recordedAt: string;
}

const str = (v: unknown): v is string => typeof v === 'string';
const fils = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

export function parseCaptainWallet(v: unknown): AdminCaptainWalletDto | null {
  const r = v as Record<string, unknown> | null;
  if (!r || !str(r.userId) || !str(r.username) || !str(r.fullName) || typeof r.isActive !== 'boolean' || typeof r.isAvailable !== 'boolean' || !fils(r.walletBalanceFils)) return null;
  return { userId: r.userId, username: r.username, fullName: r.fullName, isActive: r.isActive, isAvailable: r.isAvailable, walletBalanceFils: r.walletBalanceFils };
}

export function parseWalletEntry(v: unknown): WalletEntryDto | null {
  const r = v as Record<string, unknown> | null;
  if (!r || !str(r.entryId) || (r.type !== 'recharge' && r.type !== 'admin_debit') || !fils(r.amountFils) || !fils(r.balanceBeforeFils) || !fils(r.balanceAfterFils) || !str(r.recordedAt)) return null;
  return { entryId: r.entryId, type: r.type, amountFils: r.amountFils, balanceBeforeFils: r.balanceBeforeFils, balanceAfterFils: r.balanceAfterFils, recordedAt: r.recordedAt };
}

function typed<T>(result: ApiResult, parse: (body: unknown) => T | null): ApiResult<T> {
  if (!result.ok) return result;
  const value = parse(result.body);
  return value === null ? { ok: false, failure: { kind: 'malformed', status: result.status } } : { ...result, body: value };
}

export function createCaptainWalletsApi(session: Pick<BackendAdminSession, 'request'>) {
  return {
    async list(): Promise<ApiResult<AdminCaptainWalletDto[]>> {
      return typed(await session.request('/admin/captains'), (body) => {
        if (!Array.isArray(body)) return null;
        const rows = body.map(parseCaptainWallet);
        return rows.every((r): r is AdminCaptainWalletDto => r !== null) ? rows : null;
      });
    },
    async apply(captainUserId: string, kind: 'recharges' | 'debits', amountFils: number, idempotencyKey: string): Promise<ApiResult<WalletEntryDto>> {
      return typed(
        await session.request(`/admin/captains/${encodeURIComponent(captainUserId)}/${kind}`, {
          method: 'POST',
          headers: { 'Idempotency-Key': idempotencyKey },
          body: { amountFils },
        }),
        parseWalletEntry,
      );
    },
  };
}

export type CaptainWalletsApi = ReturnType<typeof createCaptainWalletsApi>;
