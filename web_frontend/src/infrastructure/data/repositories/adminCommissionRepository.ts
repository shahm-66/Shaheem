import type { AdminCommissionPort, CommissionRateView } from '@/application/adminCommission';
import type { AdminCommissionApi, CommissionRateDto } from '../api/modules/adminCommission/adminCommissionApi';
import { adminReadFailureOf, adminWriteFailureOf } from './adminMerchantsRepository';

const rateView = (r: CommissionRateDto): CommissionRateView => ({ rateBp: r.commissionRateBps, updatedAt: r.updatedAt });

/** The live commission setting over its API module. A failed read is always a failure, never the default rate. */
export function createAdminCommissionRepository(api: AdminCommissionApi): AdminCommissionPort {
  return {
    async rate() {
      const result = await api.rate();
      return result.ok ? { ok: true, value: rateView(result.body) } : { ok: false, failure: adminReadFailureOf(result.failure) };
    },
    async history(limit) {
      const result = await api.history(limit);
      if (!result.ok) return { ok: false, failure: adminReadFailureOf(result.failure) };
      return {
        ok: true,
        value: result.body.map((c) => ({
          changedAt: Date.parse(c.changedAt), previousBp: c.previousRateBps, nextBp: c.newRateBps,
          adminUserId: c.adminUserId, adminName: c.adminFullName ?? c.adminUsername,
        })),
      };
    },
    async changeRate(draft, key) {
      const result = await api.changeRate({ commissionRateBps: draft.rateBp, expectedUpdatedAt: draft.expectedUpdatedAt }, key);
      return result.ok
        ? { ok: true, value: rateView(result.body), replayed: result.headers.get('Idempotent-Replayed') === 'true' }
        : { ok: false, failure: adminWriteFailureOf(result.failure) };
    },
  };
}
