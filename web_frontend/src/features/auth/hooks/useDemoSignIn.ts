import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore, type Result, type Session } from '@/app/state';
import { useSession, homePathFor } from '@/app/session';
import { CAPTAIN_WEB_SIGNIN_REFUSED, isWebSession } from '@/application/webPortal';

/**
 * Credential check + session start + role redirect, kept out of the form UI.
 * Demo only: credentials are checked against the local prototype store; production
 * replaces this with the real identity provider (SRS §13.3). Captain accounts are refused on the
 * web (owner, 2026-12-06): they sign in to the Captain mobile app instead.
 */
export function useDemoSignIn() {
  const authenticate = useAppStore((s) => s.authenticate);
  const signIn = useSession((s) => s.signIn);
  const navigate = useNavigate();
  return useCallback(
    (username: string, password: string): Result<Session> => {
      const result = authenticate(username, password);
      if (!result.ok) return result;
      if (!isWebSession(result.value)) return { ok: false, error: CAPTAIN_WEB_SIGNIN_REFUSED, code: 'captain_web_refused' };
      signIn(result.value);
      navigate(homePathFor(result.value), { replace: true });
      return result;
    },
    [authenticate, signIn, navigate],
  );
}
