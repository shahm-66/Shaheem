import type { CaptainRegistrationReviewPort, ReviewFailure, ReviewOutcome } from '@/application/captainRegistrations';
import { isTeamAccessDenied, type ApiFailure } from '../api/errors';
import { asRegistrationStatus, type CaptainRegistrationsApi } from '../api/modules/captainRegistrations/captainRegistrationsApi';
import type { ApiResult } from '../api/transport';

/**
 * The review port (`application/captainRegistrations.ts`) over the registrations API module.
 * Maps transport DTOs to review rows and shared API failures to review failures — stable codes
 * first, then the status.
 */
export function reviewFailureOf(failure: ApiFailure): ReviewFailure {
  if (failure.kind === 'network' || failure.kind === 'timeout' || failure.kind === 'aborted') return { kind: 'network' };
  if (failure.kind === 'malformed') return { kind: 'unexpected' };
  if (failure.code === 'registration_already_decided') {
    return { kind: 'already_decided', status: asRegistrationStatus(failure.fieldErrors.status?.[0]) };
  }
  // A Staging environment gate is not about this Admin's rights: retryable, session kept.
  if (isTeamAccessDenied(failure)) return { kind: 'unavailable' };
  if (failure.status === 404) return { kind: 'not_found' };
  if (failure.status === 401) return { kind: 'session' };
  if (failure.status === 403) return { kind: 'forbidden' };
  if (failure.status === 409 && failure.code === 'concurrent_update') return { kind: 'busy' };
  if (failure.status === 429) return { kind: 'rate_limited', retryAfterSeconds: failure.retryAfterSeconds && failure.retryAfterSeconds > 0 ? failure.retryAfterSeconds : null };
  if (failure.status >= 500) return { kind: 'unavailable' };
  return { kind: 'unexpected' };
}

const outcome = <T, U>(result: ApiResult<T>, map: (value: T) => U): ReviewOutcome<U> =>
  result.ok ? { ok: true, value: map(result.body) } : { ok: false, failure: reviewFailureOf(result.failure) };

export function createCaptainRegistrationReviewRepository(api: CaptainRegistrationsApi): CaptainRegistrationReviewPort {
  return {
    pendingCount: async () => outcome(await api.summary(), (s) => s.pending),
    listPending: async (page) => outcome(await api.list('pending', page), (p) => ({ ...p, items: p.items.map((r) => ({ ...r })) })),
    decide: async (requestId, decision, idempotencyKey) =>
      outcome(await api.decide(requestId, decision, idempotencyKey), (d) => ({
        requestId: d.requestId,
        status: d.status,
        changed: d.changed,
        decidedAt: d.decidedAt,
        captainUserId: d.captainUserId,
      })),
  };
}
