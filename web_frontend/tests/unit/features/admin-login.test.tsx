// @vitest-environment jsdom
// The main login on the SHAHM API (2026-12-07): `/login` signs an Admin in (`admin_web`), `/admin` is
// guarded by that real session, the demo is an explicit entry under `/demo`, and Merchants keep
// `/merchant/connect`. Mounted on the app's real route table (`AppRoutes`).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { setBackendForTests, type BackendSession, type BackendUser, type SignInFailure } from '@/app/backend';
import { useSession } from '@/app/session';
import { DEMO_ADMIN, useAppStore } from '@/app/state';
import type { CaptainRegistrationReviewPort, CaptainRegistrationRow } from '@/application/captainRegistrations';
import { AppRoutes } from '@/app/App';
import { API_NOT_CONFIGURED, SESSION_EXPIRED, adminSignInMessage, clearAdminSignOut } from '@/features/auth/backendSignIn';
import { SESSION_CHECK_UNAVAILABLE } from '@/shared/components/layout/SessionCheckUnavailable';
import { ADMIN_USER, MERCHANT_USER, fakeSession, wiring, tablePage } from './backendFakes';
import { preloadDemoChunk } from './demoChunk';

// Demo routes load lazily: load the demo chunk once, with its own budget (F5).
preloadDemoChunk();

vi.mock('@/shared/components/map/BaseMap', () => ({
  BaseMap: ({ label, children }: { label: string; children?: ReactNode }) => <div aria-label={label}>{children}</div>,
}));
vi.mock('react-leaflet', () => ({ Marker: () => null }));

const row = (id: string): CaptainRegistrationRow => ({
  requestId: id, fullName: `متقدم ${id}`, phoneNumber: '0791112223', username: `user.${id}`, status: 'pending', submittedAt: '2026-12-06T09:00:00Z', decidedAt: null,
});

function registrations(rows: CaptainRegistrationRow[] = [row('r-1'), row('r-2')]): CaptainRegistrationReviewPort {
  return { pendingCount: vi.fn(async () => ({ ok: true as const, value: rows.length })), listPending: vi.fn(async () => ({ ok: true as const, value: tablePage(rows.slice(0, 10), 1, rows.length) })), decide: vi.fn() };
}

function Where() {
  const location = useLocation();
  return <div data-testid="where">{location.pathname}</div>;
}
const where = () => screen.getByTestId('where').textContent;

function mount(path: string, client: BackendSession | null, port: CaptainRegistrationReviewPort = registrations()) {
  setBackendForTests(client && wiring({ client, registrations: port }));
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <Where />
    </MemoryRouter>,
  );
}

async function signIn(username = 'admin', password = 'correct-horse') {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('اسم المستخدم'), username);
  await user.type(screen.getByLabelText('كلمة المرور'), password);
  await user.click(screen.getByRole('button', { name: 'دخول' }));
  return user;
}

beforeEach(() => {
  useAppStore.getState().resetDemo();
  useSession.getState().signOut();
});
afterEach(() => {
  setBackendForTests(null);
  clearAdminSignOut();
});

