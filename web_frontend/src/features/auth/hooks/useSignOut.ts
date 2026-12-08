import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { DEMO_LOGIN } from '@/app/routes';

/** Ends the demo session for this tab and returns to the demo login page (`/demo/login`). */
export function useSignOut() {
  const signOut = useSession((s) => s.signOut);
  const navigate = useNavigate();
  return useCallback(() => {
    signOut();
    navigate(DEMO_LOGIN, { replace: true });
  }, [signOut, navigate]);
}
