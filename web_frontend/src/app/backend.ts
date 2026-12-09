import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { AdminCaptainWalletsPort } from '@/application/adminCaptainWallets';
import type { AdminMerchantsPort } from '@/application/adminMerchants';
import type { CaptainRegistrationReviewPort } from '@/application/captainRegistrations';
import type { MerchantPortalPort } from '@/application/merchantPortal';
import { parseApiBaseUrl } from '@/infrastructure/data/api/config';
import { createAdminCaptainsApi } from '@/infrastructure/data/api/modules/adminCaptains/adminCaptainsApi';
import { createAdminMerchantsApi } from '@/infrastructure/data/api/modules/adminMerchants/adminMerchantsApi';
import { createAuthApi } from '@/infrastructure/data/api/modules/auth/authApi';
import { createCaptainRegistrationsApi } from '@/infrastructure/data/api/modules/captainRegistrations/captainRegistrationsApi';
import { createMerchantApi } from '@/infrastructure/data/api/modules/merchant/merchantApi';
import { createBackendSession, type BackendAdmin, type BackendAdminSession, type BackendRole, type BackendSession, type BackendUser, type RestoreOutcome, type SignInFailure } from '@/infrastructure/data/api/session';
import { createApiTransport } from '@/infrastructure/data/api/transport';
import { createAdminCaptainWalletsRepository } from '@/infrastructure/data/repositories/adminCaptainWalletsRepository';
import { createAdminMerchantsRepository } from '@/infrastructure/data/repositories/adminMerchantsRepository';
import { createCaptainRegistrationReviewRepository } from '@/infrastructure/data/repositories/captainRegistrationReviewRepository';
<<<<<<< HEAD
import type { CaptainWalletPort } from '@/application/captainWallets';
import { createCaptainWalletsApi } from '@/infrastructure/data/api/modules/wallets/captainWalletsApi';
import { createCaptainWalletRepository } from '@/infrastructure/data/repositories/captainWalletRepository';
import type { CaptainLocationsPort } from '@/application/captainLocations';
import { createTrackingApi } from '@/infrastructure/data/api/modules/tracking/trackingApi';
import { createCaptainLocationsRepository } from '@/infrastructure/data/repositories/captainLocationsRepository';
import type { ExternalDeliveryDirectoryPort } from '@/application/externalDelivery';
import { createAdminMerchantsApi } from '@/infrastructure/data/api/modules/merchants/adminMerchantsApi';
import { createExternalDeliveryDirectoryRepository } from '@/infrastructure/data/repositories/externalDeliveryDirectoryRepository';

/**
 * Composition root for the real SHAHM API. One configuration source, one transport and one
 * backend Admin session for every screen that is connected: the Captain registration review
 * (D-A103) and Captain wallets (balances, recharge, debit — money is server-side only, owner
 * 2026-12-06). Other web screens stay on the localStorage prototype.
=======
import { createMerchantPortalRepository } from '@/infrastructure/data/repositories/merchantPortalRepository';

/**
 * Composition root for the real SHAHM API. One configuration source, one transport and one
 * backend browser session (Admin **or** Merchant — one per browser, because both share the refresh
 * cookie) for every screen that is connected: the Admin Captain registration review (D-A103) and
 * the live Merchant portal under `/merchant/live` (account, destinations; no orders yet). Every
 * other web screen, including the demo Merchant portal under `/merchant`, stays on the prototype.
>>>>>>> origin/merge/yousef-omar
 *
 * Configuration: `VITE_SHAHM_API_BASE_URL` = the API **origin** (for example
 * `http://localhost:5147`; `/api/v1` is added in code). The API's `Auth:Browser:AllowedOrigins`
 * must list this page's origin. Unset or invalid → the review screen says the connection is not
 * configured; it never falls back to demo data. Nothing secret is read here: a Vite variable is
 * public and ends up in the bundle, so a Staging team token must never be put in one.
 */
const origin = parseApiBaseUrl(import.meta.env.VITE_SHAHM_API_BASE_URL as string | undefined);

export interface BackendWiring {
  /** The backend browser session (sign-in as Admin or Merchant, restore, sign-out, authorized calls). */
  client: BackendSession;
  registrations: CaptainRegistrationReviewPort;
<<<<<<< HEAD
  /**
   * Captain wallets: balances, recharges and debits — server-side only (owner, 2026-12-06).
   * Optional so wirings built for other screens (and their tests) stay valid; the wallet screen
   * treats a missing port as "not connected".
   */
  wallets?: CaptainWalletPort;
  /** Real Captain positions for the Admin live map (server snapshot; no simulated data). Optional like `wallets`. */
  locations?: CaptainLocationsPort;
  /**
   * Real Merchants and their configured destinations for «إنشاء توصيل خارجي» (existing reads
   * `GET /admin/merchants` and `/admin/merchants/{id}/pricing`). Read-only; optional like `wallets`.
   */
  merchantDirectory?: ExternalDeliveryDirectoryPort;
=======
  /** The signed-in Merchant's own reads (live Merchant portal). */
  merchant: MerchantPortalPort;
  /** Admin Merchant management (live `/admin/merchants`, 2026-12-08). */
  adminMerchants: AdminMerchantsPort;
  /** Captain wallet balances, read-only (live `/admin/wallets`, D-A109, 2026-12-09). */
  adminCaptainWallets: AdminCaptainWalletsPort;
>>>>>>> origin/merge/yousef-omar
}

