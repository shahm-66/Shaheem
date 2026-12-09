import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Session } from '@/application/store';
import { isWebSession } from '@/application/webPortal';

/**
 * Demo login session, kept in sessionStorage so each browser tab can be signed
 * in as a different role (Admin / Merchant) during a presentation. Captains have no web session
 * (owner, 2026-12-06): a saved Captain session from before is dropped when the tab loads.
 */
interface SessionState {
  session: Session | null;
  signIn: (s: Session) => void;
  signOut: () => void;
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      session: null,
      signIn: (session) => set({ session }),
      signOut: () => set({ session: null }),
    }),
    {
      name: 'shahm-session',
      storage: createJSONStorage(() => sessionStorage),
      merge: (persisted, current) => {
        const saved = (persisted as Partial<SessionState> | undefined)?.session;
        return { ...current, session: isWebSession(saved) ? saved : null };
      },
    },
  ),
);

<<<<<<< HEAD
/** Home of a web session; anything else (a Captain) goes back to sign-in. */
export const homePathFor = (s: Session) => (s.role === 'admin' ? '/admin' : s.role === 'merchant' ? '/merchant' : '/login');
=======
// The demo Admin lives under /demo/admin (2026-12-07); /admin is the real, API-guarded Admin area.
export const homePathFor = (s: Session) => (s.role === 'admin' ? '/demo/admin' : s.role === 'merchant' ? '/merchant' : '/captain');
>>>>>>> origin/merge/yousef-omar
