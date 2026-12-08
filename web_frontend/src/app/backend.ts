import { useSyncExternalStore } from 'react';
import type { CaptainRegistrationReviewPort } from '@/application/captainRegistrations';
import { parseApiBaseUrl } from '@/infrastructure/data/api/config';
import { createAuthApi } from '@/infrastructure/data/api/modules/auth/authApi';
import { createCaptainRegistrationsApi } from '@/infrastructure/data/api/modules/captainRegistrations/captainRegistrationsApi';
import { createBackendAdminSession, type BackendAdmin, type BackendAdminSession, type SignInFailure } from '@/infrastructure/data/api/session';
import { createApiTransport } from '@/infrastructure/data/api/transport';
import { createCaptainRegistrationReviewRepository } from '@/infrastructure/data/repositories/captainRegistrationReviewRepository';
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
 *
 * Configuration: `VITE_SHAHM_API_BASE_URL` = the API **origin** (for example
 * `http://localhost:5147`; `/api/v1` is added in code). The API's `Auth:Browser:AllowedOrigins`
 * must list this page's origin. Unset or invalid → the review screen says the connection is not
 * configured; it never falls back to demo data. Nothing secret is read here: a Vite variable is
 * public and ends up in the bundle, so a Staging team token must never be put in one.
 */
const origin = parseApiBaseUrl(import.meta.env.VITE_SHAHM_API_BASE_URL as string | undefined);

export interface BackendWiring {
  /** The backend Admin session (sign-in, restore, sign-out, authorized calls). */
  client: BackendAdminSession;
  registrations: CaptainRegistrationReviewPort;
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
}

/** Builds the wiring over one transport. Exported for the live acceptance test. */
export const createBackendWiring = (apiOrigin: string, fetchImpl?: typeof fetch): BackendWiring => {
  const transport = createApiTransport(apiOrigin, { fetchImpl });
  const client = createBackendAdminSession(transport, createAuthApi(transport));
  return {
    client,
    registrations: createCaptainRegistrationReviewRepository(createCaptainRegistrationsApi(client)),
    wallets: createCaptainWalletRepository(createCaptainWalletsApi(client)),
    locations: createCaptainLocationsRepository(createTrackingApi(client)),
    merchantDirectory: createExternalDeliveryDirectoryRepository(createAdminMerchantsApi(client)),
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

export type { BackendAdmin, BackendAdminSession, SignInFailure };
