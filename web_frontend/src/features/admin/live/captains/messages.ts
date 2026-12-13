import type { AdminReadFailure, AdminWriteFailure } from '@/application/adminMerchants';
import { readFailureMessage, writeFailureMessage } from '../merchants/messages';

/** Arabic copy of the live Captain screens; shared messages come from the live Merchant copy. */

const OWN: Partial<Record<AdminWriteFailure['kind'], string>> = {
  not_found: 'لم يعد حساب هذا الكابتن موجوداً.',
  forbidden: 'هذا الحساب لا يملك صلاحية إدارة الكباتن.',
};

export const captainReadMessage = (f: AdminReadFailure): string => OWN[f.kind] ?? readFailureMessage(f);
export const captainWriteMessage = (f: AdminWriteFailure): string => OWN[f.kind] ?? writeFailureMessage(f);

/** Reserved actions: shown disabled with the reason until their dependency is delivered. */
export const RECHARGE_PENDING = 'الشحن من هذه الصفحة غير متاح بعد، وسيُفعّل بعد اعتماد ربطه';
export const MAP_UNAVAILABLE = 'الخريطة الحية غير متاحة حالياً';
export const DELIVERIES_UNAVAILABLE = 'سجل التوصيلات المكتملة غير متاح بعد: الخادم لا يسجّل إتمام التوصيل حالياً.';
