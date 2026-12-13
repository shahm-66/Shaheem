/**
 * Live Admin Captain wallets (D-A109): the port the real `/admin/wallets` screen reads and writes
 * (recharge and Admin debit, R5 `POST /admin/captains/{id}/recharges` and `/debits`). The balance is the server's exact signed fils text and `allowsNewWork` is the server's own
 * balance check (`balance_fils > -1000`) — one wallet criterion, not a dispatch authorization or an
 * account activation. The web never recomputes either, never holds a local balance and
 * never shows the prototype's 5.000 JOD limit, holds or demo money.
 *
 * No React, no browser APIs and no transport here: the HTTP adapter is
 * `infrastructure/data/repositories/adminCaptainWalletsRepository.ts`, wired in `app/backend.ts`.
 */
import type { AdminRead, AdminWrite } from './adminMerchants';
import type { TablePage } from './tablePage';
import { parseJodAmount } from '@/domain/money';
import type { ID } from '@/domain/types';

export interface CaptainWalletView {
  userId: ID;
  username: string;
  fullName: string;
  phone: string;
  /** May this account sign in. */
  active: boolean;
  available: boolean;
  /** Exact signed base-10 fils as the server sent it; `null` = this row's balance is unavailable. */
  balanceExact: string | null;
  /** The server's wallet balance check (`> -1000`) only; never derived in the browser. */
  allowsNewWork: boolean;
}

export type WalletOperationKind = 'recharge' | 'debit';

/**
 * A recharge carries the amount only. Collecting the money (CliQ, transfer, cash…) is the business
 * owner's responsibility and is not requested in the system yet (D-A110, 2026-12-09), so no transfer
 * method or reference is collected. The Admin records the recharge after receiving the money.
 */
export interface RechargeDraft { amountFils: number }
/** An audited manual debit; the reason is the audit reason and is required by the server. */
export interface DebitDraft { amountFils: number; reason: string }

/** The server's receipt for either write, reduced to what the screen shows. */
export interface WalletReceiptView {
  entryId: ID;
  kind: 'recharge_credit' | 'manual_adjustment';
  amountFils: number;
  /** Exact signed base-10 fils after the write. */
  balanceAfterExact: string;
  /** The server's balance check after the write. */
  allowsNewWork: boolean;
  /** Fils still needed to pass the balance check (0 when it passes). */
  amountNeededForWorkFils: number;
  recordedAt: string;
}

export interface AdminCaptainWalletsPort {
  /** One page of Captains with their current wallet balances. */
  list(page: number, signal?: AbortSignal): Promise<AdminRead<TablePage<CaptainWalletView>>>;
  recharge(captainUserId: ID, draft: RechargeDraft, idempotencyKey: string): Promise<AdminWrite<WalletReceiptView>>;
  debit(captainUserId: ID, draft: DebitDraft, idempotencyKey: string): Promise<AdminWrite<WalletReceiptView>>;
}

/** Server limits mirrored for early, inline messages; the server stays the authority. */
export const MAX_WALLET_AMOUNT_FILS = Number.MAX_SAFE_INTEGER;
export const MAX_DEBIT_REASON_LENGTH = 500;
/** Preview only: the server decides the badge. A balance at or below this blocks new work (D-A109). */
export const WORK_THRESHOLD_FILS = -1000n;

export type AmountCheck = { ok: true; fils: number } | { ok: false; message: string };

/**
 * Reads the typed JOD amount into whole fils without a float (three decimals at most). There is no
 * 5.000 JOD limit on the amount, and the current balance never caps a debit (D-A109).
 */
export function checkWalletAmount(raw: string): AmountCheck {
  const parsed = parseJodAmount(raw);
  if (!parsed.ok) {
    switch (parsed.reason) {
      case 'empty': return { ok: false, message: 'أدخل المبلغ' };
      case 'precision': return { ok: false, message: 'المبلغ بثلاث خانات عشرية كحد أقصى (فلس)' };
      case 'ambiguous': return { ok: false, message: 'استخدم النقطة للخانات العشرية، مثل 1.500' };
      default: return { ok: false, message: 'أدخل مبلغاً صحيحاً بالدينار، مثل 2.500' };
    }
  }
  if (parsed.fils <= 0) return { ok: false, message: 'المبلغ يجب أن يكون أكبر من صفر' };
  if (parsed.fils > MAX_WALLET_AMOUNT_FILS) return { ok: false, message: 'المبلغ أكبر من المسموح' };
  return { ok: true, fils: parsed.fils };
}

/** The expected balance after the write, as exact signed fils text; `null` when the balance is unavailable. */
export function expectedBalanceExact(balanceExact: string | null, kind: WalletOperationKind, amountFils: number): string | null {
  if (balanceExact === null) return null;
  const amount = BigInt(amountFils);
  return String(BigInt(balanceExact) + (kind === 'recharge' ? amount : -amount));
}

/** Preview of the server rule `balance_fils > -1000`; used only to warn before a debit. */
export const wouldBlockNewWork = (balanceExact: string) => BigInt(balanceExact) <= WORK_THRESHOLD_FILS;