describe('the main login (/login) on the SHAHM API', () => {
  it('signs an Admin in with the admin role, lands on /admin and never starts a demo session', async () => {
    const client = fakeSession(null);
    mount('/login', client);
    await signIn();
    await waitFor(() => expect(where()).toBe('/admin'));
    expect(client.signIn).toHaveBeenCalledWith('admin', 'correct-horse', 'admin'); // → clientType "admin_web"
    expect(useSession.getState().session).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'لوحة التحكم' })).toBeInTheDocument();
  });

  it('a wrong password shows the generic credential message, clears the password and stays on /login', async () => {
    const client = fakeSession(null);
    vi.mocked(client.signIn).mockResolvedValueOnce({ ok: false, failure: 'invalid_credentials' }); // the server refuses this password
    mount('/login', client);
    const user = await signIn('admin', 'wrong');
    expect(await screen.findByRole('alert')).toHaveTextContent(adminSignInMessage('invalid_credentials'));
    expect(screen.getByLabelText('كلمة المرور')).toHaveValue('');
    expect(screen.getByLabelText('كلمة المرور')).toHaveFocus();
    expect(where()).toBe('/login');
    // A Merchant's credentials are refused for the Admin role like any wrong credential.
    await user.clear(screen.getByLabelText('اسم المستخدم'));
    await signIn('branch.one', 'x');
    expect(await screen.findByRole('alert')).toHaveTextContent(adminSignInMessage('invalid_credentials'));
    await waitFor(() => expect(vi.mocked(client.signIn).mock.calls.at(-1)).toEqual(['branch.one', 'x', 'admin']));
    expect(where()).toBe('/login');
  });

  it.each<[SignInFailure, RegExp]>([
    ['network', /تعذّر الاتصال بخادم شهم/],
    ['rate_limited', /محاولات كثيرة/],
    ['unavailable', /غير متاح مؤقتاً/],
    ['forbidden_origin', /العناوين المسموح بها/],
  ])('%s failures get their own message, distinct from the credential error', async (failure, text) => {
    const client = fakeSession(null);
    vi.mocked(client.signIn).mockResolvedValueOnce({ ok: false, failure });
    mount('/login', client);
    await signIn();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text);
    expect(alert).not.toHaveTextContent(adminSignInMessage('invalid_credentials'));
  });

  it('without VITE_SHAHM_API_BASE_URL it explains the missing configuration instead of showing a form', () => {
    mount('/login', null);
    expect(screen.getByRole('alert')).toHaveTextContent(API_NOT_CONFIGURED);
    expect(screen.queryByLabelText('كلمة المرور')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'دخول التجار' })).toHaveAttribute('href', '/merchant/connect');
  });

  it('disables submit while the request is pending', async () => {
    const client = fakeSession(null);
    let finish!: () => void;
    vi.mocked(client.signIn).mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve({ ok: false, failure: 'invalid_credentials' }); }));
    mount('/login', client);
    const user = await signIn();
    const button = screen.getByRole('button', { name: /جارٍ الدخول/ });
    expect(button).toBeDisabled();
    await user.click(button);
    expect(client.signIn).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(screen.getByRole('button', { name: 'دخول' })).toBeEnabled();
  });

  it('shows clear Merchant and demo entries; the demo entry keeps the demo accounts panel', async () => {
    mount('/login', fakeSession(null));
    expect(screen.getByRole('link', { name: 'دخول التجار' })).toHaveAttribute('href', '/merchant/connect');
    expect(screen.queryByText('أدوات وحسابات العرض')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: /النسخة التجريبية/ }));
    expect(where()).toBe('/demo/login');
    expect(await screen.findByText('أدوات وحسابات العرض')).toBeInTheDocument();
  });
});

