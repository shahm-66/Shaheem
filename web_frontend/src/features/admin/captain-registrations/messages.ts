import type {
  CaptainRegistrationRow,
  CaptainRegistrationStatus,
  RegistrationDecision,
  RegistrationDecisionResult,
  ReviewFailure,
} from '@/application/captainRegistrations';
import { statusOfDecision } from '@/application/captainRegistrations';
import type { SignInFailure } from '@/app/backend';

/** Arabic copy of the Captain registration review (D-A103). One place for every message. */
export const STATUS_LABEL: Record<CaptainRegistrationStatus, string> = {
  pending: 'قيد المراجعة',
  approved: 'تمت الموافقة',
  rejected: 'مرفوض',
};

/** Message for a failed queue read or decision. */
export function failureMessage(failure: ReviewFailure): string {
  switch (failure.kind) {
    case 'already_decided':
      return failure.status
        ? `اتخذ مدير آخر قراراً في هذا الطلب قبلك: ${STATUS_LABEL[failure.status]}. تم تحديث القائمة.`
        : 'اتخذ مدير آخر قراراً في هذا الطلب قبلك. تم تحديث القائمة.';
    case 'not_found':
      return 'لم يعد هذا الطلب موجوداً. تم تحديث القائمة.';
    case 'session':
      return 'انتهت جلسة الدخول إلى خادم شهم. سجّل الدخول مرة أخرى.';
    case 'forbidden':
      return 'هذا الحساب لا يملك صلاحية مراجعة طلبات التسجيل.';
    case 'busy':
      return 'الطلب قيد التحديث الآن.';
    case 'rate_limited':
      return failure.retryAfterSeconds ? `طلبات كثيرة. انتظر ${failure.retryAfterSeconds} ثانية.` : 'طلبات كثيرة. انتظر قليلاً.';
    case 'unavailable':
      return 'خادم شهم غير متاح مؤقتاً.';
    case 'network':
      return 'تعذّر الاتصال بخادم شهم. تحقّق من الاتصال.';
    case 'unexpected':
      return 'وصل رد غير متوقع من الخادم.';
  }
}

/** Toast for a decision the server accepted (or had already recorded). */
export function decisionMessage(
  row: CaptainRegistrationRow,
  decision: RegistrationDecision,
  result: RegistrationDecisionResult,
): { kind: 'success' | 'info'; message: string } {
  if (result.status !== statusOfDecision(decision)) {
    return { kind: 'info', message: `حالة طلب ${row.fullName} الآن: ${STATUS_LABEL[result.status]}.` };
  }
  if (!result.changed) {
    return { kind: 'info', message: `كان هذا القرار مسجلاً مسبقاً لطلب ${row.fullName}: ${STATUS_LABEL[result.status]}.` };
  }
  return decision === 'approve'
    ? { kind: 'success', message: `تمت الموافقة على ${row.fullName}. أصبح كابتن ويمكنه تسجيل الدخول في التطبيق.` }
    : { kind: 'success', message: `تم رفض طلب ${row.fullName}.` };
}

/** Message for a failed backend Admin sign-in. Never says which part of the credentials was wrong. */
export function signInFailureMessage(failure: SignInFailure): string {
  switch (failure) {
    case 'invalid_credentials':
      return 'تعذّر تسجيل الدخول. تحقّق من اسم المستخدم وكلمة المرور لحساب مدير.';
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
