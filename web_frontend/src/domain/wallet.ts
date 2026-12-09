import type { DeliveryOrder, ID, Money, WalletTransaction } from './types';

/**
 * Wallet amounts (D-A109, 2026-12-09, superseding the D-A75/D-A84 5.000 JOD resulting-balance
 * ceiling): an Admin recharge or manual debit is any positive whole number of fils. There is no
 * limit on the amount or on the resulting balance, and the current balance never caps a debit, so a
 * debit may take the balance below zero.
 */
export const RECHARGE_AMOUNT_ERROR = 'أدخل مبلغاً موجباً، مثل 5 أو 2.5';
export const DEBIT_REASON_ERROR = 'اكتب سبب الخصم';
/** Same audit-reason limit as the server (R5). */
export const MAX_DEBIT_REASON_LENGTH = 500;
export const DEBIT_REASON_TOO_LONG = `سبب الخصم طويل جداً (${MAX_DEBIT_REASON_LENGTH} حرف كحد أقصى)`;

/**
 * D-A109 work threshold: new work needs a balance strictly above −1,000 fils. At or below it the
 * Captain must top up. The demo shows this as a warning only; the server enforces it.
 */
export const WORK_THRESHOLD_FILS: Money = -1_000;
export const blocksNewWork = (balance: Money): boolean => balance <= WORK_THRESHOLD_FILS;

/** Why a recharge or debit amount is refused, or null: a positive integer number of fils, no upper limit (D-A109). */
export function walletAmountError(amount: Money): string | null {
  return Number.isInteger(amount) && amount > 0 ? null : RECHARGE_AMOUNT_ERROR;
}

/** Why a manual-debit audit reason is refused, or null (required, trimmed, ≤ 500 characters). */
export function debitReasonError(reason: string): string | null {
  const clean = reason.trim();
  if (!clean) return DEBIT_REASON_ERROR;
  return clean.length > MAX_DEBIT_REASON_LENGTH ? DEBIT_REASON_TOO_LONG : null;
}

/** One ledger entry per business operation, whatever is retried. */
export const rechargeKey = (operationId: string) => `recharge:${operationId}`;
export const debitKey = (operationId: string) => `debit:${operationId}`;
export const commissionKey = (orderId: ID) => `commission:${orderId}`;

/** Ledger balance: the signed sum of every entry (credits minus commission and manual debits). One balance only. */
export function ledgerBalance(tx: WalletTransaction[], captainId: ID): Money {
  return tx.filter((t) => t.captainId === captainId).reduce((sum, t) => sum + t.amount, 0);
}

/**
 * Lifetime delivery statistics for one Captain (owner decision 2026-12-02, earnings formula):
 * earnings = Σ (full delivery fee − the commission snapshot locked on that order) over every order
 * this Captain **completed** (`captainId` on a delivered order is the completing Captain, so a
 * reassigned order counts once, for whoever delivered it). Wallet top-ups and goods value never
 * count, and fuel is never deducted. A delivered order without a commission snapshot is never
 * treated as 0% commission: `earnings` becomes null and `missingSnapshots` says how many.
 */
export interface CaptainDeliveryStats {
  deliveredCount: number;
  /** Net earnings in fils, or null when at least one delivered order lacks its commission snapshot. */
  earnings: Money | null;
  missingSnapshots: number;
}

export function captainDeliveryStats(orders: ReadonlyArray<DeliveryOrder>, captainId: ID): CaptainDeliveryStats {
  let deliveredCount = 0;
  let net = 0;
  let missingSnapshots = 0;
  for (const o of orders) {
    if (o.status !== 'delivered' || o.captainId !== captainId) continue;
    deliveredCount += 1;
    if (o.commissionFils === undefined) missingSnapshots += 1;
    else net += o.deliveryPrice - o.commissionFils;
  }
  return { deliveredCount, earnings: missingSnapshots > 0 ? null : net, missingSnapshots };
}

/**
 * SHAHM's realised commission revenue: the finalised commission debits (as a positive amount).
 * Top-ups and Admin manual debits (`manual_debit`, D-A109) are never revenue. Gross revenue, not profit after costs.
 */
export function realizedCommission(tx: WalletTransaction[], include: (t: WalletTransaction) => boolean = () => true): Money {
  return tx.filter((t) => t.type === 'commission_debit' && include(t)).reduce((sum, t) => sum - t.amount, 0);
}