describe('the real Admin area (/admin)', () => {
  it('one login opens the registrations page from the sidebar without another sign-in', async () => {
    mount('/login', fakeSession(null));
    const user = await signIn();
    await waitFor(() => expect(where()).toBe('/admin'));
    const nav = within(screen.getByTestId('shell-sidebar')).getByRole('navigation', { name: 'التنقل الرئيسي للإدارة' });
    // «التجار» added 2026-12-08; «محافظ الكباتن» 2026-12-09 (D-A109). D-A112: both Captain pages sit in the collapsed «الكباتن» group.
    // 2026-12-09: «طلب كابتن خارجي» opens the review-only external delivery screen (live route).
    // 2026-12-12: «مركز التوزيع» is the live dispatch queue (Slice C1 review fix).
    // 2026-12-14 (D-A125): «مناطق التوصيل» is the live Delivery Areas page, after the Captains group as in the demo.
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['لوحة التحكم', 'التجار', 'مركز التوزيع', 'طلب كابتن خارجي', 'مناطق التوصيل', 'الإعدادات']);
    expect(within(nav).getByRole('link', { name: 'طلب كابتن خارجي' })).toHaveAttribute('href', '/admin/orders/external/new');
    await user.click(within(nav).getByRole('button', { name: 'الكباتن' }));
    await user.click(within(nav).getByRole('link', { name: 'طلبات تسجيل الكباتن' }));
    expect(where()).toBe('/admin/captain-registrations');
    expect(await screen.findByText('متقدم r-1')).toBeInTheDocument();
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it('the live dashboard shows the real pending count and no demo metrics', async () => {
    mount('/admin', fakeSession(ADMIN_USER));
    expect(await screen.findByRole('link', { name: 'طلبات تسجيل الكباتن بانتظار المراجعة: 2' })).toHaveAttribute('href', '/admin/captain-registrations');
    expect(screen.getByText(/البيانات الحية غير متاحة لهذه الأقسام/)).toBeInTheDocument();
    for (const demoLabel of ['مؤشرات التشغيل', 'حسابات المنصة', 'تم التسليم اليوم', 'أحدث الطلبات']) {
      expect(screen.queryByRole('heading', { name: demoLabel })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: /البث العام للطلبات/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'أدوات العرض' })).not.toBeInTheDocument();
  });

  it('shows the server count and reads no registration row for it', async () => {
    const port = registrations(Array.from({ length: 200 }, (_, i) => row(`r-${i}`)));
    mount('/admin', fakeSession(ADMIN_USER), port);
    expect(await screen.findByRole('link', { name: /بانتظار المراجعة: 200$/ })).toBeInTheDocument();
    expect(port.pendingCount).toHaveBeenCalledTimes(1);
    expect(port.listPending).not.toHaveBeenCalled();
  });

  it('a failed count shows a dash and a retry, never a zero', async () => {
    const port = registrations([]);
    vi.mocked(port.pendingCount).mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } });
    mount('/admin', fakeSession(ADMIN_USER), port);
    expect(await screen.findByRole('link', { name: /بانتظار المراجعة: —$/ })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByRole('link', { name: /بانتظار المراجعة: 0$/ })).toBeInTheDocument();
  });

  it('a refused session on the count returns to /login', async () => {
    const port = registrations();
    vi.mocked(port.pendingCount).mockResolvedValueOnce({ ok: false, failure: { kind: 'session' } });
    mount('/admin', fakeSession(ADMIN_USER), port);
    await waitFor(() => expect(where()).toBe('/login'));
  });

  it('an unauthenticated deep link goes to /login, and signing in returns to it', async () => {
    mount('/admin/captain-registrations', fakeSession(null));
    await waitFor(() => expect(where()).toBe('/login'));
    await signIn();
    await waitFor(() => expect(where()).toBe('/admin/captain-registrations'));
  });

  it('a reload restores the Admin from the cookie and waits for it before deciding', async () => {
    const client = fakeSession(null);
    let release!: () => void;
    vi.mocked(client.restore).mockImplementation(async () => {
      await new Promise<void>((r) => { release = r; });
      await client.signIn('admin', 'x', 'admin'); // the fake: the cookie belongs to this Admin
      return { status: 'restored', user: client.currentUser()! };
    });
    mount('/admin/settings', client);
    expect(screen.getByRole('status')).toHaveTextContent('جارٍ التحقق من جلسة الخادم');
    expect(where()).toBe('/admin/settings');
    await act(async () => release());
    expect(await screen.findByRole('heading', { level: 1, name: 'الإعدادات' })).toBeInTheDocument();
    expect(where()).toBe('/admin/settings');
    expect(client.restore).toHaveBeenCalledTimes(1);
  });

  it('sign-out asks first, revokes the session and returns to /login', async () => {
    const client = fakeSession(ADMIN_USER);
    mount('/admin/settings', client);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'تسجيل الخروج' }));
    expect(client.signOut).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog', { name: 'تأكيد تسجيل الخروج' })).getByRole('button', { name: 'تسجيل الخروج' }));
    await waitFor(() => expect(where()).toBe('/login'));
    expect(client.signOut).toHaveBeenCalledTimes(1);
    expect(screen.getByText('تم تسجيل خروجك.')).toBeInTheDocument();
    expect(client.restore).not.toHaveBeenCalled(); // no refresh attempt for a session known to have ended
  });

  it('a session the server ends returns to /login with the expired-session message', async () => {
    const client = fakeSession(ADMIN_USER);
    mount('/admin', client);
    await screen.findByRole('heading', { level: 1, name: 'لوحة التحكم' });
    await act(async () => client.signOut()); // what BackendSession does after a refused refresh
    await waitFor(() => expect(where()).toBe('/login'));
    expect(screen.getByText(SESSION_EXPIRED)).toBeInTheDocument();
  });

  it('a Merchant session cannot open /admin; the login page points it to the Merchant portal', async () => {
    mount('/admin', fakeSession(MERCHANT_USER));
    await waitFor(() => expect(where()).toBe('/login'));
    expect(screen.getByRole('link', { name: 'متابعة إلى بوابة التاجر' })).toHaveAttribute('href', '/merchant/live');
  });

  it('a demo Admin session cannot open /admin, and the demo Admin area lives under /demo/admin', async () => {
    useSession.getState().signIn({ role: 'admin', id: 'admin' });
    mount('/admin', fakeSession(null));
    await waitFor(() => expect(where()).toBe('/login'));
    expect(screen.getByLabelText('كلمة المرور')).toBeInTheDocument();
  });

  it('the demo sign-in goes to /demo/admin and never touches the backend session', async () => {
    const client = fakeSession(null);
    mount('/demo/login', client);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('اسم المستخدم'), DEMO_ADMIN.username);
    await user.type(screen.getByLabelText('كلمة المرور'), DEMO_ADMIN.password);
    await user.click(screen.getByRole('button', { name: 'دخول' }));
    await waitFor(() => expect(where()).toBe('/demo/admin'));
    expect(client.signIn).not.toHaveBeenCalled();
    expect(client.currentUser()).toBeNull();
  });

  it('the Merchant entry is unchanged and links back to the Admin login and the demo (its sign-in is covered in merchant-live)', async () => {
    const client = fakeSession(null);
    mount('/merchant/connect', client);
    expect(where()).toBe('/merchant/connect');
    expect(screen.getByRole('link', { name: 'دخول الإدارة' })).toHaveAttribute('href', '/login');
    expect(screen.getByRole('link', { name: 'النسخة التجريبية' })).toHaveAttribute('href', '/demo/login');
  });
});

