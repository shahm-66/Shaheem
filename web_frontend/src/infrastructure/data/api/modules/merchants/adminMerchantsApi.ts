import type { BackendAdminSession } from '../../session';
import type { ApiResult } from '../../transport';

/**
 * Admin Merchant reads used by «إنشاء توصيل خارجي». Both routes are **implemented** (R2):
 * - `GET /admin/merchants` → `AdminMerchantDto[]` (Accounts module);
 * - `GET /admin/merchants/{merchantId}/pricing` → `MerchantPricingView` (Pricing module, D-A95).
 * Read-only: nothing here creates or changes a Merchant, a price or an order. Raw calls and strict
 * DTO parsing only; the mapping to the application port lives in the repository.
 */

/** `PickupDto`. */
export interface PickupDto {
  areaId: string;
  governorateId: string;
  latitude: number;
  longitude: number;
  isActive: boolean;
}

/** The fields of `AdminMerchantDto` this screen reads (others are ignored; no credentials exist in it). */
export interface AdminMerchantDto {
  merchantId: string;
  storeName: string;
  merchantActive: boolean;
  loginActive: boolean;
  pickup: PickupDto | null;
}

/** `PricingRowDto`. */
export interface PricingRowDto {
  areaId: string;
  label: string;
  areaActive: boolean;
  covered: boolean;
  deliveryFeeFils: number | null;
  priceActive: boolean | null;
  orderable: boolean;
}

const str = (v: unknown): v is string => typeof v === 'string';
const bool = (v: unknown): v is boolean => typeof v === 'boolean';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const fils = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

export function parsePickup(v: unknown): PickupDto | null {
  const r = v as Record<string, unknown> | null;
  if (!r || !str(r.areaId) || !str(r.governorateId) || !num(r.latitude) || !num(r.longitude) || !bool(r.isActive)) return null;
  return { areaId: r.areaId, governorateId: r.governorateId, latitude: r.latitude, longitude: r.longitude, isActive: r.isActive };
}

/** `null` = malformed row; a Merchant without a pickup point keeps `pickup: null`. */
export function parseAdminMerchant(v: unknown): AdminMerchantDto | null {
  const r = v as Record<string, unknown> | null;
  if (!r || !str(r.merchantId) || !str(r.storeName) || !bool(r.merchantActive) || !bool(r.loginActive)) return null;
  const pickup = r.pickup == null ? null : parsePickup(r.pickup);
  if (r.pickup != null && pickup === null) return null;
  return { merchantId: r.merchantId, storeName: r.storeName, merchantActive: r.merchantActive, loginActive: r.loginActive, pickup };
}

export function parsePricingRow(v: unknown): PricingRowDto | null {
  const r = v as Record<string, unknown> | null;
  if (!r || !str(r.areaId) || !str(r.label) || !bool(r.areaActive) || !bool(r.covered) || !bool(r.orderable)) return null;
  if (r.deliveryFeeFils != null && !fils(r.deliveryFeeFils)) return null;
  if (r.priceActive != null && !bool(r.priceActive)) return null;
  return {
    areaId: r.areaId,
    label: r.label,
    areaActive: r.areaActive,
    covered: r.covered,
    deliveryFeeFils: (r.deliveryFeeFils as number | null | undefined) ?? null,
    priceActive: (r.priceActive as boolean | null | undefined) ?? null,
    orderable: r.orderable,
  };
}

function typed<T>(result: ApiResult, parse: (body: unknown) => T | null): ApiResult<T> {
  if (!result.ok) return result;
  const value = parse(result.body);
  return value === null ? { ok: false, failure: { kind: 'malformed', status: result.status } } : { ...result, body: value };
}

function all<T>(rows: unknown, parse: (v: unknown) => T | null): T[] | null {
  if (!Array.isArray(rows)) return null;
  const parsed = rows.map(parse);
  return parsed.every((r): r is T => r !== null) ? parsed : null;
}

export function createAdminMerchantsApi(session: Pick<BackendAdminSession, 'request'>) {
  return {
    async list(): Promise<ApiResult<AdminMerchantDto[]>> {
      return typed(await session.request('/admin/merchants'), (body) => all(body, parseAdminMerchant));
    },
    async pricing(merchantId: string): Promise<ApiResult<PricingRowDto[]>> {
      return typed(await session.request(`/admin/merchants/${encodeURIComponent(merchantId)}/pricing`), (body) => {
        const r = body as Record<string, unknown> | null;
        return r ? all(r.rows, parsePricingRow) : null;
      });
    },
  };
}

export type AdminMerchantsApi = ReturnType<typeof createAdminMerchantsApi>;
