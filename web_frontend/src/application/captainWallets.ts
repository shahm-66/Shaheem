/**
 * Captain wallets (Admin): the port the wallet screen talks to, and the pure input rules it shows
 * before asking the server. The **server** is the only source of truth for balances, recharges and
 * debits (owner, 2026-12-06): nothing here moves money, and no balance is ever computed in the
 * browser — after a write the screen shows the balance the server returns.
 *
 * No React, no browser APIs and no transport here: the HTTP adapter is
 * `infrastructure/data/repositories/captainWalletRepository.ts`, wired in `app/backend.ts`.
 */

/** One row of the wallet table, as the server reports it (`AdminCaptainDto`). */
export interface CaptainWalletRow {
  captainUserId: string;
  fullName: string;
  username: string;
  isActive: boolean;
  isAvailable: boolean;
  /** Integer fils. Read from the server, never derived in the browser. */
  balanceFils: number;
}

export type WalletOperationKind = 'recharge' | 'debit';

/** The server's answer to a recharge or debit: the entry it recorded and the balances around it. */
export interface WalletOperationResult {
  entryId: string;
  kind: WalletOperationKind;
  amountFils: number;
  balanceBeforeFils: number;
  balanceAfterFils: number;
  /** ISO-8601 server time. */
  recordedAt: string;
}

/**
 * Typed failures. `not_available` = the server has no wallet-write route yet (Finance slice not
 * deployed): the screen says the service is not connected, never that money moved.
 */
export type WalletFailure =
  | { kind: 'not_available' }
  | { kind: 'amount_invalid' }
  | { kind: 'amount_over_limit' }
  | { kind: 'insufficient_balance'; balanceFils: number | null }
  | { kind: 'not_found' }
  | { kind: 'idempotency_conflict' }
  | { kind: 'session' }
  | { kind: 'forbidden' }
  | { kind: 'busy' }
  | { kind: 'rate_limited'; retryAfterSeconds: number | null }
  | { kind: 'unavailable' }
  | { kind: 'network' }
  | { kind: 'unexpected' };

export type WalletOutcome<T> = { ok: true; value: T } | { ok: false; failure: WalletFailure };

/** What the wallet screen needs from the backend. The server authorizes every call (Admin only). */
export interface CaptainWalletPort {
  /** Every Captain with the wallet balance stored on the server. */
  list(): Promise<WalletOutcome<CaptainWalletRow[]>>;
  /**
   * Records one recharge or debit. `idempotencyKey` is created once per dialog and reused on a
   * retry, so a lost response never moves money twice.
   */
  apply(captainUserId: string, kind: WalletOperationKind, amountFils: number, idempotencyKey: string): Promise<WalletOutcome<WalletOperationResult>>;
}

/** Owner decision (2026-12-06): at most 5.000 JOD **per recharge**; several recharges are allowed. */
export const MAX_RECHARGE_FILS = 5_000;
export const AMOUNT_INVALID = 'أدخل مبلغاً موجباً بالدينار، مثل 2.5';
export const RECHARGE_OVER_LIMIT = 'الحد الأقصى للشحن 5.000 د.أ في العملية الواحدة';
export const DEBIT_OVER_BALANCE = 'مبلغ الخصم أكبر من الرصيد الحالي';

/** Why a recharge amount is refused before calling the server, or null. The server re-checks. */
export function rechargeAmountError(amountFils: number | null): string | null {
  if (amountFils === null || !Number.isSafeInteger(amountFils) || amountFils <= 0) return AMOUNT_INVALID;
  if (amountFils > MAX_RECHARGE_FILS) return RECHARGE_OVER_LIMIT;
  return null;
}

/**
 * Why a debit amount is refused before calling the server, or null. A manual debit may not take the
 * balance below zero (no approved rule allows it); the server enforces this atomically.
 */
export function debitAmountError(amountFils: number | null, balanceFils: number): string | null {
  if (amountFils === null || !Number.isSafeInteger(amountFils) || amountFils <= 0) return AMOUNT_INVALID;
  if (amountFils > Math.max(0, balanceFils)) return DEBIT_OVER_BALANCE;
  return null;
}

/** The balance a confirmed operation would leave — a preview only; the server's answer is what is shown after. */
export const previewBalance = (balanceFils: number, kind: WalletOperationKind, amountFils: number) =>
  kind === 'recharge' ? balanceFils + amountFils : balanceFils - amountFils;

/** A failed write may be retried with the **same** key only when no definitive answer arrived. */
export const isRetryableWalletFailure = (failure: WalletFailure): boolean =>
  failure.kind === 'network' || failure.kind === 'unavailable' || failure.kind === 'busy' || failure.kind === 'rate_limited';

/** Arabic message for a failure (presentation picks it up as is). */
export function walletFailureMessage(failure: WalletFailure): string {
  switch (failure.kind) {
    case 'not_available': return 'الخدمة غير متاحة حالياً — بانتظار ربط عمليات المحفظة في الخادم. لم يُنفَّذ أي شيء.';
    case 'amount_invalid': return AMOUNT_INVALID;
    case 'amount_over_limit': return RECHARGE_OVER_LIMIT;
    case 'insufficient_balance': return DEBIT_OVER_BALANCE;
    case 'not_found': return 'الكابتن غير موجود على الخادم.';
    case 'idempotency_conflict': return 'هذه العملية سُجّلت سابقاً بقيمة مختلفة. أغلق النافذة وابدأ من جديد.';
    case 'session': return 'انتهت جلسة الإدارة على الخادم. سجّل الدخول من جديد.';
    case 'forbidden': return 'لا تملك صلاحية تنفيذ عمليات المحفظة.';
    case 'busy': return 'المحفظة قيد التحديث الآن. حاول مرة أخرى بعد لحظات.';
    case 'rate_limited': return 'طلبات كثيرة. حاول بعد قليل.';
    case 'unavailable': return 'الخادم غير متاح مؤقتاً. حاول مرة أخرى.';
    case 'network': return 'تعذّر الوصول إلى الخادم. تحقق من الاتصال ثم أعد المحاولة؛ لن تتكرر العملية.';
    case 'unexpected': return 'حدث خطأ غير متوقع. لم يُعرض أي نجاح.';
  }
}
