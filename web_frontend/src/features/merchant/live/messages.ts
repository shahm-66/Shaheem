import type { SignInFailure } from '@/app/backend';
import type { MerchantReadFailure, MerchantWriteFailure, OrderingBlocker } from '@/application/merchantPortal';

/** Message for a failed Merchant sign-in to the server. Never says which part of the credentials was wrong. */
export function merchantSignInMessage(failure: SignInFailure): string {
  switch (failure) {
    case 'invalid_credentials':
      return 'تعذّر تسجيل الدخول. تحقّق من اسم المستخدم وكلمة المرور لحساب المتجر.';
    case 'rate_limited':
      return 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.';
    case 'unavailable':
      return 'خادم شهم غير متاح مؤقتاً.';
    case 'network':
      return 'تعذّر الاتصال بخادم شهم. تحقّق من الاتصال وعنوان الخادم.';
    case 'team_access':
      return 'هذه البيئة محمية بوصول الفريق، ولا يمكن الدخول إليها مباشرة من هذه الصفحة.';
    case 'forbidden_origin':
      return 'الخادم لا يقبل الدخول من هذا العنوان. أضِف عنوان هذه الصفحة إلى العناوين المسموح بها في الخادم.';
    case 'unexpected':
      return 'وصل رد غير متوقع من الخادم.';
  }
}

/** Message for a failed read of the Merchant's own data. A failure is never shown as "no data". */
export function merchantReadMessage(failure: MerchantReadFailure): string {
  switch (failure.kind) {
    case 'session':
      return 'انتهت جلستك في الخادم. سجّل الدخول مرة أخرى.';
    case 'forbidden':
      return 'هذا الحساب لا يملك صلاحية بوابة التاجر.';
    case 'rate_limited':
      return failure.retryAfterSeconds ? `طلبات كثيرة. أعد المحاولة بعد ${failure.retryAfterSeconds} ثانية.` : 'طلبات كثيرة. انتظر قليلاً ثم أعد المحاولة.';
    case 'unavailable':
      return 'خادم شهم غير متاح مؤقتاً.';
    case 'network':
      return 'تعذّر الاتصال بخادم شهم. تحقّق من الاتصال ثم أعد المحاولة.';
    case 'unexpected':
      return 'وصل رد غير متوقع من الخادم.';
  }
}

/** Why the Merchant cannot request a Captain right now, from the server's blocker codes. */
export function blockerMessage(blocker: OrderingBlocker): string {
  switch (blocker) {
    case 'merchant_inactive':
      return 'حساب المتجر غير مفعّل حالياً. يرجى التواصل مع إدارة شهم.';
    case 'pickup_missing':
      return 'لم يحدد فريق شهم موقع الاستلام لمتجرك بعد.';
    case 'pickup_inactive':
      return 'موقع الاستلام لمتجرك متوقف حالياً. يرجى التواصل مع إدارة شهم.';
    case 'no_orderable_destination':
      return 'لا توجد مناطق توصيل مفعّلة ومسعّرة لحسابك بعد. يرجى التواصل مع إدارة شهم لإعداد المناطق والأسعار.';
    case 'unknown':
      return 'طلب كابتن غير متاح حالياً لحسابك. يرجى التواصل مع إدارة شهم.';
  }
}

/**
 * Orders are stored on the server and the SHAHM team offers each one to a Captain (Slice C1: one
 * private offer at a time, D-A117). Nothing is assigned automatically and nothing implies acceptance.
 */
export const DISPATCH_BY_SHAHM_TEAM = 'يُحفظ الطلب في خادم شهم ويبقى «بانتظار التوزيع» حتى يعرضه فريق شهم على كابتن. لا يُسند أي كابتن تلقائياً.';
/** Active deliveries are orders a Captain accepted; none right now. */
export const NO_ACTIVE_DELIVERIES = 'لا توجد توصيلات نشطة حالياً.';

