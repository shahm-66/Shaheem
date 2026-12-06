// Pure rules of the Captain registration review (D-A103).
import { describe, expect, it } from 'vitest';
import { isRetryableReviewFailure, statusOfDecision, type ReviewFailure } from '@/application/captainRegistrations';

describe('captain registration review rules', () => {
  it('maps a decision to the status it produces', () => {
    expect(statusOfDecision('approve')).toBe('approved');
    expect(statusOfDecision('reject')).toBe('rejected');
  });

  it('keeps the idempotency key only when no definitive answer arrived', () => {
    const retryable: ReviewFailure[] = [{ kind: 'network' }, { kind: 'unavailable' }, { kind: 'busy' }, { kind: 'rate_limited', retryAfterSeconds: 3 }];
    const definitive: ReviewFailure[] = [{ kind: 'already_decided', status: 'approved' }, { kind: 'not_found' }, { kind: 'session' }, { kind: 'forbidden' }, { kind: 'unexpected' }];
    expect(retryable.every(isRetryableReviewFailure)).toBe(true);
    expect(definitive.some(isRetryableReviewFailure)).toBe(false);
  });
});
