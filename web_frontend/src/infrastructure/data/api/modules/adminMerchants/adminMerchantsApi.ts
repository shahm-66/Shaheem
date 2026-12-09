import type { BackendSession } from '../../session';
import type { ApiResult } from '../../transport';
import { parsePickup, type PickupDto } from '../merchant/merchantApi';

/**
 * Admin Merchant management API (2026-12-08): the Merchant directory, detail and edits, the sign-in
 * account commands, branch orders, the catalogue reads the forms need, and per-branch pricing,
 * coverage, price copy and copy history. Raw calls with strict DTO parsing; the mapping to the port
 * lives in the repository. Every write sends the caller's `Idempotency-Key`, so a retry after a lost
 * answer reuses the same key and body.
 */

export interface AdminMerchantDto {
  merchantId: string;
  userId: string;
  username: string;
  storeName: string;
  categoryCode: string | null;
  categorySelectable: boolean;
  storePhoneNumber: string;
  merchantActive: boolean;
  loginActive: boolean;
  pickup: PickupDto | null;
  createdAt: string;
  updatedAt: string;
  categoryLabel: string | null;
  pickupAreaLabel: string | null;
  pickupGovernorateName: string | null;
  orderCount: number;
  openOrderCount: number;
}

export interface AdminMerchantDirectoryDto { items: AdminMerchantDto[]; total: number; allMerchants: number; page: number; pageSize: number }
export interface AdminMerchantOrderDto { orderId: string; orderNumber: string; status: string; orderKind: string; destinationLabel: string; deliveryFeeFils: number; createdAt: string }
export interface AdminMerchantOrderPageDto { items: AdminMerchantOrderDto[]; total: number; open: number; page: number; pageSize: number }
export interface MerchantCategoryDto { code: string; nameAr: string; sortOrder: number; isSelectable: boolean }
export interface GovernorateDto { governorateId: string; nameAr: string; isActive: boolean }
export interface AreaDto { areaId: string; governorateId: string; parentAreaId: string | null; nameAr: string; isActive: boolean }
export interface PricingRowDto { areaId: string; governorateId: string; label: string; areaActive: boolean; covered: boolean; deliveryFeeFils: number | null; priceActive: boolean | null; orderable: boolean }
export interface PricingCountersDto { destinations: number; activeDestinations: number; covered: number; priced: number; orderable: number }
export interface MerchantPricingDto { counters: PricingCountersDto; rows: PricingRowDto[] }
export interface CoverageReceiptDto { added: number; removed: number; coveredCount: number }
export interface PricingCopyRowDto { areaId: string; label: string; sourceFeeFils: number; sourceActive: boolean; targetFeeFils: number | null; targetActive: boolean | null; change: string }
export interface PricingCopyPlanDto { sourceMerchantId: string; new: number; updated: number; unchanged: number; kept: number; mode: string; rows: PricingCopyRowDto[]; planVersion: string }
export interface PricingCopyReceiptDto { new: number; updated: number; unchanged: number; kept: number; mode: string }
export interface PricingCopyHistoryDto { copiedAt: string; sourceMerchantId: string | null; sourceStoreName: string | null; actorUsername: string | null; new: number; updated: number; unchanged: number; mode: string | null; kept: number | null }
export interface AccountStatusDto { isActive: boolean; revokedSessions: number }
export interface PasswordResetDto { revokedSessions: number }

export interface CreateMerchantBody {
  storeName: string;
  categoryCode: string;
  phoneNumber: string;
  username: string;
  password: string;
  pickup: { areaId: string; latitude: number; longitude: number };
}

export interface MerchantProfileBody { storeName: string; categoryCode: string | null; phoneNumber: string; isActive: boolean; expectedUpdatedAt: string }

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const int = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const count = (v: unknown): v is number => int(v) && v >= 0;
const date = (v: unknown): v is string => str(v) && !Number.isNaN(Date.parse(v));
const optStr = (v: unknown): string | null | undefined => (v == null ? null : typeof v === 'string' ? v : undefined);
const bool = (v: unknown): v is boolean => typeof v === 'boolean';

