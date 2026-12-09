import { useRef, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useBackend, useBackendAdmin, useBackendRestore } from '@/app/backend';
import { REAL_LOGIN } from '@/app/routes';
import { FullPageStatus } from '@/shared/components/layout/FullPageStatus';
import { SessionCheckUnavailable } from '@/shared/components/layout/SessionCheckUnavailable';
import { adminSignedOutByChoice } from './backendSignIn';

/** What the guard tells the login page when it sends someone there. */
export interface LoginRedirectState {
  /** The real Admin path that was asked for (deep link), to return to after sign-in. */
  from?: string;
  /** Set when a signed-in Admin's session ended: by choice, or because the server refused it. */
  ended?: 'signed_out' | 'expired';
}

/**
 * Guard for the real Admin area (`/admin/*`). Only a backend session signed in as `admin_web`
 * passes; the prototype's demo session and a Merchant backend session never do.
 *
 * On a reload it waits for the cookie restore, and nothing opens before the server confirms the
 * session:
 * - Restore `unavailable` (outage, timeout, temporary gate): the area stays closed and a retry is
 *   offered.
 * - Session definitely absent, expired or revoked: go to `/login`, remembering the requested path.
 * - Session ends while inside: leave at once, so nothing of the Admin area stays on screen.
 */
export function RequireBackendAdmin({ children }: { children: ReactNode }) {
  const backend = useBackend();
  const admin = useBackendAdmin(backend);
  const restore = useBackendRestore(backend);
  const location = useLocation();
  const wasSignedIn = useRef(false);
  if (admin) wasSignedIn.current = true;

  if (!backend) return <Navigate to={REAL_LOGIN} replace />;
  if (admin) return <>{children}</>;
  if (restore.state === 'checking') return <FullPageStatus>جارٍ التحقق من جلسة الخادم…</FullPageStatus>;
  if (restore.state === 'unavailable' && !wasSignedIn.current) {
    return <SessionCheckUnavailable onRetry={restore.retry} signInPath={REAL_LOGIN} signInLabel="صفحة تسجيل الدخول" />;
  }
  const state: LoginRedirectState = wasSignedIn.current
    ? { ended: adminSignedOutByChoice() ? 'signed_out' : 'expired' }
    : { from: `${location.pathname}${location.search}` };
  return <Navigate to={REAL_LOGIN} replace state={state} />;
}
