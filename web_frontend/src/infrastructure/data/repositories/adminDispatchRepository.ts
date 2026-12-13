import type { AdminDispatchPort, QueueOrderView } from '@/application/adminDispatch';
import type { AdminDispatchApi, AdminQueueOrderDto } from '../api/modules/adminDispatch/adminDispatchApi';
import { adminReadFailureOf, adminWriteFailureOf } from './adminMerchantsRepository';

const queueView = (o: AdminQueueOrderDto): QueueOrderView => ({
  orderId: o.orderId,
  orderNumber: o.orderNumber,
  status: o.status,
  merchantId: o.merchantId,
  storeName: o.storeName,
  destinationLabel: o.destinationLabel,
  fee: o.deliveryFeeFils,
  goodsAmount: o.goodsAmountFils,
  createdAt: Date.parse(o.createdAt),
  origin: o.origin,
  openOffer: o.openOffer && {
    offerId: o.openOffer.offerId,
    captainUserId: o.openOffer.captainUserId,
    captainName: o.openOffer.captainName,
    createdAt: Date.parse(o.openOffer.createdAt),
    expiresAt: Date.parse(o.openOffer.expiresAt),
    remainingSeconds: o.openOffer.remainingSeconds,
  },
});

/**
 * The live dispatch port over the Admin dispatch API module (Slice C1, D-A117). Reads map transport
 * failures like every Admin read; the private offer maps the C1 refusals
 * (`order_not_dispatchable`, `captain_not_eligible`) and keeps a lost answer retryable with the same
 * key (`mayHaveBeenApplied`).
 */
export function createAdminDispatchRepository(api: AdminDispatchApi): AdminDispatchPort {
  return {
    async queue({ status, page }, signal) {
      const result = await api.queue({ ...(status && { status }), page: String(page) }, signal);
      return result.ok ? { ok: true, value: { ...result.body, items: result.body.items.map(queueView) } } : { ok: false, failure: adminReadFailureOf(result.failure) };
    },
    async candidates(orderRef, { q, page }, signal) {
      const result = await api.candidates(orderRef, { ...(q && { q }), page: String(page) }, signal);
      if (!result.ok) return { ok: false, failure: adminReadFailureOf(result.failure) };
      const c = result.body;
      return {
        ok: true,
        value: {
          orderId: c.orderId,
          orderNumber: c.orderNumber,
          status: c.status,
          offerable: c.offerable,
          page: c.page,
          pageSize: c.pageSize,
          returnedCount: c.returnedCount,
          total: c.total,
          eligibleTotal: c.eligibleTotal,
          candidates: c.candidates.map((x) => ({
            captainUserId: x.captainUserId,
            username: x.username,
            fullName: x.fullName,
            eligible: x.eligible,
            reasons: x.reasons,
            locationAgeSeconds: x.locationAgeSeconds,
            distanceMeters: x.distanceMeters,
          })),
        },
      };
    },
    async privateOffer(orderRef, captainUserId, key) {
      const result = await api.privateOffer(orderRef, captainUserId, key);
      return result.ok
        ? { ok: true, value: queueView(result.body), replayed: result.headers.get('Idempotent-Replayed') === 'true' }
        : { ok: false, failure: adminWriteFailureOf(result.failure) };
    },
  };
}
