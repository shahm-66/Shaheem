import type { AdminMerchantView, OrderableAreaView } from './adminMerchants';
import { isValidLatLng } from '@/domain/geo';
import { CUSTOMER_PHONE_ERROR, isValidOptionalPhone } from '@/domain/phone';
import { textLength } from '@/domain/textLength';
import type { LatLng } from '@/domain/types';

/** Address text plus building details, together, in characters (code points) after trimming (D-A116). */
export const DESTINATION_ADDRESS_MAX = 500;
/** Notes limit: one `delivery_notes` column of 500 characters after trimming (D-A116). */
export const DELIVERY_NOTES_MAX = 500;
/** Provider place id limit (D-A116). */
export const PLACE_ID_MAX = 300;

/** True when the trimmed notes exceed {@link DELIVERY_NOTES_MAX} characters, counted like the server. */
export const deliveryNotesTooLong = (notes: string | null | undefined): boolean => textLength(notes?.trim()) > DELIVERY_NOTES_MAX;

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

/**
 * Checks the preview inputs. `area` is the area chosen from the server's orderable list, or null; the
 * quote and the create request check it again on the server.
 */
export function validateExternalDraft(
  draft: ExternalDeliveryDraft,
  merchant: AdminMerchantView | null,
  area: OrderableAreaView | null,
): ExternalDraftErrors {
  const errors: ExternalDraftErrors = {};
  const blocker = merchant ? merchantBlocker(merchant) : 'اختر التاجر.';
  if (blocker) errors.merchantId = blocker;
  const destinationError = externalDestinationError(draft.destination, draft.buildingDetails);
  if (destinationError) errors[destinationError.field] = destinationError.message;
  if (!area) errors.areaId = 'اختر منطقة مغطاة ومُسعّرة.';
  else if (!draft.zoneConfirmed) errors.zoneConfirmed = 'أكّد مراجعتك للمنطقة.';
  if (!isValidOptionalPhone(draft.customerPhone)) errors.customerPhone = CUSTOMER_PHONE_ERROR;
  if (deliveryNotesTooLong(draft.notes)) errors.notes = DELIVERY_NOTES_TOO_LONG;
  return errors;
}

export const DELIVERY_NOTES_TOO_LONG = 'الملاحظات تتجاوز 500 حرف.';

/**
 * The exact customer point of an external order (D-A114 R6): a search result or a map tap, finite,
 * in range and not (0,0), plus a non-blank address or building details. D-A116: the limit is the sum
 * of the two trimmed stored values (≤ 500 characters, counted as code points like the server and
 * PostgreSQL); the «، » shown between them is presentation only and is not counted.
 * Shared by the live form, the demo form and the demo store.
 */
export function externalDestinationError(
  destination: DestinationPoint | null | undefined,
  buildingDetails: string,
): { field: 'destination' | 'buildingDetails'; message: string } | null {
  const point = destination?.position;
  if (!point || !isValidLatLng(point) || (point.lat === 0 && point.lng === 0)) {
    return { field: 'destination', message: 'اختر نتيجة بحث أو حدّد موقع العميل على الخريطة.' };
  }
  const address = destination?.address.trim() ?? '';
  const building = buildingDetails.trim();
  if (!address && !building) return { field: 'buildingDetails', message: 'أضف وصفاً للموقع في تفاصيل البناية.' };
  if (textLength(address) + textLength(building) > DESTINATION_ADDRESS_MAX) return { field: 'buildingDetails', message: 'العنوان وتفاصيل البناية يتجاوزان 500 حرف.' };
  if (textLength(destination?.placeId) > PLACE_ID_MAX) return { field: 'destination', message: 'معرّف المكان طويل جداً. اختر النتيجة مجدداً أو حدّد الموقع على الخريطة.' };
  return null;
}
