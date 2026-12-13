import { createStore } from 'zustand/vanilla';
import type { AppRepository } from './ports/AppRepository';
import { produce } from 'immer';
import { nextCaptainNumber } from '@/domain/captainNumber';
import type {
  ActorRef,
  Captain,
  DeliveryOrder,
  DemoSettings,
  DispatchOffer,
  ID,
  RequestType,
  LatLng,
  Merchant,
  Money,
  OrderStatus,
  ServiceArea,
  SupportContact,
} from '@/domain/types';
import { isMerchantCategory } from '@/domain/types';
import { ADMIN_ACTOR, SYSTEM_ACTOR, type AppData } from './data';
import { describeReasons } from '@/domain/eligibility';
import { isValidLatLng, moveTowards, haversineMeters } from '@/domain/geo';
import { isAutoDispatchEligible } from '@/domain/dispatch';
import { isDestinationActive, normalizeAreaName } from '@/domain/regions';
import { governorateName, isGovernorateId } from '@/domain/governorates';
import { USERNAME_INVALID, USERNAME_TAKEN, canonicalUsername, isValidUsername, newPasswordError, normalizeUsername } from '@/domain/account';
import { DEMO_ADMIN, isUsernameTaken } from './accountIdentity';
import { CUSTOMER_PHONE_ERROR, PHONE_ERROR, isValidOptionalPhone, isValidPhone, normalizePhone } from '@/domain/phone';
import {
  CAPTAIN_NEXT_STATUS,
  ORDER_STATUS_LABEL,
  isActiveDelivery,
  isInQueue,
} from '@/domain/orderStatus';
import { formatMoney } from '@/domain/money';
import { AREA_REQUIRED, AREA_UNAVAILABLE } from '@/domain/destination';
import { ORDER_TOTAL_ERROR, isValidOrderTotal } from '@/domain/orderTotal';
import { resolveZoneFee } from './queries';
import { DELIVERY_NOTES_TOO_LONG, deliveryNotesTooLong, externalDestinationError } from './externalDelivery';
import { isUnchangedLegacyLocation, pickupAddressLabel, pickupLocationError } from './merchantLocation';
import { previewPricingCopy, type PricingCopyMode } from './pricingCopy';
import { planAreaBundle, type BundleDraft } from './areaBundle';
import { captainActiveOrder, captainBalance, captainDeliveryStats, captainEligibility, eligibleCaptains } from './captainQueries';
import { pushAlert, transition, uid, withdrawPendingOffers } from './orderMutations';
import { afterOfferResolved, startPublicDispatch } from './dispatchRounds';
import { done, fail, ok, type Failure, type Result } from './result';
import { snapshotCommission, debitCaptainWallet, rechargeCaptainWallet, settleDeliveredCommission, updateCommissionRate } from './walletLedger';
import { adminCancellationError, merchantCancellationError } from '@/domain/cancellation';
import { resetAccountPassword, type PasswordResetTarget } from './accountAdmin';
import { createDemoCredentials } from './demoCredentials';
import { reportIdleLocations } from './locationReports';

export { captainActiveOrder, captainBalance, captainDeliveryStats, captainEligibility, eligibleCaptains };
export type { PasswordResetTarget };

// Application layer: use cases operating on shared state. In the prototype this
// stands in for the backend (source of truth); in production each action maps
// to an authenticated API call validated server-side (SRS §13.4).

export type { Failure, Result } from './result';

const captainActor = (c: Captain): ActorRef => ({ role: 'captain', id: c.id, name: c.fullName });
const merchantActor = (m: Merchant): ActorRef => ({ role: 'merchant', id: m.id, name: m.businessName });

// ---------- store ----------

/** «طلب كابتن خارجي» in the demo (D-A114): Admin creates an immediate order for one Merchant branch. */
export interface ExternalOrderInput {
  areaId: ID;
  destination: { position: LatLng; address: string; placeId: string | null } | null;
  buildingDetails: string;
  /** The Admin confirmed the reviewed area for this point (required). */
  zoneConfirmed: boolean;
  customerPhone?: string;
  deliveryNotes?: string;
  /** Fee the Admin reviewed; a different current fee refuses with code 'fee_changed' (demo stand-in for the quote, D-A104). */
  expectedFee?: Money;
}

export interface CreateOrderInput {
  /** Optional; when supplied it must be exactly 10 digits (CR v1.3 §8.4). */
  customerPhone?: string;
  /** Optional customer name (owner 2026-12-02). Blank is stored as absent, never a placeholder. */
  customerName?: string;
  /** Optional delivery notes for the customer leg (not pickup instructions). Blank = absent. */
  deliveryNotes?: string;
  /** Required delivery area chosen from the list. The fee comes from Merchant + this area. */
  areaId: ID;
  /** Immediate (default) is auto-dispatched; scheduled goes to the Admin manual queue only (CR v1.4 §6). */
  requestType?: RequestType;
  /** Required for scheduled requests: Captain pickup time at the Merchant, epoch ms, in the future. */
  scheduledPickupAt?: number;
  /** Fee the Merchant saw; if the current fee differs, creation is refused with code 'fee_changed'. */
  expectedFee?: Money;
  /** Optional «مجموع الطلب» in fils (goods value). Information only: never the fee or commission. */
  orderTotal?: Money;
}

export interface ZoneInput {
  governorateId: string;
  /** Set to create a subdivision under a top-level area; it inherits the parent's governorate. */
  parentId?: ID | null;
  name: string;
  aliases: string[];
  notes?: string;
}

/** One line per area, or "Area / Subdivision". Names only: no coordinates are invented. */
export interface AreaImportInput {
  governorateId: string;
  lines: string;
}

export interface RouteInput {
  governorateId: string;
  originAreaId: ID;
  destinationAreaId: ID;
}

export type Session = { role: 'admin'; id: 'admin' } | { role: 'merchant'; id: ID } | { role: 'captain'; id: ID };

/**
 * The address label is derived from Governorate + Area; it is not typed by Admin. `governorateId` is
 * the form's first choice, validated against the Area's governorate and not stored on the Merchant
 * (the Area carries it). Legacy `cityId` is never written.
 */
/** An edit may omit the password: the current one is then left as it is. */
export type MerchantUpdate = Omit<MerchantInput, 'password'> & { password?: string };

export type MerchantInput = Omit<Merchant, 'id' | 'createdAt' | 'status' | 'address' | 'cityId' | 'credentialRef'> & { password: string; governorateId?: string | null };

/** The governorate the form chose, or (when omitted) the one of the chosen Area. */
const withGovernorate = <T extends MerchantUpdate>(areas: ServiceArea[], input: T) => ({
  ...input,
  governorateId: input.governorateId ?? areas.find((a) => a.id === input.areaId)?.governorateId ?? null,
});
export type CaptainInput = Pick<Captain, 'fullName' | 'phone' | 'username'> & { password: string };
/**
 * Ordinary profile edit (owner request 2026-12-02): name, phone and username only. The password is
 * never loaded into or sent by this form; changing it is the separate, audited reset action.
 */
export type CaptainProfileInput = Pick<Captain, 'fullName' | 'phone' | 'username'>;

export { DEMO_ADMIN };

const normalizeName = normalizeAreaName;

/**
 * Account credentials for Merchants and Captains: username syntax, the new-password rules
 * (D-P53) and one global username namespace (Admin, Merchants, Captains; case-insensitive, outer
 * spaces ignored). Runs inside the store's single update, so check-and-create cannot interleave
 * within this browser; cross-tab localStorage writes are last-write-wins (demo limit — production
 * needs a unique index on the canonical username).
 */
function credentialsFailure(data: AppData, creds: { username: string; newPassword?: string }, exceptId?: ID): Failure | null {
  if (!isValidUsername(creds.username)) return fail(USERNAME_INVALID, { code: 'username_invalid' });
  if (isUsernameTaken(data, creds.username, exceptId)) return fail(USERNAME_TAKEN, { code: 'username_taken' });
  // Only a password being set is checked; an account's existing one may predate the rules.
  const passwordError = creds.newPassword === undefined ? undefined : newPasswordError(creds.newPassword, creds.username);
  if (passwordError) return fail(passwordError, { code: creds.newPassword ? 'password_policy' : 'password_required' });
  return null;
}

