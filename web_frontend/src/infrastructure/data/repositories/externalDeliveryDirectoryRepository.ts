import type { DirectoryFailure, DirectoryOutcome, ExternalDeliveryDirectoryPort } from '@/application/externalDelivery';
import { isTeamAccessDenied, type ApiFailure } from '../api/errors';
import type { AdminMerchantsApi } from '../api/modules/merchants/adminMerchantsApi';
import type { ApiResult } from '../api/transport';

/** Shared API failures → directory failures (stable codes first, then the status). */
export function directoryFailureOf(failure: ApiFailure): DirectoryFailure {
  if (failure.kind === 'network' || failure.kind === 'timeout' || failure.kind === 'aborted') return { kind: 'network' };
  if (failure.kind === 'malformed') return { kind: 'unexpected' };
  if (isTeamAccessDenied(failure)) return { kind: 'unavailable' };
  if (failure.status === 404) return failure.code ? { kind: 'not_found' } : { kind: 'not_available' };
  if (failure.status === 405 || failure.status === 501) return { kind: 'not_available' };
  if (failure.status === 401) return { kind: 'session' };
  if (failure.status === 403) return { kind: 'forbidden' };
  if (failure.status === 429) return { kind: 'rate_limited' };
  if (failure.status >= 500) return { kind: 'unavailable' };
  return { kind: 'unexpected' };
}

const outcome = <T, U>(result: ApiResult<T>, map: (value: T) => U): DirectoryOutcome<U> =>
  result.ok ? { ok: true, value: map(result.body) } : { ok: false, failure: directoryFailureOf(result.failure) };

/** The read port for «إنشاء توصيل خارجي». Merchants and destinations come only from server answers. */
export function createExternalDeliveryDirectoryRepository(api: AdminMerchantsApi): ExternalDeliveryDirectoryPort {
  return {
    merchants: async () =>
      outcome(await api.list(), (rows) =>
        rows
          .map((m) => ({ merchantId: m.merchantId, storeName: m.storeName, merchantActive: m.merchantActive, loginActive: m.loginActive, pickup: m.pickup }))
          .sort((a, b) => a.storeName.localeCompare(b.storeName, 'ar')),
      ),
    destinations: async (merchantId) =>
      outcome(await api.pricing(merchantId), (rows) =>
        rows.map((r) => ({
          areaId: r.areaId,
          label: r.label,
          orderable: r.orderable,
          covered: r.covered,
          areaActive: r.areaActive,
          // A fee is shown only when the server has an active price; an inactive one is not an offer.
          deliveryFeeFils: r.priceActive ? r.deliveryFeeFils : null,
        })),
      ),
  };
}
