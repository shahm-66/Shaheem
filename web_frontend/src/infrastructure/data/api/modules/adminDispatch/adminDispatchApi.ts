import type { TablePage } from '@/application/tablePage';
import type { BackendSession } from '../../session';
import { parseTablePage } from '../../tablePage';
import type { ApiResult } from '../../transport';

/**
 * Admin dispatch calls (Slice C1, D-A117): `GET /admin/orders/directory` (optional `status`, `page`),
 * `GET /admin/orders/{orderRef}/offer-candidates` (optional `q`, `page`) and `POST /admin/orders/{orderRef}/private-offer`
 * with an `Idempotency-Key`. Raw calls with strict DTO parsing: a missing or wrongly typed field makes
 * the whole answer `malformed`, never a partly guessed row. The mapping to the port lives in the
 * repository.
 */
export interface AdminOpenOfferDto {
  offerId: string;
  captainUserId: string;
  captainName: string;
  createdAt: string;
  expiresAt: string;
  remainingSeconds: number;
}

export interface AdminQueueOrderDto {
  orderId: string;
  orderNumber: string;
  status: 'pending_dispatch' | 'offered_privately';
  merchantId: string;
  storeName: string;
  destinationLabel: string;
  deliveryFeeFils: number;
  goodsAmountFils: number | null;
  createdAt: string;
  openOffer: AdminOpenOfferDto | null;
  origin: 'merchant_portal' | 'admin_external';
}

/** What the offer dialog shows; the server sends no position, accuracy or wallet balance. */
export interface OfferCandidateDto {
  captainUserId: string;
  username: string;
  fullName: string;
  eligible: boolean;
  reasons: string[];
  locationAgeSeconds: number | null;
  distanceMeters: number | null;
}

export interface OfferCandidatesDto extends Omit<TablePage<OfferCandidateDto>, 'items'> {
  orderId: string;
  orderNumber: string;
  status: string;
  offerable: boolean;
  candidates: OfferCandidateDto[];
  eligibleTotal: number;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string';
const bool = (v: unknown): v is boolean => typeof v === 'boolean';
const int = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const time = (v: unknown): v is string => str(v) && !Number.isNaN(Date.parse(v));

function parseOpenOffer(v: unknown): AdminOpenOfferDto | null {
  if (!obj(v) || !str(v.offerId) || !str(v.captainUserId) || !str(v.captainName)) return null;
  if (!time(v.createdAt) || !time(v.expiresAt) || !int(v.remainingSeconds) || v.remainingSeconds < 0) return null;
  return { offerId: v.offerId, captainUserId: v.captainUserId, captainName: v.captainName, createdAt: v.createdAt, expiresAt: v.expiresAt, remainingSeconds: v.remainingSeconds };
}

/** Strict queue row read; `undefined` (not `null`) marks a malformed row. */
export function parseQueueOrder(v: unknown): AdminQueueOrderDto | undefined {
  if (!obj(v) || !str(v.orderId) || !str(v.orderNumber) || !str(v.merchantId) || !str(v.storeName) || !str(v.destinationLabel)) return undefined;
  if (v.status !== 'pending_dispatch' && v.status !== 'offered_privately') return undefined;
  if (v.origin !== 'merchant_portal' && v.origin !== 'admin_external') return undefined;
  if (!int(v.deliveryFeeFils) || v.deliveryFeeFils <= 0 || !time(v.createdAt)) return undefined;
  if (v.goodsAmountFils !== null && !(int(v.goodsAmountFils) && v.goodsAmountFils >= 0)) return undefined;
  const openOffer = v.openOffer === null ? null : parseOpenOffer(v.openOffer);
  if (v.openOffer !== null && openOffer === null) return undefined;
  // The status and the live offer must agree: an offered row has one, a pending row has none.
  if ((v.status === 'offered_privately') !== (openOffer !== null)) return undefined;
  return {
    orderId: v.orderId, orderNumber: v.orderNumber, status: v.status, merchantId: v.merchantId, storeName: v.storeName,
    destinationLabel: v.destinationLabel, deliveryFeeFils: v.deliveryFeeFils, goodsAmountFils: v.goodsAmountFils as number | null,
    createdAt: v.createdAt, openOffer, origin: v.origin,
  };
}

function parseCandidate(v: unknown): OfferCandidateDto | undefined {
  if (!obj(v) || !str(v.captainUserId) || !str(v.username) || !str(v.fullName) || !bool(v.eligible)) return undefined;
  if (!Array.isArray(v.reasons) || !v.reasons.every(str)) return undefined;
  // The verdict and its reasons must agree, so the screen never offers to a Captain with a reason listed.
  if (v.eligible !== (v.reasons.length === 0)) return undefined;
  if (v.locationAgeSeconds !== null && !(int(v.locationAgeSeconds) && v.locationAgeSeconds >= 0)) return undefined;
  if (v.distanceMeters !== null && !int(v.distanceMeters)) return undefined;
  return {
    captainUserId: v.captainUserId, username: v.username, fullName: v.fullName, eligible: v.eligible, reasons: [...v.reasons],
    locationAgeSeconds: v.locationAgeSeconds as number | null, distanceMeters: v.distanceMeters as number | null,
  };
}

export function parseOfferCandidates(v: unknown): OfferCandidatesDto | undefined {
  if (!obj(v) || !str(v.orderId) || !str(v.orderNumber) || !str(v.status) || !bool(v.offerable)) return undefined;
  const page = parseTablePage(v, parseCandidate, 'candidates');
  if (!page || !int(v.eligibleTotal) || v.eligibleTotal < 0 || v.eligibleTotal > page.total) return undefined;
  const { items: candidates, ...counts } = page;
  return { orderId: v.orderId, orderNumber: v.orderNumber, status: v.status, offerable: v.offerable, candidates, ...counts, eligibleTotal: v.eligibleTotal };
}

const parsed = <T>(result: ApiResult, parse: (body: unknown) => T | null | undefined): ApiResult<T> => {
  if (!result.ok) return result;
  const value = parse(result.body);
  return value === undefined || value === null ? { ok: false, failure: { kind: 'malformed', status: result.status } } : { ...result, body: value };
};

const ref = (orderRef: string) => encodeURIComponent(orderRef);

export function createAdminDispatchApi(session: Pick<BackendSession, 'request'>) {
  return {
    async queue(query: Record<string, string>, signal?: AbortSignal): Promise<ApiResult<TablePage<AdminQueueOrderDto>>> {
      return parsed(await session.request('/admin/orders/directory', { query, signal }), (body) => parseTablePage(body, parseQueueOrder));
    },
    async candidates(orderRef: string, query: Record<string, string>, signal?: AbortSignal): Promise<ApiResult<OfferCandidatesDto>> {
      return parsed(await session.request(`/admin/orders/${ref(orderRef)}/offer-candidates`, { query, signal }), parseOfferCandidates);
    },
    async privateOffer(orderRef: string, captainUserId: string, key: string): Promise<ApiResult<AdminQueueOrderDto>> {
      return parsed(
        await session.request(`/admin/orders/${ref(orderRef)}/private-offer`, { method: 'POST', body: { captainUserId }, headers: { 'Idempotency-Key': key } }),
        parseQueueOrder,
      );
    },
  };
}

export type AdminDispatchApi = ReturnType<typeof createAdminDispatchApi>;