/** An existing zone with the same name/alias, if any (no duplicate zones — Spec §4). */
/**
 * Same normalized name or alias among siblings — same governorate and same parent (owner 2026-12-02,
 * D-A95). Area names are not unique country-wide; equal names in another governorate or under
 * another parent are allowed. Existing duplicates from before are reported, never merged.
 */
function duplicateZone(data: AppData, input: ZoneInput, exceptId?: ID): ServiceArea | undefined {
  const names = [input.name, ...input.aliases].map(normalizeName).filter(Boolean);
  const parentId = input.parentId ?? null;
  return data.areas.find(
    (a) => a.id !== exceptId && a.governorateId === input.governorateId && (a.parentId ?? null) === parentId && [a.name, ...a.aliases].map(normalizeName).some((n) => names.includes(n)),
  );
}

/** Resolves a sub-area's parent and inherits its location; an error string when invalid. */
function zoneParent(data: AppData, input: ZoneInput): { parent: ServiceArea | null } | string {
  if (!input.parentId) return { parent: null };
  const parent = data.areas.find((a) => a.id === input.parentId);
  if (!parent) return 'المنطقة الأم غير موجودة';
  if (parent.parentId) return 'لا يمكن إضافة تفرع داخل تفرع — اختر منطقة رئيسية';
  return { parent };
}

/**
 * One cancellation path for Merchant and Admin: withdraws open offers, ends an unstarted scheduled
 * commitment, records who cancelled and why. There is no hold to release and no automatic fine or
 * debit — an undelivered order never had a wallet effect. The Captain (if any) is freed because a
 * cancelled order is no longer an active delivery; `captainId` stays as history.
 */
function cancelInDraft(d: AppData, order: DeliveryOrder, actor: ActorRef, by: 'merchant' | 'admin', now: number, note: string) {
  withdrawPendingOffers(d, order.id, now);
  if (order.scheduledCommitment && !order.scheduledCommitment.activatedAt && !order.scheduledCommitment.endedAt) order.scheduledCommitment.endedAt = now;
  order.cancelledAt = now;
  order.cancelledBy = by;
  transition(order, 'cancelled', actor, now, note);
  pushAlert(d, 'cancelled', `تم إلغاء الطلب ${order.reference}${by === 'merchant' ? ' من التاجر' : ''}`, now, order.id);
}

interface Actions {
  resetDemo: () => void;
  authenticate: (username: string, password: string) => Result<Session>;
  /** Presenter entry from the demo accounts panel: opens an existing demo account without a password. */
  enterDemoAccount: (account: Session) => Result<Session>;
  tick: (now: number) => void;

  createMerchant: (input: MerchantInput) => Result<ID>;
  updateMerchant: (id: ID, input: MerchantUpdate) => Result;
  setMerchantStatus: (id: ID, active: boolean) => Result;

  createCaptain: (input: CaptainInput) => Result<ID>;
  /** Demo stand-in for the Captain app's registration request (presenter tool; D-A103 demo, D-A115). */
  submitCaptainRegistration: (input: CaptainInput) => Result<ID>;
  /** Admin decision on a demo registration: approve creates the Captain, reject creates nothing. A repeat changes nothing. */
  decideCaptainRegistration: (id: ID, decision: 'approve' | 'reject') => Result<{ changed: boolean; captainId?: ID }>;
  updateCaptain: (id: ID, input: CaptainProfileInput) => Result;
  setCaptainStatus: (id: ID, active: boolean) => Result;
  rateCaptain: (id: ID, rating: number | undefined, notes: string) => Result;

  createZone: (input: ZoneInput) => Result<ID>;
  updateZone: (id: ID, patch: Partial<Omit<ZoneInput, 'parentId'>>) => Result;
  importAreas: (input: AreaImportInput) => Result<{ created: number; skipped: number }>;
  /**
   * Commits a reviewed «حزمة مناطق». Re-plans against the current catalogue inside the same update:
   * any error, or an outcome different from the confirmed `expectedFingerprint`, writes nothing and
   * returns code `invalid` / `plan_changed` so the review is shown again. All-or-nothing.
   */
  createAreaBundle: (draft: BundleDraft, expectedFingerprint: string) => Result<{ createdRoots: number; createdChildren: number; reused: number; createdIds: ID[] }>;
  setMerchantCoverage: (merchantId: ID, areaIds: ID[], enabled: boolean) => Result<{ changed: number }>;
  setServiceAreaStatus: (id: ID, active: boolean) => Result;

  createRoute: (input: RouteInput) => Result<ID>;
  removeRoute: (id: ID) => Result;

  setMerchantAreaPrice: (merchantId: ID, areaId: ID, price: Money | null) => Result;
  setMerchantAreaPriceStatus: (merchantId: ID, areaId: ID, active: boolean) => Result;
  copyMerchantPricing: (sourceId: ID, targetId: ID, mode: PricingCopyMode) => Result<{ changed: number }>;

  /** `operationId` is created once per top-up dialog; retrying it never credits twice. */
  rechargeWallet: (captainId: ID, amount: Money, operationId: string) => Result<{ duplicate: boolean }>;
  /** Admin manual debit (D-A109/D-A110): positive `amount`, required audit reason; may go below zero; retry-safe per `operationId`. */
  debitWallet: (captainId: ID, amount: Money, reason: string, operationId: string) => Result<{ duplicate: boolean }>;
  setCommissionRate: (bp: number) => Result;
  resetAccountPassword: (target: PasswordResetTarget, temporaryPassword: string) => Result<{ name: string; username: string }>;

  createOrder: (merchantId: ID, input: CreateOrderInput) => Result<{ id: ID; reference: string }>;
  /** Demo «طلب كابتن خارجي» (D-A114): same pricing and dispatch as `createOrder`, origin `admin_external`. */
  createExternalOrder: (merchantId: ID, input: ExternalOrderInput) => Result<{ id: ID; reference: string }>;
  setPublicBroadcast: (enabled: boolean) => Result;
  dispatchPublic: (orderId: ID) => Result;
  assignPrivate: (orderId: ID, captainId: ID) => Result;
  /** Admin cancellation across stages (owner 2026-12-02); a delivered order is refused (settlement open). */
  cancelOrder: (orderId: ID, reason: string) => Result;
  /** Merchant cancels its own order only before the Captain's first arrival at the shop. */
  merchantCancelOrder: (merchantId: ID, orderId: ID, reason: string) => Result;
  /** Admin confirms a scheduled order's future commitment for one Captain (no Captain acceptance step). */
  confirmScheduledCommitment: (orderId: ID, captainId: ID) => Result;
  /** Captain starts a confirmed scheduled commitment → one active delivery in `heading_to_pickup`. */
  startScheduledPickup: (orderId: ID, captainId: ID) => Result;

  setCaptainAvailability: (captainId: ID, available: boolean) => Result;
  acceptOffer: (offerId: ID, captainId: ID) => Result;
  /** «وصلت للمتجر»: records the first arrival time once; repeating it returns the same result. */
  arriveAtPickup: (orderId: ID, captainId: ID) => Result<{ arrivedAt: number; repeated: boolean }>;
  advanceDelivery: (orderId: ID, captainId: ID) => Result<OrderStatus>;

  saveSupportContact: (contact: Omit<SupportContact, 'id' | 'order'> & { id?: ID }) => Result;
  removeSupportContact: (id: ID) => void;
  moveSupportContact: (id: ID, direction: -1 | 1) => void;

  markAlertsRead: () => void;

  // Demo-only controls (SRS §19.8)
  updateDemoSettings: (patch: Partial<DemoSettings>) => void;
  setGpsSignal: (captainId: ID, signal: 'ok' | 'lost') => void;
  setCaptainDemoLocation: (captainId: ID, position: LatLng) => Result;
}

export type AppState = AppData & Actions;

