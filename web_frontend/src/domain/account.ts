// Account identity rules shared by the Admin forms and the store (one rule, one message).

/** Login username syntax (unchanged): 3–30 English letters, digits, «.», «_» or «-». */
export const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,30}$/;
export const USERNAME_INVALID = 'اسم المستخدم: 3 أحرف إنجليزية أو أرقام على الأقل';
export const USERNAME_TAKEN = 'اسم المستخدم مستخدم مسبقاً. اختر اسم مستخدم آخر.';

/** Usernames are stored without outer spaces; that trimmed value is what users see. */
export const normalizeUsername = (username: string) => username.trim();
/**
 * The one comparison key for login and uniqueness: outer spaces removed, case-insensitive. Every
 * Merchant, Captain and the Admin share one namespace.
 */
export const canonicalUsername = (username: string) => username.trim().toLowerCase();
export const isValidUsername = (username: string) => USERNAME_PATTERN.test(normalizeUsername(username));

/**
 * Rules of a NEW password (owner, D-P53): one policy for Admin, Merchant and Captain, the same as the
 * server's. Checked exactly as typed, never trimmed, and never at sign-in: an existing password may
 * predate these rules. The server decides; only it holds the list of common passwords.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
/** The only permitted symbol: ASCII underscore (U+005F). */
export const UNDERSCORE = '_';
/**
 * Shortest username, without its underscores, that is also searched for with underscores ignored.
 * Below this, a name such as `a__` would refuse every password holding an "a".
 */
const MIN_FOLDED_USERNAME_LENGTH = 3;
export const PASSWORD_HINT = `${PASSWORD_MIN_LENGTH} أحرف على الأقل: حرف إنجليزي كبير (A–Z) وحرف إنجليزي صغير (a–z) ورقم (0–9) والشرطة السفلية «${UNDERSCORE}». لا تُقبل المسافات ولا أي رمز آخر، ولا اسم المستخدم.`;
/** Shown wherever a demo password is set or used: it is never saved (D-A118). */
export const DEMO_PASSWORD_NOTE = 'كلمات مرور حسابات العرض لا تُحفظ، وتعمل في هذا التبويب حتى إعادة تحميل الصفحة. بعدها ادخل من «أدوات وحسابات العرض» دون كلمة مرور.';
export const ACCOUNT_PASSWORD_REQUIRED = 'كلمة المرور مطلوبة';

/** The server's field codes and their Arabic text. A message names the rule, never the typed value. */
const PASSWORD_MESSAGES: Record<string, string> = {
  password_required: ACCOUNT_PASSWORD_REQUIRED,
  password_too_short: `كلمة المرور أقصر من ${PASSWORD_MIN_LENGTH} أحرف.`,
  password_too_long: `كلمة المرور أطول من ${PASSWORD_MAX_LENGTH} حرفاً.`,
  password_missing_uppercase: 'أضف حرفاً إنجليزياً كبيراً (A–Z).',
  password_missing_lowercase: 'أضف حرفاً إنجليزياً صغيراً (a–z).',
  password_missing_digit: 'أضف رقماً (0–9).',
  password_missing_underscore: `أضف الشرطة السفلية «${UNDERSCORE}».`,
  password_invalid_character: 'احذف المسافات وأي حرف أو رمز غير مسموح.',
  password_too_common: 'كلمة المرور شائعة ويسهل تخمينها. اختر غيرها.',
  password_contains_username: 'يجب ألا تحتوي كلمة المرور على اسم المستخدم.',
};

/** The server's comparison copy: lower case, without underscores. */
const fold = (value: string) => value.split(UNDERSCORE).join('').toLowerCase();

/** Whether the password holds the username, as written or with underscores ignored on both sides. */
function containsUsername(password: string, username: string): boolean {
  const name = canonicalUsername(username);
  if (!name) return false;
  if (password.toLowerCase().includes(name)) return true;
  const folded = fold(name);
  return folded.length >= MIN_FOLDED_USERNAME_LENGTH && fold(password).includes(folded);
}

/** Codes of every rule the new password breaks, length first; empty when it may be sent. */
export function newPasswordCodes(password: string, username = ''): string[] {
  if (!password) return ['password_required'];
  const length = [...password].length;
  const broken: Array<[boolean, string]> = [
    [length < PASSWORD_MIN_LENGTH, 'password_too_short'],
    [length > PASSWORD_MAX_LENGTH, 'password_too_long'],
    [!/[A-Z]/.test(password), 'password_missing_uppercase'],
    [!/[a-z]/.test(password), 'password_missing_lowercase'],
    [!/[0-9]/.test(password), 'password_missing_digit'],
    [!password.includes(UNDERSCORE), 'password_missing_underscore'],
    [/[^A-Za-z0-9_]/.test(password), 'password_invalid_character'],
    [containsUsername(password, username), 'password_contains_username'],
  ];
  return broken.filter(([isBroken]) => isBroken).map(([, code]) => code);
}

/** One sentence per broken rule; a code this client does not know yet gets a general sentence. */
export function passwordPolicyMessage(codes: string[]): string {
  const known = codes.map((code) => PASSWORD_MESSAGES[code]).filter(Boolean);
  return known.length ? known.join(' ') : 'كلمة المرور لا تطابق الشروط المطلوبة.';
}

/** The message for a new password, or undefined when it meets the rules. */
export function newPasswordError(password: string, username = ''): string | undefined {
  const codes = newPasswordCodes(password, username);
  return codes.length ? passwordPolicyMessage(codes) : undefined;
}
