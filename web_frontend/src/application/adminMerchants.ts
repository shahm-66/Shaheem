/**
 * Live Admin Merchant management (2026-12-08): the port the real `/admin/merchants` screens talk to,
 * and its view models. Directory, detail, create, the two separate edits (business and pickup), the
 * commercial status, the sign-in account (login access, password reset, username), branch orders,
 * the catalogue reads the forms need, and per-branch coverage, prices, price copy and copy history.
 *
 * No React, no browser APIs and no transport here: the HTTP adapter is
 * `infrastructure/data/repositories/adminMerchantsRepository.ts`, wired in `app/backend.ts`. Nothing
 * falls back to demo data. Passwords pass through `create` and `resetPassword` only and are never
 * kept by this layer.
 */
import type { ID, Money, OrderStatus, StoredMerchantCategory } from '@/domain/types';

export interface AdminPickupView {
  areaId: ID;
  governorateId: ID;
  lat: number;
  lng: number;
  active: boolean;
}

/** One branch as the Admin sees it. `updatedAt` is the server's raw value, sent back to guard edits. */
export interface AdminMerchantView {
  merchantId: ID;
  /** The sign-in account; account actions (login access, password reset) use this id. */
  userId: ID;
  username: string;
  storeName: string;
  /** The stored code as a category: one of the four, a legacy code, or null. */
  category: StoredMerchantCategory;
  /** The raw stored code (sent back unchanged to keep a legacy or unknown code). */
  categoryCode: string | null;
  /** The catalogue's Arabic name; null when the code is null or unknown to the catalogue. */
  categoryLabel: string | null;
  /** False for a null or legacy code that Admin should replace. */
  categorySelectable: boolean;
  phone: string;
  /** Commercial status: may this branch create new orders. */
  active: boolean;
  /** Identity status: may this account sign in. */
  loginActive: boolean;
  pickup: AdminPickupView | null;
  /** «منطقة › تفرع»; null without a pickup. */
  pickupAreaLabel: string | null;
  pickupGovernorateName: string | null;
  orderCount: number;
  /** Orders neither delivered nor cancelled. */
  openOrderCount: number;
  createdAt: number;
  updatedAt: string;
}

/** `review` = a null or legacy category. */
export type DirectoryCategoryFilter = string | 'review';
export type DirectoryStatusFilter = 'active' | 'inactive';

export interface DirectoryQuery {
  q?: string;
  categoryCode?: DirectoryCategoryFilter;
  status?: DirectoryStatusFilter;
  page: number;
  pageSize: number;
}

export interface DirectoryPage {
  items: AdminMerchantView[];
  /** Rows matching the filters. */
  total: number;
  /** Every branch. */
  allMerchants: number;
  page: number;
  pageSize: number;
}

export interface AdminMerchantOrderView {
  orderId: ID;
  /** `SH-…`, for people; never used for authorization. */
  orderNumber: string;
  status: OrderStatus;
  destinationLabel: string;
  fee: Money;
  createdAt: number;
}

export interface MerchantOrderPage {
  items: AdminMerchantOrderView[];
  total: number;
  open: number;
  page: number;
  pageSize: number;
}

export interface CategoryOption {
  code: string;
  label: string;
  selectable: boolean;
}

export interface GovernorateOption {
  governorateId: ID;
  name: string;
  active: boolean;
}

export interface AreaOption {
  areaId: ID;
  governorateId: ID;
  parentAreaId: ID | null;
  name: string;
  active: boolean;
}

/** One catalogue destination with this branch's independent coverage and price (D-A95). */
export interface PricingRowView {
  areaId: ID;
  governorateId: ID;
  label: string;
  /** Area, parent and governorate all active. */
  areaActive: boolean;
  covered: boolean;
  fee: Money | null;
  priceActive: boolean | null;
  orderable: boolean;
}

export interface PricingView {
  counters: { destinations: number; activeDestinations: number; covered: number; priced: number; orderable: number };
  rows: PricingRowView[];
}

export type CoverageAction = 'enable' | 'disable' | 'enable_all_active' | 'disable_all';
export interface CoverageReceipt { added: number; removed: number; covered: number }

export type CopyMode = 'fill_missing' | 'overwrite';
export type CopyChange = 'new' | 'update' | 'same' | 'kept';

export interface CopyPlanRow {
  areaId: ID;
  label: string;
  sourceFee: Money;
  sourceActive: boolean;
  targetFee: Money | null;
  targetActive: boolean | null;
  change: CopyChange;
}

export interface CopyPlan {
  sourceMerchantId: ID;
  mode: CopyMode;
  counts: { new: number; update: number; same: number; kept: number };
  rows: CopyPlanRow[];
  planVersion: string;
}

export interface CopyReceipt { new: number; update: number; same: number; kept: number; mode: CopyMode }

export interface CopyHistoryEntry {
  copiedAt: number;
  sourceMerchantId: ID | null;
  sourceStoreName: string | null;
  actorUsername: string | null;
  counts: { new: number; update: number; same: number; kept: number | null };
  /** Null for copies made before modes existed (they replaced differing prices). */
  mode: CopyMode | null;
}

