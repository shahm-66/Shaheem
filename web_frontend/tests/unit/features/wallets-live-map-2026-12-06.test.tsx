// @vitest-environment jsdom
// Owner 2026-12-06: captain wallets and the live map read and write only through the SHAHM server.
// Fake ports stand in for the backend; nothing here touches the demo store's money.
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { setBackendForTests, type BackendAdmin, type BackendAdminSession, type BackendWiring } from '@/app/backend';
import type { CaptainRegistrationReviewPort } from '@/application/captainRegistrations';
import type { CaptainWalletPort, CaptainWalletRow, WalletOutcome, WalletOperationResult } from '@/application/captainWallets';
import type { CaptainLocationsPort, ServerCaptainPosition } from '@/application/captainLocations';
import { Toaster } from '@/shared/components/toast';

vi.mock('@/shared/components/map/BaseMap', () => ({
  BaseMap: ({ label, children }: { label: string; children?: ReactNode }) => <div aria-label={label}>{children}</div>,
  FitBounds: () => null,
  InvalidateSize: () => null,
  MapClickHandler: () => null,
}));
vi.mock('react-leaflet', () => ({
  Marker: ({ title }: { title?: string }) => <div data-testid="marker" title={title} />,
  Tooltip: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  useMap: () => ({ setView: () => {}, getZoom: () => 13 }),
}));

const { WalletsPage } = await import('@/features/admin/WalletsPage');
const { LiveMapPage } = await import('@/features/admin/live-map/LiveMapPage');

const ADMIN: BackendAdmin = { userId: 'u-1', username: 'admin', fullName: 'مدير' };
const client = (): BackendAdminSession => ({
  signIn: vi.fn(),
  restore: vi.fn(async () => ADMIN),
  signOut: vi.fn(),
  request: vi.fn(),
  currentAdmin: () => ADMIN,
  onChange: () => () => {},
});
const registrations = {} as CaptainRegistrationReviewPort;
const wiring = (extra: Partial<BackendWiring>): BackendWiring => ({ client: client(), registrations, ...extra });

const rowOf = (captainUserId: string, fullName: string, balanceFils: number): CaptainWalletRow => ({ captainUserId, fullName, username: captainUserId, isActive: true, isAvailable: true, balanceFils });

function walletPort(rows: CaptainWalletRow[], answer?: WalletOutcome<WalletOperationResult>) {
  const state = { rows: [...rows] };
  const apply = vi.fn(async (id: string, kind: 'recharge' | 'debit', amountFils: number): Promise<WalletOutcome<WalletOperationResult>> => {
    if (answer) return answer;
    const row = state.rows.find((r) => r.captainUserId === id)!;
    const after = kind === 'recharge' ? row.balanceFils + amountFils : row.balanceFils - amountFils;
    state.rows = state.rows.map((r) => (r.captainUserId === id ? { ...r, balanceFils: after } : r));
    return { ok: true, value: { entryId: 'e1', kind, amountFils, balanceBeforeFils: row.balanceFils, balanceAfterFils: after, recordedAt: '2026-12-06T10:00:00Z' } };
  });
  const port: CaptainWalletPort = { list: vi.fn(async () => ({ ok: true as const, value: [...state.rows] })), apply };
  return { port, apply };
}

function mount(node: ReactNode, w: BackendWiring | null) {
  setBackendForTests(w);
  return render(<MemoryRouter>{node}<Toaster /></MemoryRouter>);
}

afterEach(() => setBackendForTests(null));

