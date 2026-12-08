import type { SignInFailure } from '@/app/backend';

/**
 * Message for a failed real Admin sign-in (`admin_web`). Never says which part of the credentials
 * was wrong. Moved here from the Captain registration review (2026-12-07), which no longer has its
 * own sign-in card. A missing API configuration is not a sign-in failure: the login page shows
 * {@link API_NOT_CONFIGURED} instead of the form.
 */
export function adminSignInMessage(failure: SignInFailure): string {
  switch (failure) {
    case 'invalid_credentials':
      return 'تعذّر تسجيل الدخول. تحقّق من اسم المستخدم وكلمة المرور لحساب مدير.';
    case 'rate_limited':
      return 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.';
    case 'unavailable':
      return 'خادم شهم غير متاح مؤقتاً. أعد المحاولة بعد قليل.';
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

export const API_NOT_CONFIGURED = 'الاتصال بخادم شهم غير مُعدّ في هذه النسخة، لذلك لا يمكن تسجيل الدخول. عيّن VITE_SHAHM_API_BASE_URL على عنوان الخادم عند تشغيل الواجهة.';
export const SESSION_EXPIRED = 'انتهت جلستك في خادم شهم. سجّل الدخول مرة أخرى.';

/**
 * Remembers that the Admin chose to sign out, so the guard can tell a chosen sign-out from a
 * session the server ended (refused refresh) and the login page can say which happened. Holds no
 * credential and is cleared by the next successful sign-in.
 */
let signedOutByChoice = false;
export const markAdminSignOut = () => {
  signedOutByChoice = true;
};
export const clearAdminSignOut = () => {
  signedOutByChoice = false;
};
export const adminSignedOutByChoice = () => signedOutByChoice;
