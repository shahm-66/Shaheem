// Shared fakes for screens on the real API: a backend session the test controls, and ports that
// fail loudly when a screen reads something it should not.
import { vi } from 'vitest';
import type { BackendRole, BackendSession, BackendUser, BackendWiring, RestoreOutcome } from '@/app/backend';
import type { AdminCaptainWalletsPort } from '@/application/adminCaptainWallets';
import type { AdminCommissionPort } from '@/application/adminCommission';
import type { AdminMerchantsPort } from '@/application/adminMerchants';
import type { CaptainRegistrationReviewPort } from '@/application/captainRegistrations';
import type { MerchantPortalPort } from '@/application/merchantPortal';

export const ADMIN_USER: BackendUser = { userId: 'u-1', username: 'admin', fullName: 'مدير', role: 'admin' };
export const MERCHANT_USER: BackendUser = { userId: 'u-m1', username: 'branch.one', fullName: 'branch.one', role: 'merchant' };

/**
 * A fake browser session. `accounts` maps username → the user the server would return for the
 * right role; signing in with another role or an unknown username is refused like the server does.
 */
export function fakeSession(initial: BackendUser | null, accounts: BackendUser[] = [ADMIN_USER, MERCHANT_USER]) {
  let user = initial;
  const listeners = new Set<(u: BackendUser | null) => void>();
  const set = (next: BackendUser | null) => { user = next; listeners.forEach((l) => l(next)); };
  const client: BackendSession = {
    signIn: vi.fn(async (username: string, _password: string, role: BackendRole = 'admin') => {
      const match = accounts.find((a) => a.username === username && a.role === role);
      if (!match) return { ok: false as const, failure: 'invalid_credentials' as const };
      set(match);
      return { ok: true as const, user: match };
    }),
    // Like the real session: the current user is `restored`; with none, the cookie restores nothing.
    restore: vi.fn(async (): Promise<RestoreOutcome> => (user ? { status: 'restored', user } : { status: 'absent' })),
    signOut: vi.fn(async () => set(null)),
    request: vi.fn(),
    currentUser: () => user,
    currentAdmin: () => (user?.role === 'admin' ? user : null),
    currentMerchant: () => (user?.role === 'merchant' ? user : null),
    onChange: (l) => { listeners.add(l); return () => listeners.delete(l); },
  };
  return client;
}

const never = (what: string) => () => { throw new Error(`unexpected ${what} read in this test`); };

export const unusedRegistrations: CaptainRegistrationReviewPort = { listPending: never('registrations'), decide: never('registration decision') };
export const unusedMerchant: MerchantPortalPort = {
  account: never('merchant account'), destinations: never('merchant destinations'), quote: never('merchant quote'),
  createOrder: never('merchant order'), orders: never('merchant orders'),
};

/** Every Admin Merchant call fails loudly unless a test supplies its own port. */
export const unusedAdminMerchants = new Proxy({} as AdminMerchantsPort, {
  get: (_target, name) => never(`admin merchants ${String(name)}`),
});

export const unusedAdminCaptainWallets: AdminCaptainWalletsPort = {
  list: never('admin captain wallets'), recharge: never('admin captain wallet recharge'), debit: never('admin captain wallet debit'),
};

export const unusedAdminCommission: AdminCommissionPort = {
  rate: never('admin commission rate'), history: never('admin commission history'), changeRate: never('admin commission change'),
};

/** For tests that only pass through `/admin/settings`: the commission card stays loading. */
export const loadingAdminCommission: AdminCommissionPort = {
  ...unusedAdminCommission, rate: () => new Promise(() => {}), history: () => new Promise(() => {}),
};

/** A full wiring from the parts a test cares about. */
export const wiring = (parts: Partial<BackendWiring> & Pick<BackendWiring, 'client'>): BackendWiring => ({
  registrations: unusedRegistrations,
  merchant: unusedMerchant,
  adminMerchants: unusedAdminMerchants,
  adminCaptainWallets: unusedAdminCaptainWallets,
  adminCommission: unusedAdminCommission,
  ...parts,
});