/** A list of items that must all parse; otherwise the whole answer is off-contract. */
function all<T>(v: unknown, parse: (x: unknown) => T | null): T[] | null {
  if (!Array.isArray(v)) return null;
  const items = v.map(parse);
  return items.every((x): x is T => x !== null) ? items : null;
}

export function parseAdminMerchant(v: unknown): AdminMerchantDto | null {
  const m = obj(v);
  if (!m || !str(m.merchantId) || !str(m.userId) || !str(m.username) || !str(m.storeName) || typeof m.storePhoneNumber !== 'string') return null;
  if (!bool(m.categorySelectable) || !bool(m.merchantActive) || !bool(m.loginActive) || !date(m.createdAt) || !date(m.updatedAt)) return null;
  if (!count(m.orderCount) || !count(m.openOrderCount)) return null;
  const pickup = m.pickup == null ? null : parsePickup(m.pickup);
  if (m.pickup != null && !pickup) return null;
  const [code, label, area, gov] = [optStr(m.categoryCode), optStr(m.categoryLabel), optStr(m.pickupAreaLabel), optStr(m.pickupGovernorateName)];
  if (code === undefined || label === undefined || area === undefined || gov === undefined) return null;
  return {
    merchantId: m.merchantId, userId: m.userId, username: m.username, storeName: m.storeName, categoryCode: code || null,
    categorySelectable: m.categorySelectable, storePhoneNumber: m.storePhoneNumber, merchantActive: m.merchantActive, loginActive: m.loginActive,
    pickup, createdAt: m.createdAt, updatedAt: m.updatedAt, categoryLabel: label || null, pickupAreaLabel: area || null,
    pickupGovernorateName: gov || null, orderCount: m.orderCount, openOrderCount: m.openOrderCount,
  };
}

export function parseDirectory(v: unknown): AdminMerchantDirectoryDto | null {
  const d = obj(v);
  if (!d || !count(d.total) || !count(d.allMerchants) || !int(d.page) || !int(d.pageSize)) return null;
  const items = all(d.items, parseAdminMerchant);
  return items && { items, total: d.total, allMerchants: d.allMerchants, page: d.page, pageSize: d.pageSize };
}

export function parseOrderPage(v: unknown): AdminMerchantOrderPageDto | null {
  const d = obj(v);
  if (!d || !count(d.total) || !count(d.open) || !int(d.page) || !int(d.pageSize)) return null;
  const items = all(d.items, (x) => {
    const o = obj(x);
    if (!o || !str(o.orderId) || !str(o.orderNumber) || !str(o.status) || !str(o.orderKind) || !str(o.destinationLabel) || !int(o.deliveryFeeFils) || !date(o.createdAt)) return null;
    return { orderId: o.orderId, orderNumber: o.orderNumber, status: o.status, orderKind: o.orderKind, destinationLabel: o.destinationLabel, deliveryFeeFils: o.deliveryFeeFils, createdAt: o.createdAt };
  });
  return items && { items, total: d.total, open: d.open, page: d.page, pageSize: d.pageSize };
}

export const parseCategories = (v: unknown): MerchantCategoryDto[] | null => all(v, (x) => {
  const c = obj(x);
  return c && str(c.code) && str(c.nameAr) && int(c.sortOrder) && bool(c.isSelectable) ? { code: c.code, nameAr: c.nameAr, sortOrder: c.sortOrder, isSelectable: c.isSelectable } : null;
});

export const parseGovernorates = (v: unknown): GovernorateDto[] | null => all(v, (x) => {
  const g = obj(x);
  return g && str(g.governorateId) && str(g.nameAr) && bool(g.isActive) ? { governorateId: g.governorateId, nameAr: g.nameAr, isActive: g.isActive } : null;
});

export const parseAreas = (v: unknown): AreaDto[] | null => all(v, (x) => {
  const a = obj(x);
  if (!a || !str(a.areaId) || !str(a.governorateId) || !str(a.nameAr) || !bool(a.isActive)) return null;
  const parent = optStr(a.parentAreaId);
  return parent === undefined ? null : { areaId: a.areaId, governorateId: a.governorateId, parentAreaId: parent || null, nameAr: a.nameAr, isActive: a.isActive };
});