/** A cookie session the server cannot confirm at first (outage), then confirms once it recovers. */
function recoveringSession(owner: BackendUser) {
  const client = fakeSession(null);
  let up = false;
  vi.mocked(client.restore).mockImplementation(async () => {
    if (!up) return { status: 'unavailable' };
    await client.signIn(owner.username, 'x', owner.role); // the fake: the cookie belongs to `owner`
    return { status: 'restored', user: client.currentUser()! };
  });
  return { client, recover: () => { up = true; } };
}

describe('session restore outcomes (2026-12-07)', () => {
  it('an API outage on reload keeps /admin closed with a retry; retrying after recovery opens the requested page', async () => {
    const { client, recover } = recoveringSession(ADMIN_USER);
    mount('/admin/captain-registrations', client);
    expect(await screen.findByRole('alert')).toHaveTextContent(SESSION_CHECK_UNAVAILABLE);
    expect(where()).toBe('/admin/captain-registrations'); // not sent to sign-in: the session may be valid
    expect(screen.queryByTestId('shell-sidebar')).not.toBeInTheDocument();
    expect(screen.queryByText('متقدم r-1')).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(SESSION_CHECK_UNAVAILABLE); // still down: still closed
    expect(client.restore).toHaveBeenCalledTimes(2);

    recover();
    await user.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('متقدم r-1')).toBeInTheDocument();
    expect(where()).toBe('/admin/captain-registrations');
    expect(client.restore).toHaveBeenCalledTimes(3);
  });

  it('a definitively refused session (absent, expired or revoked) goes to /login and opens nothing', async () => {
    const client = fakeSession(null);
    vi.mocked(client.restore).mockResolvedValue({ status: 'absent' });
    mount('/admin/settings', client);
    await waitFor(() => expect(where()).toBe('/login'));
    expect(screen.queryByText(SESSION_CHECK_UNAVAILABLE)).not.toBeInTheDocument();
    expect(screen.getByLabelText('كلمة المرور')).toBeInTheDocument();
    // Signing in returns to the requested page.
    await signIn();
    await waitFor(() => expect(where()).toBe('/admin/settings'));
  });

  it('an outage while only the login page restores leaves the form usable', async () => {
    const { client } = recoveringSession(ADMIN_USER);
    mount('/login', client);
    expect(await screen.findByLabelText('كلمة المرور')).toBeInTheDocument();
    expect(where()).toBe('/login');
  });

  it('the Merchant portal applies the same rule: outage → retry state; recovery → the portal', async () => {
    const { client, recover } = recoveringSession(MERCHANT_USER);
    setBackendForTests(wiring({
      client,
      merchant: {
        account: vi.fn(async () => ({ ok: true as const, value: { merchantId: 'm-1', username: 'branch.one', storeName: 'متجر الاسترجاع', category: 'restaurant' as const, storePhone: '0791234567', active: true, pickup: null, userNumber: null } })),
        destinations: vi.fn(async () => ({ ok: true as const, value: { orderingAvailable: false, blockers: [], destinations: [] } })),
        orders: vi.fn(async () => ({ ok: true as const, value: [] })),
        quote: vi.fn(), createOrder: vi.fn(),
      } as never,
    }));
    render(<MemoryRouter initialEntries={['/merchant/live/settings']}><AppRoutes /><Where /></MemoryRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent(SESSION_CHECK_UNAVAILABLE);
    expect(where()).toBe('/merchant/live/settings');
    recover();
    await userEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect((await screen.findAllByText('متجر الاسترجاع')).length).toBeGreaterThan(0);
    expect(screen.queryByText(SESSION_CHECK_UNAVAILABLE)).not.toBeInTheDocument();
    expect(where()).toBe('/merchant/live/settings');
  });

  it('a refused Merchant restore goes to /merchant/connect', async () => {
    const client = fakeSession(null);
    vi.mocked(client.restore).mockResolvedValue({ status: 'absent' });
    mount('/merchant/live', client);
    await waitFor(() => expect(where()).toBe('/merchant/connect'));
  });
});

