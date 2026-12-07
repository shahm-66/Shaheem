import { useSyncExternalStore } from 'react';
import type { CaptainRegistrationReviewPort } from '@/application/captainRegistrations';
import type { MerchantPortalPort } from '@/application/merchantPortal';
import { parseApiBaseUrl } from '@/infrastructure/data/api/config';
import { createAuthApi } from '@/infrastructure/data/api/modules/auth/authApi';
import { createCaptainRegistrationsApi } from '@/infrastructure/data/api/modules/captainRegistrations/captainRegistrationsApi';
import { createMerchantApi } from '@/infrastructure/data/api/modules/merchant/merchantApi';
import { createBackendSession, type BackendAdmin, type BackendAdminSession, type BackendRole, type BackendSession, type BackendUser, type SignInFailure } from '@/infrastructure/data/api/session';
import { createApiTransport } from '@/infrastructure/data/api/transport';
import { createCaptainRegistrationReviewRepository } from '@/infrastructure/data/repositories/captainRegistrationReviewRepository';
import { createMerchantPortalRepository } from '@/infrastructure/data/repositories/merchantPortalRepository';

/**
 * Composition root for the real SHAHM API. One configuration source, one transport and one
 * backend browser session (Admin **or** Merchant — one per browser, because both share the refresh
 * cookie) for every screen that is connected: the Admin Captain registration review (D-A103) and
 * the live Merchant portal under `/merchant/live` (account, destinations; no orders yet). Every
 * other web screen, including the demo Merchant portal under `/merchant`, stays on the prototype.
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
  /** The signed-in Merchant's own reads (live Merchant portal). */
  merchant: MerchantPortalPort;
}

/** Builds the wiring over one transport. Exported for the live acceptance test. */
export const createBackendWiring = (apiOrigin: string, fetchImpl?: typeof fetch): BackendWiring => {
  const transport = createApiTransport(apiOrigin, { fetchImpl });
  const client = createBackendSession(transport, createAuthApi(transport));
  return {
    client,
    registrations: createCaptainRegistrationReviewRepository(createCaptainRegistrationsApi(client)),
    merchant: createMerchantPortalRepository(createMerchantApi(client)),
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

export type { BackendAdmin, BackendAdminSession, BackendRole, BackendSession, BackendUser, SignInFailure };
