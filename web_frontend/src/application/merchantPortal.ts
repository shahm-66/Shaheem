/**
 * The real Merchant portal: the port the live Merchant screens talk to, and its types.
 * Slice A: the signed-in Merchant's account and orderable destinations. Slice B (owner decisions
 * 2026-12-06): delivery quotes (the fee shown is the fee charged while the quote is valid),
 * immediate order creation and the branch's own order list. Nothing falls back to demo data.
 *
 * No React, no browser APIs and no transport here: the HTTP adapter lives in
 * `infrastructure/data/repositories/merchantPortalRepository.ts`, wired in `app/backend.ts`.
 */
import type { TablePage } from './tablePage';
import type { ID, Money, OrderStatus, StoredMerchantCategory } from '@/domain/types';
import { isLegacyMerchantCategory, isMerchantCategory } from '@/domain/types';

/** The Merchant's pickup as the server reports it. The server sends no area label yet. */
export interface MerchantPickupView {
  areaId: ID;
  governorateId: string;
  lat: number;
  lng: number;
  /** The pickup point's own activity flag. Stopping the pickup's area does not change it today. */
  active: boolean;
}

export interface MerchantAccountView {
  merchantId: ID;
  username: string;
  storeName: string;
  category: StoredMerchantCategory;
  storePhone: string;
  /** The branch's commercial status (separate from the user's ability to sign in). */
  active: boolean;
  pickup: MerchantPickupView | null;
  /** The user's own display number (`U-1001`); null when the server does not send one. */
  userNumber: string | null;
}

export interface MerchantDestinationView {
  areaId: ID;
  label: string;
  fee: Money;
}

/** Why ordering is unavailable, as stable codes from the server. `unknown` = a code this client does not know. */
export type OrderingBlocker = 'merchant_inactive' | 'pickup_missing' | 'pickup_inactive' | 'no_orderable_destination' | 'unknown';

export interface MerchantDestinationsView {
  orderingAvailable: boolean;
  blockers: OrderingBlocker[];
  destinations: MerchantDestinationView[];
}

export type MerchantReadFailure =
  | { kind: 'session' }
  | { kind: 'forbidden' }
  | { kind: 'rate_limited'; retryAfterSeconds: number | null }
  | { kind: 'unavailable' }
  | { kind: 'network' }
  | { kind: 'unexpected' };

export type MerchantReadOutcome<T> = { ok: true; value: T } | { ok: false; failure: MerchantReadFailure };

/** A server-issued fee for one destination; honored for an order sent before `expiresAt`. */
export interface DeliveryQuoteView {
  quoteId: string;
  areaId: ID;
  label: string;
  fee: Money;
  /** Epoch milliseconds. */
  expiresAt: number;
}

/** What the Merchant entered. Blank fields are absent; `goodsAmount` 0 is an explicit zero. */
export interface CreateOrderDraft {
  quoteId: string;
  areaId: ID;
  customerName?: string;
  customerPhone?: string;
  deliveryNotes?: string;
  goodsAmount?: Money;
}

/** The branch's own order as the server stores it. */
export interface MerchantOrderView {
  orderId: string;
  /** Display number, for example `SH-10001`. */
  orderNumber: string;
  status: OrderStatus;
  destinationLabel: string;
  customerName: string | null;
  customerPhone: string | null;
  deliveryNotes: string | null;
  /** The fee snapshot (the honored quote). */
  fee: Money;
  /** null = not entered; 0 = entered as zero. */
  goodsAmount: Money | null;
  /** Epoch milliseconds. */
  createdAt: number;
  /** The assigned Captain's first name only (D-A96); null when no Captain holds the order. */
  captainFirstName: string | null;
  /** Epoch milliseconds of the Captain's first arrival at the pickup; absent until then (Slice C2). */
  pickupArrivedAt?: number;
  /** Epoch milliseconds of the cancellation; absent unless cancelled (Slice C2). */
  cancelledAt?: number;
  /** R7: SHAHM's team created this order for the branch («أنشأه فريق شهم»); the branch can still cancel it before arrival. */
  createdByShahmTeam: boolean;
}

/**
 * Why a quote or an order was refused. `quote_expired`: ask for a new quote and show its fee before
 * confirming again. `quote_used`: the quote already made an order. `ordering_unavailable`: the branch
 * or the destination is not orderable now. `invalid`: field codes from the server.
 */
export type MerchantWriteFailure =
  | MerchantReadFailure
  | { kind: 'quote_expired' }
  | { kind: 'quote_used' }
  | { kind: 'ordering_unavailable'; blockers: OrderingBlocker[]; destination: boolean }
  | { kind: 'invalid'; fields: Record<string, string> }
  /** Cancellation refused (Slice C2): the Captain already arrived, it is already cancelled, or it is picked up or finished. */
  | { kind: 'captain_arrived' }
  | { kind: 'order_cancelled' }
  | { kind: 'not_cancellable' };

export type MerchantWriteOutcome<T> = { ok: true; value: T } | { ok: false; failure: MerchantWriteFailure };

/** `waiting`: open orders without a Captain. `active`: a Captain is assigned and the order is not finished. */
export type MerchantOrderGroup = 'waiting' | 'active';

export interface MerchantPortalPort {
  account(): Promise<MerchantReadOutcome<MerchantAccountView>>;
  destinations(): Promise<MerchantReadOutcome<MerchantDestinationsView>>;
  quote(areaId: ID): Promise<MerchantWriteOutcome<DeliveryQuoteView>>;
  /** Send the same `idempotencyKey` again to retry after a lost answer; the server replays the first result. */
  createOrder(draft: CreateOrderDraft, idempotencyKey: string): Promise<MerchantWriteOutcome<MerchantOrderView>>;
  /** One page (ten rows) of the branch's orders, newest first; `group` is applied by the server. */
  orders(query: { group?: MerchantOrderGroup; page: number }, signal?: AbortSignal): Promise<MerchantReadOutcome<TablePage<MerchantOrderView>>>;
  /**
   * Cancel an own order before the Captain's first arrival (D-A91, Slice C2). Send the same
   * `idempotencyKey` again to retry after a lost answer; the server replays the first result.
   */
  cancelOrder(orderId: string, idempotencyKey: string): Promise<MerchantWriteOutcome<MerchantOrderView>>;
}

const STATUSES: readonly OrderStatus[] = [
  'pending_dispatch', 'awaiting_captain', 'offered_privately', 'accepted', 'heading_to_pickup',
  'picked_up', 'on_the_way', 'delivered', 'cancelled', 'dispatch_expired',
];
/** A server status as the prototype's status type; null for a status this client does not know. */
export const asOrderStatus = (code: string): OrderStatus | null => (STATUSES.includes(code as OrderStatus) ? (code as OrderStatus) : null);

const BLOCKERS: readonly OrderingBlocker[] = ['merchant_inactive', 'pickup_missing', 'pickup_inactive', 'no_orderable_destination'];
export const asOrderingBlocker = (code: string): OrderingBlocker => (BLOCKERS.includes(code as OrderingBlocker) ? (code as OrderingBlocker) : 'unknown');

/** A server category code as the prototype's category type; an unknown code reads as unclassified. */
export const asStoredCategory = (code: string | null): StoredMerchantCategory =>
  isMerchantCategory(code) || isLegacyMerchantCategory(code) ? code : null;

/** A pickup coordinate worth drawing: finite, in range and not the (0,0) "not set" sentinel. */
export const hasMappablePickup = (p: MerchantPickupView | null): p is MerchantPickupView =>
  !!p && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && !(p.lat === 0 && p.lng === 0);
