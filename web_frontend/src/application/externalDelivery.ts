<<<<<<< HEAD
=======
import type { AdminMerchantView, PricingRowView } from './adminMerchants';
>>>>>>> origin/merge/yousef-omar
import { isValidLatLng } from '@/domain/geo';
import { CUSTOMER_PHONE_ERROR, isValidOptionalPhone } from '@/domain/phone';
import type { LatLng } from '@/domain/types';

<<<<<<< HEAD
/**
 * Admin external delivery (owner, 2026-12-07): an Admin opens a delivery on behalf of a registered
 * Merchant who asked over WhatsApp or another channel. This module holds the read port for the
 * form (real Merchants and their configured destinations from the SHAHM server) and the pure
 * local rules for the form fields.
 *
 * What is deliberately **not** here: creating the order. No server route creates an Admin
 * external order yet, so the screen keeps «إنشاء الطلب» disabled and never reports a saved,
 * validated or dispatched order. The browser never decides a zone or a price: destinations,
 * coverage and fees are read from the server as configured (D-A95), and the final check belongs to
 * the server when the creation route exists.
 *
 * No React, no browser APIs and no transport here: the HTTP adapter is
 * `infrastructure/data/repositories/externalDeliveryDirectoryRepository.ts`, wired in `app/backend.ts`.
 */

/** A Merchant as the server reports it (`AdminMerchantDto`). A Merchant is one branch (D-A94). */
export interface ExternalMerchantOption {
  merchantId: string;
  storeName: string;
  /** Commercial activation and the login's activity, both from the server. */
  merchantActive: boolean;
  loginActive: boolean;
  /** The branch's single pickup point, or null when none is set. */
  pickup: { areaId: string; latitude: number; longitude: number; isActive: boolean } | null;
}

/** One catalogue destination with this Merchant's coverage and configured fee (`PricingRowDto`). */
export interface ExternalDestinationOption {
  areaId: string;
  label: string;
  /** Server verdict from configuration: active area chain + coverage + active positive price. */
  orderable: boolean;
  covered: boolean;
  areaActive: boolean;
  /** Configured full fee in fils, or null when no price is set. Never computed in the browser. */
  deliveryFeeFils: number | null;
}

export type DirectoryFailure =
  | { kind: 'not_available' }
  | { kind: 'not_found' }
  | { kind: 'session' }
  | { kind: 'forbidden' }
  | { kind: 'rate_limited' }
  | { kind: 'unavailable' }
  | { kind: 'network' }
  | { kind: 'unexpected' };

export type DirectoryOutcome<T> = { ok: true; value: T } | { ok: false; failure: DirectoryFailure };

/** Read-only port over existing Admin routes. The server authorizes every call (Admin only). */
export interface ExternalDeliveryDirectoryPort {
  /** `GET /admin/merchants`. */
  merchants(): Promise<DirectoryOutcome<ExternalMerchantOption[]>>;
  /** `GET /admin/merchants/{merchantId}/pricing`: every destination with coverage and fee. */
  destinations(merchantId: string): Promise<DirectoryOutcome<ExternalDestinationOption[]>>;
}

/**
 * Listed in the selector: commercially active with an active login. Suspended Merchants are not
 * offered at all; a listed Merchant whose pickup is missing or stopped is shown with that blocker.
 */
export const isListedMerchant = (m: ExternalMerchantOption): boolean => m.merchantActive && m.loginActive;

/** A Merchant can receive a new order only when the branch, its login and its pickup point are active. */
export const isEligibleMerchant = (m: ExternalMerchantOption): boolean =>
  m.merchantActive && m.loginActive && !!m.pickup?.isActive;

/** Why a Merchant cannot be chosen, or null. Read from server flags only. */
export function merchantBlocker(m: ExternalMerchantOption): string | null {
  if (!m.merchantActive) return 'التاجر غير مفعّل';
  if (!m.loginActive) return 'حساب الدخول موقوف';
  if (!m.pickup) return 'لا توجد نقطة استلام';
  if (!m.pickup.isActive) return 'نقطة الاستلام موقوفة';
  return null;
}

