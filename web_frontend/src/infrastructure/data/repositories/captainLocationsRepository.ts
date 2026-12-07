import type { CaptainLocationsPort, LocationsFailure } from '@/application/captainLocations';
import { isTeamAccessDenied, type ApiFailure } from '../api/errors';
import type { TrackingApi } from '../api/modules/tracking/trackingApi';

/** Shared API failures → live-map failures. A missing route (404/405/501) = "not available yet". */
export function locationsFailureOf(failure: ApiFailure): LocationsFailure {
  if (failure.kind === 'network' || failure.kind === 'timeout' || failure.kind === 'aborted') return { kind: 'network' };
  if (failure.kind === 'malformed') return { kind: 'unexpected' };
  if (isTeamAccessDenied(failure)) return { kind: 'unavailable' };
  if (failure.status === 404 || failure.status === 405 || failure.status === 501) return { kind: 'not_available' };
  if (failure.status === 401) return { kind: 'session' };
  if (failure.status === 403) return { kind: 'forbidden' };
  if (failure.status >= 500) return { kind: 'unavailable' };
  return { kind: 'unexpected' };
}

export function createCaptainLocationsRepository(api: TrackingApi): CaptainLocationsPort {
  return {
    async snapshot() {
      const result = await api.snapshot();
      if (!result.ok) return { ok: false, failure: locationsFailureOf(result.failure) };
      return {
        ok: true,
        value: result.body.map((r) => ({
          captainUserId: r.captainUserId,
          fullName: r.fullName,
          isActive: r.isActive,
          isAvailable: r.isAvailable,
          hasActiveOrder: r.hasActiveOrder,
          position: r.latitude !== null && r.longitude !== null ? { lat: r.latitude, lng: r.longitude } : null,
          receivedAt: r.receivedAt,
        })),
      };
    },
  };
}
