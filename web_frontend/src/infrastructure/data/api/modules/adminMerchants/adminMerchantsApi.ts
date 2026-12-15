import type { TablePage } from '@/application/tablePage';
import type { BackendSession } from '../../session';
import { parseTablePage } from '../../tablePage';
import type { ApiResult } from '../../transport';
import { parseDeliveryQuote, parsePickup, type DeliveryQuoteDto, type PickupDto } from '../merchant/merchantApi';

/**
 * Admin Merchant management API (2026-12-08): the Merchant directory, detail and edits, the sign-in
 * account commands, branch orders, the catalogue reads the forms need, and per-branch pricing,
 * coverage, price copy and copy history. Raw calls with strict DTO parsing; the mapping to the port
 * lives in the repository. Every write sends the caller's `Idempotency-Key`, so a retry after a lost
 * answer reuses the same key and body. R7 adds the Admin quote and the external order.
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

export interface AdminMerchantDirectoryDto extends TablePage<AdminMerchantDto> { allMerchants: number; provisioningEnabled: boolean }
export interface AdminMerchantOrderDto { orderId: string; orderNumber: string; status: string; orderKind: string; destinationLabel: string; deliveryFeeFils: number; createdAt: string; origin: string }
/** `POST /admin/orders/external` body (R7): no fee, pickup, status, origin or actor field. */
export interface CreateExternalOrderBody {
  merchantId: string;
  quoteId: string;
  destinationAreaId: string;
  destination: { latitude: number; longitude: number; addressText: string | null; placeId: string | null };
  buildingDetails: string | null;
  customerPhone: string | null;
  deliveryNotes: string | null;
  zoneReviewConfirmed: true;
}
export interface AdminExternalOrderDto {
  orderId: string; orderNumber: string; status: string; origin: string; merchantId: string; destinationAreaId: string;
  destinationLabel: string; deliveryFeeFils: number; dispatch: { state: string }; createdAt: string;
}
export interface AdminMerchantOrderPageDto extends TablePage<AdminMerchantOrderDto> { open: number }
export interface MerchantCategoryDto { code: string; nameAr: string; sortOrder: number; isSelectable: boolean }
export interface GovernorateDto { governorateId: string; nameAr: string; isActive: boolean }
export interface AreaDto { areaId: string; governorateId: string; parentAreaId: string | null; nameAr: string; isActive: boolean }
export interface PricingRowDto { areaId: string; governorateId: string; label: string; areaActive: boolean; covered: boolean; deliveryFeeFils: number | null; priceActive: boolean | null; orderable: boolean }
export interface PricingCountersDto { destinations: number; activeDestinations: number; covered: number; priced: number; orderable: number }
export interface MerchantSummaryDto { merchant: AdminMerchantDto; pricing: PricingCountersDto }
export interface OrderableAreaDto { areaId: string; label: string }
export interface MerchantPricingPageDto extends TablePage<PricingRowDto> { counters: PricingCountersDto }
export interface CoverageReceiptDto { added: number; removed: number; coveredCount: number }
export interface PricingCopyRowDto { areaId: string; label: string; sourceFeeFils: number; sourceActive: boolean; targetFeeFils: number | null; targetActive: boolean | null; change: string; targetOrderable: boolean }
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
  pickup: { areaId: string; latitude: number; longitude: number; source: string };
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
  const page = parseTablePage(v, parseAdminMerchant);
  return page && count(d?.allMerchants) && bool(d.provisioningEnabled) ? { ...page, allMerchants: d.allMerchants, provisioningEnabled: d.provisioningEnabled } : null;
}

export function parseOrderPage(v: unknown): AdminMerchantOrderPageDto | null {
  const d = obj(v);
  const page = parseTablePage(v, (x) => {
    const o = obj(x);
    if (!o || !str(o.orderId) || !str(o.orderNumber) || !str(o.status) || !str(o.orderKind) || !str(o.destinationLabel) || !int(o.deliveryFeeFils) || !date(o.createdAt) || !str(o.origin)) return null;
    return { orderId: o.orderId, orderNumber: o.orderNumber, status: o.status, orderKind: o.orderKind, destinationLabel: o.destinationLabel, deliveryFeeFils: o.deliveryFeeFils, createdAt: o.createdAt, origin: o.origin };
  });
  return page && count(d?.open) ? { ...page, open: d.open } : null;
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

function parseCounters(v: unknown): PricingCountersDto | null {
  const c = obj(v);
  if (!c || ![c.destinations, c.activeDestinations, c.covered, c.priced, c.orderable].every(count)) return null;
  return { destinations: c.destinations as number, activeDestinations: c.activeDestinations as number, covered: c.covered as number, priced: c.priced as number, orderable: c.orderable as number };
}

export function parseMerchantSummary(v: unknown): MerchantSummaryDto | null {
  const s = obj(v);
  const merchant = parseAdminMerchant(s?.merchant);
  const pricing = parseCounters(s?.pricing);
  return merchant && pricing && { merchant, pricing };
}

export const parseOrderableAreas = (v: unknown): TablePage<OrderableAreaDto> | null => parseTablePage(v, (x) => {
  const a = obj(x);
  return a && str(a.areaId) && str(a.label) ? { areaId: a.areaId, label: a.label } : null;
});

export function parsePricingPage(v: unknown): MerchantPricingPageDto | null {
  const counters = parseCounters(obj(v)?.counters);
  const page = parseTablePage(v, parsePricingRow);
  return counters && page && { ...page, counters };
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
    if (!r || !str(r.areaId) || typeof r.label !== 'string' || !int(r.sourceFeeFils) || !bool(r.sourceActive) || !str(r.change) || !bool(r.targetOrderable)) return null;
    if (r.targetFeeFils != null && !int(r.targetFeeFils)) return null;
    if (r.targetActive != null && !bool(r.targetActive)) return null;
    return { areaId: r.areaId, label: r.label, sourceFeeFils: r.sourceFeeFils, sourceActive: r.sourceActive, targetFeeFils: (r.targetFeeFils as number | null) ?? null, targetActive: (r.targetActive as boolean | null) ?? null, change: r.change, targetOrderable: r.targetOrderable };
  });
  return rows && { sourceMerchantId: p.sourceMerchantId, new: p.new as number, updated: p.updated as number, unchanged: p.unchanged as number, kept: p.kept as number, mode: p.mode, rows, planVersion: p.planVersion };
}

