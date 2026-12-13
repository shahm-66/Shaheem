import { pointKey, type PointAddressFailure, type PointAddressPort } from '@/application/pointAddress';
import type { ApiFailure } from '../api/errors';
import type { PointAddressApi } from '../api/modules/pointAddress/pointAddressApi';
import { createReadCoalescer } from '../api/readCoalescer';
import type { BackendSession } from '../api/session';

/** How long to wait after a limit that names no time of its own. */
const DEFAULT_WAIT_SECONDS = 60;

const waitOf = (seconds: number | null) => (seconds && seconds > 0 ? seconds : DEFAULT_WAIT_SECONDS);

/** Stable codes first, then the status. */
export function pointAddressFailureOf(failure: ApiFailure): PointAddressFailure {
  if (failure.kind === 'aborted') return { kind: 'cancelled' };
  if (failure.kind !== 'problem') return { kind: 'temporary' };
  if (failure.code === 'address_lookup_unavailable') return { kind: 'denied' };
  if (failure.code === 'address_lookup_quota_exhausted') return { kind: 'quota', retryAfterSeconds: waitOf(failure.retryAfterSeconds) };
  if (failure.status === 429) return { kind: 'rate_limited', retryAfterSeconds: waitOf(failure.retryAfterSeconds) };
  if (failure.code === 'forbidden' || failure.status === 401) return { kind: 'session' };
  return { kind: 'temporary' };
}

/**
 * The address lookup port over the API module.
 * - Callers asking for the same exact point at the same moment share one request. No answer is kept here
 *   after it arrives (D-P65 is open): a form holds only the answer for its own selection.
 * - After a limit, further lookups wait it out here without a request, in every form.
 * - A new or ended session forgets both.
 */
export function createPointAddressRepository(api: PointAddressApi, session: Pick<BackendSession, 'onChange'>, now: () => number = Date.now): PointAddressPort {
  const inFlight = createReadCoalescer();
  let pause: { kind: 'quota' | 'rate_limited'; until: number } | null = null;
  let started = 0;
  session.onChange(() => {
    started += 1;
    pause = null;
    inFlight.forget();
  });

  return {
    async lookup(point, signal) {
      if (pause && pause.until > now()) {
        return { ok: false, failure: { kind: pause.kind, retryAfterSeconds: Math.ceil((pause.until - now()) / 1000) } };
      }
      const mine = started;
      const result = await inFlight.read(pointKey(point), signal, (shared) => api.lookup(point.lat, point.lng, shared));
      if (mine !== started) return { ok: false, failure: { kind: 'cancelled' } };
      if (result.ok) return { ok: true, address: (result.body as { formattedAddress: string | null }).formattedAddress };
      const failure = pointAddressFailureOf(result.failure);
      if (failure.kind === 'quota' || failure.kind === 'rate_limited') pause = { kind: failure.kind, until: now() + failure.retryAfterSeconds * 1000 };
      return { ok: false, failure };
    },
  };
}
