import type { AdminReadFailure, AdminWriteFailure } from '@/application/adminMerchants';

/** Arabic copy of the live Admin Merchant screens (2026-12-08). One place for every message. */

export function readFailureMessage(f: AdminReadFailure): string {
  switch (f.kind) {
    case 'session':
      return 'انتهت جلستك في خادم شهم. سجّل الدخول مرة أخرى.';
    case 'forbidden':
      return 'هذا الحساب لا يملك صلاحية إدارة التجار.';
    case 'not_found':
      return 'لم يعد هذا التاجر موجوداً.';
    case 'rate_limited':
      return f.retryAfterSeconds ? `طلبات كثيرة. انتظر ${f.retryAfterSeconds} ثانية ثم أعد المحاولة.` : 'طلبات كثيرة. انتظر قليلاً ثم أعد المحاولة.';
    case 'unavailable':
      return 'خادم شهم غير متاح مؤقتاً. أعد المحاولة بعد قليل.';
    case 'network':
      return 'تعذّر الاتصال بخادم شهم. تحقّق من الاتصال ثم أعد المحاولة.';
    case 'unexpected':
      return 'وصل رد غير متوقع من الخادم.';
  }
}

/** The outcome of a write may be unknown: the retry sends the same request, so nothing is repeated. */
export const OUTCOME_UNKNOWN = 'تعذّر التأكد من نتيجة العملية. «إعادة المحاولة» ترسل الطلب نفسه، فلا يتكرر التنفيذ.';

export function writeFailureMessage(f: AdminWriteFailure): string {
  switch (f.kind) {
    case 'invalid':
      return 'بعض الحقول غير صحيحة. راجع الرسائل تحت الحقول.';
    case 'username_unavailable':
      return USERNAME_UNAVAILABLE;
    case 'password_policy':
      return passwordPolicyMessage(f.codes);
    case 'stale':
      return 'غيّر مدير آخر بيانات هذا التاجر بعد فتح النموذج. حُدّثت البيانات؛ راجعها ثم احفظ مجدداً.';
    case 'preview_outdated':
      return 'تغيّرت الأسعار بعد المعاينة. راجع المعاينة المحدّثة قبل التأكيد.';
    case 'key_conflict':
      return 'أُرسل طلب مختلف بالمعرّف نفسه. أغلق النافذة وأعد المحاولة.';
    case 'in_progress':
    case 'network':
    case 'unavailable':
    case 'unexpected':
      return OUTCOME_UNKNOWN;
    case 'not_available':
      return 'هذا الإجراء غير متاح في هذه البيئة.';
    default:
      return readFailureMessage(f);
  }
}

export const USERNAME_UNAVAILABLE = 'اسم المستخدم مستخدم مسبقاً أو محجوز لحساب آخر. اختر اسماً آخر.';

const FIELD_MESSAGES: Record<string, string> = {
  store_name_required: 'اسم النشاط التجاري مطلوب',
  store_name_too_long: 'اسم النشاط التجاري طويل جداً (100 حرف كحد أقصى)',
  phone_invalid: 'رقم الهاتف يجب أن يتكون من 10 أرقام',
  category_required: 'اختر فئة النشاط التجاري',
  category_unknown: 'فئة غير معروفة',
  category_not_selectable: 'هذه فئة سابقة لا يمكن اختيارها. اختر إحدى الفئات المتاحة',
  username_required: 'اسم المستخدم مطلوب',
  username_length: 'اسم المستخدم من 3 إلى 30 حرفاً',
  username_characters: 'اسم المستخدم: أحرف إنجليزية وأرقام و«.» و«_» و«-» فقط',
  password_required: 'كلمة المرور مطلوبة',
  area_required: 'اختر المنطقة',
  area_not_found: 'المنطقة غير موجودة. حدّث القائمة واختر منطقة أخرى',
  area_inactive: 'المنطقة أو المحافظة موقوفة. اختر منطقة مفعّلة',
  pickup_required: 'حدّد موقع الاستلام',
  coordinates_required: 'حدّد موقع المتجر على الخريطة',
  coordinates_invalid: 'موقع غير صالح. حدّده من الخريطة مجدداً',
  coordinates_out_of_range: 'موقع خارج النطاق المسموح. حدّده من الخريطة مجدداً',
  coordinates_null_island: 'حدّد موقع المتجر على الخريطة',
  delivery_fee_required: 'أدخل سعر التوصيل',
  delivery_fee_not_positive: 'السعر يجب أن يكون أكبر من صفر',
  delivery_fee_step: 'السعر بخطوات 0.500 دينار',
};

export const fieldMessage = (code: string | undefined): string | undefined => (code ? FIELD_MESSAGES[code] ?? 'قيمة غير صالحة' : undefined);

export function passwordPolicyMessage(codes: string[]): string {
  if (codes.includes('password_too_short')) return 'كلمة المرور أقصر من الحد المطلوب في سياسة الخادم.';
  if (codes.includes('password_too_long')) return 'كلمة المرور أطول من الحد المسموح.';
  if (codes.includes('password_contains_username')) return 'كلمة المرور يجب ألا تحتوي على اسم المستخدم.';
  if (codes.includes('password_too_common')) return 'كلمة المرور شائعة جداً. اختر كلمة أقوى.';
  return 'كلمة المرور لا تطابق سياسة الخادم.';
}

/** The two separate statuses, always named apart. */
export const COMMERCIAL_ACTIVE = 'الطلبات مفعّلة';
export const COMMERCIAL_INACTIVE = 'الطلبات موقوفة';
export const LOGIN_ACTIVE = 'الدخول مسموح';
export const LOGIN_INACTIVE = 'الدخول موقوف';
