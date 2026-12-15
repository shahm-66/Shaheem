/**
 * Live Admin commission setting: the port the real `/admin/settings` card talks to
 * (`GET/PATCH /admin/commission`, `GET /admin/commission/history`). One global rate in basis points.
 * The server validates, audits and applies it; the web computes no commission from it.
 *
 * No React, no browser APIs and no transport here: the HTTP adapter is
 * `infrastructure/data/repositories/adminCommissionRepository.ts`, wired in `app/backend.ts`.
 */
import type { AdminRead, AdminWrite } from './adminMerchants';
import type { ID } from '@/domain/types';

export interface CommissionRateView {
  /** Basis points: 2000 = 20%. */
  rateBp: number;
  /** The server's raw value, sent back to guard the next change. */
  updatedAt: string;
}

export interface CommissionRateChangeView {
  changedAt: number;
  previousBp: number;
  nextBp: number;
  adminUserId: ID;
  /** The Admin's full name, else the username; null when the server knows neither. */
  adminName: string | null;
}

export interface CommissionRateDraft {
  rateBp: number;
  /** The `updatedAt` the Admin was looking at: a newer change makes the save fail with `stale`. */
  expectedUpdatedAt: string;
}

export interface AdminCommissionPort {
  rate(): Promise<AdminRead<CommissionRateView>>;
  /** Recent changes, newest first. */
  history(limit: number): Promise<AdminRead<CommissionRateChangeView[]>>;
  changeRate(draft: CommissionRateDraft, idempotencyKey: string): Promise<AdminWrite<CommissionRateView>>;
}