describe('محافظ الكباتن — server only', () => {
  it('without the API configured it explains and shows no balances', () => {
    mount(<WalletsPage />, null);
    expect(screen.getByText('الربط بخادم شهم غير مهيأ')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('lists server balances with recharge (+) and debit (−) actions; debit is disabled at zero', async () => {
    const { port } = walletPort([rowOf('c1', 'أحمد', 2_500), rowOf('c2', 'سامي', 0)]);
    mount(<WalletsPage />, wiring({ wallets: port }));
    expect(await screen.findByText('أحمد')).toBeInTheDocument();
    expect(screen.getAllByText('2.50 د.أ').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'شحن المحفظة — أحمد' }).length).toBeGreaterThan(0);
    const [debitZero] = screen.getAllByRole('button', { name: /خصم من المحفظة — سامي/ });
    expect(debitZero).toHaveAttribute('aria-disabled', 'true');
  });

  it('a recharge above 5 JOD per transaction is refused before calling the server', async () => {
    const { port, apply } = walletPort([rowOf('c1', 'أحمد', 9_000)]);
    mount(<WalletsPage />, wiring({ wallets: port }));
    await userEvent.click((await screen.findAllByRole('button', { name: 'شحن المحفظة — أحمد' }))[0]);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByLabelText(/مرجع|السبب/)).toBeNull();
    await userEvent.type(within(dialog).getByLabelText(/مبلغ الشحن/), '5.001');
    await userEvent.click(within(dialog).getByRole('button', { name: 'مراجعة' }));
    expect(within(dialog).getByText('الحد الأقصى للشحن 5.000 د.أ في العملية الواحدة')).toBeInTheDocument();
    expect(apply).not.toHaveBeenCalled();
  });

  it('a debit shows the expected balance, then the balance the server returned', async () => {
    const { port, apply } = walletPort([rowOf('c1', 'أحمد', 2_500)]);
    mount(<WalletsPage />, wiring({ wallets: port }));
    await userEvent.click((await screen.findAllByRole('button', { name: 'خصم من المحفظة — أحمد' }))[0]);
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/مبلغ الخصم/), '3');
    await userEvent.click(within(dialog).getByRole('button', { name: 'مراجعة' }));
    expect(within(dialog).getByText('مبلغ الخصم أكبر من الرصيد الحالي')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText(/مبلغ الخصم/));
    await userEvent.type(within(dialog).getByLabelText(/مبلغ الخصم/), '1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'مراجعة' }));
    expect(within(dialog).getByText('الرصيد المتوقع بعد العملية').nextSibling).toHaveTextContent('1.50 د.أ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الخصم' }));
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0].slice(0, 3)).toEqual(['c1', 'debit', 1_000]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('تم الخصم من المحفظة')).toBeInTheDocument();
  });

  it('when the server has no wallet route yet, no success is shown and the balance is unchanged', async () => {
    const { port } = walletPort([rowOf('c1', 'أحمد', 2_500)], { ok: false, failure: { kind: 'not_available' } });
    mount(<WalletsPage />, wiring({ wallets: port }));
    await userEvent.click((await screen.findAllByRole('button', { name: 'شحن المحفظة — أحمد' }))[0]);
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/مبلغ الشحن/), '2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'مراجعة' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الشحن' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('الخدمة غير متاحة حالياً');
    expect(screen.queryByText('تم شحن المحفظة')).toBeNull();
  });
});

describe('الخريطة الحية — real positions only', () => {
  const now = new Date().toISOString();
  const pos = (id: string, fullName: string, extra: Partial<ServerCaptainPosition> = {}): ServerCaptainPosition => ({
    captainUserId: id, fullName, isActive: true, isAvailable: true, hasActiveOrder: false, position: { lat: 32, lng: 35.9 }, receivedAt: now, ...extra,
  });

  it('pins available captains without an order and leaves busy/unavailable ones out', async () => {
    const port: CaptainLocationsPort = { snapshot: vi.fn(async () => ({ ok: true as const, value: [pos('a', 'أحمد'), pos('b', 'باسل', { hasActiveOrder: true }), pos('c', 'سامي', { isAvailable: false })] })) };
    mount(<LiveMapPage />, wiring({ locations: port }));
    expect(await screen.findByRole('button', { name: /أحمد/ })).toBeInTheDocument();
    expect(screen.getAllByTestId('marker').map((m) => m.title)).toEqual(['أحمد']);
    expect(screen.queryByText('باسل')).toBeNull();
    expect(screen.queryByText('سامي')).toBeNull();
  });

  it('a missing tracking route says positions are not connected yet', async () => {
    const port: CaptainLocationsPort = { snapshot: vi.fn(async () => ({ ok: false as const, failure: { kind: 'not_available' as const } })) };
    mount(<LiveMapPage />, wiring({ locations: port }));
    expect(await screen.findByText(/بانتظار ربط تتبع الكباتن/)).toBeInTheDocument();
    expect(screen.queryByTestId('marker')).toBeNull();
  });
});

describe('captain web portal removed (owner 2026-12-06)', () => {
  it('a captain account is refused on the web login and no session starts', async () => {
    const { useAppStore } = await import('@/app/state');
    const { useSession } = await import('@/app/session');
    const { LoginPage } = await import('@/features/auth/LoginPage');
    useAppStore.getState().resetDemo();
    useSession.getState().signOut();
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    await userEvent.type(screen.getByLabelText('اسم المستخدم'), 'captain1');
    await userEvent.type(screen.getByLabelText('كلمة المرور'), 'demo1234');
    await userEvent.click(screen.getByRole('button', { name: 'دخول' }));
    expect(await screen.findByText('حسابات الكباتن تعمل من تطبيق كابتن شهم على الجوال، وليس من الموقع.')).toBeInTheDocument();
    expect(useSession.getState().session).toBeNull();
  });

  it('a saved captain session is not restored and routes to the login page', async () => {
    const { isWebSession } = await import('@/application/webPortal');
    const { homePathFor } = await import('@/app/session');
    expect(isWebSession({ role: 'captain', id: 'c1' })).toBe(false);
    expect(isWebSession({ role: 'merchant', id: 'm1' })).toBe(true);
    expect(homePathFor({ role: 'captain', id: 'c1' })).toBe('/login');
  });
});
