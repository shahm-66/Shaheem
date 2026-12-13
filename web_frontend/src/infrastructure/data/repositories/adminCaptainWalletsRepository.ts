import type { AdminCaptainWalletsPort, WalletReceiptView } from '@/application/adminCaptainWallets';
import type { AdminWrite } from '@/application/adminMerchants';
import type { AdminCaptainsApi, WalletReceiptDto } from '../api/modules/adminCaptains/adminCaptainsApi';
import type { ApiResult } from '../api/transport';
import { adminReadFailureOf, adminWriteFailureOf } from './adminMerchantsRepository';

const receiptView = (r: WalletReceiptDto): WalletReceiptView => ({
  entryId: r.entryId, kind: r.kind, amountFils: r.amountFils, balanceAfterExact: r.balanceAfterFilsExact,
  allowsNewWork: r.walletAllowsNewWork, amountNeededForWorkFils: r.amountNeededForWorkFils, recordedAt: r.recordedAt,
});

const written = (result: ApiResult<WalletReceiptDto>): AdminWrite<WalletReceiptView> =>
  result.ok
    ? { ok: true, value: receiptView(result.body), replayed: result.headers.get('Idempotent-Replayed') === 'true' }
    : { ok: false, failure: adminWriteFailureOf(result.failure) };

/**
 * The live Captain wallet port over the Admin Captains API module (D-A109): the list read and the
 * two R5 writes. Field refusals keep their stable server codes (`invalid`); a lost answer stays
 * retryable with the same key (see `mayHaveBeenApplied`).
 */
export function createAdminCaptainWalletsRepository(api: AdminCaptainsApi): AdminCaptainWalletsPort {
  return {
    async list(page, signal) {
      const result = await api.directory({ page: String(page) }, signal);
      if (!result.ok) return { ok: false, failure: adminReadFailureOf(result.failure) };
      return {
        ok: true,
        value: {
          ...result.body,
          items: result.body.items.map((c) => ({
            userId: c.userId, username: c.username, fullName: c.fullName, phone: c.phoneNumber,
            active: c.isActive, available: c.isAvailable, balanceExact: c.walletBalanceExact, allowsNewWork: c.walletAllowsNewWork,
          })),
        },
      };
    },
    async recharge(captainUserId, draft, key) {
      return written(await api.recharge(captainUserId, { amountFils: draft.amountFils }, key));
    },
    async debit(captainUserId, draft, key) {
      return written(await api.debit(captainUserId, { amountFils: draft.amountFils, reason: draft.reason }, key));
    },
  };
}
