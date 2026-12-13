import type { AdminCaptainDetailView, AdminCaptainRowView, AdminCaptainsPort } from '@/application/adminCaptains';
import type { AdminRead, AdminWrite } from '@/application/adminMerchants';
import type { AdminCaptainDetailDto, AdminCaptainRowDto, AdminCaptainsApi } from '../api/modules/adminCaptains/adminCaptainsApi';
import type { AdminMerchantsApi } from '../api/modules/adminMerchants/adminMerchantsApi';
import type { ApiResult } from '../api/transport';
import { adminReadFailureOf, adminWriteFailureOf } from './adminMerchantsRepository';

const rowView = (c: AdminCaptainRowDto): AdminCaptainRowView => ({
  userId: c.userId, captainNumber: c.captainNumber, username: c.username, fullName: c.fullName, phone: c.phoneNumber, active: c.isActive, available: c.isAvailable,
  balanceExact: c.walletBalanceExact, allowsNewWork: c.walletAllowsNewWork, rating: c.rating,
});

const detailView = (c: AdminCaptainDetailDto): AdminCaptainDetailView => ({
  ...rowView(c), ratedAt: c.ratedAt === null ? null : Date.parse(c.ratedAt), notes: c.adminNotes ?? '', createdAt: Date.parse(c.createdAt),
});

const read = <T, U>(result: ApiResult<T>, map: (value: T) => U): AdminRead<U> =>
  result.ok ? { ok: true, value: map(result.body) } : { ok: false, failure: adminReadFailureOf(result.failure) };

const written = <T, U>(result: ApiResult<T>, map: (value: T) => U): AdminWrite<U> =>
  result.ok
    ? { ok: true, value: map(result.body), replayed: result.headers.get('Idempotent-Replayed') === 'true' }
    : { ok: false, failure: adminWriteFailureOf(result.failure) };

/**
 * The live Captain management port. Reads and profile/rating writes use the Admin Captains module; the
 * sign-in status and password reset are the shared account commands, so they reuse the one
 * implementation in the Admin Merchants module (including its no-redirect rule for passwords).
 */
export function createAdminCaptainsRepository(api: AdminCaptainsApi, accounts: Pick<AdminMerchantsApi, 'setLoginActive' | 'resetPassword'>): AdminCaptainsPort {
  return {
    async list(query, signal) {
      const params: Record<string, string> = { page: String(query.page) };
      if (query.q) params.q = query.q;
      if (query.status) params.status = query.status;
      if (query.availability) params.availability = query.availability;
      return read(await api.directory(params, signal), (data) => ({ ...data, items: data.items.map(rowView) }));
    },
    async detail(captainId) {
      return read(await api.detail(captainId), detailView);
    },
    async eligibility(captainId) {
      return read(await api.eligibility(captainId), (e) => ({ eligible: e.eligible, reasons: e.reasons, checkedAt: Date.parse(e.checkedAt) }));
    },
    async updateProfile(captainId, draft, key) {
      return written(await api.updateProfile(captainId, { username: draft.username, fullName: draft.fullName, phoneNumber: draft.phone }, key), detailView);
    },
    async setRating(captainId, draft, key) {
      return written(await api.setRating(captainId, { rating: draft.rating, adminNotes: draft.notes || null }, key), detailView);
    },
    async setAccountActive(userId, active, key) {
      return written(await accounts.setLoginActive(userId, active, key), (r) => ({ active: r.isActive, revokedSessions: r.revokedSessions }));
    },
    async resetPassword(userId, newPassword, key) {
      return written(await accounts.resetPassword(userId, newPassword, key), (r) => ({ revokedSessions: r.revokedSessions }));
    },
  };
}