export const createApplicationStore = (createSeedData: () => AppData, repository: AppRepository) => createStore<AppState>()(
    (setState, get) => {
      // Passwords typed in the demo: in memory only, never part of the state or the saved data.
      const credentials = createDemoCredentials();
      // Persist the complete next snapshot before notifying any subscriber. Failure leaves memory unchanged.
      const set = (recipe: (draft: AppState) => void | Partial<AppState>) => {
        const next = produce(get(), (draft) => { const patch = recipe(draft); if (patch) Object.assign(draft, patch); });
        if (next === get()) return;
        repository.save(next);
        setState(next, true);
      };
      /** Runs a mutation and returns its result (immer draft inside). */
      const run = <T,>(fn: (d: AppData, now: number) => Result<T>): Result<T> => {
        let result: Result<T> = fail('لم يتم تنفيذ العملية');
        try {
          set((draft) => {
            result = fn(draft as unknown as AppData, Date.now());
          });
        } catch { return fail('تعذّر حفظ البيانات. لم يُطبَّق أي تغيير، حاول مرة أخرى.'); } finally { credentials.prune(get()); }
        return result;
      };

      return {
        ...(repository.load() ?? createSeedData()),

        resetDemo: () => { set(() => ({ ...createSeedData() })); credentials.prune(get()); },

        // Demo authentication only — production uses a real identity provider.
        authenticate: (username, password) => {
          const d = get();
          const u = canonicalUsername(username);
          if (u === DEMO_ADMIN.username && password === DEMO_ADMIN.password) return ok<Session>({ role: 'admin', id: 'admin' });
          const m = d.merchants.find((x) => canonicalUsername(x.username) === u && credentials.matches(x.credentialRef, password));
          if (m) return ok<Session>({ role: 'merchant', id: m.id });
          const c = d.captains.find((x) => canonicalUsername(x.username) === u && credentials.matches(x.credentialRef, password));
          if (c) return ok<Session>({ role: 'captain', id: c.id });
          return fail('اسم المستخدم أو كلمة المرور غير صحيحة');
        },
        enterDemoAccount: (account) => {
          const { merchants, captains } = get();
          const known = account.role === 'admin' || (account.role === 'merchant' ? merchants : captains).some((x) => x.id === account.id);
          return known ? ok(account) : fail('الحساب غير موجود');
        },

        // A failed save (storage full or unavailable) must not throw from the 1-second timer: the
        // in-memory state stays as it was and the next tick simply tries again.
        tick: (now) => {
          try { set((d) => {
            // 1. Expire offers whose response window has passed.
            const expiredOrders = new Set<ID>();
            for (const offer of d.offers) {
              if (offer.status === 'pending' && offer.expiresAt <= now) {
                offer.status = 'expired';
                offer.respondedAt = now;
                expiredOrders.add(offer.orderId);
              }
            }
            expiredOrders.forEach((orderId) => afterOfferResolved(d as AppData, orderId, now, 'expired'));

            // 2. Simulated active-delivery GPS (tracking only during an active delivery — SRS §6.8).
            for (const order of d.orders) {
              if (!isActiveDelivery(order.status) || !order.captainId) continue;
              const captain = d.captains.find((c) => c.id === order.captainId);
              if (!captain?.lastLocation) continue;
              const loc = captain.lastLocation;
              if (captain.gpsSignal === 'lost') {
                const staleMs = d.demo.staleAfterSec * 1000;
                if (!order.gpsStaleAlerted && now - loc.recordedAt > staleMs) {
                  order.gpsStaleAlerted = true;
                  pushAlert(d as AppData, 'gps_stale', `انقطع تحديث موقع الكابتن ${captain.fullName} أثناء الطلب ${order.reference}`, now, order.id);
                }
                continue;
              }
              const target =
                order.status === 'accepted' || order.status === 'heading_to_pickup' ? order.pickup.position : order.destination.position;
              const moving = !!target && (order.status === 'heading_to_pickup' || order.status === 'on_the_way');
              const stepSec = Math.min(5, Math.max(0, (now - loc.recordedAt) / 1000));
              const position = moving ? moveTowards(loc.position, target!, d.demo.simSpeedMps * stepSec) : loc.position;
              const shouldUpdate =
                moving
                  ? haversineMeters(position, loc.position) > 0.5 || now - loc.recordedAt > 5000
                  : now - loc.recordedAt > 5000;
              if (shouldUpdate || loc.activeOrderId !== order.id || loc.source !== 'trip_simulated') {
                captain.lastLocation = { position, recordedAt: now, source: 'trip_simulated', activeOrderId: order.id };
                order.gpsStaleAlerted = false;
              }
            }

            // 3. Simulated 60-second location reports from Available Captains without a delivery.
            reportIdleLocations(d as AppData, now);
          }); } catch { /* keep the last good state */ }
        },

        // ----- Merchants -----
        createMerchant: (raw) =>
          run((d, now) => {
            const input = withGovernorate(d.areas, raw);
            if (!input.businessName.trim()) return fail('اسم النشاط التجاري مطلوب');
            if (!isMerchantCategory(input.category)) return fail('اختر فئة النشاط التجاري');
            if (!isValidPhone(input.phone)) return fail(PHONE_ERROR);
            const locErr = pickupLocationError(d.areas, input);
            if (locErr) return fail(locErr);
            const credErr = credentialsFailure(d, { username: input.username, newPassword: input.password });
            if (credErr) return credErr;
            const id = uid('m');
            const { governorateId: _governorate, cityId: _legacyCity, password, ...fields } = input as typeof input & { cityId?: unknown };
            d.merchants.push({ ...fields, credentialRef: credentials.issue(password), username: normalizeUsername(input.username), address: pickupAddressLabel(d.areas, undefined, input), phone: normalizePhone(input.phone), id, status: 'active', createdAt: now });
            return ok(id);
          }),
        updateMerchant: (id, raw) =>
          run((d) => {
            const input = withGovernorate(d.areas, raw);
            const m = d.merchants.find((x) => x.id === id);
            if (!m) return fail('التاجر غير موجود');
            if (!input.businessName.trim()) return fail('اسم النشاط التجاري مطلوب');
            if (!isMerchantCategory(input.category)) return fail('اختر فئة النشاط التجاري');
            if (!isValidPhone(input.phone)) return fail(PHONE_ERROR);
            if (!isUnchangedLegacyLocation(m, input)) {
              const locErr = pickupLocationError(d.areas, input);
              if (locErr) return fail(locErr);
            }
            // Omitted: the current password stays exactly as it is.
            const credErr = credentialsFailure(d, { username: input.username, newPassword: input.password }, id);
            if (credErr) return credErr;
            const { governorateId: _governorate, cityId: _legacyCity, password, ...fields } = input as typeof input & { cityId?: unknown };
            const credentialRef = password === undefined ? m.credentialRef : credentials.issue(password);
            Object.assign(m, { ...fields, credentialRef, username: normalizeUsername(input.username), address: pickupAddressLabel(d.areas, m, input), phone: normalizePhone(input.phone) });
            return done;
          }),
        setMerchantStatus: (id, active) =>
          run((d) => {
            const m = d.merchants.find((x) => x.id === id);
            if (!m) return fail('التاجر غير موجود');
            m.status = active ? 'active' : 'inactive';
            return done;
          }),

        // ----- Captains -----
        createCaptain: (input) =>
          run((d, now) => {
            if (!input.fullName.trim()) return fail('اسم الكابتن مطلوب');
            if (!input.phone.trim()) return fail('رقم هاتف الكابتن مطلوب');
            if (!isValidPhone(input.phone)) return fail(PHONE_ERROR);
            const credErr = credentialsFailure(d, { username: input.username, newPassword: input.password });
            if (credErr) return credErr;
            const id = uid('c');
            d.captains.push({ captainNumber: nextCaptainNumber(d.captains), fullName: input.fullName, username: normalizeUsername(input.username), credentialRef: credentials.issue(input.password), phone: normalizePhone(input.phone), id, status: 'active', availability: 'offline', gpsSignal: 'ok', createdAt: now });
            return ok(id);
          }),
        submitCaptainRegistration: (input) =>
          run((d, now) => {
            if (!input.fullName.trim()) return fail('اسم الكابتن مطلوب');
            if (!isValidPhone(input.phone)) return fail(PHONE_ERROR);
            const credErr = credentialsFailure(d, { username: input.username, newPassword: input.password });
            if (credErr) return credErr;
            const key = canonicalUsername(input.username);
            if (d.registrationRequests.some((r) => r.status === 'pending' && canonicalUsername(r.username) === key)) return fail(USERNAME_TAKEN, { code: 'username_taken' });
            const id = uid('reg');
            d.registrationRequests.unshift({ id, fullName: input.fullName.trim(), phone: normalizePhone(input.phone), username: normalizeUsername(input.username), credentialRef: credentials.issue(input.password), status: 'pending', submittedAt: now });
            return ok(id);
          }),
        decideCaptainRegistration: (id, decision) =>
          run((d, now): Result<{ changed: boolean; captainId?: ID }> => {
            const request = d.registrationRequests.find((r) => r.id === id);
            if (!request) return fail('طلب التسجيل غير موجود');
            if (request.status !== 'pending') {
              const same = (decision === 'approve') === (request.status === 'approved');
              return same ? ok({ changed: false, captainId: request.captainId }) : fail(`تم ${request.status === 'approved' ? 'قبول' : 'رفض'} هذا الطلب مسبقاً`, { code: 'already_decided' });
            }
            if (decision === 'reject') {
              delete request.credentialRef;
              Object.assign(request, { status: 'rejected', decidedAt: now });
              return ok({ changed: true });
            }
            const credErr = credentialsFailure(d, { username: request.username });
            if (credErr) return credErr;
            const captainId = uid('c');
            d.captains.push({ captainNumber: nextCaptainNumber(d.captains), fullName: request.fullName, phone: request.phone, username: request.username, credentialRef: request.credentialRef, id: captainId, status: 'active', availability: 'offline', gpsSignal: 'ok', createdAt: now });
            delete request.credentialRef; // the account owns it from here
            Object.assign(request, { status: 'approved', decidedAt: now, captainId });
            return ok({ changed: true, captainId });
          }),
        updateCaptain: (id, input) =>
          run((d) => {
            const c = d.captains.find((x) => x.id === id);
            if (!c) return fail('الكابتن غير موجود');
            if (!input.fullName.trim() || !input.phone.trim()) return fail('الاسم ورقم الهاتف مطلوبان');
            if (!isValidPhone(input.phone)) return fail(PHONE_ERROR);
            // Same username rules as create; the current password is left exactly as it is.
            if (!isValidUsername(input.username)) return fail(USERNAME_INVALID, { code: 'username_invalid' });
            if (isUsernameTaken(d, input.username, id)) return fail(USERNAME_TAKEN, { code: 'username_taken' });
            c.fullName = input.fullName;
            c.phone = normalizePhone(input.phone);
            c.username = normalizeUsername(input.username);
            return done;
          }),
        setCaptainStatus: (id, active) =>
          run((d, now) => {
            const c = d.captains.find((x) => x.id === id);
            if (!c) return fail('الكابتن غير موجود');
            if (!active && captainActiveOrder(d, id)) return fail('لا يمكن إيقاف كابتن لديه توصيل نشط');
            c.status = active ? 'active' : 'inactive';
            if (!active) {
              c.availability = 'offline';
              const affected = d.offers.filter((o) => o.captainId === id && o.status === 'pending');
              affected.forEach((o) => {
                o.status = 'withdrawn';
                o.respondedAt = now;
              });
              affected.forEach((o) => afterOfferResolved(d, o.orderId, now, 'withdrawn'));
            }
            return done;
          }),
        rateCaptain: (id, rating, notes) =>
          run((d, now) => {
            const c = d.captains.find((x) => x.id === id);
            if (!c) return fail('الكابتن غير موجود');
            if (rating !== undefined && !(Number.isFinite(rating) && rating >= 0 && rating <= 5)) return fail('التقييم يجب أن يكون بين 0 و5');
            const previous = c.rating;
            const previousNotes = c.adminNotes;
            const nextNotes = notes.trim() || undefined;
            // Rating metadata describes the last real rating change; a notes-only edit never touches it.
            if (previous !== rating) {
              c.rating = rating;
              c.ratedAt = rating === undefined ? undefined : now;
              c.ratedBy = rating === undefined ? undefined : ADMIN_ACTOR.name;
              d.adminAudit.unshift({ id: uid('au'), kind: 'captain_rating', targetId: c.id, targetName: c.fullName, previous, next: rating, actor: ADMIN_ACTOR, at: now });
            }
            if (previousNotes !== nextNotes) {
              c.adminNotes = nextNotes;
              // The fact that notes changed is audited; their text is never copied.
              d.adminAudit.unshift({ id: uid('au'), kind: 'captain_notes', targetId: c.id, targetName: c.fullName, actor: ADMIN_ACTOR, at: now });
            }
            return done;
          }),

        // ----- Service areas -----
        createZone: (raw) =>
          run((d, now) => {
            const parentCheck = zoneParent(d, raw);
            if (typeof parentCheck === 'string') return fail(parentCheck);
            const { parent } = parentCheck;
            const input = parent ? { ...raw, governorateId: parent.governorateId } : raw;
            if (!isGovernorateId(input.governorateId)) return fail('اختر المحافظة أولاً');
            if (!input.name.trim()) return fail(parent ? 'اسم التفرع مطلوب' : 'اسم المنطقة مطلوب');
            const aliases = input.aliases.map((a) => a.trim()).filter(Boolean);
            const dup = duplicateZone(d, { ...input, aliases });
            if (dup) return fail(`يوجد ${parent ? 'تفرع' : 'منطقة'} بنفس الاسم أو الاسم البديل في نفس المكان: «${dup.name}»`);
            const id = uid('a');
            d.areas.push({ id, governorateId: input.governorateId, parentId: parent?.id ?? null, name: input.name.trim(), aliases, notes: input.notes?.trim() || undefined, polygon: [], status: 'active', createdAt: now, updatedAt: now });
            return ok(id);
          }),
        updateZone: (id, patch) =>
          run((d, now) => {
            const a = d.areas.find((x) => x.id === id);
            if (!a) return fail('المنطقة غير موجودة');
            if (patch.name !== undefined && !patch.name.trim()) return fail('اسم المنطقة مطلوب');
            const moving = patch.governorateId !== undefined && patch.governorateId !== a.governorateId;
            if (a.parentId && moving) return fail('التفرع يتبع محافظة منطقته الأم');
            if (patch.governorateId !== undefined && !isGovernorateId(patch.governorateId)) return fail('اختر المحافظة');
            if (moving && d.areas.some((x) => x.parentId === id)) return fail('لا يمكن نقل منطقة لها تفرعات إلى محافظة أخرى');
            if (moving && d.merchants.some((m) => m.areaId === id)) return fail('لا يمكن نقل منطقة مرتبطة بمواقع تجار إلى محافظة أخرى');
            if (patch.governorateId && patch.governorateId !== a.governorateId && d.routes.some((r) => r.originAreaId === id || r.destinationAreaId === id)) {
              return fail('لا يمكن نقل منطقة مرتبطة بمسارات توصيل إلى محافظة أخرى — احذف مساراتها أولاً');
            }
            const next: ZoneInput = { governorateId: patch.governorateId ?? a.governorateId, parentId: a.parentId, name: patch.name ?? a.name, aliases: (patch.aliases ?? a.aliases).map((x) => x.trim()).filter(Boolean) };
            const dup = duplicateZone(d, next, id);
            if (dup) return fail(`توجد منطقة بنفس الاسم أو الاسم البديل: «${dup.name}»`);
            a.governorateId = next.governorateId;
            a.name = next.name.trim();
            a.aliases = next.aliases;
            if (patch.notes !== undefined) a.notes = patch.notes.trim() || undefined;
            a.updatedAt = now;
            return done;
          }),
        setServiceAreaStatus: (id, active) =>
          run((d, now) => {
            const a = d.areas.find((x) => x.id === id);
            if (!a) return fail('المنطقة غير موجودة');
            a.status = active ? 'active' : 'inactive';
            a.updatedAt = now;
            return done;
          }),

        // Bulk catalogue entry from typed names (CR v1.4 §1.2). Existing names are skipped, never duplicated.
        importAreas: ({ governorateId, lines }) =>
          run((d, now) => {
            if (!isGovernorateId(governorateId)) return fail('اختر المحافظة أولاً');
            const rows = lines.split('\n').map((l) => l.split(/\s*[/›>]\s*/).map((x) => x.trim()).filter(Boolean)).filter((r) => r.length > 0);
            if (rows.length === 0) return fail('اكتب اسم منطقة واحدة على الأقل');
            if (rows.some((r) => r.length > 2)) return fail('مستويان كحد أقصى في السطر: «منطقة» أو «منطقة / تفرع»');
            let created = 0;
            let skipped = 0;
            const ensure = (name: string, parentId: ID | null): ID => {
              const existing = duplicateZone(d, { governorateId, parentId, name, aliases: [] });
              if (existing) { skipped++; return existing.id; }
              const id = uid('a');
              d.areas.push({ id, governorateId, parentId, name, aliases: [], polygon: [], status: 'active', createdAt: now, updatedAt: now });
              created++;
              return id;
            };
            for (const [areaName, subName] of rows) {
              const areaId = ensure(areaName, null);
              if (subName) ensure(subName, areaId);
            }
            return ok({ created, skipped });
          }),

        createAreaBundle: (draft, expectedFingerprint) =>
          run((d, now) => {
            const plan = planAreaBundle(d.areas, draft, isGovernorateId);
            if (plan.errors > 0) return fail('راجع الأخطاء في الحزمة قبل الإنشاء', { code: 'invalid' });
            if (plan.newRoots + plan.newChildren === 0) return fail('كل ما في الحزمة موجود مسبقاً — لا يوجد ما يُنشأ', { code: 'invalid' });
            if (plan.fingerprint !== expectedFingerprint) return fail('تغيّرت المناطق منذ المراجعة — راجع الملخص المحدّث ثم أكّد مجدداً', { code: 'plan_changed' });
            const createdIds: ID[] = [];
            const add = (name: string, aliases: string[], notes: string | undefined, parentId: ID | null) => {
              const id = uid('a');
              d.areas.push({ id, governorateId: draft.governorateId, parentId, name, aliases, notes, polygon: [], status: 'active', createdAt: now, updatedAt: now });
              createdIds.push(id);
              return id;
            };
            for (const root of plan.roots) {
              const rootId = root.existingId ?? add(root.name, root.aliases, root.notes, null);
              for (const child of root.children) if (child.status === 'new') add(child.name, child.aliases, child.notes, rootId);
            }
            d.adminAudit.unshift({ id: uid('au'), kind: 'area_bundle', governorateId: draft.governorateId, createdRoots: plan.newRoots, createdChildren: plan.newChildren, reused: plan.reused, actor: ADMIN_ACTOR, at: now });
            return ok({ createdRoots: plan.newRoots, createdChildren: plan.newChildren, reused: plan.reused, createdIds });
          }),

        // Coverage is separate from price: enabling a destination never invents a fee (CR v1.4 §2).
        setMerchantCoverage: (merchantId, areaIds, enabled) =>
          run((d, now) => {
            if (!d.merchants.some((m) => m.id === merchantId)) return fail('التاجر غير موجود');
            const unique = [...new Set(areaIds)];
            if (unique.some((id) => !d.areas.some((a) => a.id === id))) return fail('منطقة غير موجودة');
            let changed = 0;
            if (enabled) {
              const inactive = unique.filter((id) => !isDestinationActive(d.areas.find((a) => a.id === id)!, d.areas));
              if (inactive.length) return fail('لا يمكن تفعيل منطقة متوقفة للتاجر');
              for (const areaId of unique) {
                if (d.coverage.some((c) => c.merchantId === merchantId && c.areaId === areaId)) continue;
                d.coverage.push({ merchantId, areaId, enabledAt: now });
                changed++;
              }
            } else {
              const before = d.coverage.length;
              d.coverage = d.coverage.filter((c) => !(c.merchantId === merchantId && unique.includes(c.areaId)));
              changed = before - d.coverage.length;
            }
            return ok({ changed });
          }),

        // ----- Delivery routes (origin → destination; availability record only, no pricing effect) -----
        createRoute: (input) =>
          run((d, now) => {
            if (!isGovernorateId(input.governorateId)) return fail('اختر المحافظة أولاً');
            const origin = d.areas.find((a) => a.id === input.originAreaId);
            const destination = d.areas.find((a) => a.id === input.destinationAreaId);
            if (!origin) return fail('اختر منطقة الانطلاق');
            if (!destination) return fail('اختر منطقة الوصول');
            if (origin.governorateId !== input.governorateId || destination.governorateId !== input.governorateId) {
              return fail('المنطقتان يجب أن تكونا ضمن المحافظة المختارة');
            }
            if (origin.id === destination.id) return fail('اختر منطقة وصول مختلفة عن منطقة الانطلاق');
            if (d.routes.some((r) => r.originAreaId === origin.id && r.destinationAreaId === destination.id)) {
              return fail(`المسار من «${origin.name}» إلى «${destination.name}» موجود مسبقاً`);
            }
            const id = uid('rt');
            d.routes.push({ id, governorateId: input.governorateId, originAreaId: origin.id, destinationAreaId: destination.id, status: 'active', createdAt: now });
            return ok(id);
          }),
        removeRoute: (id) =>
          run((d) => {
            const i = d.routes.findIndex((r) => r.id === id);
            if (i < 0) return fail('المسار غير موجود');
            d.routes.splice(i, 1);
            return done;
          }),

        // ----- Pricing -----
        setMerchantAreaPrice: (merchantId, areaId, price) =>
          run((d, now) => {
            const idx = d.prices.findIndex((p) => p.merchantId === merchantId && p.areaId === areaId);
            if (price === null) {
              if (idx >= 0) d.prices.splice(idx, 1);
              return done;
            }
            // Zero (free delivery) is not an approved business case (Spec §5).
            if (!Number.isInteger(price) || price <= 0) return fail('أدخل رسوم توصيل صالحة أكبر من صفر');
            if (!d.merchants.some((m) => m.id === merchantId)) return fail('التاجر غير موجود');
            if (!d.areas.some((a) => a.id === areaId)) return fail('المنطقة غير موجودة');
            if (idx >= 0) {
              Object.assign(d.prices[idx], { price, updatedAt: now, updatedBy: ADMIN_ACTOR.name });
            } else {
              d.prices.push({ id: uid('pr'), merchantId, areaId, price, status: 'active', updatedAt: now, updatedBy: ADMIN_ACTOR.name });
            }
            return done;
          }),
        setMerchantAreaPriceStatus: (merchantId, areaId, active) =>
          run((d, now) => {
            const p = d.prices.find((x) => x.merchantId === merchantId && x.areaId === areaId);
            if (!p) return fail('لا يوجد سعر لهذه المنطقة');
            if (active && !(p.price > 0)) return fail('لا يمكن تفعيل منطقة بدون رسوم توصيل صالحة');
            p.status = active ? 'active' : 'inactive';
            p.updatedAt = now;
            p.updatedBy = ADMIN_ACTOR.name;
            return done;
          }),

        // Applied in one store update: all rows change together or none do. Re-running changes nothing new.
        copyMerchantPricing: (sourceId, targetId, mode) =>
          run((d, now) => {
            if (sourceId === targetId) return fail('لا يمكن نسخ تسعيرة المتجر إلى نفسه');
            if (!d.merchants.some((m) => m.id === sourceId) || !d.merchants.some((m) => m.id === targetId)) return fail('التاجر غير موجود');
            const preview = previewPricingCopy(d, sourceId, targetId, mode);
            const rows = preview.rows.filter((r) => r.action === 'add' || r.action === 'update');
            if (rows.some((r) => !Number.isInteger(r.sourcePrice) || r.sourcePrice <= 0)) return fail('توجد رسوم غير صالحة لدى المتجر المصدر');
            if (rows.length === 0) return ok({ changed: 0 });
            for (const r of rows) {
              const existing = d.prices.find((p) => p.merchantId === targetId && p.areaId === r.areaId);
              if (existing) Object.assign(existing, { price: r.sourcePrice, updatedAt: now, updatedBy: ADMIN_ACTOR.name });
              else d.prices.push({ id: uid('pr'), merchantId: targetId, areaId: r.areaId, price: r.sourcePrice, status: 'active', updatedAt: now, updatedBy: ADMIN_ACTOR.name });
            }
            d.pricingAudit.unshift({
              id: uid('pa'),
              sourceMerchantId: sourceId,
              targetMerchantId: targetId,
              mode,
              changes: rows.map((r) => ({ areaId: r.areaId, previous: r.targetPrice, next: r.sourcePrice })),
              actor: ADMIN_ACTOR.name,
              at: now,
            });
            return ok({ changed: rows.length });
          }),

        // ----- Wallet, commission and accounts (Admin only; demo ledger — see walletLedger.ts) -----
        rechargeWallet: (captainId, amount, operationId) => run((d, now) => rechargeCaptainWallet(d, now, captainId, amount, operationId)),
        debitWallet: (captainId, amount, reason, operationId) => run((d, now) => debitCaptainWallet(d, now, captainId, amount, reason, operationId)),
        setCommissionRate: (bp) => run((d, now) => updateCommissionRate(d, now, bp)),
        resetAccountPassword: (target, temporaryPassword) => run((d, now) => resetAccountPassword(d, now, target, temporaryPassword, credentials)),

        // ----- Orders & dispatch -----
        createOrder: (merchantId, input) =>
          run((d, now) => {
            const m = d.merchants.find((x) => x.id === merchantId);
            if (!m) return fail('حساب التاجر غير موجود');
            if (m.status !== 'active') return fail('حساب التاجر غير مفعّل — تواصل مع إدارة شهم');
            // Customer phone is optional (owner decision, 2026-11-15); a supplied one must be 10 digits.
            if (!isValidOptionalPhone(input.customerPhone)) return fail(CUSTOMER_PHONE_ERROR);
            if (!isValidOrderTotal(input.orderTotal)) return fail(ORDER_TOTAL_ERROR, { code: 'invalid_total' });
            const requestType: RequestType = input.requestType ?? 'immediate';
            if (requestType === 'scheduled') {
              const at = input.scheduledPickupAt;
              if (at === undefined || !Number.isFinite(at)) return fail('حدّد تاريخ ووقت وصول الكابتن إلى المتجر', { code: 'no_schedule' });
              if (at <= now) return fail('وقت الاستلام المطلوب يجب أن يكون في المستقبل', { code: 'schedule_past' });
            }
            if (!input.areaId) return fail(AREA_REQUIRED, { code: 'no_area' });
            // Read the current fee for Merchant + chosen area at confirmation (Spec §8, §10).
            const resolution = resolveZoneFee(d, merchantId, input.areaId);
            if (resolution.kind !== 'ok') return fail(AREA_UNAVAILABLE, { code: resolution.kind });
            if (input.expectedFee !== undefined && input.expectedFee !== resolution.price) {
              return fail(`تغيّرت رسوم التوصيل لهذه المنطقة إلى ${formatMoney(resolution.price)}. راجع الرسوم الجديدة وأكّد مرة أخرى.`, {
                code: 'fee_changed',
                currentFee: resolution.price,
              });
            }
            const reference = `SH-${++d.seq}`;
            const zone = resolution.area;
            const order: DeliveryOrder = {
              id: uid('o'),
              reference,
              merchantId,
              pickup: { position: m.pickup, address: m.address },
              customerPhone: input.customerPhone?.trim() ? normalizePhone(input.customerPhone) : undefined,
              customerName: input.customerName?.trim() || undefined,
              deliveryInstructions: input.deliveryNotes?.trim() || undefined,
              destination: {
                // Area only: no customer coordinates in V1 (D-A88). Older orders keep any pin they had.
                label: `منطقة ${zone.name}`,
                address: `${zone.name}، ${governorateName(zone.governorateId)}`,
              },
              areaId: zone.id,
              areaName: zone.name,
              mealValue: input.orderTotal,
              requestType,
              scheduledPickupAt: requestType === 'scheduled' ? input.scheduledPickupAt : undefined,
              queueReason: requestType === 'scheduled' ? 'طلب مؤجل — بانتظار تنسيق الإدارة' : undefined,
              deliveryPrice: resolution.price,
              pricingSnapshotAt: now,
              dispatchRound: 0,
              status: 'pending_dispatch',
              createdAt: now,
              updatedAt: now,
              history: [{ to: 'pending_dispatch', actor: merchantActor(m), at: now, note: requestType === 'scheduled' ? 'تم إنشاء طلب مؤجل — يُسند يدوياً من الإدارة' : 'تم إنشاء الطلب' }],
            };
            d.orders.unshift(order);
            pushAlert(d, 'new_order', `${requestType === 'scheduled' ? 'طلب مؤجل' : 'طلب جديد'} ${reference} من ${m.businessName} — ${zone.name}`, now, order.id);
            const draftOrder = d.orders[0];
            if (d.settings.publicBroadcast && isAutoDispatchEligible(draftOrder)) startPublicDispatch(d, draftOrder, SYSTEM_ACTOR, now);
            return ok({ id: order.id, reference });
          }),

        createExternalOrder: (merchantId, input) =>
          run((d, now) => {
            const m = d.merchants.find((x) => x.id === merchantId);
            if (!m) return fail('اختر التاجر.', { code: 'merchant_required' });
            if (m.status !== 'active') return fail('استقبال الطلبات موقوف لهذا التاجر', { code: 'merchant_inactive' });
            if (!isValidLatLng(m.pickup) || (m.pickup.lat === 0 && m.pickup.lng === 0)) return fail('نقطة الاستلام غير صالحة لهذا التاجر', { code: 'pickup_invalid' });
            const destinationError = externalDestinationError(input.destination, input.buildingDetails);
            if (destinationError) return fail(destinationError.message, { code: destinationError.field === 'destination' ? 'destination_point_invalid' : 'destination_address_invalid' });
            if (!input.areaId) return fail(AREA_REQUIRED, { code: 'no_area' });
            const resolution = resolveZoneFee(d, merchantId, input.areaId);
            if (resolution.kind !== 'ok') return fail(AREA_UNAVAILABLE, { code: resolution.kind });
            if (!input.zoneConfirmed) return fail('أكّد مراجعتك للمنطقة.', { code: 'zone_review_required' });
            if (!isValidOptionalPhone(input.customerPhone)) return fail(CUSTOMER_PHONE_ERROR, { code: 'customer_phone_invalid' });
            if (deliveryNotesTooLong(input.deliveryNotes)) return fail(DELIVERY_NOTES_TOO_LONG, { code: 'delivery_notes_too_long' });
            if (input.expectedFee !== undefined && input.expectedFee !== resolution.price) {
              return fail(`تغيّرت رسوم التوصيل لهذه المنطقة إلى ${formatMoney(resolution.price)}. راجع الرسوم الجديدة وأكّد مرة أخرى.`, { code: 'fee_changed', currentFee: resolution.price });
            }
            const destination = input.destination!;
            const reference = `SH-${++d.seq}`;
            const zone = resolution.area;
            const order: DeliveryOrder = {
              id: uid('o'),
              reference,
              merchantId,
              pickup: { position: m.pickup, address: m.address },
              customerPhone: input.customerPhone?.trim() ? normalizePhone(input.customerPhone) : undefined,
              deliveryInstructions: input.deliveryNotes?.trim() || undefined,
              destination: { label: `منطقة ${zone.name}`, address: `${zone.name}، ${governorateName(zone.governorateId)}` },
              origin: 'admin_external',
              externalDestination: {
                position: destination.position,
                address: destination.address.trim() || undefined,
                buildingDetails: input.buildingDetails.trim() || undefined,
                placeId: destination.placeId || undefined,
                zoneReviewedAt: now,
              },
              areaId: zone.id,
              areaName: zone.name,
              requestType: 'immediate',
              deliveryPrice: resolution.price,
              pricingSnapshotAt: now,
              dispatchRound: 0,
              status: 'pending_dispatch',
              createdAt: now,
              updatedAt: now,
              history: [{ to: 'pending_dispatch', actor: ADMIN_ACTOR, at: now, note: `طلب كابتن خارجي — أنشأته الإدارة نيابةً عن ${m.businessName}` }],
            };
            d.orders.unshift(order);
            pushAlert(d, 'new_order', `طلب خارجي ${reference} لـ ${m.businessName} — ${zone.name}`, now, order.id);
            const placed = d.orders[0];
            if (d.settings.publicBroadcast && isAutoDispatchEligible(placed)) startPublicDispatch(d, placed, SYSTEM_ACTOR, now);
            return ok({ id: order.id, reference });
          }),

        setPublicBroadcast: (enabled) =>
          run((d, now) => {
            if (d.settings.publicBroadcast === enabled) return done;
            d.settings.publicBroadcast = enabled;
            if (!enabled) {
              // Demo behaviour for outstanding public offers (O-032 open): withdraw and return to queue.
              for (const order of d.orders) {
                if (order.status !== 'awaiting_captain') continue;
                withdrawPendingOffers(d, order.id, now);
                order.queueReason = 'أُوقف البث العام';
                transition(order, 'pending_dispatch', ADMIN_ACTOR, now, 'أُوقف البث العام — سُحبت العروض وأُعيد الطلب إلى الطابور');
              }
            }
            pushAlert(d, 'broadcast', enabled ? 'تم تفعيل البث العام للطلبات' : 'تم إيقاف البث العام — الطلبات الجديدة تبقى في طابور الإدارة', now);
            return done;
          }),

        dispatchPublic: (orderId) =>
          run((d, now) => {
            if (!d.settings.publicBroadcast) return fail('البث العام متوقف — فعّله أولاً أو استخدم الإسناد الخاص');
            const order = d.orders.find((o) => o.id === orderId);
            if (!order) return fail('الطلب غير موجود');
            if (!isInQueue(order.status)) return fail(`لا يمكن نشر طلب حالته "${ORDER_STATUS_LABEL[order.status]}"`);
            if (!isAutoDispatchEligible(order)) return fail('الطلب المؤجل يُسند يدوياً فقط — استخدم الإسناد الخاص');
            startPublicDispatch(d, order, ADMIN_ACTOR, now);
            return done;
          }),

        assignPrivate: (orderId, captainId) =>
          run((d, now) => {
            const order = d.orders.find((o) => o.id === orderId);
            const captain = d.captains.find((c) => c.id === captainId);
            if (!order || !captain) return fail('الطلب أو الكابتن غير موجود');
            if (!isInQueue(order.status)) return fail(`لا يمكن إسناد طلب حالته "${ORDER_STATUS_LABEL[order.status]}"`);
            // Scheduled orders get an Admin-confirmed commitment instead: no second acceptance by the Captain.
            if (!isAutoDispatchEligible(order)) return fail('الطلب المؤجل يُثبَّت بالتزام من الإدارة — استخدم «تأكيد الالتزام»');
            const elig = captainEligibility(d, captain);
            if (!elig.eligible) return fail(`الكابتن غير مؤهل: ${describeReasons(elig.reasons)}`);
            order.dispatchRound += 1;
            order.dispatchMode = 'private';
            order.queueReason = undefined;
            const distanceMeters = captain.lastLocation ? haversineMeters(captain.lastLocation.position, order.pickup.position) : undefined;
            d.offers.push({
              id: uid('of'),
              orderId,
              captainId,
              mode: 'private',
              round: order.dispatchRound,
              status: 'pending',
              offeredAt: now,
              expiresAt: now + d.demo.offerTimeoutSec * 1000,
              distanceMeters,
            });
            transition(order, 'offered_privately', ADMIN_ACTOR, now, `عرض خاص للكابتن ${captain.fullName}`);
            return done;
          }),

        cancelOrder: (orderId, reason) =>
          run((d, now) => {
            const order = d.orders.find((o) => o.id === orderId);
            if (!order) return fail('الطلب غير موجود');
            const refusal = adminCancellationError(order);
            if (refusal) return fail(refusal, { code: 'not_cancellable' });
            cancelInDraft(d, order, ADMIN_ACTOR, 'admin', now, reason.trim() || 'إلغاء من الإدارة');
            return done;
          }),

        merchantCancelOrder: (merchantId, orderId, reason) =>
          run((d, now) => {
            const m = d.merchants.find((x) => x.id === merchantId);
            const order = d.orders.find((o) => o.id === orderId);
            // Ownership first: a Merchant only ever sees and cancels its own branch's orders.
            if (!m || !order || order.merchantId !== merchantId) return fail('الطلب غير موجود');
            const refusal = merchantCancellationError(order);
            if (refusal) return fail(refusal, { code: 'not_cancellable' });
            cancelInDraft(d, order, merchantActor(m), 'merchant', now, reason.trim() || 'إلغاء من التاجر');
            return done;
          }),

        // Scheduled orders (owner 2026-12-02): Admin coordinates on WhatsApp outside the system, then
        // confirms one Captain's future commitment. It is not an active delivery and creates no offer.
        confirmScheduledCommitment: (orderId, captainId) =>
          run((d, now) => {
            const order = d.orders.find((o) => o.id === orderId);
            const captain = d.captains.find((c) => c.id === captainId);
            if (!order || !captain) return fail('الطلب أو الكابتن غير موجود');
            if (isAutoDispatchEligible(order)) return fail('تأكيد الالتزام خاص بالطلبات المؤجلة');
            if (!isInQueue(order.status)) return fail(`لا يمكن تأكيد التزام لطلب حالته "${ORDER_STATUS_LABEL[order.status]}"`);
            if (captain.status !== 'active') return fail('حساب الكابتن غير مفعّل');
            const current = order.scheduledCommitment;
            if (current && !current.endedAt && !current.activatedAt && current.captainId === captainId) return fail('الالتزام مؤكد لهذا الكابتن مسبقاً');
            if (current && !current.endedAt && !current.activatedAt) current.endedAt = now; // replaced, kept in history below
            order.scheduledCommitment = { captainId, confirmedAt: now, confirmedBy: ADMIN_ACTOR.name };
            order.queueReason = undefined;
            // Prototype keeps the previously approved scheduled snapshot moment (Admin confirmation); open question.
            snapshotCommission(d, order);
            order.history.push({ from: order.status, to: order.status, actor: ADMIN_ACTOR, at: now, note: `تأكيد التزام مؤجل للكابتن ${captain.fullName}` });
            order.updatedAt = now;
            return done;
          }),

        startScheduledPickup: (orderId, captainId) =>
          run((d, now) => {
            const order = d.orders.find((o) => o.id === orderId);
            const captain = d.captains.find((c) => c.id === captainId);
            if (!order || !captain) return fail('الطلب غير موجود');
            const commitment = order.scheduledCommitment;
            if (!commitment || commitment.captainId !== captainId || commitment.endedAt) return fail('لا يوجد التزام مؤكد لك على هذا الطلب');
            if (commitment.activatedAt) {
              // Idempotent repeat: the same Captain already started it.
              return order.captainId === captainId ? done : fail('لم يعد هذا الالتزام متاحاً');
            }
            if (!isInQueue(order.status)) return fail(`لا يمكن بدء طلب حالته "${ORDER_STATUS_LABEL[order.status]}"`);
            if (captain.status !== 'active') return fail('الحساب غير مفعّل — تواصل مع إدارة شهم');
            // One active delivery per Captain, checked at the moment of starting (not at confirmation).
            if (captainActiveOrder(d, captainId)) return fail('لديك توصيل نشط — أكمله قبل بدء طلب آخر', { code: 'busy' });
            commitment.activatedAt = now;
            order.captainId = captainId;
            order.dispatchMode = 'private';
            transition(order, 'heading_to_pickup', captainActor(captain), now, 'بدء الذهاب للاستلام (التزام مؤجل)');
            if (captain.lastLocation) captain.lastLocation = { ...captain.lastLocation, recordedAt: now, source: 'trip_simulated', activeOrderId: order.id };
            return done;
          }),

        // ----- Captain actions -----
        setCaptainAvailability: (captainId, available) =>
          run((d, now) => {
            const c = d.captains.find((x) => x.id === captainId);
            if (!c) return fail('الكابتن غير موجود');
            if (available && c.status !== 'active') return fail('الحساب غير مفعّل — تواصل مع إدارة شهم');
            if (!available && captainActiveOrder(d, captainId)) return fail('أكمل التوصيل الحالي قبل التحول إلى غير متاح');
            c.availability = available ? 'available' : 'offline';
            if (!available) {
              const affected = d.offers.filter((o) => o.captainId === captainId && o.status === 'pending');
              affected.forEach((o) => {
                o.status = 'withdrawn';
                o.respondedAt = now;
              });
              affected.forEach((o) => afterOfferResolved(d, o.orderId, now, 'withdrawn'));
            }
            return done;
          }),

        acceptOffer: (offerId, captainId) =>
          run((d, now) => {
            const offer = d.offers.find((o) => o.id === offerId);
            if (!offer || offer.captainId !== captainId) return fail('العرض غير متاح لهذا الكابتن');
            if (offer.status !== 'pending') return fail('لم يعد هذا العرض متاحاً');
            if (offer.expiresAt <= now) return fail('انتهت مهلة العرض');
            const order = d.orders.find((o) => o.id === offer.orderId);
            const captain = d.captains.find((c) => c.id === captainId);
            if (!order || !captain) return fail('الطلب غير موجود');
            // Concurrency guard: only one Captain can acquire the order. In production
            // this must be a server-side transaction (SRS §8.6).
            if (order.captainId || (order.status !== 'awaiting_captain' && order.status !== 'offered_privately')) {
              return fail('تم إسناد هذا الطلب لكابتن آخر');
            }
            const elig = captainEligibility(d, captain);
            if (!elig.eligible) return fail(`لا يمكن القبول: ${describeReasons(elig.reasons)}`);
            offer.status = 'accepted';
            offer.respondedAt = now;
            withdrawPendingOffers(d, order.id, now, offer.id);
            order.captainId = captainId;
            snapshotCommission(d, order); // snapshot only, no hold: nothing is reserved; debited once on delivery
            transition(order, 'accepted', captainActor(captain), now);
            // Trip-start event for tracking is open; the demo starts at acceptance.
            if (captain.lastLocation) {
              captain.lastLocation = { ...captain.lastLocation, recordedAt: now, source: 'trip_simulated', activeOrderId: order.id };
            }
            pushAlert(d, 'accepted', `الكابتن ${captain.fullName} قبل الطلب ${order.reference}`, now, order.id);
            return done;
          }),

        arriveAtPickup: (orderId, captainId) =>
          run((d, now) => {
            const order = d.orders.find((o) => o.id === orderId);
            const captain = d.captains.find((c) => c.id === captainId);
            if (!order || !captain) return fail('الطلب غير موجود');
            if (order.captainId !== captainId) return fail('هذا الطلب غير مسند إليك');
            // Idempotent: a repeated press returns the first arrival time and changes nothing.
            if (order.pickupArrivedAt !== undefined) return ok<{ arrivedAt: number; repeated: boolean }>({ arrivedAt: order.pickupArrivedAt, repeated: true });
            if (order.status !== 'heading_to_pickup') return fail(order.status === 'cancelled' ? 'تم إلغاء هذا الطلب' : `لا يمكن تسجيل الوصول لطلب حالته "${ORDER_STATUS_LABEL[order.status]}"`);
            order.pickupArrivedAt = now;
            order.updatedAt = now;
            order.history.push({ from: order.status, to: order.status, actor: captainActor(captain), at: now, note: 'وصل الكابتن إلى المتجر' });
            return ok({ arrivedAt: now, repeated: false });
          }),

        advanceDelivery: (orderId, captainId) =>
          run((d, now) => {
            const order = d.orders.find((o) => o.id === orderId);
            const captain = d.captains.find((c) => c.id === captainId);
            if (!order || !captain) return fail('الطلب غير موجود');
            if (order.captainId !== captainId) return fail('هذا الطلب غير مسند إليك');
            if (order.status === 'delivered') return fail('تم تأكيد التسليم مسبقاً');
            if (order.status === 'cancelled') return fail('تم إلغاء هذا الطلب');
            const next = CAPTAIN_NEXT_STATUS[order.status];
            if (!next) return fail(`لا يمكن تحديث طلب حالته "${ORDER_STATUS_LABEL[order.status]}"`);
            // «تم الاستلام» requires the separate «وصلت للمتجر» step first (no PIN, no GPS proximity).
            if (next === 'picked_up' && order.pickupArrivedAt === undefined) return fail('سجّل «وصلت للمتجر» أولاً', { code: 'arrival_required' });
            transition(order, next, captainActor(captain), now);
            if (next === 'delivered') {
              order.deliveredAt = now;
              settleDeliveredCommission(d, order, now);
              // Tracking ends: the position becomes a last-known location.
              if (captain.lastLocation) captain.lastLocation = { ...captain.lastLocation, activeOrderId: undefined, recordedAt: now };
              pushAlert(d, 'delivered', `تم تسليم الطلب ${order.reference} بواسطة ${captain.fullName}`, now, order.id);
            }
            return ok(next);
          }),

        // ----- Support contacts -----
        saveSupportContact: (contact) =>
          run((d) => {
            if (!contact.label.trim() || !contact.value.trim()) return fail('العنوان وبيانات التواصل مطلوبة');
            if (contact.channel === 'phone' && !isValidPhone(contact.value)) return fail(PHONE_ERROR);
            if (contact.channel === 'phone') contact = { ...contact, value: normalizePhone(contact.value) };
            if (contact.id) {
              const existing = d.supportContacts.find((c) => c.id === contact.id);
              if (!existing) return fail('جهة التواصل غير موجودة');
              Object.assign(existing, { ...contact, label: contact.label.trim(), value: contact.value.trim() });
            } else {
              const order = d.supportContacts.reduce((m, c) => Math.max(m, c.order), 0) + 1;
              d.supportContacts.push({ ...contact, id: uid('sc'), order, label: contact.label.trim(), value: contact.value.trim() });
            }
            return done;
          }),
        removeSupportContact: (id) =>
          set((d) => {
            d.supportContacts = d.supportContacts.filter((c) => c.id !== id);
          }),
        moveSupportContact: (id, direction) =>
          set((d) => {
            const sorted = [...d.supportContacts].sort((a, b) => a.order - b.order);
            const i = sorted.findIndex((c) => c.id === id);
            const j = i + direction;
            if (i < 0 || j < 0 || j >= sorted.length) return;
            const a = d.supportContacts.find((c) => c.id === sorted[i].id)!;
            const b = d.supportContacts.find((c) => c.id === sorted[j].id)!;
            [a.order, b.order] = [b.order, a.order];
          }),

        markAlertsRead: () =>
          set((d) => {
            d.alerts.forEach((a) => (a.read = true));
          }),

        // ----- Demo controls -----
        updateDemoSettings: (patch) =>
          set((d) => {
            Object.assign(d.demo, patch);
          }),
        setGpsSignal: (captainId, signal) =>
          set((d) => {
            const c = d.captains.find((x) => x.id === captainId);
            if (c) c.gpsSignal = signal;
          }),
        setCaptainDemoLocation: (captainId, position) =>
          run((d, now) => {
            const c = d.captains.find((x) => x.id === captainId);
            if (!c) return fail('الكابتن غير موجود');
            if (captainActiveOrder(d, captainId)) return fail('لا يمكن نقل كابتن أثناء توصيل نشط — موقعه يُحدَّث بالتتبع');
            c.lastLocation = { position, recordedAt: now, source: 'demo_idle' };
            return done;
          }),
      };
    },
);

export type { AppData, ServiceArea, DispatchOffer };
export { formatMoney };