/** Why a destination cannot be chosen for this Merchant, or null. Mirrors the server's `orderable`. */
export function destinationBlocker(d: ExternalDestinationOption): string | null {
  if (d.orderable) return null;
  if (!d.areaActive) return 'المنطقة موقوفة';
  if (!d.covered) return 'غير مغطاة لهذا التاجر';
  return 'لا يوجد سعر مفعّل';
}

/** Filters Merchants by store name (case- and space-insensitive). */
export function filterMerchants(merchants: readonly ExternalMerchantOption[], query: string): ExternalMerchantOption[] {
  const needle = query.trim().toLowerCase();
  return needle ? merchants.filter((m) => m.storeName.toLowerCase().includes(needle)) : [...merchants];
}

// ---- Form -----------------------------------------------------------------------------------------

/** Same limits as the backend `AdminExternalOrderRules`. */
export const DESTINATION_ADDRESS_MAX = 500;
export const DELIVERY_NOTES_MAX = 1000;

/** The customer's destination as chosen on Google Maps (provider-neutral fields only). */
export interface DestinationPoint {
  position: LatLng;
  /** Google's formatted address, or '' when none was returned (a map tap whose lookup failed). */
  address: string;
  /** Google Place ID when the point came from a search result; null for a map tap. */
=======
export const DESTINATION_ADDRESS_MAX = 500;
export const DELIVERY_NOTES_MAX = 1000;

export interface DestinationPoint {
  position: LatLng;
  address: string;
>>>>>>> origin/merge/yousef-omar
  placeId: string | null;
}

export interface ExternalDeliveryDraft {
<<<<<<< HEAD
  merchantId: string;
  /** Exact point chosen from a search result or by tapping the map; never derived from text. */
  destination: DestinationPoint | null;
  /** Optional building / floor / apartment details typed by the Admin. */
  buildingDetails: string;
  /** The configured destination the Admin chose while reviewing the zone. */
  areaId: string;
  /** The Admin confirms they reviewed the location against the chosen area. */
=======
  destination: DestinationPoint | null;
  buildingDetails: string;
  areaId: string;
>>>>>>> origin/merge/yousef-omar
  zoneConfirmed: boolean;
  customerPhone: string;
  notes: string;
}

<<<<<<< HEAD
export const EMPTY_EXTERNAL_DRAFT: ExternalDeliveryDraft = {
  merchantId: '',
  destination: null,
  buildingDetails: '',
  areaId: '',
  zoneConfirmed: false,
  customerPhone: '',
  notes: '',
};

export type ExternalDraftField = 'merchantId' | 'destination' | 'buildingDetails' | 'areaId' | 'zoneConfirmed' | 'customerPhone' | 'notes';
export type ExternalDraftErrors = Partial<Record<ExternalDraftField, string>>;

/**
 * The destination as one provider-neutral line (the backend's `DestinationAddressText`): the
 * chosen address, then the Admin's building details.
 */
export const destinationText = (d: Pick<ExternalDeliveryDraft, 'destination' | 'buildingDetails'>): string =>
  [d.destination?.address ?? '', d.buildingDetails].map((p) => p.trim()).filter(Boolean).join('، ');

export const DESTINATION_REQUIRED = 'حدّد موقع العميل: اختر نتيجة بحث أو اضغط على الخريطة.';
export const DESTINATION_DESCRIPTION_REQUIRED = 'لم يُرجع Google عنواناً لهذا الموقع؛ أضف وصفاً في تفاصيل البناية.';

/**
 * Local required-field and format checks only. Passing them means the form is complete — not that
 * the zone, price or order is valid: the server decides those. `pickupBlocker` is the selected
 * Merchant's pickup problem (`merchantBlocker`), which blocks the order.
 */
export function validateExternalDraft(d: ExternalDeliveryDraft, pickupBlocker: string | null = null): ExternalDraftErrors {
  const errors: ExternalDraftErrors = {};
  if (!d.merchantId) errors.merchantId = 'اختر التاجر.';
  else if (pickupBlocker) errors.merchantId = `${pickupBlocker}: لا يمكن إنشاء الطلب قبل ضبط نقطة استلام صالحة.`;
  const point = d.destination?.position;
  if (!point || !isValidLatLng(point) || (point.lat === 0 && point.lng === 0)) errors.destination = DESTINATION_REQUIRED;
  else if (!destinationText(d)) errors.buildingDetails = DESTINATION_DESCRIPTION_REQUIRED;
  if (destinationText(d).length > DESTINATION_ADDRESS_MAX) errors.buildingDetails = `العنوان أطول من ${DESTINATION_ADDRESS_MAX} حرف.`;
  if (!d.areaId) errors.areaId = 'اختر منطقة التوصيل المضبوطة لهذا التاجر.';
  else if (!d.zoneConfirmed) errors.zoneConfirmed = 'أكّد مراجعة المنطقة من الإدارة.';
  if (!isValidOptionalPhone(d.customerPhone)) errors.customerPhone = CUSTOMER_PHONE_ERROR;
  if (d.notes.length > DELIVERY_NOTES_MAX) errors.notes = `الملاحظات أطول من ${DELIVERY_NOTES_MAX} حرف.`;
  return errors;
}

/** Arabic message for a read failure (presentation shows it as is). */
export function directoryFailureMessage(failure: DirectoryFailure): string {
  switch (failure.kind) {
    case 'not_available': return 'هذه القراءة غير متاحة على الخادم الحالي.';
    case 'not_found': return 'التاجر غير موجود على الخادم.';
    case 'session': return 'انتهت جلسة الإدارة على الخادم. سجّل الدخول من جديد.';
    case 'forbidden': return 'لا تملك صلاحية عرض التجار.';
    case 'rate_limited': return 'طلبات كثيرة. حاول بعد قليل.';
    case 'unavailable': return 'الخادم غير متاح مؤقتاً. حاول مرة أخرى.';
    case 'network': return 'تعذّر الوصول إلى الخادم. تحقق من الاتصال ثم أعد المحاولة.';
    case 'unexpected': return 'وصل رد غير متوقع من الخادم.';
  }
}
=======
export type ExternalDraftField = keyof ExternalDeliveryDraft | 'merchantId';
export type ExternalDraftErrors = Partial<Record<ExternalDraftField, string>>;

export function merchantBlocker(merchant: AdminMerchantView): string | null {
  if (!merchant.active) return 'استقبال الطلبات موقوف';
  if (!merchant.loginActive) return 'حساب الدخول موقوف';
  if (!merchant.pickup?.active) return 'نقطة الاستلام غير متاحة';
  const point = { lat: merchant.pickup.lat, lng: merchant.pickup.lng };
  if (!isValidLatLng(point) || (point.lat === 0 && point.lng === 0)) return 'نقطة الاستلام غير صالحة';
  return null;
}

/** Checks the preview inputs. Branch and price are read from the existing Admin API. */
export function validateExternalDraft(
  draft: ExternalDeliveryDraft,
  merchant: AdminMerchantView | null,
  area: PricingRowView | undefined,
): ExternalDraftErrors {
  const errors: ExternalDraftErrors = {};
  const blocker = merchant ? merchantBlocker(merchant) : 'اختر التاجر.';
  if (blocker) errors.merchantId = blocker;
  const point = draft.destination?.position;
  if (!point || !isValidLatLng(point) || (point.lat === 0 && point.lng === 0)) {
    errors.destination = 'اختر نتيجة بحث أو حدّد موقع العميل على الخريطة.';
  } else {
    const address = [draft.destination?.address.trim(), draft.buildingDetails.trim()].filter(Boolean).join('، ');
    if (!address) errors.buildingDetails = 'أضف وصفاً للموقع في تفاصيل البناية.';
    else if (address.length > DESTINATION_ADDRESS_MAX) errors.buildingDetails = 'العنوان وتفاصيل البناية يتجاوزان 500 حرف.';
  }
  if (!area?.orderable || area.fee === null) errors.areaId = 'اختر منطقة مغطاة ومُسعّرة.';
  else if (!draft.zoneConfirmed) errors.zoneConfirmed = 'أكّد مراجعتك للمنطقة.';
  if (!isValidOptionalPhone(draft.customerPhone)) errors.customerPhone = CUSTOMER_PHONE_ERROR;
  if (draft.notes.length > DELIVERY_NOTES_MAX) errors.notes = 'الملاحظات تتجاوز 1000 حرف.';
  return errors;
}
>>>>>>> origin/merge/yousef-omar
