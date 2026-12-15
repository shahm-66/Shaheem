import type {
  AdminMerchantsPort,
  AdminMerchantView,
  AdminRead,
  AdminReadFailure,
  AdminWrite,
  AdminWriteFailure,
  CopyChange,
  CopyMode,
  PricingRowView,
} from '@/application/adminMerchants';
import { asOrderStatus, asStoredCategory } from '@/application/merchantPortal';
import { isTeamAccessDenied, type ApiFailure } from '../api/errors';
import type { AdminMerchantDto, AdminMerchantsApi, PricingRowDto } from '../api/modules/adminMerchants/adminMerchantsApi';
import type { ApiResult } from '../api/transport';

/**
 * The live Admin Merchant port (`application/adminMerchants.ts`) over the Admin Merchants API module.
 * Maps DTOs to view models and API failures to typed read/write failures. A failed read is always a
 * failure: never an empty list, never demo data.
 */
export function adminReadFailureOf(failure: ApiFailure): AdminReadFailure {
  if (failure.kind === 'network' || failure.kind === 'timeout' || failure.kind === 'aborted') return { kind: 'network' };
  if (failure.kind === 'malformed') return { kind: 'unexpected' };
  // A Staging environment gate is not about this Admin's rights: retryable, session kept.
  if (isTeamAccessDenied(failure)) return { kind: 'unavailable' };
  if (failure.status === 401) return { kind: 'session' };
  if (failure.status === 403) return { kind: 'forbidden' };
  if (failure.status === 404) return { kind: 'not_found' };
  if (failure.status === 429) return { kind: 'rate_limited', retryAfterSeconds: failure.retryAfterSeconds && failure.retryAfterSeconds > 0 ? failure.retryAfterSeconds : null };
  if (failure.status >= 500) return { kind: 'unavailable' };
  return { kind: 'unexpected' };
}

/** Write refusals by their stable codes; anything else maps like a read failure. */
export function adminWriteFailureOf(failure: ApiFailure): AdminWriteFailure {
  if (failure.kind === 'problem') {
    const first = (field: string) => failure.fieldErrors[field]?.[0];
    switch (failure.code) {
      case 'validation_failed':
        return { kind: 'invalid', fields: Object.fromEntries(Object.entries(failure.fieldErrors).map(([field, codes]) => [field, codes[0] ?? 'invalid'])) };
      case 'username_unavailable':
        return { kind: 'username_unavailable' };
      case 'password_policy_violation':
        return { kind: 'password_policy', codes: failure.fieldErrors.password ?? failure.fieldErrors.newPassword ?? [] };
      case 'concurrent_update':
        // Any `expectedUpdatedAt` code (merchant_changed, commission_changed) is a lost edit guard; none means the key is still running.
        return first('expectedUpdatedAt') ? { kind: 'stale' } : { kind: 'in_progress' };
      case 'preview_outdated':
        return { kind: 'preview_outdated' };
      case 'idempotency_conflict':
        return { kind: 'key_conflict' };
      case 'method_not_allowed':
        return { kind: 'not_available' };
      case 'account_not_found':
        return { kind: 'not_found' };
    }
  }
  return adminReadFailureOf(failure);
}

const read = <T, U>(result: ApiResult<T>, map: (value: T) => U | null): AdminRead<U> => {
  if (!result.ok) return { ok: false, failure: adminReadFailureOf(result.failure) };
  const value = map(result.body);
  return value === null ? { ok: false, failure: { kind: 'unexpected' } } : { ok: true, value };
};

const written = <T, U>(result: ApiResult<T>, map: (value: T) => U | null): AdminWrite<U> => {
  if (!result.ok) return { ok: false, failure: adminWriteFailureOf(result.failure) };
  const value = map(result.body);
  return value === null ? { ok: false, failure: { kind: 'unexpected' } } : { ok: true, value, replayed: result.headers.get('Idempotent-Replayed') === 'true' };
};

export function merchantView(m: AdminMerchantDto): AdminMerchantView {
  return {
    merchantId: m.merchantId, userId: m.userId, username: m.username, storeName: m.storeName,
    category: asStoredCategory(m.categoryCode), categoryCode: m.categoryCode, categoryLabel: m.categoryLabel, categorySelectable: m.categorySelectable,
    phone: m.storePhoneNumber, active: m.merchantActive, loginActive: m.loginActive,
    pickup: m.pickup && { areaId: m.pickup.areaId, governorateId: m.pickup.governorateId, lat: m.pickup.latitude, lng: m.pickup.longitude, active: m.pickup.isActive },
    pickupAreaLabel: m.pickupAreaLabel, pickupGovernorateName: m.pickupGovernorateName,
    orderCount: m.orderCount, openOrderCount: m.openOrderCount, createdAt: Date.parse(m.createdAt), updatedAt: m.updatedAt,
  };
}

const rowView = (r: PricingRowDto): PricingRowView => ({
  areaId: r.areaId, governorateId: r.governorateId, label: r.label, areaActive: r.areaActive, covered: r.covered,
  fee: r.deliveryFeeFils, priceActive: r.priceActive, orderable: r.orderable,
});

const copyMode = (m: string | null): CopyMode | null => (m === 'fill_missing' || m === 'overwrite' ? m : null);
const copyChange = (c: string): CopyChange | null => (c === 'new' || c === 'update' || c === 'same' || c === 'kept' ? c : null);

