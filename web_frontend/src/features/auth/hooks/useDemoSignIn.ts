import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore, type Result, type Session } from '@/app/state';
import { useSession, homePathFor } from '@/app/session';

/**
 * Credential check + session start + role redirect, kept out of the form UI.
 * Demo only: credentials are checked against the local prototype store; production
 * replaces this with the real identity provider (SRS §13.3).
 * A password typed for a demo account is kept in memory only, so it stops working after a reload.
 */
export function useDemoSignIn() {
  const authenticate = useAppStore((s) => s.authenticate);
  const signIn = useSession((s) => s.signIn);
  const navigate = useNavigate();
  return useCallback(
    (username: string, password: string): Result<Session> => {
      const result = authenticate(username, password);
      if (result.ok) {
        signIn(result.value);
        navigate(homePathFor(result.value), { replace: true });
      }
      return result;
    },
    [authenticate, signIn, navigate],
  );
}

/** One-click entry of the demo accounts panel: opens an account without a password (D-A118, demo only). */
export function useDemoEntry() {
  const enterDemoAccount = useAppStore((s) => s.enterDemoAccount);
  const signIn = useSession((s) => s.signIn);
  const navigate = useNavigate();
  return useCallback(
    (account: Session): Result<Session> => {
      const result = enterDemoAccount(account);
      if (result.ok) {
        signIn(result.value);
        navigate(homePathFor(result.value), { replace: true });
      }
      return result;
    },
    [enterDemoAccount, signIn, navigate],
  );
}
