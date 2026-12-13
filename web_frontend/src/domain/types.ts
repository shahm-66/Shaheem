// Core SHAHM domain entities (SRS §14). Framework-free: no React, no storage.

export type ID = string;

export interface LatLng {
  lat: number;
  lng: number;
}

/** Money is stored in integer minor units (fils; 1 JOD = 1000 fils) — SRS §14.3. */
export type Money = number;

export type AccountStatus = 'active' | 'inactive';

/**
 * Business category (merchant type) — a classification only; it never affects pricing, dispatch or
 * eligibility. The four selectable categories, in this order (owner, 2026-11-27): مطاعم، محل حلويات،
 * شركات أون لاين، صفحات أون لاين. Codes are stable machine identifiers; labels live in the UI.
 */
export const MERCHANT_CATEGORIES = ['restaurant', 'sweets_shop', 'online_company', 'online_page'] as const;
export type MerchantCategory = (typeof MERCHANT_CATEGORIES)[number];
/** True only for one of the four selectable categories — required to create or save a Merchant. */
export const isMerchantCategory = (v: unknown): v is MerchantCategory => MERCHANT_CATEGORIES.includes(v as MerchantCategory);

/**
 * Categories from the earlier proposed list. Records that still carry one keep it unchanged (never
 * remapped automatically); they are shown as «فئة سابقة» and Admin must pick one of the four the next
 * time the Merchant is saved. Never selectable.
 */
export const LEGACY_MERCHANT_CATEGORIES = ['cafe', 'retail', 'grocery', 'pharmacy', 'bakery', 'other'] as const;
export type LegacyMerchantCategory = (typeof LEGACY_MERCHANT_CATEGORIES)[number];
export const isLegacyMerchantCategory = (v: unknown): v is LegacyMerchantCategory => LEGACY_MERCHANT_CATEGORIES.includes(v as LegacyMerchantCategory);
/** What a stored Merchant may hold: a current category, a legacy one, or null (never classified). */
export type StoredMerchantCategory = MerchantCategory | LegacyMerchantCategory | null;

/**
 * Demo login identity. The saved record never holds a password (D-A118): `credentialRef` is a random
 * id pointing at the value kept in memory by `application/demoCredentials.ts`. Absent = no typed
 * password works for this account. Production uses a real authentication provider (SRS §13.3).
 */
export interface DemoLogin {
  username: string;
  credentialRef?: string;
}

export interface Merchant extends DemoLogin {
  id: ID;
  businessName: string;
  /** null = never categorised («غير مصنّف»); a legacy code = needs reclassification («فئة سابقة»). */
  category: StoredMerchantCategory;
  phone: string;
  /** Display label. Legacy Merchants have only this (areaId null) until Admin sets Governorate → Area. */
  address: string;
  /**
   * Legacy City code from before the 2026-12-02 decision (Governorate → Area → Subdivision, no City
   * layer). Kept unchanged on old records — never required, never edited, never used for rules.
   */
  cityId?: string | null;
  /** The pickup Area (or Subdivision). Its Governorate comes from the Area. */
  areaId: ID | null;
  /** Exact pickup coordinates chosen on the map, never derived from an Area centroid. */
  pickup: LatLng;
  status: AccountStatus;
  createdAt: number;
}

export type Availability = 'available' | 'offline';

/**
 * Every coordinate in the prototype is simulated. `trip_simulated` stands in for
 * active-delivery GPS; `idle_report` stands in for the Captain app's periodic report while
 * Available with no delivery (owner request: every 60 s — `domain/location.ts`); `demo_idle`
 * is a seeded/presenter-set position that has not been reported yet.
 */
export type LocationSource = 'trip_simulated' | 'demo_idle' | 'idle_report';

export interface CaptainLocation {
  position: LatLng;
  recordedAt: number;
  source: LocationSource;
  activeOrderId?: ID;
}

