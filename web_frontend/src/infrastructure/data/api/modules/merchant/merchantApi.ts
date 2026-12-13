import type { TablePage } from '@/application/tablePage';
import type { BackendSession } from '../../session';
import { parseTablePage } from '../../tablePage';
import type { ApiResult } from '../../transport';

/**
 * The signed-in Merchant's own API (R2 reads; R4 orders, Slice B): account, destinations, delivery
 * quotes, immediate order creation and own-branch order reads. The server resolves the Merchant from
 * the session user, never from a client-supplied id. Raw calls and strict DTO parsing; the mapping to
 * the portal port lives in the repository. The fee is never sent: the server takes it from the quote.
 */

/** `PickupDto`. The server sends no human-readable label for the pickup's area yet. */
export interface PickupDto {
  areaId: string;
  governorateId: string;
  latitude: number;
  longitude: number;
  isActive: boolean;
  updatedAt: string;
}

/** `MerchantAccountDto`. No user id and no Admin-only data. */
export interface MerchantAccountDto {
  merchantId: string;
  username: string;
  storeName: string;
  categoryCode: string | null;
  storePhoneNumber: string;
  merchantActive: boolean;
  pickup: PickupDto | null;
  /** The user's own display number (`U-1001`, Slice B §3); null if the server predates it. */
  userNumber: string | null;
}

/** `DeliveryQuoteDto`: the fee the server will honor for this branch and destination until `expiresAt`. */
export interface DeliveryQuoteDto {
  quoteId: string;
  destinationAreaId: string;
  destinationLabel: string;
  deliveryFeeFils: number;
  expiresAt: string;
}

/** `CreateOrderRequest`. No fee field: the quote decides it. `goodsAmountFils` absent = omitted, 0 = zero. */
export interface CreateOrderBody {
  quoteId: string;
  destinationAreaId: string;
  customerName?: string;
  customerPhone?: string;
  deliveryNotes?: string;
  goodsAmountFils?: number;
}

/** `MerchantOrderDto`: the branch's own order. */
export interface MerchantOrderDto {
  orderId: string;
  orderNumber: string;
  status: string;
  orderKind: string;
  destinationAreaId: string;
  destinationLabel: string;
  customerName: string | null;
  customerPhone: string | null;
  deliveryNotes: string | null;
  deliveryFeeFils: number;
  /** null = omitted by the Merchant; 0 = an explicit zero. */
  goodsAmountFils: number | null;
  createdAt: string;
  /** First name of the Captain on a live assignment (D-A96); null when none or no profile name. */
  captainFirstName: string | null;
  /** Server time of the Captain's first arrival at the pickup (Slice C2); null until then. */
  pickupArrivedAt: string | null;
  /** Server time of the cancellation (Slice C2); null unless cancelled. */
  cancelledAt: string | null;
  /** R7: `merchant_portal`, or `admin_external` for an order SHAHM's team created for the branch. */
  origin: 'merchant_portal' | 'admin_external';
}

/** `DestinationDto`: an orderable destination (active area chain + coverage + active positive price). */
export interface DestinationDto {
  areaId: string;
  /** For example `خلدا › الحي الشرقي`. */
  label: string;
  deliveryFeeFils: number;
}

/** `MerchantDestinations`. `blockers` explain why ordering is unavailable (computed by the server). */
export interface MerchantDestinationsDto {
  orderingAvailable: boolean;
  blockers: string[];
  destinations: DestinationDto[];
}

const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function parsePickup(v: unknown): PickupDto | null {
  const p = v as Record<string, unknown> | null;
  if (!p || typeof p !== 'object' || !str(p.areaId) || !str(p.governorateId) || !num(p.latitude) || !num(p.longitude) || typeof p.isActive !== 'boolean' || !str(p.updatedAt)) return null;
  return { areaId: p.areaId, governorateId: p.governorateId, latitude: p.latitude, longitude: p.longitude, isActive: p.isActive, updatedAt: p.updatedAt };
}

/** Strict read; `null` = off-contract. A present but unreadable pickup is off-contract too. */
export function parseMerchantAccount(v: unknown): MerchantAccountDto | null {
  const a = v as Record<string, unknown> | null;
  if (!a || typeof a !== 'object' || !str(a.merchantId) || !str(a.username) || !str(a.storeName) || typeof a.storePhoneNumber !== 'string' || typeof a.merchantActive !== 'boolean') return null;
  const pickup = a.pickup == null ? null : parsePickup(a.pickup);
  if (a.pickup != null && !pickup) return null;
  return {
    merchantId: a.merchantId,
    username: a.username,
    storeName: a.storeName,
    categoryCode: str(a.categoryCode) ? a.categoryCode : null,
    storePhoneNumber: a.storePhoneNumber,
    merchantActive: a.merchantActive,
    pickup,
    userNumber: str(a.userNumber) ? a.userNumber : null,
  };
}

const fils = (v: unknown): v is number => num(v) && Number.isInteger(v);
const optText = (v: unknown): string | null | undefined => (v == null ? null : typeof v === 'string' ? v : undefined);
/** An optional server time: null/absent → null, a parseable string → itself, anything else → undefined (malformed). */
const optTime = (v: unknown): string | null | undefined =>
  v == null ? null : typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : undefined;

