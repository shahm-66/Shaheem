/**
 * Live Admin dispatch (Slice C1, D-A117; R7 external orders share the queue, D-A116): the port the
 * real `/admin/dispatch` screen reads and writes.
 *
 * - `queue` is `GET /admin/orders/directory`, ten rows per page (D-A119): orders waiting for a Captain, Merchant portal and Admin external
 *   orders alike, oldest first. Each status is the server's effective one: an order whose private
 *   offer expired reads as `pending_dispatch` again. The browser never computes expiry or status.
 * - `candidates` is `GET /admin/orders/{orderRef}/offer-candidates`: ten Captains per page, eligible then
 *   nearest first, with the server's computed eligibility and reasons. The browser never decides eligibility; it only shows it.
 * - `privateOffer` is `POST /admin/orders/{orderRef}/private-offer` with an `Idempotency-Key`. The
 *   server re-checks eligibility under its order lock; the answer is the order's new queue row.
 *
 * No React, no browser APIs and no transport here: the HTTP adapter is
 * `infrastructure/data/repositories/adminDispatchRepository.ts`, wired in `app/backend.ts`.
 */
import type { AdminRead, AdminWrite, OrderOrigin } from './adminMerchants';
import type { TablePage } from './tablePage';
import type { ID, Money } from '@/domain/types';

/** The two statuses the queue lists (the server's effective status). */
export type QueueStatus = 'pending_dispatch' | 'offered_privately';

/** The live (stored-open, unexpired) private offer of a queued order. */
export interface OpenOfferView {
  offerId: ID;
  captainUserId: ID;
  captainName: string;
  createdAt: number;
  expiresAt: number;
  /** Seconds left at the server's read time; the server's clock, not the browser's. */
  remainingSeconds: number;
}

export interface QueueOrderView {
  orderId: ID;
  /** Display number `SH-n`, also the reference the dispatch routes accept. */
  orderNumber: string;
  status: QueueStatus;
  merchantId: ID;
  storeName: string;
  destinationLabel: string;
  fee: Money;
  /** «مجموع الطلب» in fils; null when not entered (external orders never carry one, D-P59). */
  goodsAmount: Money | null;
  createdAt: number;
  origin: OrderOrigin;
  openOffer: OpenOfferView | null;
}

export interface OfferCandidateView {
  captainUserId: ID;
  username: string;
  fullName: string;
  /** The server's verdict; `reasons` is empty exactly when this is true. */
  eligible: boolean;
  /** Stable server codes (`not_available`, `location_stale`, …); see `ELIGIBILITY_REASON_LABELS`. */
  reasons: string[];
  /** Age of the last counted fix at the server's read; null without one. The position itself is never sent. */
  locationAgeSeconds: number | null;
  /** Straight-line distance from the pickup, display only; null without a counted fix. */
  distanceMeters: number | null;
}

/** One page of candidates; `total` and `eligibleTotal` count every Captain matching the search. */
export interface OfferCandidatesView extends Omit<TablePage<OfferCandidateView>, 'items'> {
  orderId: ID;
  orderNumber: string;
  status: string;
  /** False unless the order is effectively pending: no offer can be sent then. */
  offerable: boolean;
  candidates: OfferCandidateView[];
  eligibleTotal: number;
}

export interface AdminDispatchPort {
  /** One page of the queue, optionally filtered by effective status. A failed read is a failure, never an empty list. */
  queue(query: { status?: QueueStatus; page: number }, signal?: AbortSignal): Promise<AdminRead<TablePage<QueueOrderView>>>;
  candidates(orderRef: string, query: { q?: string; page: number }, signal?: AbortSignal): Promise<AdminRead<OfferCandidatesView>>;
  /** Offers the order to one Captain for two minutes of server time; returns the order's new row. */
  privateOffer(orderRef: string, captainUserId: ID, idempotencyKey: string): Promise<AdminWrite<QueueOrderView>>;
}

/** Arabic wording of the server's eligibility codes (D-A57, D-A87, D-A109); an unknown code reads generically. */
export const ELIGIBILITY_REASON_LABELS: Record<string, string> = {
  account_inactive: 'الحساب موقوف',
  not_available: 'غير متاح لاستلام الطلبات',
  location_missing: 'لا يوجد موقع حديث من جلسته الحالية',
  location_stale: 'آخر موقع أقدم من 90 ثانية',
  location_inaccurate: 'دقة الموقع أضعف من 100 متر',
  active_assignment: 'لديه طلب نشط',
  wallet_blocked: 'الرصيد دون الحد (−1.000 د.أ)',
  wallet_missing: 'لا توجد محفظة',
};

export const eligibilityReasonLabel = (code: string) => ELIGIBILITY_REASON_LABELS[code] ?? 'سبب غير معروف من الخادم';

/** «عرض خاص قائم» / «بانتظار التوزيع»: the Admin wording of a queue status. */
export const QUEUE_STATUS_LABELS: Record<QueueStatus, string> = {
  pending_dispatch: 'بانتظار التوزيع',
  offered_privately: 'عرض خاص قائم',
};