export interface CreateMerchantDraft {
  storeName: string;
  categoryCode: string;
  phone: string;
  username: string;
  password: string;
  pickup: { areaId: ID; lat: number; lng: number };
}

export interface ProfileDraft {
  storeName: string;
  /** Send the stored code unchanged to keep a legacy or null category. */
  categoryCode: string | null;
  phone: string;
  active: boolean;
  /** The `updatedAt` the form was based on: a newer change makes the save fail with `stale`. */
  expectedUpdatedAt: string;
}

export interface PickupDraft {
  areaId: ID;
  lat: number;
  lng: number;
}

export type AdminReadFailure =
  | { kind: 'session' }
  | { kind: 'forbidden' }
  | { kind: 'not_found' }
  | { kind: 'rate_limited'; retryAfterSeconds: number | null }
  | { kind: 'unavailable' }
  | { kind: 'network' }
  | { kind: 'unexpected' };

export type AdminWriteFailure =
  | AdminReadFailure
  /** Field → first stable code. */
  | { kind: 'invalid'; fields: Record<string, string> }
  | { kind: 'username_unavailable' }
  | { kind: 'password_policy'; codes: string[] }
  /** Someone changed the branch after this form was read. Reload before saving. */
  | { kind: 'stale' }
  /** The price tables changed after the preview. Preview again. */
  | { kind: 'preview_outdated' }
  /** The same Idempotency-Key was used with a different request. */
  | { kind: 'key_conflict' }
  /** A request with the same key is still running, or a row changed concurrently: the outcome is not known yet. */
  | { kind: 'in_progress' }
  /** The route is not offered in this environment (for example Merchant creation under Staging). */
  | { kind: 'not_available' };

export type AdminRead<T> = { ok: true; value: T } | { ok: false; failure: AdminReadFailure };
export type AdminWrite<T> = { ok: true; value: T; replayed: boolean } | { ok: false; failure: AdminWriteFailure };

/**
 * Failures after which the server may have applied the write: the same key and body must be sent
 * again (never a new key), so a retry returns the original result instead of repeating the action.
 */
export const mayHaveBeenApplied = (f: AdminWriteFailure) => f.kind === 'network' || f.kind === 'unavailable' || f.kind === 'unexpected' || f.kind === 'in_progress';

export interface AdminMerchantsPort {
  directory(query: DirectoryQuery): Promise<AdminRead<DirectoryPage>>;
  merchant(merchantId: ID): Promise<AdminRead<AdminMerchantView>>;
  create(draft: CreateMerchantDraft, idempotencyKey: string): Promise<AdminWrite<AdminMerchantView>>;
  updateProfile(merchantId: ID, draft: ProfileDraft, idempotencyKey: string): Promise<AdminWrite<AdminMerchantView>>;
  updatePickup(merchantId: ID, draft: PickupDraft, idempotencyKey: string): Promise<AdminWrite<AdminMerchantView>>;
  rename(merchantId: ID, username: string, idempotencyKey: string): Promise<AdminWrite<AdminMerchantView>>;
  setLoginActive(userId: ID, active: boolean, idempotencyKey: string): Promise<AdminWrite<{ active: boolean; revokedSessions: number }>>;
  resetPassword(userId: ID, newPassword: string, idempotencyKey: string): Promise<AdminWrite<{ revokedSessions: number }>>;
  orders(merchantId: ID, page: number, pageSize: number): Promise<AdminRead<MerchantOrderPage>>;
  categories(): Promise<AdminRead<CategoryOption[]>>;
  governorates(): Promise<AdminRead<GovernorateOption[]>>;
  areas(governorateId: ID): Promise<AdminRead<AreaOption[]>>;
  pricing(merchantId: ID): Promise<AdminRead<PricingView>>;
  setPrice(merchantId: ID, areaId: ID, fee: Money, active: boolean, idempotencyKey: string): Promise<AdminWrite<PricingRowView>>;
  setCoverage(merchantId: ID, action: CoverageAction, areaIds: ID[], idempotencyKey: string): Promise<AdminWrite<CoverageReceipt>>;
  previewCopy(targetId: ID, sourceId: ID, mode: CopyMode): Promise<AdminWrite<CopyPlan>>;
  commitCopy(targetId: ID, sourceId: ID, mode: CopyMode, planVersion: string, idempotencyKey: string): Promise<AdminWrite<CopyReceipt>>;
  copyHistory(merchantId: ID): Promise<AdminRead<CopyHistoryEntry[]>>;
}

/** Area option label: «منطقة › تفرع» for a subdivision, as the server labels destinations. */
export function areaOptionLabel(area: AreaOption, all: AreaOption[]): string {
  const parent = area.parentAreaId ? all.find((a) => a.areaId === area.parentAreaId) : undefined;
  return parent ? `${parent.name} › ${area.name}` : area.name;
}

/** Areas usable as a new pickup: active, with an active parent (the governorate list is filtered separately). */
export function selectablePickupAreas(areas: AreaOption[]): AreaOption[] {
  const active = new Set(areas.filter((a) => a.active).map((a) => a.areaId));
  return areas.filter((a) => a.active && (!a.parentAreaId || active.has(a.parentAreaId)));
}
