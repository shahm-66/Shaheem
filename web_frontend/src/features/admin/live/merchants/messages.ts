import { passwordPolicyMessage } from '@/domain/account';
import type { AdminReadFailure, AdminWriteFailure } from '@/application/adminMerchants';
import { eligibilityReasonLabel } from '@/application/adminDispatch';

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
    case 'pickup_source_not_permitted':
      return 'لا يمكن حالياً حفظ موقع محدَّد من خرائط Google أو من نتائج بحثها، بانتظار قرار الإدارة بشأن بيانات Google. لم يُحفظ شيء.';
    case 'in_progress':
    case 'network':
    case 'unavailable':
    case 'unexpected':
      return OUTCOME_UNKNOWN;
    case 'not_available':
      return 'هذا الإجراء غير متاح في هذه البيئة.';
    case 'ordering_unavailable':
      return f.destination ? 'المنطقة لم تعد مغطاة أو مُسعّرة لهذا التاجر. اختر منطقة أخرى.' : orderingBlockedMessage(f.blockers);
    case 'quote_expired':
      return 'انتهت صلاحية سعر التوصيل. اطلب سعراً جديداً وراجعه قبل الإنشاء.';
    case 'quote_used':
      return 'استُخدم سعر التوصيل هذا في طلب آخر. اطلب سعراً جديداً وراجعه قبل الإنشاء.';
    case 'active_delivery':
      return 'لدى الكابتن توصيل نشط، فلم يُوقف الحساب ولم يتغير الطلب. أعد المحاولة بعد انتهاء التوصيل.';
    case 'order_not_dispatchable':
      return 'لم يعد الطلب بانتظار التوزيع (قد يكون عُرض أو أُسند أو أُلغي). حُدّثت القائمة.';
    case 'captain_not_eligible':
      return f.reasons.length
        ? `لم يعد هذا الكابتن مؤهلاً: ${f.reasons.map(eligibilityReasonLabel).join('، ')}. اختر كابتناً آخر.`
        : 'لم يعد هذا الكابتن مؤهلاً. اختر كابتناً آخر.';
    default:
      return readFailureMessage(f);
  }
}

const BLOCKER_MESSAGES: Record<string, string> = {
  merchant_inactive: 'استقبال الطلبات موقوف لهذا التاجر',
  merchant_login_inactive: 'حساب دخول التاجر موقوف',
  pickup_missing: 'لا يوجد موقع استلام لهذا التاجر',
  pickup_inactive: 'موقع الاستلام غير متاح',
  no_orderable_destination: 'لا توجد منطقة مغطاة ومُسعّرة لهذا التاجر',
};

/** «لا يمكن إنشاء طلب لهذا التاجر الآن: …» with each server blocker in words (R7). */
export function orderingBlockedMessage(blockers: string[]): string {
  const reasons = blockers.map((b) => BLOCKER_MESSAGES[b] ?? 'سبب غير معروف');
  return `لا يمكن إنشاء طلب لهذا التاجر الآن${reasons.length ? `: ${reasons.join('، ')}` : ''}.`;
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
  username_length: 'اسم المستخدم من 4 إلى 30 حرفاً',
  username_characters: 'اسم المستخدم: أحرف إنجليزية وأرقام و«.» و«_» فقط',
  password_required: 'كلمة المرور مطلوبة',
  full_name_required: 'الاسم الكامل مطلوب',
  full_name_too_long: 'الاسم طويل جداً (100 حرف كحد أقصى)',
  rating_out_of_range: 'التقييم رقم من 0 إلى 5',
  rating_precision: 'خانتان عشريتان كحد أقصى، مثل 4.25',
  notes_too_long: 'الملاحظات أطول من 2000 حرف',
  area_required: 'اختر المنطقة',
  area_not_found: 'المنطقة غير موجودة. حدّث القائمة واختر منطقة أخرى',
  area_inactive: 'المنطقة أو المحافظة موقوفة. اختر منطقة مفعّلة',
  pickup_required: 'حدّد موقع الاستلام',
  coordinates_required: 'حدّد موقع المتجر على الخريطة',
  pickup_source_required: 'حدّد موقع المتجر على الخريطة',
  pickup_source_unknown: 'حدّد موقع المتجر على الخريطة',
  coordinates_invalid: 'موقع غير صالح. حدّده من الخريطة مجدداً',
  coordinates_out_of_range: 'موقع خارج النطاق المسموح. حدّده من الخريطة مجدداً',
  coordinates_null_island: 'حدّد موقع المتجر على الخريطة',
  delivery_fee_required: 'أدخل سعر التوصيل',
  delivery_fee_not_positive: 'السعر يجب أن يكون أكبر من صفر',
  delivery_fee_step: 'السعر بخطوات 0.500 دينار',
  // R7 external order fields.
  quote_invalid: 'سعر التوصيل غير صالح لهذا الحساب أو التاجر. اطلب سعراً جديداً',
  quote_destination_mismatch: 'سعر التوصيل لمنطقة أخرى. اطلب سعراً جديداً',
  destination_point_invalid: 'اختر نتيجة بحث أو حدّد موقع العميل على الخريطة',
  destination_address_required: 'أضف وصفاً للموقع في تفاصيل البناية',
  destination_address_too_long: 'العنوان وتفاصيل البناية يتجاوزان 500 حرف',
  place_id_too_long: 'معرّف المكان طويل جداً. اختر النتيجة مجدداً',
  customer_phone_invalid: 'رقم هاتف العميل: 10 أرقام تبدأ بـ 07',
  delivery_notes_too_long: 'الملاحظات تتجاوز 500 حرف',
  zone_review_required: 'أكّد مراجعتك للمنطقة',
};

export const fieldMessage = (code: string | undefined): string | undefined => (code ? FIELD_MESSAGES[code] ?? 'قيمة غير صالحة' : undefined);

/** D-P45: the server does not map the create and rename actions here, so the screen says it before anyone tries. */
export const CREATE_UNAVAILABLE = 'إضافة التجار وتغيير أسماء المستخدمين غير متاحين في هذه البيئة. بقية الإجراءات متاحة.';
export const RENAME_UNAVAILABLE = 'تغيير اسم المستخدم غير متاح في هذه البيئة.';

/** The two separate statuses, always named apart. */
export const COMMERCIAL_ACTIVE = 'الطلبات مفعّلة';
export const COMMERCIAL_INACTIVE = 'الطلبات موقوفة';
export const LOGIN_ACTIVE = 'الدخول مسموح';
export const LOGIN_INACTIVE = 'الدخول موقوف';