function parsePricingRow(x: unknown): PricingRowDto | null {
  const r = obj(x);
  if (!r || !str(r.areaId) || !str(r.governorateId) || typeof r.label !== 'string' || !bool(r.areaActive) || !bool(r.covered) || !bool(r.orderable)) return null;
  if (r.deliveryFeeFils != null && !int(r.deliveryFeeFils)) return null;
  if (r.priceActive != null && !bool(r.priceActive)) return null;
  return {
    areaId: r.areaId, governorateId: r.governorateId, label: r.label, areaActive: r.areaActive, covered: r.covered,
    deliveryFeeFils: (r.deliveryFeeFils as number | null) ?? null, priceActive: (r.priceActive as boolean | null) ?? null, orderable: r.orderable,
  };
}
export { parsePricingRow };

export function parsePricing(v: unknown): MerchantPricingDto | null {
  const p = obj(v);
  const c = obj(p?.counters);
  if (!p || !c || ![c.destinations, c.activeDestinations, c.covered, c.priced, c.orderable].every(count)) return null;
  const rows = all(p.rows, parsePricingRow);
  return rows && { counters: { destinations: c.destinations as number, activeDestinations: c.activeDestinations as number, covered: c.covered as number, priced: c.priced as number, orderable: c.orderable as number }, rows };
}

export function parseCoverageReceipt(v: unknown): CoverageReceiptDto | null {
  const r = obj(v);
  return r && count(r.added) && count(r.removed) && count(r.coveredCount) ? { added: r.added, removed: r.removed, coveredCount: r.coveredCount } : null;
}

export function parseCopyPlan(v: unknown): PricingCopyPlanDto | null {
  const p = obj(v);
  if (!p || !str(p.sourceMerchantId) || !str(p.planVersion) || !str(p.mode) || ![p.new, p.updated, p.unchanged, p.kept].every(count)) return null;
  const rows = all(p.rows, (x) => {
    const r = obj(x);
    if (!r || !str(r.areaId) || typeof r.label !== 'string' || !int(r.sourceFeeFils) || !bool(r.sourceActive) || !str(r.change)) return null;
    if (r.targetFeeFils != null && !int(r.targetFeeFils)) return null;
    if (r.targetActive != null && !bool(r.targetActive)) return null;
    return { areaId: r.areaId, label: r.label, sourceFeeFils: r.sourceFeeFils, sourceActive: r.sourceActive, targetFeeFils: (r.targetFeeFils as number | null) ?? null, targetActive: (r.targetActive as boolean | null) ?? null, change: r.change };
  });
  return rows && { sourceMerchantId: p.sourceMerchantId, new: p.new as number, updated: p.updated as number, unchanged: p.unchanged as number, kept: p.kept as number, mode: p.mode, rows, planVersion: p.planVersion };
}

export function parseCopyReceipt(v: unknown): PricingCopyReceiptDto | null {
  const r = obj(v);
  return r && str(r.mode) && [r.new, r.updated, r.unchanged, r.kept].every(count)
    ? { new: r.new as number, updated: r.updated as number, unchanged: r.unchanged as number, kept: r.kept as number, mode: r.mode } : null;
}

export const parseCopyHistory = (v: unknown): PricingCopyHistoryDto[] | null => all(v, (x) => {
  const h = obj(x);
  if (!h || !date(h.copiedAt) || ![h.new, h.updated, h.unchanged].every(count)) return null;
  const [source, name, actor, mode] = [optStr(h.sourceMerchantId), optStr(h.sourceStoreName), optStr(h.actorUsername), optStr(h.mode)];
  if (source === undefined || name === undefined || actor === undefined || mode === undefined || (h.kept != null && !count(h.kept))) return null;
  return { copiedAt: h.copiedAt, sourceMerchantId: source || null, sourceStoreName: name || null, actorUsername: actor || null, new: h.new as number, updated: h.updated as number, unchanged: h.unchanged as number, mode: mode || null, kept: (h.kept as number | null) ?? null };
});

export function parseAccountStatus(v: unknown): AccountStatusDto | null {
  const r = obj(v);
  return r && bool(r.isActive) && count(r.revokedSessions) ? { isActive: r.isActive, revokedSessions: r.revokedSessions } : null;
}

