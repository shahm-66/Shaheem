import {
  asOrderingBlocker,
  asOrderStatus,
  asStoredCategory,
  type CreateOrderDraft,
  type MerchantOrderView,
  type MerchantPortalPort,
  type MerchantReadFailure,
  type MerchantReadOutcome,
  type MerchantWriteFailure,
  type MerchantWriteOutcome,
} from '@/application/merchantPortal';
import { isTeamAccessDenied, type ApiFailure } from '../api/errors';
import type { CreateOrderBody, MerchantApi, MerchantOrderDto } from '../api/modules/merchant/merchantApi';
import type { ApiResult } from '../api/transport';

/**
 * The live Merchant portal port (`application/merchantPortal.ts`) over the Merchant API module.
 * Maps DTOs to view models and shared API failures to read failures. A failed read is always a
 * failure — never an empty list, never demo data.
 */
export function merchantReadFailureOf(failure: ApiFailure): MerchantReadFailure {
  if (failure.kind === 'network' || failure.kind === 'timeout' || failure.kind === 'aborted') return { kind: 'network' };
  if (failure.kind === 'malformed') return { kind: 'unexpected' };
  // A Staging environment gate is not about this Merchant's rights: retryable, session kept.
  if (isTeamAccessDenied(failure)) return { kind: 'unavailable' };
  if (failure.status === 401) return { kind: 'session' };
  if (failure.status === 403) return { kind: 'forbidden' };
  if (failure.status === 429) return { kind: 'rate_limited', retryAfterSeconds: failure.retryAfterSeconds && failure.retryAfterSeconds > 0 ? failure.retryAfterSeconds : null };
  if (failure.status >= 500) return { kind: 'unavailable' };
  return { kind: 'unexpected' };
}

const outcome = <T, U>(result: ApiResult<T>, map: (value: T) => U): MerchantReadOutcome<U> =>
  result.ok ? { ok: true, value: map(result.body) } : { ok: false, failure: merchantReadFailureOf(result.failure) };

/** Quote and order refusals by their stable codes; anything else maps like a read failure. */
export function merchantWriteFailureOf(failure: ApiFailure): MerchantWriteFailure {
  if (failure.kind === 'problem') {
    if (failure.code === 'quote_expired') return { kind: 'quote_expired' };
    if (failure.code === 'quote_already_used') return { kind: 'quote_used' };
    if (failure.code === 'captain_arrived') return { kind: 'captain_arrived' };
    if (failure.code === 'order_cancelled') return { kind: 'order_cancelled' };
    if (failure.code === 'order_not_cancellable') return { kind: 'not_cancellable' };
    if (failure.code === 'ordering_unavailable') {
      return {
        kind: 'ordering_unavailable',
        blockers: (failure.fieldErrors.ordering ?? []).map(asOrderingBlocker),
        destination: (failure.fieldErrors.destinationAreaId ?? []).includes('destination_not_orderable'),
      };
    }
    if (failure.code === 'validation_failed') {
      return { kind: 'invalid', fields: Object.fromEntries(Object.entries(failure.fieldErrors).map(([field, codes]) => [field, codes[0] ?? 'invalid'])) };
    }
  }
  return merchantReadFailureOf(failure);
}

const written = <T, U>(result: ApiResult<T>, map: (value: T) => U | null): MerchantWriteOutcome<U> => {
  if (!result.ok) return { ok: false, failure: merchantWriteFailureOf(result.failure) };
  const value = map(result.body);
  return value === null ? { ok: false, failure: { kind: 'unexpected' } } : { ok: true, value };
};

/** null for a status this client does not know, so the caller reports an unexpected answer instead of guessing. */
function orderView(o: MerchantOrderDto): MerchantOrderView | null {
  const status = asOrderStatus(o.status);
  if (!status) return null;
  return {
    orderId: o.orderId, orderNumber: o.orderNumber, status, destinationLabel: o.destinationLabel,
    customerName: o.customerName, customerPhone: o.customerPhone, deliveryNotes: o.deliveryNotes,
    fee: o.deliveryFeeFils, goodsAmount: o.goodsAmountFils, createdAt: Date.parse(o.createdAt),
    captainFirstName: o.captainFirstName, createdByShahmTeam: o.origin === 'admin_external',
    ...(o.pickupArrivedAt ? { pickupArrivedAt: Date.parse(o.pickupArrivedAt) } : {}),
    ...(o.cancelledAt ? { cancelledAt: Date.parse(o.cancelledAt) } : {}),
  };
}

/** Blank optional fields are left out of the body; the goods amount is sent only when entered (0 included). */
function orderBody(d: CreateOrderDraft): CreateOrderBody {
  const body: CreateOrderBody = { quoteId: d.quoteId, destinationAreaId: d.areaId };
  if (d.customerName) body.customerName = d.customerName;
  if (d.customerPhone) body.customerPhone = d.customerPhone;
  if (d.deliveryNotes) body.deliveryNotes = d.deliveryNotes;
  if (d.goodsAmount !== undefined) body.goodsAmountFils = d.goodsAmount;
  return body;
}

export function createMerchantPortalRepository(api: MerchantApi): MerchantPortalPort {
  return {
    account: async () =>
      outcome(await api.account(), (a) => ({
        merchantId: a.merchantId,
        username: a.username,
        storeName: a.storeName,
        category: asStoredCategory(a.categoryCode),
        storePhone: a.storePhoneNumber,
        active: a.merchantActive,
        pickup: a.pickup && { areaId: a.pickup.areaId, governorateId: a.pickup.governorateId, lat: a.pickup.latitude, lng: a.pickup.longitude, active: a.pickup.isActive },
        userNumber: a.userNumber,
      })),
    destinations: async () =>
      outcome(await api.destinations(), (d) => ({
        orderingAvailable: d.orderingAvailable,
        blockers: d.blockers.map(asOrderingBlocker),
        destinations: d.destinations.map((x) => ({ areaId: x.areaId, label: x.label, fee: x.deliveryFeeFils })),
      })),
    quote: async (areaId) =>
      written(await api.quote(areaId), (q) => ({ quoteId: q.quoteId, areaId: q.destinationAreaId, label: q.destinationLabel, fee: q.deliveryFeeFils, expiresAt: Date.parse(q.expiresAt) })),
    createOrder: async (draft, idempotencyKey) => written(await api.createOrder(orderBody(draft), idempotencyKey), orderView),
    cancelOrder: async (orderId, idempotencyKey) => written(await api.cancelOrder(orderId, idempotencyKey), orderView),
    orders: async ({ group, page }, signal) => {
      const result = await api.orders({ ...(group && { group }), page: String(page) }, signal);
      if (!result.ok) return { ok: false, failure: merchantReadFailureOf(result.failure) };
      const views = result.body.items.map(orderView);
      return views.every((v): v is MerchantOrderView => v !== null) ? { ok: true, value: { ...result.body, items: views } } : { ok: false, failure: { kind: 'unexpected' } };
    },
  };
}
