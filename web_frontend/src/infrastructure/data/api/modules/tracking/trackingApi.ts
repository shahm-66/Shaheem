import type { BackendAdminSession } from '../../session';
import type { ApiResult } from '../../transport';

/**
 * `GET /admin/tracking` — **proposed** (Tracking slice; see
 * docs/backend/proposals/2026-12-06-wallet-location-contracts.md). Admin-only snapshot of Captain
 * positions: `AdminCaptainPositionDto[]`. Until the server maps it, it answers 404, which the
 * repository reports as "not available". Strict parsing; coordinates as numbers.
 */
export interface AdminCaptainPositionDto {
  captainUserId: string;
  fullName: string;
  isActive: boolean;
  isAvailable: boolean;
  hasActiveOrder: boolean;
  latitude: number | null;
  longitude: number | null;
  receivedAt: string | null;
}

const str = (v: unknown): v is string => typeof v === 'string';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function parseCaptainPosition(v: unknown): AdminCaptainPositionDto | null {
  const r = v as Record<string, unknown> | null;
  if (!r || !str(r.captainUserId) || !str(r.fullName) || typeof r.isActive !== 'boolean' || typeof r.isAvailable !== 'boolean' || typeof r.hasActiveOrder !== 'boolean') return null;
  const lat = num(r.latitude) ? r.latitude : null;
  const lng = num(r.longitude) ? r.longitude : null;
  return {
    captainUserId: r.captainUserId,
    fullName: r.fullName,
    isActive: r.isActive,
    isAvailable: r.isAvailable,
    hasActiveOrder: r.hasActiveOrder,
    // Both or neither: a half coordinate is no position.
    latitude: lat !== null && lng !== null ? lat : null,
    longitude: lat !== null && lng !== null ? lng : null,
    receivedAt: str(r.receivedAt) ? r.receivedAt : null,
  };
}

export function createTrackingApi(session: Pick<BackendAdminSession, 'request'>) {
  return {
    async snapshot(): Promise<ApiResult<AdminCaptainPositionDto[]>> {
      const result = await session.request('/admin/tracking');
      if (!result.ok) return result;
      if (!Array.isArray(result.body)) return { ok: false, failure: { kind: 'malformed', status: result.status } };
      const rows = result.body.map(parseCaptainPosition);
      return rows.every((r): r is AdminCaptainPositionDto => r !== null) ? { ...result, body: rows } : { ok: false, failure: { kind: 'malformed', status: result.status } };
    },
  };
}

export type TrackingApi = ReturnType<typeof createTrackingApi>;
