import type { AdminCaptainWalletsPort } from '@/application/adminCaptainWallets';
import type { AdminCaptainsApi } from '../api/modules/adminCaptains/adminCaptainsApi';
import { adminReadFailureOf } from './adminMerchantsRepository';

/** The live Captain wallet port over the Admin Captains API module (read-only, D-A109). */
export function createAdminCaptainWalletsRepository(api: AdminCaptainsApi): AdminCaptainWalletsPort {
  return {
    async list() {
      const result = await api.list();
      if (!result.ok) return { ok: false, failure: adminReadFailureOf(result.failure) };
      return {
        ok: true,
        value: result.body.map((c) => ({
          userId: c.userId, username: c.username, fullName: c.fullName, phone: c.phoneNumber,
          active: c.isActive, available: c.isAvailable, balanceExact: c.walletBalanceExact, allowsNewWork: c.walletAllowsNewWork,
        })),
      };
    },
  };
}
