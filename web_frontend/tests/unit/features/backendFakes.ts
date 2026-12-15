import { TABLE_PAGE_SIZE, type TablePage } from '@/application/tablePage';
// Shared fakes for screens on the real API: a backend session the test controls, and ports that
// fail loudly when a screen reads something it should not.
import { vi } from 'vitest';
import type { BackendRole, BackendSession, BackendUser, BackendWiring, RestoreOutcome } from '@/app/backend';
import type { AdminCaptainWalletsPort } from '@/application/adminCaptainWallets';
import type { AdminCaptainsPort } from '@/application/adminCaptains';
import type { AdminCataloguePort } from '@/application/adminCatalogue';
import type { AdminDispatchPort } from '@/application/adminDispatch';
import type { AdminMerchantsPort } from '@/application/adminMerchants';
import type { CaptainRegistrationReviewPort } from '@/application/captainRegistrations';
import type { MerchantPortalPort } from '@/application/merchantPortal';
import type { PointAddressPort } from '@/application/pointAddress';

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

export const unusedRegistrations: CaptainRegistrationReviewPort = { pendingCount: never('registration count'), listPending: never('registrations'), decide: never('registration decision') };
export const unusedMerchant: MerchantPortalPort = {
  account: never('merchant account'), destinations: never('merchant destinations'), quote: never('merchant quote'),
  createOrder: never('merchant order'), orders: never('merchant orders'), cancelOrder: never('merchant cancel'),
};

/** Every Admin Merchant call fails loudly unless a test supplies its own port. */
export const unusedAdminMerchants = new Proxy({} as AdminMerchantsPort, {
  get: (_target, name) => never(`admin merchants ${String(name)}`),
});

export const unusedAdminCaptainWallets: AdminCaptainWalletsPort = {
  list: never('admin captain wallets'), recharge: never('admin captain wallet recharge'), debit: never('admin captain wallet debit'),
};

/** Every Captain management call fails loudly unless a test supplies it. */
export const unusedAdminCaptains: AdminCaptainsPort = {
  list: never('admin captains'), detail: never('admin captain detail'), eligibility: never('admin captain eligibility'),
  updateProfile: never('admin captain edit'), setRating: never('admin captain rating'),
  setAccountActive: never('admin captain status'), resetPassword: never('admin captain password reset'),
};

export const unusedAdminDispatch: AdminDispatchPort = {
  queue: never('admin dispatch queue'), candidates: never('admin dispatch candidates'), privateOffer: never('admin private offer'),
};

export const unusedPointAddress: PointAddressPort = { lookup: never('point address') };

/** Every live Catalogue call fails loudly unless a test supplies it. */
export const unusedAdminCatalogue: AdminCataloguePort = {
  governorates: never('admin governorates'), areaDirectory: never('admin area directory'), createArea: never('admin create area'),
  updateArea: never('admin update area'), previewBundle: never('admin bundle preview'), commitBundle: never('admin bundle commit'),
};

/** A full wiring from the parts a test cares about. */
export const wiring = (parts: Partial<BackendWiring> & Pick<BackendWiring, 'client'>): BackendWiring => ({
  registrations: unusedRegistrations,
  merchant: unusedMerchant,
  adminMerchants: unusedAdminMerchants,
  adminCaptainWallets: unusedAdminCaptainWallets,
  adminCaptains: unusedAdminCaptains,
  adminDispatch: unusedAdminDispatch,
  pointAddress: unusedPointAddress,
  adminCatalogue: unusedAdminCatalogue,
  ...parts,
});

/** A server page fixture with counts matching its payload. */
export const tablePage = <T>(items: T[], page = 1, total = items.length): TablePage<T> => ({
  items, page, total, pageSize: TABLE_PAGE_SIZE, returnedCount: items.length,
});