export interface Captain extends DemoLogin {
  id: ID;
  /** «رقم الكابتن»: issued once when the account is created and never changed or reused (D-A120). */
  captainNumber: number;
  fullName: string;
  phone: string;
  status: AccountStatus;
  availability: Availability;
  lastLocation?: CaptainLocation;
  /** Demo-only switch used to simulate GPS loss (SRS §19.7 Scenario D). */
  gpsSignal: 'ok' | 'lost';
  /**
   * Current Admin-set rating out of 5 (owner decision 2026-12-02; R2 `accounts.captains.admin_rating`).
   * One value, not an average of trips or merchants. It is shown to the Captain on their account.
   * Every change is audited (`AdminAuditEntry` kind `captain_rating`). Absent = not rated yet.
   */
  rating?: number;
  /**
   * When and by whom the **rating value** last changed (R2/R3 `rated_at`, `rated_by_user_id`). A
   * notes-only edit never touches these. Absent before the first rating.
   */
  ratedAt?: number;
  ratedBy?: string;
  /** Internal Admin notes: never shown to the Captain or to any Merchant. */
  adminNotes?: string;
  createdAt: number;
}

/**
 * Central delivery zone, defined once and reused by every Merchant
 * (Zone-Based Pricing Spec §4). It belongs to a Governorate (FU-1.2 §7); its
 * polygon is how a customer pin is matched to the zone (owner, 2026-11-02).
 */
export interface ServiceArea {
  id: ID;
  /** Governorate code from `GOVERNORATES` (domain/governorates). */
  governorateId: string;
  /**
   * Legacy City code from before the 2026-12-02 decision. Kept on old records so no identifier is
   * lost; new areas have none and no rule reads it.
   */
  cityId?: string | null;
  /** Parent area for a subdivision («تفرع»); null for a top-level area. One level only. */
  parentId: ID | null;
  name: string;
  aliases: string[];
  notes?: string;
  /** Legacy drawn boundary; the catalogue no longer creates or edits these (CR v1.4 §1.1). */
  polygon: LatLng[];
  status: AccountStatus;
  createdAt: number;
  updatedAt: number;
}

/** A Merchant serves this destination (CR v1.4 §2). Coverage alone is not orderable: a price is also required. */
export interface MerchantCoverage {
  merchantId: ID;
  areaId: ID;
  enabledAt: number;
}

export type RequestType = 'immediate' | 'scheduled';

/**
 * Origin area → destination area connection inside one Governorate (FU-1.2 §7.1).
 * A separate record: it does not change the Merchant + destination-zone pricing.
 * Whether routes are availability only or become a pricing key is open (FU-1.2 §14.5).
 */
export interface DeliveryRoute {
  id: ID;
  governorateId: string;
  originAreaId: ID;
  destinationAreaId: ID;
  status: AccountStatus;
  createdAt: number;
}

/** Merchant + zone → fixed full delivery fee. Unique per (merchantId, areaId). */
export interface MerchantAreaPrice {
  id: ID;
  merchantId: ID;
  areaId: ID;
  price: Money;
  status: AccountStatus;
  updatedAt: number;
  updatedBy: string;
}

/** One Admin price-copy operation, with before/after values per Area (CR v1.3 §4.2). */
export interface PricingCopyAudit {
  id: ID;
  sourceMerchantId: ID;
  targetMerchantId: ID;
  mode: 'fill_missing' | 'overwrite';
  changes: Array<{ areaId: ID; previous?: Money; next: Money }>;
  actor: string;
  at: number;
}

export type OrderStatus =
  | 'pending_dispatch'
  | 'awaiting_captain'
  | 'offered_privately'
  | 'accepted'
  | 'heading_to_pickup'
  | 'picked_up'
  | 'on_the_way'
  | 'delivered'
  | 'cancelled'
  | 'dispatch_expired';

export type DispatchMode = 'public' | 'private';

export type ActorRole = 'admin' | 'merchant' | 'captain' | 'system';

export interface ActorRef {
  role: ActorRole;
  id?: ID;
  name: string;
}

/**
 * Customer destination. The required delivery area lives on the order (`areaId`).
 * `position` is the Merchant's optional exact pin, absent for an area-only order;
 * on older demo orders it is a zone centre marked `approximate`.
 */
export interface Destination {
  /** Searched place name or map-pin label. Older orders hold a typed address description here. */
  label: string;
  /** Zone context, e.g. "خلدا، عمّان". */
  address: string;
  position?: LatLng;
  approximate?: boolean;
  note?: string;
}

export interface StatusHistoryEntry {
  from?: OrderStatus;
  to: OrderStatus;
  actor: ActorRef;
  at: number;
  note?: string;
}

/**
 * Demo stand-in for a Captain registration request sent from the Captain app (D-A103; demo parity,
 * D-A115). Approval creates the Captain account; rejection creates nothing. The live screen reads the
 * real queue from the server instead. The applicant's password is never shown or saved.
 */