export function createAdminMerchantsRepository(api: AdminMerchantsApi): AdminMerchantsPort {
  return {
    async directory(query) {
      const params: Record<string, string> = { page: String(query.page), pageSize: String(query.pageSize) };
      if (query.q?.trim()) params.q = query.q.trim();
      if (query.categoryCode) params.categoryCode = query.categoryCode;
      if (query.status) params.status = query.status;
      return read(await api.directory(params), (d) => ({ items: d.items.map(merchantView), total: d.total, allMerchants: d.allMerchants, page: d.page, pageSize: d.pageSize }));
    },
    async merchant(merchantId) {
      return read(await api.merchant(merchantId), merchantView);
    },
    async create(draft, key) {
      const body = {
        storeName: draft.storeName, categoryCode: draft.categoryCode, phoneNumber: draft.phone, username: draft.username, password: draft.password,
        pickup: { areaId: draft.pickup.areaId, latitude: draft.pickup.lat, longitude: draft.pickup.lng },
      };
      return written(await api.create(body, key), merchantView);
    },
    async updateProfile(merchantId, draft, key) {
      const body = { storeName: draft.storeName, categoryCode: draft.categoryCode, phoneNumber: draft.phone, isActive: draft.active, expectedUpdatedAt: draft.expectedUpdatedAt };
      return written(await api.updateProfile(merchantId, body, key), merchantView);
    },
    async updatePickup(merchantId, draft, key) {
      return written(await api.updatePickup(merchantId, { areaId: draft.areaId, latitude: draft.lat, longitude: draft.lng }, key), merchantView);
    },
    async rename(merchantId, username, key) {
      // Where Merchant provisioning is off the route is not mapped, so its 404 reads as `not_found` (the UI says so).
      return written(await api.rename(merchantId, username, key), merchantView);
    },
    async setLoginActive(userId, active, key) {
      return written(await api.setLoginActive(userId, active, key), (r) => ({ active: r.isActive, revokedSessions: r.revokedSessions }));
    },
    async resetPassword(userId, newPassword, key) {
      return written(await api.resetPassword(userId, newPassword, key), (r) => ({ revokedSessions: r.revokedSessions }));
    },
    async orders(merchantId, page, pageSize) {
      return read(await api.orders(merchantId, page, pageSize), (p) => {
        const items = p.items.map((o) => {
          const status = asOrderStatus(o.status);
          return status ? { orderId: o.orderId, orderNumber: o.orderNumber, status, destinationLabel: o.destinationLabel, fee: o.deliveryFeeFils, createdAt: Date.parse(o.createdAt) } : null;
        });
        if (!items.every((i) => i !== null)) return null;
        return { items: items as NonNullable<(typeof items)[number]>[], total: p.total, open: p.open, page: p.page, pageSize: p.pageSize };
      });
    },
    async categories() {
      return read(await api.categories(), (cs) => cs.map((c) => ({ code: c.code, label: c.nameAr, selectable: c.isSelectable })));
    },
    async governorates() {
      return read(await api.governorates(), (gs) => gs.map((g) => ({ governorateId: g.governorateId, name: g.nameAr, active: g.isActive })));
    },
    async areas(governorateId) {
      return read(await api.areas(governorateId), (as) => as.map((a) => ({ areaId: a.areaId, governorateId: a.governorateId, parentAreaId: a.parentAreaId, name: a.nameAr, active: a.isActive })));
    },
    async pricing(merchantId) {
      return read(await api.pricing(merchantId), (p) => ({ counters: p.counters, rows: p.rows.map(rowView) }));
    },
    async setPrice(merchantId, areaId, fee, active, key) {
      return written(await api.setPrice(merchantId, areaId, fee, active, key), rowView);
    },
    async setCoverage(merchantId, action, areaIds, key) {
      return written(await api.setCoverage(merchantId, action, areaIds, key), (r) => ({ added: r.added, removed: r.removed, covered: r.coveredCount }));
    },
    async previewCopy(targetId, sourceId, mode) {
      return written(await api.previewCopy(targetId, sourceId, mode), (p) => {
        const planMode = copyMode(p.mode);
        const rows = p.rows.map((r) => {
          const change = copyChange(r.change);
          return change && { areaId: r.areaId, label: r.label, sourceFee: r.sourceFeeFils, sourceActive: r.sourceActive, targetFee: r.targetFeeFils, targetActive: r.targetActive, change };
        });
        if (!planMode || !rows.every((r) => r)) return null;
        return {
          sourceMerchantId: p.sourceMerchantId, mode: planMode, planVersion: p.planVersion,
          counts: { new: p.new, update: p.updated, same: p.unchanged, kept: p.kept },
          rows: rows as NonNullable<(typeof rows)[number]>[],
        };
      });
    },
    async commitCopy(targetId, sourceId, mode, planVersion, key) {
      return written(await api.commitCopy(targetId, sourceId, mode, planVersion, key), (r) => {
        const m = copyMode(r.mode);
        return m && { new: r.new, update: r.updated, same: r.unchanged, kept: r.kept, mode: m };
      });
    },
    async copyHistory(merchantId) {
      return read(await api.copyHistory(merchantId), (hs) => hs.map((h) => ({
        copiedAt: Date.parse(h.copiedAt), sourceMerchantId: h.sourceMerchantId, sourceStoreName: h.sourceStoreName, actorUsername: h.actorUsername,
        counts: { new: h.new, update: h.updated, same: h.unchanged, kept: h.kept }, mode: copyMode(h.mode),
      })));
    },
  };
}
