import { isValidLatLng } from '@/domain/geo';
import { IDLE_STALE_AFTER_SEC } from '@/domain/location';
import type { LatLng } from '@/domain/types';

/**
 * Admin live map (owner, 2026-12-06): real Captain positions only — reported by the Captain app to
 * the server (every 60 s while Available without an order) and read back here. Nothing in the
 * browser invents, moves or simulates a position. No React, browser APIs or transport here.
 */

/** One Captain position as the server reports it. `receivedAt` is the server's receive time. */
export interface ServerCaptainPosition {
  captainUserId: string;
  fullName: string;
  isActive: boolean;
  isAvailable: boolean;
  hasActiveOrder: boolean;
  position: LatLng | null;
  /** ISO-8601 server time the last sample was received, or null when none. */
  receivedAt: string | null;
}

export type LocationsFailure =
  | { kind: 'not_available' }
  | { kind: 'session' }
  | { kind: 'forbidden' }
  | { kind: 'unavailable' }
  | { kind: 'network' }
  | { kind: 'unexpected' };

export type LocationsOutcome<T> = { ok: true; value: T } | { ok: false; failure: LocationsFailure };

export interface CaptainLocationsPort {
  /** The current snapshot of Captain positions, from the server. */
  snapshot(): Promise<LocationsOutcome<ServerCaptainPosition[]>>;
}

/** Re-read the snapshot once a minute, matching the Captains' reporting cadence (no fast polling). */
export const LIVE_MAP_REFRESH_MS = 60_000;

export interface LiveMapCaptain {
  captainUserId: string;
  fullName: string;
  position: LatLng;
  receivedAtMs: number;
  /** Older than the freshness limit: listed with its last update, never pinned as current. */
  stale: boolean;
}

/**
 * Who appears on the live map: active, Available Captains **without** an active order, with a valid
 * position the server has received. Unavailable, suspended, busy and never-reported Captains are
 * left out. A position older than `IDLE_STALE_AFTER_SEC` is marked stale (listed, not pinned).
 */
export function liveMapCaptains(rows: ServerCaptainPosition[], now: number): LiveMapCaptain[] {
  const out: LiveMapCaptain[] = [];
  for (const r of rows) {
    if (!r.isActive || !r.isAvailable || r.hasActiveOrder || !r.position || !isValidLatLng(r.position)) continue;
    if (r.position.lat === 0 && r.position.lng === 0) continue;
    const receivedAtMs = r.receivedAt ? Date.parse(r.receivedAt) : Number.NaN;
    if (!Number.isFinite(receivedAtMs)) continue;
    out.push({ captainUserId: r.captainUserId, fullName: r.fullName, position: r.position, receivedAtMs, stale: now - receivedAtMs > IDLE_STALE_AFTER_SEC * 1000 });
  }
  return out.sort((a, b) => a.fullName.localeCompare(b.fullName, 'ar'));
}

export function locationsFailureMessage(failure: LocationsFailure): string {
  switch (failure.kind) {
    case 'not_available': return 'لا تتوفر مواقع حقيقية بعد — بانتظار ربط تتبع الكباتن في الخادم.';
    case 'session': return 'انتهت جلسة الإدارة على الخادم. سجّل الدخول من جديد.';
    case 'forbidden': return 'لا تملك صلاحية عرض مواقع الكباتن.';
    case 'unavailable': return 'الخادم غير متاح مؤقتاً.';
    case 'network': return 'تعذّر الوصول إلى الخادم.';
    case 'unexpected': return 'تعذّر قراءة مواقع الكباتن.';
  }
}
