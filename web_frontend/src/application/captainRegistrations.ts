/**
 * Captain registration review (D-A103): the port the Admin review screen talks to, and the pure
 * rules it relies on. The backend owns the request status, the credentials and the decision; this
 * module only describes what the Admin sees and how a decision answer is classified.
 *
 * No React, no browser APIs and no transport here: the HTTP adapter lives in
 * `infrastructure/shahmApi.ts` and is wired in the composition root `app/backend.ts`.
 */

export type CaptainRegistrationStatus = 'pending' | 'approved' | 'rejected';
export type RegistrationDecision = 'approve' | 'reject';

/**
 * One row of the review queue — review data only. The server never sends a password, hash,
 * proof or operation id, and this type has no field for them.
 */
export interface CaptainRegistrationRow {
  requestId: string;
  fullName: string;
  phoneNumber: string;
  username: string;
  status: CaptainRegistrationStatus;
  /** ISO-8601 instant. */
  submittedAt: string;
  decidedAt: string | null;
}

/** The server's answer to approve/reject. `changed: false` = that decision was already recorded. */
export interface RegistrationDecisionResult {
  requestId: string;
  status: CaptainRegistrationStatus;
  changed: boolean;
  decidedAt: string | null;
  captainUserId: string | null;
}

/**
 * Typed failures of the review API. `already_decided` carries the standing status reported by
 * the server (another Admin decided first); `session` means the backend Admin session is gone.
 */
export type ReviewFailure =
  | { kind: 'already_decided'; status: CaptainRegistrationStatus | null }
  | { kind: 'not_found' }
  | { kind: 'session' }
  | { kind: 'forbidden' }
  | { kind: 'busy' }
  | { kind: 'rate_limited'; retryAfterSeconds: number | null }
  | { kind: 'unavailable' }
  | { kind: 'network' }
  | { kind: 'unexpected' };

export type ReviewOutcome<T> = { ok: true; value: T } | { ok: false; failure: ReviewFailure };

/** What the review screen needs from the backend. Server authorization applies to every call. */
export interface CaptainRegistrationReviewPort {
  /** The pending queue, oldest first, as the server reports it now. */
  listPending(): Promise<ReviewOutcome<CaptainRegistrationRow[]>>;
  /**
   * Records a decision. `idempotencyKey` must be reused when the same decision is retried after
   * a network failure, so a lost response never decides twice.
   */
  decide(requestId: string, decision: RegistrationDecision, idempotencyKey: string): Promise<ReviewOutcome<RegistrationDecisionResult>>;
}

/** The status a decision produces. */
export const statusOfDecision = (decision: RegistrationDecision): CaptainRegistrationStatus =>
  decision === 'approve' ? 'approved' : 'rejected';

/**
 * Whether a failed decision may be retried with the **same** idempotency key: only when the
 * answer never arrived or the server was temporarily unable to answer. Any definitive answer
 * (decided, not found, forbidden…) ends that attempt.
 */
export const isRetryableReviewFailure = (failure: ReviewFailure): boolean =>
  failure.kind === 'network' || failure.kind === 'unavailable' || failure.kind === 'busy' || failure.kind === 'rate_limited';