/** Cancellation refusals (Slice C2, D-A91): the server decided under the order lock. */
export const CANCEL_CAPTAIN_ARRIVED = 'وصل الكابتن إلى المتجر، فلم يعد إلغاء الطلب متاحاً. تواصل مع فريق شهم عند الحاجة.';
export const CANCEL_ALREADY_CANCELLED = 'هذا الطلب ملغى بالفعل.';
export const CANCEL_NOT_POSSIBLE = 'لم يعد إلغاء هذا الطلب متاحاً.';
/**
 * The cancellation was sent but its answer was lost, so it may already be applied. Retrying sends the
 * same request again (same key) and returns the stored result.
 */
export const CANCEL_OUTCOME_UNKNOWN = 'تعذّر التأكد من إلغاء الطلب؛ قد يكون قد أُلغي. اضغط «تأكيد الإلغاء» مرة أخرى للتحقق: يُرسل الطلب نفسه ولن يتكرر شيء.';

/**
 * The order was sent but its answer was lost (connection, outage or an unreadable reply), so it may
 * already be saved. Retrying sends the same request again and returns the original order if it was
 * saved; it never creates a second one.
 */
export const ORDER_OUTCOME_UNKNOWN = 'تعذّر التأكد من حفظ الطلب في خادم شهم؛ قد يكون الطلب قد حُفظ. اضغط «إعادة المحاولة» للتحقق: يُرسل الطلب نفسه مرة أخرى ولن يُنشأ طلب مكرر.';
/** Shown on the form while a sent order's outcome is unknown and its review is closed. */
export const ORDER_OUTCOME_UNKNOWN_NOTICE = 'لم نتمكن من التأكد من حفظ آخر طلب أرسلته. تحقّق منه قبل إنشاء طلب جديد.';

/** Field codes from the server for an order, in the Merchant's words. */
const FIELD_MESSAGE: Record<string, string> = {
  customer_phone_invalid: 'رقم هاتف العميل يجب أن يتكوّن من 10 أرقام ويبدأ بـ 07، مثل 0791234567.',
  customer_name_too_long: 'اسم العميل أطول من المسموح.',
  delivery_notes_too_long: 'ملاحظات التوصيل أطول من المسموح.',
  goods_amount_negative: 'مجموع الطلب لا يمكن أن يكون سالباً.',
  goods_amount_too_large: 'مجموع الطلب أكبر من المسموح — تأكد من الرقم.',
  destination_required: 'اختر منطقة التوصيل.',
};

/** Message for a refused quote or order. Quote expiry and reuse are handled by re-quoting, not shown raw. */
export function merchantWriteMessage(failure: MerchantWriteFailure): string {
  switch (failure.kind) {
    case 'quote_expired':
      return 'انتهت صلاحية رسوم التوصيل المعروضة. راجع الرسوم المحدّثة ثم أكّد الطلب.';
    case 'quote_used':
      return 'رسوم التوصيل المعروضة استُخدمت لطلب سابق. راجع الرسوم المحدّثة ثم أكّد الطلب.';
    case 'ordering_unavailable':
      if (failure.destination) return 'منطقة التوصيل المختارة لم تعد متاحة لحسابك. اختر منطقة أخرى.';
      return failure.blockers.length ? failure.blockers.map(blockerMessage).join(' ') : blockerMessage('unknown');
    case 'captain_arrived':
      return CANCEL_CAPTAIN_ARRIVED;
    case 'order_cancelled':
      return CANCEL_ALREADY_CANCELLED;
    case 'not_cancellable':
      return CANCEL_NOT_POSSIBLE;
    case 'invalid': {
      const known = Object.values(failure.fields).map((code) => FIELD_MESSAGE[code]).filter(Boolean);
      return known.length ? known.join(' ') : 'بعض بيانات الطلب غير صالحة. راجعها ثم أعد المحاولة.';
    }
    default:
      return merchantReadMessage(failure);
  }
}
