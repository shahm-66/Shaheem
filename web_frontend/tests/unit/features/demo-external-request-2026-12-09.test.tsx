// @vitest-environment jsdom
// D-A114 demo «طلب كابتن خارجي» (demo parity, D-A115): reachable from the demo dashboard and orders page
// (demo routes only), creates a demo order for the chosen branch and sends it to the demo dispatch.
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { preloadDemoChunk } from './demoChunk';

// Demo routes load lazily: load the demo chunk once, with its own budget (F5).
preloadDemoChunk();

vi.mock('@/app/maps', () => ({
  googleMapsConfigured: false,
  loadGoogleMaps: () => Promise.reject(new Error('no key')),
  onGoogleMapsRefused: () => () => {},
  createGooglePlaceSearch: () => async () => [],
}));
// The OSM map is replaced by a button that "taps" a point, so the flow runs in jsdom.
vi.mock('@/shared/components/map/BaseMap', () => ({
  BaseMap: ({ label, children }: { label: string; children?: ReactNode }) => <div role="region" aria-label={label}>{children}</div>,
  FitBounds: () => null,
  InvalidateSize: () => null,
  MapClickHandler: ({ onClick }: { onClick: (p: { lat: number; lng: number }) => void }) => (
    <button type="button" onClick={() => onClick({ lat: 31.99, lng: 35.84 })}>نقطة اختبار</button>
  ),
}));
vi.mock('react-leaflet', () => ({ Marker: () => null, Polygon: () => null, Tooltip: () => null, useMap: () => ({ setView: () => {}, getZoom: () => 13 }) }));

const { AppRoutes } = await import('@/app/App');
const { useAppStore } = await import('@/app/state');
const { useSession } = await import('@/app/session');

function Where() { return <div data-testid="where">{useLocation().pathname}</div>; }
const mount = (path: string) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /></MemoryRouter>);

beforeEach(() => {
  useAppStore.getState().resetDemo();
  useSession.getState().signIn({ role: 'admin', id: 'admin' });
});

describe('demo «طلب كابتن خارجي»', () => {
  it('the demo dashboard and orders page link to the demo route only', async () => {
    const dashboard = mount('/demo/admin');
    expect(await screen.findByRole('link', { name: 'طلب كابتن خارجي' })).toHaveAttribute('href', '/demo/admin/orders/external/new');
    dashboard.unmount();
    mount('/demo/admin/orders');
    expect(await screen.findByRole('link', { name: 'إنشاء توصيل خارجي' })).toHaveAttribute('href', '/demo/admin/orders/external/new');
    for (const a of document.querySelectorAll('a')) expect(a.getAttribute('href') ?? '').not.toMatch(/^\/admin/);
  });

  it('shows validation and creates nothing when the form is incomplete', async () => {
    const user = userEvent.setup();
    const before = useAppStore.getState().orders.length;
    mount('/demo/admin/orders/external/new');
    await user.click(await screen.findByRole('button', { name: 'مراجعة الطلب' }));
    expect(screen.getByText('اختر التاجر.')).toBeInTheDocument();
    expect(screen.getByText('اختر نتيجة بحث أو حدّد موقع العميل على الخريطة.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useAppStore.getState().orders).toHaveLength(before);
  });

  it('creates a demo order for the branch and sends it to dispatch', async () => {
    const user = userEvent.setup();
    const merchant = useAppStore.getState().merchants.find((m) => m.id === 'm-sanabel')!;
    mount('/demo/admin/orders/external/new');
    await user.selectOptions(await screen.findByLabelText(/^التاجر/), merchant.id);
    expect(screen.getByRole('region', { name: 'تحديد موقع العميل على الخريطة' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'نقطة اختبار' }));
    await user.type(screen.getByLabelText(/تفاصيل البناية/), 'عمارة 12');
    await user.selectOptions(screen.getByLabelText(/^منطقة التوصيل/), 'a-khalda');
    await user.click(screen.getByLabelText(/راجعت موقع العميل/));
    await user.click(screen.getByRole('button', { name: 'مراجعة الطلب' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(merchant.businessName)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'إنشاء الطلب وإرساله للتوزيع' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/demo/admin/dispatch'));
    const order = useAppStore.getState().orders[0];
    expect(order).toMatchObject({ origin: 'admin_external', merchantId: merchant.id, areaId: 'a-khalda' });
    expect(order.externalDestination?.buildingDetails).toBe('عمارة 12');
    expect(['awaiting_captain', 'pending_dispatch']).toContain(order.status);
  });

  it('labels the external order «طلب خارجي» for Admin and «أنشأه فريق شهم» for the branch (R7 parity)', async () => {
    // A finished seeded order of the branch (the history lists finished orders), marked as created by the
    // Admin, stands in for the demo flow above.
    const order = useAppStore.getState().orders.find((o) => o.merchantId === 'm-sanabel' && o.status === 'delivered')!;
    useAppStore.setState((s) => ({ orders: s.orders.map((o) => (o.id === order.id ? { ...o, origin: 'admin_external' as const } : o)) }));
    const admin = mount('/demo/admin/orders');
    // The list pages at 12; the search narrows it to this order.
    await userEvent.setup().type(await screen.findByRole('searchbox'), order.reference);
    const row = (await screen.findByRole('button', { name: `عرض تفاصيل الطلب ${order.reference}` })).closest('tr')!;
    expect(within(row).getByText('طلب خارجي')).toBeInTheDocument();
    expect(screen.getAllByText('طلب خارجي')).toHaveLength(1);
    admin.unmount();
    useSession.getState().signIn({ role: 'merchant', id: 'm-sanabel' });
    mount('/merchant/orders');
    const item = (await screen.findAllByRole('button', { name: `عرض تفاصيل الطلب ${order.reference}` }))[0];
    expect(within(item.closest('li') ?? item).getByText('أنشأه فريق شهم')).toBeInTheDocument();
  });
});