/** Builds the wiring over one transport. Exported for the live acceptance test. */
export const createBackendWiring = (apiOrigin: string, fetchImpl?: typeof fetch): BackendWiring => {
  const transport = createApiTransport(apiOrigin, { fetchImpl });
<<<<<<< HEAD
  const client = createBackendAdminSession(transport, createAuthApi(transport));
  return {
    client,
    registrations: createCaptainRegistrationReviewRepository(createCaptainRegistrationsApi(client)),
    wallets: createCaptainWalletRepository(createCaptainWalletsApi(client)),
    locations: createCaptainLocationsRepository(createTrackingApi(client)),
    merchantDirectory: createExternalDeliveryDirectoryRepository(createAdminMerchantsApi(client)),
=======
  const client = createBackendSession(transport, createAuthApi(transport));
  return {
    client,
    registrations: createCaptainRegistrationReviewRepository(createCaptainRegistrationsApi(client)),
    merchant: createMerchantPortalRepository(createMerchantApi(client)),
    adminMerchants: createAdminMerchantsRepository(createAdminMerchantsApi(client)),
    adminCaptainWallets: createAdminCaptainWalletsRepository(createAdminCaptainsApi(client)),
>>>>>>> origin/merge/yousef-omar
  };
};

let wiring: BackendWiring | null = origin ? createBackendWiring(origin) : null;
const wiringListeners = new Set<() => void>();

/** The backend wiring, or `null` when `VITE_SHAHM_API_BASE_URL` is not configured. */
export const getBackend = () => wiring;

/** Test seam: replaces the wiring (e.g. with a fake port) and notifies mounted screens. */
export function setBackendForTests(next: BackendWiring | null) {
  wiring = next;
  wiringListeners.forEach((l) => l());
}

/** The backend wiring as a React value (re-renders when tests swap it). */
export function useBackend(): BackendWiring | null {
  return useSyncExternalStore(
    (onChange) => {
      wiringListeners.add(onChange);
      return () => wiringListeners.delete(onChange);
    },
    () => wiring,
  );
}

/**
 * The signed-in backend Admin (in memory only), or `null`. Separate from the prototype's demo
 * session: the review endpoints are authorized by the server, so they need a real Admin session.
 */
export function useBackendAdmin(backend: BackendWiring | null): BackendAdmin | null {
  return useSyncExternalStore(
    (onChange) => (backend ? backend.client.onChange(onChange) : () => {}),
    () => backend?.client.currentAdmin() ?? null,
  );
}

/** The signed-in backend Merchant (in memory only), or `null` (no session, or an Admin session). */
export function useBackendMerchant(backend: BackendWiring | null): BackendUser | null {
  return useSyncExternalStore(
    (onChange) => (backend ? backend.client.onChange(onChange) : () => {}),
    () => backend?.client.currentMerchant() ?? null,
  );
}

/**
 * Where a page reload's cookie restore stands:
 * - `checking`: the single coalesced refresh is in flight.
 * - `settled`: there is a confirmed session, or there definitely is none.
 * - `unavailable`: the server could not answer, so nothing is decided yet.
 */
export type BackendRestoreState = 'checking' | 'settled' | 'unavailable';

/**
 * Restores the browser session from the HttpOnly refresh cookie when nothing is signed in, for the
 * real Admin guard, the Admin login, the Merchant guard and the Merchant entry (2026-12-07).
 *
 * Callers wait while `checking`. When `settled` they read the session: a user means confirmed, and
 * none means sign in. When `unavailable` they keep protected content closed and offer `retry`,
 * which runs one more restore through the same refresh coordinator. Access is never granted
 * before the server confirms the session. With `enabled` false (the session is known to have just
 * ended) no refresh is attempted.
 */
export function useBackendRestore(backend: BackendWiring | null, enabled = true): { state: BackendRestoreState; retry: () => void } {
  const [state, setState] = useState<BackendRestoreState>(() => (enabled && backend && !backend.client.currentUser() ? 'checking' : 'settled'));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled || !backend || backend.client.currentUser()) {
      setState('settled');
      return;
    }
    let live = true;
    setState('checking');
    void backend.client
      .restore()
      .catch((): RestoreOutcome => ({ status: 'unavailable' }))
      .then((out) => live && setState(out.status === 'unavailable' ? 'unavailable' : 'settled'));
    return () => {
      live = false;
    };
  }, [backend, enabled, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, retry };
}

export type { BackendAdmin, BackendAdminSession, BackendRole, BackendSession, BackendUser, RestoreOutcome, SignInFailure };