export interface DemoCaptainRegistration extends DemoLogin {
  id: ID;
  fullName: string;
  phone: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: number;
  decidedAt?: number;
  captainId?: ID;
}

/** Exact customer point of an Admin external order (D-A114). Only coordinates and text, no provider payload. */
export interface ExternalDestination {
  position: LatLng;
  /** Place-search name/address or the map's reverse-geocoded text; absent when unknown. */
  address?: string;
  buildingDetails?: string;
  placeId?: string;
  /** When the Admin confirmed the zone review (the reviewer is the creating Admin). */
  zoneReviewedAt: number;
}

export interface DeliveryOrder {
  id: ID;
  reference: string;
  merchantId: ID;
  pickup: { position: LatLng; address: string };
  customerPhone?: string;
  /** Optional customer name typed by the Merchant (owner 2026-12-02; D-A83). Absent when blank. */
  customerName?: string;
  destination: Destination;
  areaId: ID;
  /** Snapshot so later area renames do not rewrite history. */
  areaName: string;
  /**
   * «مجموع الطلب»: the optional goods/basket total the Merchant typed (owner, 2026-11-25). Absent when
   * left blank. Information only: it never feeds the fee, the commission or SHAHM's revenue.
   */
  mealValue?: Money;
  /** Optional delivery notes for the customer leg — distinct from pickup instructions at the shop. */
  deliveryInstructions?: string;
  /** Missing on older orders = immediate. Scheduled orders are dispatched by Admin only (CR v1.4 §6). */
  requestType?: RequestType;
  /** Requested Captain pickup time at the Merchant (epoch ms), for scheduled orders. */
  scheduledPickupAt?: number;
  /**
   * Who created the order (D-A114, planned R7 `orders.orders.origin`). Absent = the Merchant in its
   * portal; `admin_external` = «طلب كابتن خارجي», created by Admin on the Merchant's behalf.
   */
  origin?: 'admin_external';
  /**
   * Exact customer point of an Admin external order (D-A114): a search result or map tap plus the
   * address/building text and the zone-review time. Kept apart from `destination.position` because
   * what the Captain sees of it is open (D-P61); the order stays area-priced like any other.
   */
  externalDestination?: ExternalDestination;
  /** Fee locked at confirmation time (Pricing Spec §8). */
  deliveryPrice: Money;
  pricingSnapshotAt: number;
  /**
   * Commission rate (basis points) and amount locked when a Captain accepts (owner, 2026-11-25).
   * Later rate changes never touch them. Absent on orders accepted before commission existed:
   * those are never charged.
   */
  commissionBp?: number;
  commissionFils?: Money;
  /**
   * The Captain currently responsible (or, on a delivered order, the Captain who completed it).
   * Absent until an instant offer is accepted or a scheduled commitment is started.
   */
  captainId?: ID;
  /**
   * First server-time moment the assigned Captain pressed «وصلت للمتجر» (owner decision 2026-12-02,
   * R2 `orders.pickup_arrived_at`). Set once and never cleared — not by a repeat press and not by
   * reassignment — so the Merchant's cancellation right does not reopen. It is a field plus a
   * history event, not a new order status.
   */
  pickupArrivedAt?: number;
  /**
   * Scheduled order: the Admin-confirmed future commitment (owner decision 2026-12-02, R2
   * `orders.scheduled_commitments`). It is **not** an active delivery: the Captain becomes
   * responsible only when they press «بدء الذهاب للاستلام» (`activatedAt`).
   */
  scheduledCommitment?: ScheduledCommitment;
  /** When and by whom the order was cancelled (Merchant before arrival, or Admin). */
  cancelledAt?: number;
  cancelledBy?: 'merchant' | 'admin';
  dispatchMode?: DispatchMode;
  /** Dispatch cycle counter (each public publish or private assignment starts one). */
  dispatchRound: number;
  /** Public round within the current cycle, 1…MAX_DISPATCH_ROUNDS (0 = not offered yet). */
  dispatchAttempt?: number;
  /** Why the order is sitting in the Admin queue, shown to Admin. */
  queueReason?: string;
  status: OrderStatus;
  createdAt: number;
  updatedAt: number;
  deliveredAt?: number;
  gpsStaleAlerted?: boolean;
  history: StatusHistoryEntry[];
}

