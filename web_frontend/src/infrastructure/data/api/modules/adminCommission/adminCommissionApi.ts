import { isValidCommissionBp } from '@/domain/commission';
import type { BackendSession } from '../../session';
import type { ApiResult } from '../../transport';

/** `GET/PATCH /admin/commission` and `GET /admin/commission/history`: raw calls with strict DTO parsing. */
export interface CommissionRateDto {
  commissionRateBps: number;
  updatedAt: string;
}

export interface CommissionRateChangeDto {
  changedAt: string;
  previousRateBps: number;
  newRateBps: number;
  adminUserId: string;
  adminUsername: string | null;
  adminFullName: string | null;
}

const isRate = (v: unknown): v is number => typeof v === 'number' && isValidCommissionBp(v);
const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isText = (v: unknown): v is string | null => v === null || typeof v === 'string';

export function parseCommissionRate(v: unknown): CommissionRateDto | null {
  const r = v as Record<string, unknown> | null;
  if (!r || !isRate(r.commissionRateBps) || !isTime(r.updatedAt)) return null;
  return { commissionRateBps: r.commissionRateBps, updatedAt: r.updatedAt };
}

export function parseCommissionRateChange(v: unknown): CommissionRateChangeDto | null {
  const r = v as Record<string, unknown> | null;
  if (!r || !isTime(r.changedAt) || !isRate(r.previousRateBps) || !isRate(r.newRateBps)) return null;
  if (typeof r.adminUserId !== 'string' || !isText(r.adminUsername) || !isText(r.adminFullName)) return null;
  return {
    changedAt: r.changedAt, previousRateBps: r.previousRateBps, newRateBps: r.newRateBps,
    adminUserId: r.adminUserId, adminUsername: r.adminUsername, adminFullName: r.adminFullName,
  };
}

function typed<T>(result: ApiResult, parse: (v: unknown) => T | null): ApiResult<T> {
  if (!result.ok) return result;
  const value = parse(result.body);
  return value === null ? { ok: false, failure: { kind: 'malformed', status: result.status } } : { ...result, body: value };
}

export function createAdminCommissionApi(session: Pick<BackendSession, 'request'>) {
  return {
    async rate(): Promise<ApiResult<CommissionRateDto>> {
      return typed(await session.request('/admin/commission'), parseCommissionRate);
    },
    async history(limit: number): Promise<ApiResult<CommissionRateChangeDto[]>> {
      return typed(await session.request(`/admin/commission/history?limit=${limit}`), (body) => {
        const rows = Array.isArray(body) ? body.map(parseCommissionRateChange) : null;
        return rows && rows.every((r): r is CommissionRateChangeDto => r !== null) ? rows : null;
      });
    },
    async changeRate(body: { commissionRateBps: number; expectedUpdatedAt: string }, key: string): Promise<ApiResult<CommissionRateDto>> {
      return typed(await session.request('/admin/commission', { method: 'PATCH', body, headers: { 'Idempotency-Key': key } }), parseCommissionRate);
    },
  };
}

export type AdminCommissionApi = ReturnType<typeof createAdminCommissionApi>;
