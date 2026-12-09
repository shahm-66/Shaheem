import type { AdminMerchantView, PricingRowView } from './adminMerchants';
import { isValidLatLng } from '@/domain/geo';
import { CUSTOMER_PHONE_ERROR, isValidOptionalPhone } from '@/domain/phone';
import type { LatLng } from '@/domain/types';

export const DESTINATION_ADDRESS_MAX = 500;
/** Notes limit: one `delivery_notes` column of 500, as in R4 (D-A114 design; Omar's 1000 is open, D-P58). */
export const DELIVERY_NOTES_MAX = 500;

export interface DestinationPoint {
  position: LatLng;
  address: string;
  placeId: string | null;
}

export interface ExternalDeliveryDraft {
  destination: DestinationPoint | null;
  buildingDetails: string;
  areaId: string;
  zoneConfirmed: boolean;
  customerPhone: string;
  notes: string;
}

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
  const destinationError = externalDestinationError(draft.destination, draft.buildingDetails);
  if (destinationError) errors[destinationError.field] = destinationError.message;
  if (!area?.orderable || area.fee === null) errors.areaId = 'اختر منطقة مغطاة ومُسعّرة.';
  else if (!draft.zoneConfirmed) errors.zoneConfirmed = 'أكّد مراجعتك للمنطقة.';
  if (!isValidOptionalPhone(draft.customerPhone)) errors.customerPhone = CUSTOMER_PHONE_ERROR;
  if (draft.notes.length > DELIVERY_NOTES_MAX) errors.notes = DELIVERY_NOTES_TOO_LONG;
  return errors;
}

export const DELIVERY_NOTES_TOO_LONG = 'الملاحظات تتجاوز 500 حرف.';

/**
 * The exact customer point of an external order (D-A114 R6): a search result or a map tap, finite,
 * in range and not (0,0), plus a non-blank address or building details, together ≤ 500 characters.
 * Shared by the live preview, the demo form and the demo store.
 */
export function externalDestinationError(
  destination: DestinationPoint | null | undefined,
  buildingDetails: string,
): { field: 'destination' | 'buildingDetails'; message: string } | null {
  const point = destination?.position;
  if (!point || !isValidLatLng(point) || (point.lat === 0 && point.lng === 0)) {
    return { field: 'destination', message: 'اختر نتيجة بحث أو حدّد موقع العميل على الخريطة.' };
  }
  const address = [destination?.address.trim(), buildingDetails.trim()].filter(Boolean).join('، ');
  if (!address) return { field: 'buildingDetails', message: 'أضف وصفاً للموقع في تفاصيل البناية.' };
  if (address.length > DESTINATION_ADDRESS_MAX) return { field: 'buildingDetails', message: 'العنوان وتفاصيل البناية يتجاوزان 500 حرف.' };
  return null;
}