export function parsePasswordReset(v: unknown): PasswordResetDto | null {
  const r = obj(v);
  return r && count(r.revokedSessions) ? { revokedSessions: r.revokedSessions } : null;
}

function typed<T>(result: ApiResult, parse: (body: unknown) => T | null): ApiResult<T> {
  if (!result.ok) return result;
  const value = parse(result.body);
  return value === null ? { ok: false, failure: { kind: 'malformed', status: result.status } } : { ...result, body: value };
}

const id = encodeURIComponent;

export function createAdminMerchantsApi(session: Pick<BackendSession, 'request'>) {
  const write = (key: string) => ({ 'Idempotency-Key': key });
  return {
    async directory(query: Record<string, string>) {
      return typed(await session.request('/admin/merchants/directory', { query }), parseDirectory);
    },
    async merchant(merchantId: string) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}`), parseAdminMerchant);
    },
    /** `POST /admin/merchants`. The password is sent once and never stored by the client. */
    async create(body: CreateMerchantBody, key: string) {
      return typed(await session.request('/admin/merchants', { method: 'POST', body, headers: write(key) }), parseAdminMerchant);
    },
    async updateProfile(merchantId: string, body: MerchantProfileBody, key: string) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}`, { method: 'PATCH', body, headers: write(key) }), parseAdminMerchant);
    },
    async updatePickup(merchantId: string, body: { areaId: string; latitude: number; longitude: number }, key: string) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}/pickup`, { method: 'PATCH', body, headers: write(key) }), parseAdminMerchant);
    },
    async rename(merchantId: string, username: string, key: string) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}/username`, { method: 'PUT', body: { username }, headers: write(key) }), parseAdminMerchant);
    },
    async setLoginActive(userId: string, isActive: boolean, key: string) {
      return typed(await session.request(`/admin/accounts/${id(userId)}/status`, { method: 'POST', body: { isActive }, headers: write(key) }), parseAccountStatus);
    },
    /** `POST /admin/accounts/{userId}/password-reset`: write-only; the answer never contains a password. */
    async resetPassword(userId: string, newPassword: string, key: string) {
      return typed(await session.request(`/admin/accounts/${id(userId)}/password-reset`, { method: 'POST', body: { newPassword }, headers: write(key) }), parsePasswordReset);
    },
    async orders(merchantId: string, page: number, pageSize: number) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}/orders`, { query: { page: String(page), pageSize: String(pageSize) } }), parseOrderPage);
    },
    async categories() {
      return typed(await session.request('/admin/merchant-categories'), parseCategories);
    },
    async governorates() {
      return typed(await session.request('/admin/governorates'), parseGovernorates);
    },
    async areas(governorateId: string) {
      return typed(await session.request('/admin/areas', { query: { governorateId } }), parseAreas);
    },
    async pricing(merchantId: string) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}/pricing`), parsePricing);
    },
    async setPrice(merchantId: string, areaId: string, deliveryFeeFils: number, isActive: boolean, key: string) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}/pricing/${id(areaId)}`, { method: 'PUT', body: { deliveryFeeFils, isActive }, headers: write(key) }), parsePricingRow);
    },
    async setCoverage(merchantId: string, action: string, areaIds: string[], key: string) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}/coverage`, { method: 'PUT', body: { action, areaIds }, headers: write(key) }), parseCoverageReceipt);
    },
    async previewCopy(targetId: string, sourceMerchantId: string, mode: string) {
      return typed(await session.request(`/admin/merchants/${id(targetId)}/pricing/copy/preview`, { method: 'POST', body: { sourceMerchantId, mode } }), parseCopyPlan);
    },
    async commitCopy(targetId: string, sourceMerchantId: string, mode: string, planVersion: string, key: string) {
      return typed(await session.request(`/admin/merchants/${id(targetId)}/pricing/copy`, { method: 'POST', body: { sourceMerchantId, planVersion, mode }, headers: write(key) }), parseCopyReceipt);
    },
    async copyHistory(merchantId: string) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}/pricing/copy-history`, { query: { limit: '20' } }), parseCopyHistory);
    },
  };
}

export type AdminMerchantsApi = ReturnType<typeof createAdminMerchantsApi>;
