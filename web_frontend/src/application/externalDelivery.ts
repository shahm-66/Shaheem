import type { AdminMerchantView, PricingRowView } from './adminMerchants';
import { isValidLatLng } from '@/domain/geo';
import { CUSTOMER_PHONE_ERROR, isValidOptionalPhone } from '@/domain/phone';
import type { LatLng } from '@/domain/types';

export const DESTINATION_ADDRESS_MAX = 500;
export const DELIVERY_NOTES_MAX = 1000;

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
