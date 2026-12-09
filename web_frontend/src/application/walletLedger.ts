import type { DeliveryOrder, ID, Money } from '@/domain/types';
import { COMMISSION_RATE_ERROR, commissionFils, isValidCommissionBp } from '@/domain/commission';
import { commissionKey, debitKey, debitReasonError, rechargeKey, walletAmountError } from '@/domain/wallet';
import { ADMIN_ACTOR, SYSTEM_ACTOR, type AppData } from './data';
import { uid } from './orderMutations';
import { done, fail, ok, type Result } from './result';

// Wallet and commission use cases, run inside one store update (immer draft) so the order and its
// ledger entry change together. That is the demo's unit of work only: production needs one
// database transaction with unique keys (docs/wallet-commission-backend-contract.md).

/**
 * Admin top-up after verifying the payment outside the system. One entry per `operationId`: a
 * retried or double-clicked confirmation returns the first result and never credits twice.
 * There is no free-text reason any more (owner, 2026-11-25); the entry keeps its id, key, actor
 * and time. No 5.000 JOD limit on the amount or the resulting balance (D-A109, 2026-12-09).
 */
export function rechargeCaptainWallet(d: AppData, now: number, captainId: ID, amount: Money, operationId: string): Result<{ duplicate: boolean }> {
  if (!d.captains.some((c) => c.id === captainId)) return fail('الكابتن غير موجود');
  if (!operationId.trim()) return fail('تعذّر تسجيل العملية، أعد المحاولة');
  const key = rechargeKey(operationId);
  const existing = d.walletTx.find((t) => t.idempotencyKey === key);
  if (existing) {
    return existing.captainId === captainId && existing.amount === amount ? ok({ duplicate: true }) : fail('رقم العملية مستخدم لعملية أخرى');
  }
  const amountError = walletAmountError(amount);
  if (amountError) return fail(amountError);
  d.walletTx.unshift({ id: uid('tx'), captainId, type: 'recharge', amount, createdAt: now, actor: ADMIN_ACTOR, idempotencyKey: key });
  return ok({ duplicate: false });
}

/**
 * Admin manual debit (D-A109/D-A110): an audited wallet adjustment. `amount` is the positive fils to
 * take; the entry is stored negative with the Admin actor, time and the required audit reason, and
 * one entry per `operationId` (a retried confirmation never debits twice). The balance never caps
 * it, so it may go below zero. It is never revenue (`realizedCommission` counts commission debits
 * only) and never touches delivery earnings (`captainDeliveryStats` reads orders only).
 */
export function debitCaptainWallet(d: AppData, now: number, captainId: ID, amount: Money, reason: string, operationId: string): Result<{ duplicate: boolean }> {
  if (!d.captains.some((c) => c.id === captainId)) return fail('الكابتن غير موجود');
  if (!operationId.trim()) return fail('تعذّر تسجيل العملية، أعد المحاولة');
  const key = debitKey(operationId);
  const existing = d.walletTx.find((t) => t.idempotencyKey === key);
  if (existing) {
    return existing.captainId === captainId && existing.amount === -amount ? ok({ duplicate: true }) : fail('رقم العملية مستخدم لعملية أخرى');
  }
  const amountError = walletAmountError(amount);
  if (amountError) return fail(amountError);
  const reasonError = debitReasonError(reason);
  if (reasonError) return fail(reasonError);
  d.walletTx.unshift({ id: uid('tx'), captainId, type: 'manual_debit', amount: -amount, createdAt: now, actor: ADMIN_ACTOR, reason: reason.trim(), idempotencyKey: key });
  return ok({ duplicate: false });
}

/**
 * Snapshots the current rate and amount on the order (prototype moment: acceptance). This is **not**
 * a hold: nothing is reserved from the wallet and the balance does not change. Later rate changes
 * never touch an existing snapshot. The snapshot moment itself is an open owner question.
 */
export function snapshotCommission(d: AppData, order: DeliveryOrder) {
  if (order.commissionFils !== undefined) return;
  order.commissionBp = d.settings.commissionBp;
  order.commissionFils = commissionFils(order.deliveryPrice, d.settings.commissionBp);
}

/**
 * Posts the order's single commission debit when it is delivered — the only financial effect of an
 * order on the Captain wallet. Idempotent: a
 * retried completion finds the existing `commission:{orderId}` entry and adds nothing. Orders
 * accepted before commission existed have no snapshot and are never charged. A low balance never
 * blocks the delivery; the balance may go negative and the eligibility rule then applies.
 */
export function settleDeliveredCommission(d: AppData, order: DeliveryOrder, now: number) {
  if (order.status !== 'delivered' || !order.captainId || order.commissionFils === undefined) return;
  const key = commissionKey(order.id);
  if (d.walletTx.some((t) => t.idempotencyKey === key)) return;
  if (order.commissionFils === 0) return; // a 0% rate leaves nothing to post
  d.walletTx.unshift({
    id: uid('tx'),
    captainId: order.captainId,
    type: 'commission_debit',
    amount: -order.commissionFils,
    createdAt: now,
    actor: SYSTEM_ACTOR,
    orderId: order.id,
    commissionBp: order.commissionBp,
    idempotencyKey: key,
  });
}

/** Admin changes the global rate; audited with old and new values, applied to later snapshots only. */
export function updateCommissionRate(d: AppData, now: number, bp: number): Result {
  if (!isValidCommissionBp(bp)) return fail(COMMISSION_RATE_ERROR);
  const previousBp = d.settings.commissionBp;
  if (previousBp === bp) return fail('النسبة الجديدة مطابقة للنسبة الحالية');
  d.settings.commissionBp = bp;
  d.adminAudit.unshift({ id: uid('au'), kind: 'commission_rate', previousBp, nextBp: bp, actor: ADMIN_ACTOR, at: now });
  return done;
}
