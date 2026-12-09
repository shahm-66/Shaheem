/**
 * Live Admin Captain wallets (D-A109, read-only for now): the port the real `/admin/wallets` screen
 * reads. The balance is the server's exact signed fils text and `allowsNewWork` is the server's own
 * balance check (`balance_fils > -1000`) — one wallet criterion, not a dispatch authorization or an
 * account activation. The web never recomputes either, never holds a local balance and
 * never shows the prototype's 5.000 JOD limit, holds or demo money.
 *
 * No React, no browser APIs and no transport here: the HTTP adapter is
 * `infrastructure/data/repositories/adminCaptainWalletsRepository.ts`, wired in `app/backend.ts`.
 */
import type { AdminRead } from './adminMerchants';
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

export interface AdminCaptainWalletsPort {
  /** Every Captain with the current wallet balance. A failed read is a failure, never an empty list. */
  list(): Promise<AdminRead<CaptainWalletView[]>>;
}