export function parseDeliveryQuote(v: unknown): DeliveryQuoteDto | null {
  const q = v as Record<string, unknown> | null;
  if (!q || typeof q !== 'object' || !str(q.quoteId) || !str(q.destinationAreaId) || !str(q.destinationLabel) || !fils(q.deliveryFeeFils) || q.deliveryFeeFils <= 0 || !str(q.expiresAt) || Number.isNaN(Date.parse(q.expiresAt))) return null;
  return { quoteId: q.quoteId, destinationAreaId: q.destinationAreaId, destinationLabel: q.destinationLabel, deliveryFeeFils: q.deliveryFeeFils, expiresAt: q.expiresAt };
}

/** Strict read of one order; the goods amount keeps null (omitted) apart from 0. */
export function parseMerchantOrder(v: unknown): MerchantOrderDto | null {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || !str(o.orderId) || !str(o.orderNumber) || !str(o.status) || !str(o.orderKind) || !str(o.destinationAreaId) || !str(o.destinationLabel)) return null;
  if (!fils(o.deliveryFeeFils) || o.deliveryFeeFils <= 0 || !str(o.createdAt) || Number.isNaN(Date.parse(o.createdAt))) return null;
  const goods = o.goodsAmountFils;
  if (goods != null && (!fils(goods) || goods < 0)) return null;
  const [name, phone, notes] = [optText(o.customerName), optText(o.customerPhone), optText(o.deliveryNotes)];
  if (name === undefined || phone === undefined || notes === undefined) return null;
  const [captain, arrived, cancelled] = [optText(o.captainFirstName), optTime(o.pickupArrivedAt), optTime(o.cancelledAt)];
  if (captain === undefined || arrived === undefined || cancelled === undefined) return null;
  if (o.origin !== 'merchant_portal' && o.origin !== 'admin_external') return null;
  return {
    orderId: o.orderId, orderNumber: o.orderNumber, status: o.status, orderKind: o.orderKind, destinationAreaId: o.destinationAreaId,
    destinationLabel: o.destinationLabel, customerName: name, customerPhone: phone, deliveryNotes: notes,
    deliveryFeeFils: o.deliveryFeeFils, goodsAmountFils: goods == null ? null : (goods as number), createdAt: o.createdAt,
    captainFirstName: captain, pickupArrivedAt: arrived, cancelledAt: cancelled, origin: o.origin,
  };
}

export function parseDestination(v: unknown): DestinationDto | null {
  const d = v as Record<string, unknown> | null;
  if (!d || typeof d !== 'object' || !str(d.areaId) || !str(d.label) || !num(d.deliveryFeeFils) || !Number.isInteger(d.deliveryFeeFils) || d.deliveryFeeFils <= 0) return null;
  return { areaId: d.areaId, label: d.label, deliveryFeeFils: d.deliveryFeeFils };
}

export function parseMerchantDestinations(v: unknown): MerchantDestinationsDto | null {
  const b = v as Record<string, unknown> | null;
  if (!b || typeof b !== 'object' || typeof b.orderingAvailable !== 'boolean' || !Array.isArray(b.blockers) || !Array.isArray(b.destinations)) return null;
  if (!b.blockers.every((x): x is string => typeof x === 'string')) return null;
  const destinations = b.destinations.map(parseDestination);
  if (!destinations.every((d): d is DestinationDto => d !== null)) return null;
  return { orderingAvailable: b.orderingAvailable, blockers: b.blockers, destinations };
}

function typed<T>(result: ApiResult, parse: (body: unknown) => T | null): ApiResult<T> {
  if (!result.ok) return result;
  const value = parse(result.body);
  return value === null ? { ok: false, failure: { kind: 'malformed', status: result.status } } : { ...result, body: value };
}

export function createMerchantApi(session: Pick<BackendSession, 'request'>) {
  return {
    async account(): Promise<ApiResult<MerchantAccountDto>> {
      return typed(await session.request('/merchant/account'), parseMerchantAccount);
    },
    async destinations(): Promise<ApiResult<MerchantDestinationsDto>> {
      return typed(await session.request('/merchant/destinations'), parseMerchantDestinations);
    },
    /** `POST /merchant/delivery-quotes`: a fresh quote for one destination (no Idempotency-Key: a quote changes nothing). */
    async quote(destinationAreaId: string): Promise<ApiResult<DeliveryQuoteDto>> {
      return typed(await session.request('/merchant/delivery-quotes', { method: 'POST', body: { destinationAreaId } }), parseDeliveryQuote);
    },
    /** `POST /merchant/orders`. Reuse the same `idempotencyKey` when retrying after a lost answer. */
    async createOrder(body: CreateOrderBody, idempotencyKey: string): Promise<ApiResult<MerchantOrderDto>> {
      return typed(await session.request('/merchant/orders', { method: 'POST', body, headers: { 'Idempotency-Key': idempotencyKey } }), parseMerchantOrder);
    },
    /**
     * `POST /merchant/orders/{orderRef}/cancel` (Slice C2): only before the Captain's first arrival; the
     * server also ends the assignment and withdraws an open offer. Reuse `idempotencyKey` on a retry.
     */
    async cancelOrder(orderRef: string, idempotencyKey: string): Promise<ApiResult<MerchantOrderDto>> {
      return typed(
        await session.request(`/merchant/orders/${encodeURIComponent(orderRef)}/cancel`, { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey } }),
        parseMerchantOrder,
      );
    },
    /** `GET /merchant/orders/directory` (`group`, `page`): ten of the branch's orders per page, newest first (D-A119). */
    async orders(query: Record<string, string>, signal?: AbortSignal): Promise<ApiResult<TablePage<MerchantOrderDto>>> {
      return typed(await session.request('/merchant/orders/directory', { query, signal }), (body) => parseTablePage(body, parseMerchantOrder));
    },
  };
}

export type MerchantApi = ReturnType<typeof createMerchantApi>;
