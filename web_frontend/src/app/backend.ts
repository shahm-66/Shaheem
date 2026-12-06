import { useSyncExternalStore } from 'react';
import type { CaptainRegistrationReviewPort } from '@/application/captainRegistrations';
import { createBackendAdminClient, createCaptainRegistrationReviewApi, type BackendAdmin, type BackendAdminClient, type SignInFailure } from '@/infrastructure/shahmApi';

/**
 * Composition root for the real SHAHM API (D-A103). Only the Captain registration review uses it;
 * every other web screen stays on the localStorage prototype.
 *
 * Configuration: `VITE_SHAHM_API_BASE_URL` (for example `http://localhost:5147` locally; the API's
 * `Auth:Browser:AllowedOrigins` must list this page's origin). When it is unset the review screen
 * says the connection is not configured — it never falls back to demo data. Nothing secret is read
 * here: a Vite variable is public and ends up in the bundle, so a Staging team token must never be
 * put in one.
 */
const baseUrl = (import.meta.env.VITE_SHAHM_API_BASE_URL as string | undefined)?.trim() || null;

export interface BackendWiring {
  client: BackendAdminClient;
  registrations: CaptainRegistrationReviewPort;
}

const createWiring = (url: string): BackendWiring => {
  const client = createBackendAdminClient(url);
  return { client, registrations: createCaptainRegistrationReviewApi(client) };
};

let wiring: BackendWiring | null = baseUrl ? createWiring(baseUrl) : null;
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

export type { BackendAdmin, SignInFailure };