describe('the demo-to-real boundary (2026-12-07)', () => {
  it('demo Admin pages link only inside the demo, never to the real registration queue (D-A115: demo queue only)', async () => {
    useSession.getState().signIn({ role: 'admin', id: 'admin' });
    for (const path of ['/demo/admin', '/demo/admin/captains']) {
      const view = mount(path, fakeSession(null));
      await screen.findByTestId('shell-sidebar');
      const realLinks = [...document.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '').filter((h) => /^\/admin(\/|$|\?)/.test(h));
      expect(realLinks).toEqual([]);
      // D-A115 demo parity: the demo has its own registration queue; every such link stays in the demo.
      for (const a of screen.queryAllByRole('link', { name: 'طلبات تسجيل الكباتن', hidden: true })) expect(a).toHaveAttribute('href', '/demo/admin/captain-registrations');
      view.unmount();
    }
  });

  it('the real navigation keeps the registration link, inside the «الكباتن» group (D-A112)', async () => {
    mount('/admin', fakeSession(ADMIN_USER));
    const nav = within(await screen.findByTestId('shell-sidebar')).getByRole('navigation', { name: 'التنقل الرئيسي للإدارة' });
    const toggle = within(nav).getByRole('button', { name: 'الكباتن' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    const group = within(nav).getByRole('list', { name: 'الكباتن' });
    expect(within(group).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['قائمة الكباتن', '/admin/captains'],
      ['طلبات تسجيل الكباتن', '/admin/captain-registrations'],
      ['محافظ الكباتن', '/admin/wallets'],
    ]);
    // Real routes only: no demo link anywhere in the real shell, hidden group items included.
    expect([...nav.querySelectorAll('a')].every((a) => /^\/admin(\/|$)/.test(a.getAttribute('href') ?? ''))).toBe(true);
  });

  it('a live Captain page opens with the «الكباتن» group expanded and that child current (D-A112)', async () => {
    mount('/admin/captain-registrations', fakeSession(ADMIN_USER));
    const nav = within(await screen.findByTestId('shell-sidebar')).getByRole('navigation', { name: 'التنقل الرئيسي للإدارة' });
    expect(within(nav).getByRole('button', { name: 'الكباتن' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(nav).getByRole('link', { name: 'طلبات تسجيل الكباتن' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'محافظ الكباتن' })).not.toHaveAttribute('aria-current');
  });

  it('a stale demo URL under /admin is never moved into the demo: signed in → a notice inside the real area; signed out → /login', async () => {
    useSession.getState().signIn({ role: 'admin', id: 'admin' }); // even with a demo session open
    const view = mount('/admin/orders', fakeSession(ADMIN_USER));
    expect(await screen.findByText('هذه الصفحة غير موجودة في لوحة الإدارة الحية')).toBeInTheDocument();
    expect(where()).toBe('/admin/orders');
    expect(screen.getByRole('link', { name: 'العودة إلى لوحة التحكم' })).toHaveAttribute('href', '/admin');
    view.unmount();

    mount('/admin/wallets', fakeSession(null));
    await waitFor(() => expect(where()).toBe('/login'));
  });

  it('real “Forgot password?” gives the generic instruction only; demo contacts appear only on the demo login', async () => {
    useAppStore.setState({ supportContacts: [{ id: 's1', channel: 'whatsapp', label: 'دعم تجريبي', value: '0791234567', enabled: true, order: 1 }] } as never);
    const view = mount('/login', fakeSession(null));
    await userEvent.click(await screen.findByRole('button', { name: 'نسيت كلمة المرور؟' }));
    let dialog = screen.getByRole('dialog', { name: 'نسيت كلمة المرور؟' });
    expect(dialog).toHaveTextContent('يُرجى التواصل مع إدارة شهم');
    expect(dialog).not.toHaveTextContent('دعم تجريبي');
    view.unmount();

    mount('/demo/login', fakeSession(null));
    await userEvent.click(await screen.findByRole('button', { name: 'نسيت كلمة المرور؟' }));
    dialog = screen.getByRole('dialog', { name: 'نسيت كلمة المرور؟' });
    expect(dialog).toHaveTextContent('يُرجى التواصل مع إدارة شهم');
    expect(dialog).toHaveTextContent('دعم تجريبي');
  });
});