export function parseCopyReceipt(v: unknown): PricingCopyReceiptDto | null {
  const r = obj(v);
  return r && str(r.mode) && [r.new, r.updated, r.unchanged, r.kept].every(count)
    ? { new: r.new as number, updated: r.updated as number, unchanged: r.unchanged as number, kept: r.kept as number, mode: r.mode } : null;
}

export const parseCopyHistory = (v: unknown): TablePage<PricingCopyHistoryDto> | null => parseTablePage(v, (x) => {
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

/** Strict read of the external order receipt (R7). */
export function parseExternalOrder(v: unknown): AdminExternalOrderDto | null {
  const o = obj(v);
  const dispatch = obj(o?.dispatch);
  if (!o || !dispatch || !str(dispatch.state) || !str(o.orderId) || !str(o.orderNumber) || !str(o.status) || !str(o.origin) || !str(o.merchantId)) return null;
  if (!str(o.destinationAreaId) || !str(o.destinationLabel) || !int(o.deliveryFeeFils) || o.deliveryFeeFils <= 0 || !date(o.createdAt)) return null;
  return {
    orderId: o.orderId, orderNumber: o.orderNumber, status: o.status, origin: o.origin, merchantId: o.merchantId, destinationAreaId: o.destinationAreaId,
    destinationLabel: o.destinationLabel, deliveryFeeFils: o.deliveryFeeFils, dispatch: { state: dispatch.state }, createdAt: o.createdAt,
  };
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
    async directory(query: Record<string, string>, signal?: AbortSignal) {
      return typed(await session.request('/admin/merchants/directory', { query, signal }), parseDirectory);
    },
    async merchant(merchantId: string) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}`), parseAdminMerchant);
    },
    /** `POST /admin/merchants`. The password is sent once and never stored by the client. */
    async create(body: CreateMerchantBody, key: string) {
      return typed(await session.request('/admin/merchants', { method: 'POST', body, headers: write(key), carriesPassword: true }), parseAdminMerchant);
    },
    async updateProfile(merchantId: string, body: MerchantProfileBody, key: string) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}`, { method: 'PATCH', body, headers: write(key) }), parseAdminMerchant);
    },
    /** `source` is omitted only for the unchanged stored point (the server then keeps its recorded provenance). */
    async updatePickup(merchantId: string, body: { areaId: string; latitude: number; longitude: number; source?: string }, key: string) {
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
      return typed(await session.request(`/admin/accounts/${id(userId)}/password-reset`, { method: 'POST', body: { newPassword }, headers: write(key), carriesPassword: true }), parsePasswordReset);
    },
    async orders(merchantId: string, page: number, pageSize: number, signal?: AbortSignal) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}/orders`, { query: { page: String(page), pageSize: String(pageSize) }, signal }), parseOrderPage);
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
    async summary(merchantId: string) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}/summary`), parseMerchantSummary);
    },
    async orderableAreas(merchantId: string, query: Record<string, string>, signal?: AbortSignal) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}/orderable-areas`, { query, signal }), parseOrderableAreas);
    },
    async pricingPage(merchantId: string, query: Record<string, string>, signal?: AbortSignal) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}/pricing/directory`, { query, signal }), parsePricingPage);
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
    async copyHistory(merchantId: string, page: number, signal?: AbortSignal) {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}/pricing/copy-history/directory`, { query: { page: String(page) }, signal }), parseCopyHistory);
    },
    async externalQuote(merchantId: string, destinationAreaId: string): Promise<ApiResult<DeliveryQuoteDto>> {
      return typed(await session.request(`/admin/merchants/${id(merchantId)}/delivery-quotes`, { method: 'POST', body: { destinationAreaId } }), parseDeliveryQuote);
    },
    async createExternalOrder(body: CreateExternalOrderBody, key: string) {
      return typed(await session.request('/admin/orders/external', { method: 'POST', body, headers: write(key) }), parseExternalOrder);
    },
  };
}

export type AdminMerchantsApi = ReturnType<typeof createAdminMerchantsApi>;