export interface ScheduledCommitment {
  captainId: ID;
  confirmedAt: number;
  confirmedBy: string;
  /** Set when the Captain starts heading to pickup; the commitment then became the active delivery. */
  activatedAt?: number;
  /** Set when the commitment ended without activation (order cancelled). */
  endedAt?: number;
}

/** `rejected` is kept for historical records only: Captains no longer have a reject action (owner 2026-12-02). */
export type OfferStatus = 'pending' | 'accepted' | 'rejected' | 'expired' | 'withdrawn';

export interface DispatchOffer {
  id: ID;
  orderId: ID;
  captainId: ID;
  mode: DispatchMode;
  round: number;
  /** Public round number within the cycle (private offers have none). */
  attempt?: number;
  status: OfferStatus;
  offeredAt: number;
  expiresAt: number;
  respondedAt?: number;
  distanceMeters?: number;
  rank?: number;
}

/**
 * Append-only Captain wallet ledger. `recharge` is an Admin credit (> 0); `commission_debit` is
 * SHAHM's commission on one delivered order (< 0); `manual_debit` is an Admin wallet adjustment
 * (< 0, D-A109/D-A110) that carries its audit reason and is never revenue or earnings. The balance
 * is the signed sum.
 */
export type WalletTxType = 'recharge' | 'commission_debit' | 'manual_debit';

export interface WalletTransaction {
  id: ID;
  captainId: ID;
  type: WalletTxType;
  /** Signed fils: credits positive, debits negative. */
  amount: Money;
  createdAt: number;
  actor: ActorRef;
  /** Older recharges carry a typed reference; new ones have none (owner, 2026-11-25). A manual debit always carries its audit reason. */
  reason?: string;
  /** The delivered order a commission debit belongs to. */
  orderId?: ID;
  /** Rate snapshot behind a commission debit. */
  commissionBp?: number;
  /** One business operation = one entry: `recharge:{operationId}`, `debit:{operationId}` or `commission:{orderId}`. */
  idempotencyKey?: string;
}

/** Admin audit trail: financial policy and account-security actions. Never holds a password. */
export type AdminAuditEntry =
  | { id: ID; kind: 'commission_rate'; previousBp: number; nextBp: number; actor: ActorRef; at: number }
  | { id: ID; kind: 'password_reset'; targetRole: 'merchant' | 'captain'; targetId: ID; targetName: string; actor: ActorRef; at: number }
  /** Admin rating change with before/after values (owner 2026-12-02). Notes are never copied here. */
  | { id: ID; kind: 'captain_rating'; targetId: ID; targetName: string; previous?: number; next?: number; actor: ActorRef; at: number }
  /** Internal notes changed — the fact only, never the text. */
  | { id: ID; kind: 'captain_notes'; targetId: ID; targetName: string; actor: ActorRef; at: number }
  /** One confirmed «إضافة حزمة مناطق» operation: counts only (names live on the area records). */
  | { id: ID; kind: 'area_bundle'; governorateId: string; createdRoots: number; createdChildren: number; reused: number; actor: ActorRef; at: number };

export type SupportChannel = 'phone' | 'whatsapp' | 'email' | 'other';

export interface SupportContact {
  id: ID;
  channel: SupportChannel;
  label: string;
  value: string;
  enabled: boolean;
  order: number;
}

export type AlertKind =
  | 'new_order'
  | 'accepted'
  | 'rejected'
  | 'no_candidate'
  | 'delivered'
  | 'gps_stale'
  | 'broadcast'
  | 'private_returned'
  | 'cancelled';

export interface OpsAlert {
  id: ID;
  kind: AlertKind;
  message: string;
  at: number;
  orderId?: ID;
  read: boolean;
}

/**
 * Presenter-configurable demo assumptions. None of these are approved business
 * rules — each maps to an open SRS decision.
 */
export interface DemoSettings {
  /** O-006: seconds a Captain has to respond to a private offer. Public rounds are fixed at 60 s. */
  offerTimeoutSec: number;
  /** Seconds without a GPS update before a trip location is shown as stale. */
  staleAfterSec: number;
  /** Simulated movement speed of a Captain during an active trip. */
  simSpeedMps: number;
}

export interface PlatformSettings {
  publicBroadcast: boolean;
  /** Global commission rate in basis points (2000 = 20%), applied to new acceptances only. */
  commissionBp: number;
}
