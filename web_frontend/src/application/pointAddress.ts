import type { LatLng } from '@/domain/types';

/**
 * Address lookup for a point the Admin tapped on a map (D-A124). The server asks the provider; the browser
 * never does. "No address" is a successful answer and stays distinct from every failure.
 */
export type PointAddressFailure =
  /** The service is not configured, or the provider refused it. Trying again does not help by itself. */
  | { kind: 'denied' }
  /** The provider's quota is used up. */
  | { kind: 'quota'; retryAfterSeconds: number }
  /** This Admin asked too often. */
  | { kind: 'rate_limited'; retryAfterSeconds: number }
  /** No answer, or a temporary failure of the server or the provider. */
  | { kind: 'temporary' }
  /** The server session is over, or it is not an Admin session. */
  | { kind: 'session' }
  /** The caller cancelled, or the session changed meanwhile. Nothing to show. */
  | { kind: 'cancelled' };

/** `address: null` means the provider answered that it has none for this point. */
export type PointAddressResult = { ok: true; address: string | null } | { ok: false; failure: PointAddressFailure };

export interface PointAddressPort {
  lookup(point: LatLng, signal: AbortSignal): Promise<PointAddressResult>;
}

/** The exact point as text. Points that differ at all stay different; nothing is rounded. */
export const pointKey = (p: LatLng): string => `${p.lat},${p.lng}`;
