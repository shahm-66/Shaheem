// @vitest-environment jsdom
// Live Captain wallets (/admin/wallets, D-A109): read-only server balances with exact signed fils,
// the server's work flag, failure and retry, refresh re-reads, no write controls and no demo money.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { setBackendForTests } from '@/app/backend';
import { useSession } from '@/app/session';
import { useAppStore } from '@/app/state';
import { AppRoutes } from '@/app/App';
import type { AdminRead } from '@/application/adminMerchants';
import type { AdminCaptainWalletsPort, CaptainWalletView } from '@/application/adminCaptainWallets';
import { clearAdminSignOut } from '@/features/auth/backendSignIn';
import { ADMIN_USER, fakeSession, wiring } from './backendFakes';

const captain = (over: Partial<CaptainWalletView> = {}): CaptainWalletView => ({
  userId: 'c-1', username: 'cap.one', fullName: 'كابتن أول', phone: '0791234567', active: true, available: false, balanceExact: '4000', allowsNewWork: true, ...over,
});

function mount(list: AdminCaptainWalletsPort['list']) {
  const port: AdminCaptainWalletsPort = { list: vi.fn(list) };
  setBackendForTests(wiring({ client: fakeSession(ADMIN_USER), adminCaptainWallets: port }));
  render(<MemoryRouter initialEntries={['/admin/wallets']}><AppRoutes /></MemoryRouter>);
  return port;
}

const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLElement;

beforeEach(() => {
  useAppStore.getState().resetDemo();
  useSession.getState().signOut();
});
afterEach(() => {
  setBackendForTests(null);
  clearAdminSignOut();
});

describe('live Captain wallets (/admin/wallets)', () => {
  it('shows signed exact balances and the server balance check, in the real sidebar, with no write controls', async () => {
    mount(async () => ({ ok: true, value: [
      captain(),
      captain({ userId: 'c-2', username: 'cap.two', fullName: 'كابتن سالب', balanceExact: '-1000', allowsNewWork: false }),
      captain({ userId: 'c-3', username: 'cap.three', fullName: 'كابتن على الحد', balanceExact: '-999', allowsNewWork: true }),
      captain({ userId: 'c-4', username: 'cap.four', fullName: 'كابتن صفر', balanceExact: '0', active: false }),
    ] }));
    expect(await screen.findByRole('heading', { name: 'محافظ الكباتن' })).toBeInTheDocument();
    const nav = within(screen.getByTestId('shell-sidebar')).getByRole('navigation', { name: 'التنقل الرئيسي للإدارة' });
    expect(within(nav).getByRole('link', { name: 'محافظ الكباتن' })).toHaveAttribute('href', '/admin/wallets');

    const positive = await rowOf('كابتن أول');
    expect(within(positive).getByText('4.000 د.أ')).toHaveAttribute('dir', 'ltr');
    expect(within(positive).getByText('الرصيد يحقق الشرط')).toBeInTheDocument();
    const blocked = await rowOf('كابتن سالب');
    expect(within(blocked).getByText('-1.000 د.أ')).toBeInTheDocument();
    expect(within(blocked).getByText('الرصيد دون الحد')).toBeInTheDocument();
    // The flag is the server's: -0.999 passes because the server said so, not by page arithmetic.
    expect(within(await rowOf('كابتن على الحد')).getByText('الرصيد يحقق الشرط')).toBeInTheDocument();
    const zero = await rowOf('كابتن صفر');
    expect(within(zero).getByText('0.000 د.أ')).toBeInTheDocument();
    expect(within(zero).getByText('موقوف الدخول')).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: /شحن|خصم|تعديل الرصيد/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/5\.000|حجز|محجوز/)).not.toBeInTheDocument();
  });

  it('shows preserved legacy balances beyond the safe range exactly, beside ordinary rows, and one unavailable row alone', async () => {
    mount(async () => ({ ok: true, value: [
      captain({ userId: 'c-1', fullName: 'كابتن عادي', balanceExact: '-1500', allowsNewWork: false }),
      captain({ userId: 'c-2', fullName: 'رصيد قديم موجب', balanceExact: '9223372036854775807' }),
      captain({ userId: 'c-3', fullName: 'رصيد قديم سالب', balanceExact: '-9223372036854775808', allowsNewWork: false }),
      captain({ userId: 'c-4', fullName: 'رصيد غير متاح', balanceExact: null }),
    ] }));
    expect(within(await rowOf('كابتن عادي')).getByText('-1.500 د.أ')).toBeInTheDocument();
    expect(within(await rowOf('رصيد قديم موجب')).getByText('9,223,372,036,854,775.807 د.أ')).toBeInTheDocument();
    const negative = within(await rowOf('رصيد قديم سالب')).getByText('-9,223,372,036,854,775.808 د.أ');
    expect(negative).toHaveAttribute('dir', 'ltr');
    expect(negative.className).toContain('text-red-800');
    const unavailable = await rowOf('رصيد غير متاح');
    expect(within(unavailable).getByText('غير متاح')).toBeInTheDocument();
    expect(within(unavailable).getByText('الرصيد يحقق الشرط')).toBeInTheDocument();
  });

  it('describes the badge as one balance criterion, not dispatch or activation', async () => {
    mount(async () => ({ ok: true, value: [captain()] }));
    expect(await screen.findByRole('columnheader', { name: 'شرط الرصيد' })).toBeInTheDocument();
    expect(screen.getByText(/لا يُسند طلبات ولا يفعّل حساباً/)).toBeInTheDocument();
    expect(screen.queryByText(/^مسموح$|العمل الجديد/)).not.toBeInTheDocument();
  });

  it('uses the server flag even where it differs from a local reading of the balance', async () => {
    mount(async () => ({ ok: true, value: [captain({ balanceExact: '500', allowsNewWork: false })] }));
    expect(within(await rowOf('كابتن أول')).getByText('الرصيد دون الحد')).toBeInTheDocument();
  });

  it('refresh re-reads the server and shows the new authoritative balance', async () => {
    let balance = '4000';
    const port = mount(async () => ({ ok: true, value: [captain({ balanceExact: balance })] }));
    await screen.findByText('4.000 د.أ');
    balance = '-2000';
    await userEvent.click(screen.getByRole('button', { name: 'تحديث' }));
    expect(await screen.findByText('-2.000 د.أ')).toBeInTheDocument();
    expect(port.list).toHaveBeenCalledTimes(2);
  });

  it('a failed read is an error with retry, never an empty list or demo data', async () => {
    let fail = true;
    const port = mount(async (): Promise<AdminRead<CaptainWalletView[]>> => (fail ? { ok: false, failure: { kind: 'network' } } : { ok: true, value: [captain()] }));
    expect(await screen.findByText('تعذّر تحميل المحافظ')).toBeInTheDocument();
    expect(screen.queryByText('لا يوجد كباتن بعد')).not.toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('4.000 د.أ')).toBeInTheDocument();
    expect(port.list).toHaveBeenCalledTimes(2);
  });

  it('an empty server list says so', async () => {
    mount(async () => ({ ok: true, value: [] }));
    expect(await screen.findByText('لا يوجد كباتن بعد')).toBeInTheDocument();
  });
});
