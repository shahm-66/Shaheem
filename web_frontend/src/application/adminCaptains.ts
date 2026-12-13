/**
 * Live Admin Captain management (`/admin/captains`, 2026-12-13): the port the real screen reads and
 * writes. Everything shown comes from the server; the account status, the Captain's own availability,
 * the wallet balance check and the offer eligibility are four separate facts and are never derived
 * from each other here.
 *
 * Not part of this port on purpose: wallet recharge (waits for the owner's approved handoff), live
 * location (no Admin tracking read) and completed deliveries (the server cannot complete an order yet).
 *
 * No React, no browser APIs and no transport here: the HTTP adapter is
 * `infrastructure/data/repositories/adminCaptainsRepository.ts`, wired in `app/backend.ts`. A password
 * passes through `resetPassword` only and is never part of a read.
 */
import type { CaptainWalletView } from './adminCaptainWallets';
import type { AdminRead, AdminWrite } from './adminMerchants';
import type { ID } from '@/domain/types';
import type { TablePage } from './tablePage';

/** One row of the Captain table. `rating` null = not rated; 0 is a real rating (D-A86). */
export interface AdminCaptainRowView extends CaptainWalletView {
  /** «رقم الكابتن» as the server formats it, such as `KP-0001` (D-A120). Shown and searched, never sent as an id. */
  captainNumber: string;
  rating: number | null;
}

export interface AdminCaptainDetailView extends AdminCaptainRowView {
  /** When the current rating was set, or null. */
  ratedAt: number | null;
  /** Admin-only notes; never shown to the Captain or a Merchant. */
  notes: string;
  createdAt: number;
}

/** The server's answer to "can this Captain take a private offer now?". Not tied to one order. */
export interface CaptainEligibilityView {
  eligible: boolean;
  /** The server's reason codes (see `eligibilityReasonLabel`); empty when eligible. */
  reasons: string[];
  checkedAt: number;
}

export interface CaptainProfileDraft { fullName: string; username: string; phone: string }
export interface CaptainRatingDraft { rating: number | null; notes: string }

export interface CaptainDirectoryQuery {
  q?: string;
  status?: 'active' | 'inactive';
  availability?: 'available' | 'unavailable';
  page: number;
}

export interface AdminCaptainsPort {
  /** A read with a `signal` is cancelled with it, down to the database. */
  list(query: CaptainDirectoryQuery, signal?: AbortSignal): Promise<AdminRead<TablePage<AdminCaptainRowView>>>;
  detail(captainId: ID): Promise<AdminRead<AdminCaptainDetailView>>;
  eligibility(captainId: ID): Promise<AdminRead<CaptainEligibilityView>>;
  updateProfile(captainId: ID, draft: CaptainProfileDraft, idempotencyKey: string): Promise<AdminWrite<AdminCaptainDetailView>>;
  setRating(captainId: ID, draft: CaptainRatingDraft, idempotencyKey: string): Promise<AdminWrite<AdminCaptainDetailView>>;
  /** Sign-in access only. The server refuses a suspension during an active delivery. */
  setAccountActive(userId: ID, active: boolean, idempotencyKey: string): Promise<AdminWrite<{ active: boolean; revokedSessions: number }>>;
  resetPassword(userId: ID, newPassword: string, idempotencyKey: string): Promise<AdminWrite<{ revokedSessions: number }>>;
}

/** The table's part of a detail answer, so one confirmed write updates both places. */
export const captainRowOf = ({ ratedAt: _at, notes: _notes, createdAt: _created, ...row }: AdminCaptainDetailView): AdminCaptainRowView => row;

/** Server limits mirrored for inline messages; the server stays the authority. */
export const MAX_CAPTAIN_NAME_LENGTH = 100;
export const MAX_CAPTAIN_NOTES_LENGTH = 2000;
/** The server's username rule (D-A65): 4–30 letters, digits, «_» or «.». Narrower than the demo's. */
const SERVER_USERNAME = /^[A-Za-z0-9_.]{4,30}$/;
export const isServerUsername = (username: string) => SERVER_USERNAME.test(username.trim());

export type RatingCheck = { ok: true; rating: number | null } | { ok: false; message: string };

/** Reads the typed rating: blank = not rated, otherwise 0–5 with at most two decimals (D-A86). */
export function checkRating(raw: string): RatingCheck {
  const text = raw.trim()
    .replace(/[٠-٩۰-۹]/g, (ch) => String(ch.charCodeAt(0) - (ch >= '۰' ? 0x06f0 : 0x0660)))
    .replace('٫', '.');
  if (!text) return { ok: true, rating: null };
  if (!/^\d+(\.\d+)?$/.test(text) || Number(text) > 5) return { ok: false, message: 'التقييم رقم من 0 إلى 5' };
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { ok: false, message: 'خانتان عشريتان كحد أقصى، مثل 4.25' };
  return { ok: true, rating: Number(text) };
}
