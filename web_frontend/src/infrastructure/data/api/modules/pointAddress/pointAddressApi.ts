import type { BackendSession } from '../../session';
import type { ApiResult } from '../../transport';

/**
 * `POST /admin/point-address-lookups` (D-A124). The point travels in the body, so no address or server log
 * line holds it. The answer is read strictly: anything but a text or `null` address is `malformed`.
 */
export interface PointAddressDto {
  formattedAddress: string | null;
}

export interface PointAddressApi {
  lookup(latitude: number, longitude: number, signal: AbortSignal): Promise<ApiResult<PointAddressDto>>;
}

export function createPointAddressApi(session: Pick<BackendSession, 'request'>): PointAddressApi {
  return {
    async lookup(latitude, longitude, signal) {
      const result = await session.request('/admin/point-address-lookups', { method: 'POST', body: { latitude, longitude }, signal });
      if (!result.ok) return result;
      const address = (result.body as { formattedAddress?: unknown } | null)?.formattedAddress;
      if (address !== null && typeof address !== 'string') return { ok: false, failure: { kind: 'malformed', status: result.status } };
      return { ...result, body: { formattedAddress: address?.trim() || null } };
    },
  };
}
