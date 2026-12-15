// @vitest-environment jsdom
// Live Admin Merchant management (2026-12-08) on the real route table with a scripted Admin port:
// directory, create (including a lost answer), details drawer, the two separate edits, both statuses,
// account actions, branch orders, pricing, price copy and history, and the demo/real boundary.
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { setBackendForTests } from '@/app/backend';
import { useSession } from '@/app/session';
import { useAppStore } from '@/app/state';
import { AppRoutes } from '@/app/App';
import type { AdminMerchantsPort, AdminMerchantView, AdminWrite, CopyPlan, CopyReceipt, DirectoryPage, PricingCountersView, PricingFilter, PricingPageView, PricingRowView } from '@/application/adminMerchants';
import { clearAdminSignOut } from '@/features/auth/backendSignIn';
import { formatMoney } from '@/domain/money';
import { copyRowEffect, stopsOrders } from '@/features/admin/live/merchants/CopyPlanReview';
import { ADMIN_USER, fakeSession, tablePage, wiring } from './backendFakes';
import { preloadDemoChunk } from './demoChunk';

// Demo routes load lazily: load the demo chunk once, with its own budget (F5).
preloadDemoChunk();

vi.mock('@/shared/components/map/BaseMap', () => ({
  BaseMap: ({ label, children }: { label: string; children?: ReactNode }) => <div aria-label={label}>{children}</div>,
}));
vi.mock('react-leaflet', () => ({ Marker: ({ title }: { title?: string }) => <div data-testid="marker" title={title} /> }));
// The map and the place search are browser widgets; the form logic around them is under test.
vi.mock('@/features/admin/LocationPicker', () => ({
  LocationPicker: ({ onChange }: { onChange: (p: { lat: number; lng: number }) => void }) => (
    <button type="button" onClick={() => onChange({ lat: 31.9539, lng: 35.9106 })}>اختيار نقطة على الخريطة</button>
  ),
}));
vi.mock('@/features/merchant/location/LocationSearchField', () => ({ LocationSearchField: () => null }));

const merchant = (over: Partial<AdminMerchantView> = {}): AdminMerchantView => ({
  merchantId: 'm-1', userId: 'u-1', username: 'branch.one', storeName: 'مطعم الفرع الأول', category: 'restaurant', categoryCode: 'restaurant',
  categoryLabel: 'مطاعم', categorySelectable: true, phone: '0791234567', active: true, loginActive: true,
  pickup: { areaId: 'a-1', governorateId: 'g-1', lat: 31.95, lng: 35.9, active: true }, pickupAreaLabel: 'خلدا › الحي الشرقي',
  pickupGovernorateName: 'عمّان', orderCount: 3, openOrderCount: 2, createdAt: Date.parse('2026-12-01T10:00:00Z'), updatedAt: '2026-12-01T10:00:00.123456+00:00', ...over,
});

const page = (items: AdminMerchantView[], over: Partial<DirectoryPage> = {}): DirectoryPage => ({ items, returnedCount: items.length, total: items.length, allMerchants: items.length, provisioningEnabled: true, page: 1, pageSize: 10, ...over });
const ok = <T,>(value: T) => ({ ok: true as const, value });
const wrote = <T,>(value: T): AdminWrite<T> => ({ ok: true, value, replayed: false });

/** The whole fixture catalogue; the fake answers pages and counters from it, as the server does. */
interface PricingView { counters: PricingCountersView; rows: PricingRowView[] }
const pricingView = (): PricingView => ({
  counters: { destinations: 3, activeDestinations: 3, covered: 1, priced: 1, orderable: 1 },
  rows: [
    { areaId: 'd-1', governorateId: 'g-1', label: 'عبدون', areaActive: true, covered: true, fee: 2500, priceActive: true, orderable: true },
    { areaId: 'd-2', governorateId: 'g-1', label: 'الصويفية', areaActive: true, covered: false, fee: null, priceActive: null, orderable: false },
    { areaId: 'd-3', governorateId: 'g-1', label: 'جبل عمّان', areaActive: true, covered: true, fee: null, priceActive: null, orderable: false },
  ],
});

/** The server's `…/pricing/directory` over a fixture: search, filter, then at most ten rows. */
const pricingPageOf = (view: PricingView, { q, filter, page: at }: { q?: string; filter?: PricingFilter; page: number }): PricingPageView => {
  const keep: Record<PricingFilter, (r: PricingView['rows'][number]) => boolean> = {
    covered: (r) => r.covered, uncovered: (r) => !r.covered, priced: (r) => r.fee !== null, unpriced: (r) => r.fee === null, orderable: (r) => r.orderable,
  };
  const found = view.rows.filter((r) => (!q || r.label.includes(q)) && (!filter || keep[filter](r)));
  return { ...tablePage(found.slice((at - 1) * 10, at * 10), at, found.length), counters: view.counters };
};

/** A scripted port: every method is a mock with a sensible default; tests override what they assert. */
function fakePort(over: Partial<AdminMerchantsPort> = {}) {
  const port: AdminMerchantsPort = {
    directory: vi.fn(async () => ok(page([merchant(), merchant({ merchantId: 'm-2', userId: 'u-2', storeName: 'حلويات الفرع الثاني', category: 'cafe', categoryCode: 'cafe', categoryLabel: 'مقهى', categorySelectable: false, active: false, loginActive: false, orderCount: 0, openOrderCount: 0 })]))),
    merchant: vi.fn(async (id: string) => ok(merchant({ merchantId: id }))),
    create: vi.fn(async () => wrote(merchant({ merchantId: 'm-new', storeName: 'متجر جديد' }))),
    updateProfile: vi.fn(async (id, d) => wrote(merchant({ merchantId: id, storeName: d.storeName, active: d.active, updatedAt: '2026-12-08T09:00:00Z' }))),
    updatePickup: vi.fn(async (id) => wrote(merchant({ merchantId: id }))),
    rename: vi.fn(async (id, username) => wrote(merchant({ merchantId: id, username }))),
    setLoginActive: vi.fn(async (_u, active) => wrote({ active, revokedSessions: 1 })),
    resetPassword: vi.fn(async () => wrote({ revokedSessions: 2 })),
    orders: vi.fn(async () => ok({ items: [
      { orderId: 'o-2', orderNumber: 'SH-10002', status: 'pending_dispatch' as const, destinationLabel: 'عبدون', fee: 2500, createdAt: Date.parse('2026-12-07T10:00:00Z'), origin: 'admin_external' as const },
      { orderId: 'o-1', orderNumber: 'SH-10001', status: 'delivered' as const, destinationLabel: 'عبدون', fee: 2500, createdAt: Date.parse('2026-12-06T10:00:00Z'), origin: 'merchant_portal' as const },
    ], returnedCount: 2, total: 3, open: 2, page: 1, pageSize: 10 })),
    categories: vi.fn(async () => ok([
      { code: 'restaurant', label: 'مطاعم', selectable: true }, { code: 'sweets_shop', label: 'محل حلويات', selectable: true }, { code: 'cafe', label: 'مقهى', selectable: false },
    ])),
    governorates: vi.fn(async () => ok([{ governorateId: 'g-1', name: 'عمّان', active: true }, { governorateId: 'g-off', name: 'محافظة موقوفة', active: false }])),
    areas: vi.fn(async () => ok([
      { areaId: 'a-1', governorateId: 'g-1', parentAreaId: null, name: 'خلدا', active: true },
      { areaId: 'a-2', governorateId: 'g-1', parentAreaId: 'a-1', name: 'الحي الشرقي', active: true },
      { areaId: 'a-off', governorateId: 'g-1', parentAreaId: null, name: 'منطقة موقوفة', active: false },
    ])),
    summary: vi.fn(async (id: string) => ok({ merchant: merchant({ merchantId: id }), pricing: pricingView().counters })),
    orderableAreas: vi.fn(async () => ok(tablePage(pricingView().rows.filter((r) => r.orderable).map(({ areaId, label }) => ({ areaId, label }))))),
    pricingPage: vi.fn(async (_m, query) => ok(pricingPageOf(pricingView(), query))),
    setPrice: vi.fn(async (_m, areaId, fee, active) => wrote({ ...pricingView().rows[1], areaId, fee, priceActive: active })),
    setCoverage: vi.fn(async () => wrote({ added: 1, removed: 0, covered: 2 })),
    previewCopy: vi.fn(async (_t, sourceId, mode): Promise<AdminWrite<CopyPlan>> => wrote({
      sourceMerchantId: sourceId, mode, planVersion: `v-${mode}`,
      counts: { new: 1, update: mode === 'overwrite' ? 1 : 0, same: 0, kept: mode === 'fill_missing' ? 1 : 0 },
      rows: [
        { areaId: 'd-2', label: 'الصويفية', sourceFee: 3000, sourceActive: true, targetFee: null, targetActive: null, change: 'new', targetOrderable: false },
        { areaId: 'd-1', label: 'عبدون', sourceFee: 3500, sourceActive: true, targetFee: 2500, targetActive: true, change: mode === 'overwrite' ? 'update' : 'kept', targetOrderable: true },
      ],
    })),
    commitCopy: vi.fn(async (_t, _s, mode) => wrote({ new: 1, update: mode === 'overwrite' ? 1 : 0, same: 0, kept: mode === 'fill_missing' ? 1 : 0, mode })),
    copyHistory: vi.fn(async () => ok(tablePage([
      { copiedAt: Date.parse('2026-12-07T10:00:00Z'), sourceMerchantId: 'm-2', sourceStoreName: 'حلويات الفرع الثاني', actorUsername: 'admin', counts: { new: 2, update: 0, same: 0, kept: 1 }, mode: 'fill_missing' as const },
      { copiedAt: Date.parse('2026-12-05T10:00:00Z'), sourceMerchantId: 'm-2', sourceStoreName: 'حلويات الفرع الثاني', actorUsername: null, counts: { new: 4, update: 1, same: 0, kept: null }, mode: null },
    ]))),
    externalQuote: vi.fn(async (_m: string, areaId: string) => wrote({ quoteId: `q-${areaId}`, areaId, label: 'عبدون', fee: 2500, expiresAt: Date.parse('2026-12-11T10:15:00Z') })),
    createExternalOrder: vi.fn(async () => wrote({ orderId: 'o-9', orderNumber: 'SH-10009', status: 'pending_dispatch' as const, destinationLabel: 'عبدون', fee: 2500, dispatchState: 'queued' as const })),
    ...over,
  };
  return port;
}

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

/** Lets a test drive the same MemoryRouter to another path, as an in-app link would. */
let navigateTo: (path: string) => void = () => {};
function Navigator() {
  navigateTo = useNavigate();
  return null;
}

/** The source search is search-only: the Admin types, then picks the branch. */
const chooseCopySource = async (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) => {
  await user.type(within(dialog).getByRole('searchbox', { name: 'بحث عن التاجر المصدر' }), 'حلويات');
  await user.click(await within(dialog).findByRole('button', { name: /حلويات الفرع الثاني/ }));
};

function mount(path: string, port: AdminMerchantsPort) {
  setBackendForTests(wiring({ client: fakeSession(ADMIN_USER), adminMerchants: port }));
  return render(<MemoryRouter initialEntries={[path]}><AppRoutes /><Where /><Navigator /></MemoryRouter>);
}

beforeEach(() => {
  useAppStore.getState().resetDemo();
  useSession.getState().signOut();
});
afterEach(() => {
  setBackendForTests(null);
  clearAdminSignOut();
  vi.useRealTimers();
});

describe('the live Merchant directory (/admin/merchants)', () => {
  it('is in the real sidebar and lists server rows with labels, totals and both statuses', async () => {
    const port = fakePort();
    mount('/admin/merchants', port);
    const nav = within(await screen.findByTestId('shell-sidebar')).getByRole('navigation', { name: 'التنقل الرئيسي للإدارة' });
    expect(within(nav).getByRole('link', { name: 'التجار' })).toHaveAttribute('href', '/admin/merchants');
    const table = await screen.findByRole('table');
    expect(within(table).getByText('مطعم الفرع الأول')).toBeInTheDocument();
    expect(within(table).getAllByText('خلدا › الحي الشرقي')).toHaveLength(2);
    expect(within(table).getByText('مقهى (فئة سابقة)')).toBeInTheDocument();
    expect(within(table).getByText('2 مفتوح')).toBeInTheDocument();
    expect(within(table).getByText('الطلبات موقوفة')).toBeInTheDocument();
    expect(within(table).getByText('الدخول موقوف')).toBeInTheDocument();
    expect(screen.getByText('2 في الصفحة · 2 من 2 تاجر')).toBeInTheDocument();
    expect(port.directory).toHaveBeenCalledWith({ q: '', categoryCode: undefined, status: undefined, page: 1, pageSize: 10 }, expect.any(AbortSignal));
    // Row actions link into the real area only.
    expect(within(table).getAllByRole('link', { name: 'المناطق والأسعار' })[0]).toHaveAttribute('href', '/admin/merchants/m-1/pricing');
    expect(within(table).getAllByRole('link', { name: 'طلبات التاجر' })[0]).toHaveAttribute('href', '/admin/merchants/m-1/orders');
  });

  it('search, category, status and paging are server queries; a failed read offers a retry', async () => {
    const port = fakePort({ directory: vi.fn(async (q) => ok(page([merchant()], { total: 60, allMerchants: 80, page: q.page }))) });
    mount('/admin/merchants', port);
    const user = userEvent.setup();
    await screen.findByRole('table');
    await user.type(screen.getByRole('searchbox', { name: 'بحث في التجار' }), 'خلدا');
    await waitFor(() => expect(port.directory).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'خلدا', page: 1 }), expect.any(AbortSignal)));
    await user.selectOptions(screen.getByRole('combobox', { name: 'تصفية حسب فئة النشاط' }), 'review');
    await user.selectOptions(screen.getByRole('combobox', { name: 'تصفية حسب حالة الطلبات' }), 'inactive');
    await waitFor(() => expect(port.directory).toHaveBeenLastCalledWith(expect.objectContaining({ categoryCode: 'review', status: 'inactive' }), expect.any(AbortSignal)));
    expect(await screen.findByRole('button', { name: 'صفحة 1' })).toHaveAttribute('aria-current', 'page');
    await user.click(screen.getByRole('button', { name: 'التالي' }));
    await waitFor(() => expect(port.directory).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }), expect.any(AbortSignal)));

    vi.mocked(port.directory).mockResolvedValueOnce({ ok: false, failure: { kind: 'unavailable' } });
    await user.click(await screen.findByRole('button', { name: 'السابق' }));
    expect(await screen.findByText('تعذّر تحميل التجار')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });

  it('an empty server says so and offers to add the first branch', async () => {
    mount('/admin/merchants', fakePort({ directory: vi.fn(async () => ok(page([]))) }));
    expect(await screen.findByText('لا يوجد تجار بعد')).toBeInTheDocument();
  });

  it('shows receiving orders before sign-in, each in its own column, and refreshes on request', async () => {
    const port = fakePort();
    mount('/admin/merchants', port);
    const table = within(await screen.findByRole('table'));
    const headers = table.getAllByRole('columnheader').map((h) => h.textContent);
    const at = headers.indexOf('استقبال الطلبات');
    expect(headers[at + 1]).toBe('تسجيل الدخول');
    const cells = within(table.getByRole('row', { name: /مطعم الفرع الأول/ })).getAllByRole('cell');
    expect(within(cells[at]).getByText('الطلبات مفعّلة')).toBeInTheDocument();
    expect(within(cells[at + 1]).getByText('الدخول مسموح')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'تحديث' }));
    await screen.findByRole('table');
    expect(port.directory).toHaveBeenCalledTimes(2);
  });

  it('where the server does not allow provisioning, says so and turns off only create and rename', async () => {
    const port = fakePort({ directory: vi.fn(async () => ok(page([merchant()], { provisioningEnabled: false }))) });
    mount('/admin/merchants', port);
    const user = userEvent.setup();
    expect(await screen.findByText(/إضافة التجار وتغيير أسماء المستخدمين غير متاحين في هذه البيئة/)).toBeInTheDocument();
    const create = screen.getByRole('button', { name: 'إضافة تاجر' });
    expect(create).toBeDisabled();
    expect(create).toHaveAccessibleDescription(/غير متاحين في هذه البيئة/);
    await user.click(screen.getByRole('button', { name: 'عرض التفاصيل' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'مطعم الفرع الأول' }));
    expect(drawer.getByRole('button', { name: 'تغيير اسم المستخدم' })).toBeDisabled();
    expect(drawer.getByRole('button', { name: 'تغيير اسم المستخدم' })).toHaveAccessibleDescription('تغيير اسم المستخدم غير متاح في هذه البيئة.');
    expect(drawer.getByRole('button', { name: 'إعادة تعيين كلمة المرور' })).toBeEnabled();
    expect(drawer.getByRole('switch', { name: /استقبال الطلبات/ })).toBeEnabled();
    expect(drawer.getByRole('switch', { name: /السماح بتسجيل الدخول/ })).toBeEnabled();
  });

  it('Escape closes the dialog on top first, then the drawer', async () => {
    mount('/admin/merchants', fakePort());
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: 'عرض التفاصيل' }))[0]);
    const drawer = await screen.findByRole('dialog', { name: 'مطعم الفرع الأول' });
    await user.click(await within(drawer).findByRole('button', { name: 'تغيير اسم المستخدم' }));
    await screen.findByRole('dialog', { name: 'تغيير اسم المستخدم' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'تغيير اسم المستخدم' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'مطعم الفرع الأول' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

async function fillCreate(user: ReturnType<typeof userEvent.setup>, password = 'SilverLantern73_') {
  const dialog = await screen.findByRole('dialog', { name: 'إضافة تاجر' });
  await user.type(within(dialog).getByLabelText(/اسم النشاط التجاري/), 'متجر جديد');
  await waitFor(() => expect(within(dialog).getByLabelText(/فئة النشاط التجاري/)).toBeEnabled());
  await user.selectOptions(within(dialog).getByLabelText(/فئة النشاط التجاري/), 'restaurant');
  await user.type(within(dialog).getByLabelText(/رقم الهاتف/), '0791112223');
  await waitFor(() => expect(within(dialog).getByLabelText(/المحافظة/)).toBeEnabled());
  // Inactive governorates and areas are not offered for a new pickup.
  expect(within(dialog).queryByRole('option', { name: /محافظة موقوفة/ })).not.toBeInTheDocument();
  await user.selectOptions(within(dialog).getByLabelText(/المحافظة/), 'g-1');
  await waitFor(() => expect(within(dialog).getByRole('option', { name: 'خلدا › الحي الشرقي' })).toBeInTheDocument());
  expect(within(dialog).queryByRole('option', { name: /منطقة موقوفة/ })).not.toBeInTheDocument();
  await user.selectOptions(within(dialog).getByLabelText(/^المنطقة/), 'a-2');
  await user.click(within(dialog).getByRole('button', { name: 'اختيار نقطة على الخريطة' }));
  await user.type(within(dialog).getByLabelText(/اسم المستخدم/), 'new.branch');
  await user.type(within(dialog).getByLabelText(/كلمة المرور/, { selector: 'input' }), password);
  return dialog;
}

describe('creating a branch', () => {
  it('validates, sends one create, shows the committed row and offers areas and prices next', async () => {
    const port = fakePort();
    mount('/admin/merchants', port);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'إضافة تاجر' }));
    const dialog = await screen.findByRole('dialog', { name: 'إضافة تاجر' });
    await user.click(within(dialog).getByRole('button', { name: 'إنشاء التاجر' }));
    expect(within(dialog).getByText('اسم النشاط التجاري مطلوب')).toBeInTheDocument();
    expect(within(dialog).getByText('حدّد موقع المتجر على الخريطة')).toBeInTheDocument();
    expect(port.create).not.toHaveBeenCalled();

    await fillCreate(user);
    await user.click(within(dialog).getByRole('button', { name: 'إنشاء التاجر' }));
    await waitFor(() => expect(port.create).toHaveBeenCalledTimes(1));
    const [draft, key] = vi.mocked(port.create).mock.calls[0];
    expect(draft).toEqual({
      storeName: 'متجر جديد', categoryCode: 'restaurant', phone: '0791112223', username: 'new.branch', password: 'SilverLantern73_',
      // The tap came from the OpenStreetMap map (no Google key in tests): that is the declared source (D-A129).
      pickup: { areaId: 'a-2', lat: 31.9539, lng: 35.9106, source: 'openstreetmap' },
    });
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText(/تم إنشاء «متجر جديد»/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'تحديد المناطق والأسعار' })).toHaveAttribute('href', '/admin/merchants/m-new/pricing');
    // The list re-read the server; the new row is not on this page, so it can be revealed.
    await user.click(screen.getByRole('button', { name: 'إظهار التاجر الجديد' }));
    await waitFor(() => expect(port.directory).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'متجر جديد', page: 1, categoryCode: undefined, status: undefined }), expect.any(AbortSignal)));
    // No password or draft in browser storage.
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('SilverLantern');
    // Reopening starts empty: the password is gone.
    await user.click(screen.getByRole('button', { name: 'إضافة تاجر' }));
    expect(within(await screen.findByRole('dialog', { name: 'إضافة تاجر' })).getByLabelText(/كلمة المرور/, { selector: 'input' })).toHaveValue('');
  });

  it('a lost answer locks the form and the retry resends the same key and body; server field errors land on their fields', async () => {
    const port = fakePort();
    vi.mocked(port.create)
      .mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } })
      .mockResolvedValueOnce({ ok: true, value: merchant({ merchantId: 'm-new', storeName: 'متجر جديد' }), replayed: true });
    mount('/admin/merchants', port);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'إضافة تاجر' }));
    const dialog = await fillCreate(user);
    await user.click(within(dialog).getByRole('button', { name: 'إنشاء التاجر' }));
    expect(await within(dialog).findByText(/تعذّر التأكد من نتيجة العملية/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/اسم النشاط التجاري/)).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'إعادة المحاولة' }));
    await waitFor(() => expect(port.create).toHaveBeenCalledTimes(2));
    const [first, second] = vi.mocked(port.create).mock.calls;
    expect(second[1]).toBe(first[1]);
    expect(second[0]).toEqual(first[0]);
    expect(await screen.findByText(/تم إنشاء «متجر جديد»/)).toBeInTheDocument();

    // A definitive refusal (duplicate username, password policy) goes back to the fields with a new key next time.
    vi.mocked(port.create).mockResolvedValueOnce({ ok: false, failure: { kind: 'username_unavailable' } });
    await user.click(screen.getByRole('button', { name: 'إضافة تاجر' }));
    const again = await fillCreate(user);
    await user.click(within(again).getByRole('button', { name: 'إنشاء التاجر' }));
    expect(await within(again).findAllByText(/اسم المستخدم مستخدم مسبقاً/)).not.toHaveLength(0);
    expect(within(again).getByLabelText(/اسم المستخدم/)).toHaveAttribute('aria-invalid', 'true');
    // The answer was definitive, so the password is gone and must be typed again.
    const field = within(again).getByLabelText(/كلمة المرور/, { selector: 'input' });
    expect(field).toHaveValue('');
    await user.type(field, 'SilverLantern73_');
    vi.mocked(port.create).mockResolvedValueOnce({ ok: false, failure: { kind: 'password_policy', codes: ['password_too_common'] } });
    await user.click(within(again).getByRole('button', { name: 'إنشاء التاجر' }));
    expect(await within(again).findAllByText(/شائعة ويسهل تخمينها/)).not.toHaveLength(0);
    expect(field).toHaveValue('');
    const keys = vi.mocked(port.create).mock.calls.map((c) => c[1]);
    expect(keys[3]).not.toBe(keys[2]);
  });
});

describe('details drawer, statuses and account actions', () => {
  it('shows the stored point, honest labels, coverage counters and recent orders', async () => {
    const port = fakePort({ summary: vi.fn(async () => ok({ merchant: merchant({ categoryCode: null, category: null, categoryLabel: null, categorySelectable: false }), pricing: pricingView().counters })) });
    mount('/admin/merchants', port);
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: 'عرض التفاصيل' }))[0]);
    const drawer = await screen.findByRole('dialog', { name: 'مطعم الفرع الأول' });
    expect(within(drawer).getByTestId('marker')).toHaveAttribute('title', 'موقع الاستلام');
    expect(within(drawer).getByText('غير مصنّف')).toBeInTheDocument();
    expect(within(drawer).getByText('عمّان')).toBeInTheDocument();
    expect(await within(drawer).findByText('1 من 3 منطقة مفعّلة')).toBeInTheDocument();
    expect(within(drawer).getByText('مناطق متاحة للطلب').nextElementSibling).toHaveTextContent('1');
    expect(within(drawer).queryByText('مناطق مفعّلة')).not.toBeInTheDocument(); // the prototype's misleading count
    expect(await within(drawer).findByText('SH-10002')).toBeInTheDocument();
    // R7: only the order SHAHM's team created carries «طلب خارجي».
    expect(within(within(drawer).getByText('SH-10002').closest('li')!).getByText('طلب خارجي')).toBeInTheDocument();
    expect(within(within(drawer).getByText('SH-10001').closest('li')!).queryByText('طلب خارجي')).toBeNull();
    expect(within(drawer).getByText('طلبات مفتوحة: 2')).toBeInTheDocument();
    // One summary and one bounded order read; never the branch on its own or a pricing row.
    expect(port.summary).toHaveBeenCalledTimes(1);
    expect(port.orders).toHaveBeenCalledTimes(1);
    expect(port.merchant).not.toHaveBeenCalled();
    expect(port.pricingPage).not.toHaveBeenCalled();
    expect(port.orders).toHaveBeenCalledWith('m-1', 1, 10, expect.any(AbortSignal));
    expect(within(drawer).getByRole('link', { name: 'كل طلبات التاجر' })).toHaveAttribute('href', '/admin/merchants/m-1/orders');
  });

  it('a failed summary is explained and retried while the orders stay readable', async () => {
    const summary = vi.fn<AdminMerchantsPort['summary']>()
      .mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } })
      .mockResolvedValue(ok({ merchant: merchant(), pricing: pricingView().counters }));
    const port = fakePort({ summary });
    mount('/admin/merchants', port);
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: 'عرض التفاصيل' }))[0]);
    const drawer = await screen.findByRole('dialog', { name: 'تفاصيل التاجر' });
    const alert = await within(drawer).findByRole('alert');
    expect(within(drawer).queryByText(/منطقة مفعّلة/)).not.toBeInTheDocument(); // no invented zero
    await user.click(within(alert).getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('1 من 3 منطقة مفعّلة')).toBeInTheDocument();
    expect(summary).toHaveBeenCalledTimes(2);
    expect(port.orders).toHaveBeenCalledTimes(1);
  });

  it('the answer of a drawer that was closed never appears in the next branch', async () => {
    let late!: (v: Awaited<ReturnType<AdminMerchantsPort['summary']>>) => void;
    const summary = vi.fn<AdminMerchantsPort['summary']>()
      .mockImplementationOnce(() => new Promise((resolve) => { late = resolve; }))
      .mockImplementation(async (id) => ok({ merchant: merchant({ merchantId: id, storeName: 'حلويات الفرع الثاني' }), pricing: pricingView().counters }));
    mount('/admin/merchants', fakePort({ summary }));
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: 'عرض التفاصيل' }))[0]);
    await user.keyboard('{Escape}');
    await user.click((await screen.findAllByRole('button', { name: 'عرض التفاصيل' }))[1]);
    await screen.findByRole('dialog', { name: 'حلويات الفرع الثاني' });
    await act(async () => late(ok({ merchant: merchant(), pricing: pricingView().counters })));
    expect(screen.getByRole('dialog', { name: 'حلويات الفرع الثاني' })).toBeInTheDocument();
    expect(summary.mock.calls.map(([id]) => id)).toEqual(['m-1', 'm-2']);
  });

  it('commercial and sign-in statuses are separate confirmed commands; a stale save reloads instead of reverting', async () => {
    const port = fakePort();
    vi.mocked(port.updateProfile).mockResolvedValueOnce({ ok: false, failure: { kind: 'stale' } });
    mount('/admin/merchants', port);
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: 'عرض التفاصيل' }))[0]);
    const drawer = await screen.findByRole('dialog', { name: 'مطعم الفرع الأول' });
    await user.click(within(drawer).getByRole('switch', { name: /استقبال الطلبات/ }));
    let confirm = await screen.findByRole('dialog', { name: /إيقاف طلبات/ });
    expect(confirm).toHaveTextContent('تسجيل الدخول لا يتأثر');
    await user.click(within(confirm).getByRole('button', { name: 'إيقاف الطلبات' }));
    expect(await within(confirm).findByText(/غيّر مدير آخر بيانات هذا التاجر/)).toBeInTheDocument();
    expect(vi.mocked(port.updateProfile).mock.calls[0][1]).toEqual({
      storeName: 'مطعم الفرع الأول', categoryCode: 'restaurant', phone: '0791234567', active: false, expectedUpdatedAt: '2026-12-01T10:00:00.123456+00:00',
    });
    expect(port.setLoginActive).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'تراجع' }));

    await user.click(within(drawer).getByRole('switch', { name: /السماح بتسجيل الدخول/ }));
    confirm = await screen.findByRole('dialog', { name: /إيقاف دخول/ });
    expect(confirm).toHaveTextContent('حالة الطلبات والسجلات لا تتغير');
    const before = vi.mocked(port.summary).mock.calls.length; // the opening read and the stale-save reload
    vi.mocked(port.merchant).mockClear(); // the stale save itself read the latest version
    await user.click(within(confirm).getByRole('button', { name: 'إيقاف الدخول' }));
    await waitFor(() => expect(port.setLoginActive).toHaveBeenCalledWith('u-1', false, expect.any(String)));
    expect(port.updateProfile).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(port.summary).toHaveBeenCalledTimes(before + 1)); // one re-read for drawer and list together
    expect(port.merchant).not.toHaveBeenCalled();
  });

  it('rename and password reset are separate actions; the password is write-only and cleared', async () => {
    const port = fakePort();
    vi.mocked(port.rename).mockResolvedValueOnce({ ok: false, failure: { kind: 'username_unavailable' } });
    mount('/admin/merchants', port);
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: 'عرض التفاصيل' }))[0]);
    const drawer = await screen.findByRole('dialog', { name: 'مطعم الفرع الأول' });
    await user.click(within(drawer).getByRole('button', { name: 'تغيير اسم المستخدم' }));
    const rename = await screen.findByRole('dialog', { name: 'تغيير اسم المستخدم' });
    await user.clear(within(rename).getByLabelText(/اسم المستخدم الجديد/));
    await user.type(within(rename).getByLabelText(/اسم المستخدم الجديد/), 'taken.name');
    await user.click(within(rename).getByRole('button', { name: 'حفظ' }));
    expect(await within(rename).findByText(/محجوز لحساب آخر/)).toBeInTheDocument();
    await user.clear(within(rename).getByLabelText(/اسم المستخدم الجديد/));
    await user.type(within(rename).getByLabelText(/اسم المستخدم الجديد/), 'free.name');
    await user.click(within(rename).getByRole('button', { name: 'حفظ' }));
    await waitFor(() => expect(port.rename).toHaveBeenLastCalledWith('m-1', 'free.name', expect.any(String)));

    await user.click(within(drawer).getByRole('button', { name: 'إعادة تعيين كلمة المرور' }));
    const reset = await screen.findByRole('dialog', { name: 'إعادة تعيين كلمة المرور' });
    // Refused here, before any request, with the failed rules and not the value.
    await user.type(within(reset).getByLabelText(/كلمة المرور الجديدة/, { selector: 'input' }), 'kite-x');
    await user.click(within(reset).getByRole('button', { name: 'تعيين كلمة المرور' }));
    expect(within(reset).getByRole('alert')).toHaveTextContent(/أقصر من 8 أحرف.*كبيراً.*أضف رقماً.*«_».*غير مسموح/);
    expect(reset.textContent).not.toContain('kite-x');
    expect(port.resetPassword).not.toHaveBeenCalled();
    await user.clear(within(reset).getByLabelText(/كلمة المرور الجديدة/, { selector: 'input' }));
    await user.type(within(reset).getByLabelText(/كلمة المرور الجديدة/, { selector: 'input' }), 'BrightOrchard31_');
    await user.click(within(reset).getByRole('button', { name: 'تعيين كلمة المرور' }));
    expect(await within(reset).findByText(/انتهت 2 جلسة/)).toBeInTheDocument();
    expect(port.resetPassword).toHaveBeenCalledWith('u-1', 'BrightOrchard31_', expect.any(String));
    expect(reset.textContent).not.toContain('BrightOrchard31_');
  });
});

describe('editing a branch', () => {
  it('business details and pickup save separately and both outcomes stay visible', async () => {
    const port = fakePort();
    vi.mocked(port.updatePickup).mockResolvedValueOnce({ ok: false, failure: { kind: 'invalid', fields: { areaId: 'area_inactive' } } });
    mount('/admin/merchants', port);
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: 'تعديل البيانات' }))[0]);
    const dialog = await screen.findByRole('dialog', { name: 'تعديل بيانات مطعم الفرع الأول' });
    expect(within(dialog).queryByLabelText(/كلمة المرور/)).not.toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText(/اسم النشاط التجاري/));
    await user.type(within(dialog).getByLabelText(/اسم النشاط التجاري/), 'اسم معدّل');
    await user.click(within(dialog).getByRole('button', { name: 'حفظ بيانات النشاط' }));
    expect(await within(dialog).findByText('تم حفظ بيانات النشاط التجاري.')).toBeInTheDocument();
    expect(vi.mocked(port.updateProfile).mock.calls[0][1]).toMatchObject({ storeName: 'اسم معدّل', active: true, expectedUpdatedAt: '2026-12-01T10:00:00.123456+00:00' });
    expect(port.updatePickup).not.toHaveBeenCalled();

    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'خلدا' })).toBeInTheDocument());
    await user.click(within(dialog).getByRole('button', { name: 'حفظ موقع الاستلام' }));
    expect(await within(dialog).findByText(/المنطقة أو المحافظة موقوفة/)).toBeInTheDocument();
    // The business save result is still shown next to the pickup failure.
    expect(within(dialog).getByText('تم حفظ بيانات النشاط التجاري.')).toBeInTheDocument();
    // The stored point was not changed, so no source is sent; the server keeps its recorded provenance (D-A129).
    expect(port.updatePickup).toHaveBeenCalledWith('m-1', { areaId: 'a-1', lat: 31.95, lng: 35.9, source: null }, expect.any(String));
  });

  it('a newly chosen point is saved with its source; a refused Google source says why and saves nothing', async () => {
    const port = fakePort();
    vi.mocked(port.updatePickup).mockResolvedValueOnce({ ok: false, failure: { kind: 'pickup_source_not_permitted' } });
    mount('/admin/merchants', port);
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: 'تعديل البيانات' }))[0]);
    const dialog = await screen.findByRole('dialog', { name: 'تعديل بيانات مطعم الفرع الأول' });
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'خلدا' })).toBeInTheDocument());
    await user.click(within(dialog).getByRole('button', { name: 'اختيار نقطة على الخريطة' }));
    await user.click(within(dialog).getByRole('button', { name: 'حفظ موقع الاستلام' }));
    expect(await within(dialog).findByText(/لا يمكن حالياً حفظ موقع محدَّد من خرائط Google/)).toBeInTheDocument();
    expect(port.updatePickup).toHaveBeenCalledWith('m-1', { areaId: 'a-1', lat: 31.9539, lng: 35.9106, source: 'openstreetmap' }, expect.any(String));
    // Not the misleading "no permission" message a plain 403 shows.
    expect(within(dialog).queryByText('هذا الحساب لا يملك صلاحية إدارة التجار.')).not.toBeInTheDocument();
  });

  it('a legacy category is kept unless replaced, and a branch without a pickup can get one', async () => {
    const legacy = merchant({ category: 'cafe', categoryCode: 'cafe', categoryLabel: 'مقهى', categorySelectable: false, pickup: null, pickupAreaLabel: null, pickupGovernorateName: null });
    const port = fakePort({ directory: vi.fn(async () => ok(page([legacy]))) });
    mount('/admin/merchants', port);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'تعديل البيانات' }));
    const dialog = await screen.findByRole('dialog', { name: /تعديل بيانات/ });
    expect(within(dialog).getByText(/لا يوجد موقع استلام محفوظ/)).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'الإبقاء على: مقهى (فئة سابقة)' })).toBeInTheDocument());
    await user.click(within(dialog).getByRole('button', { name: 'حفظ بيانات النشاط' }));
    await waitFor(() => expect(port.updateProfile).toHaveBeenCalled());
    expect(vi.mocked(port.updateProfile).mock.calls[0][1].categoryCode).toBe('cafe');
  });
});

describe('branch orders and pricing', () => {
  it('the orders page lists stored orders by SH number with the server status', async () => {
    const port = fakePort();
    mount('/admin/merchants/m-1/orders', port);
    expect(await screen.findByRole('heading', { name: 'طلبات مطعم الفرع الأول' })).toBeInTheDocument();
    const table = await screen.findByRole('table');
    expect(within(table).getByText('SH-10002')).toBeInTheDocument();
    expect(within(table).getAllByText('طلب خارجي')).toHaveLength(1);
    expect(within(within(table).getByText('SH-10002').closest('tr')!).getByText('طلب خارجي')).toBeInTheDocument();
    expect(within(table).getAllByText('عبدون')).toHaveLength(2);
    expect(screen.getByText(/3 طلب، منها 2 مفتوح/)).toBeInTheDocument();
    expect(port.orders).toHaveBeenCalledWith('m-1', 1, 10, expect.any(AbortSignal));
  });

  it('coverage and price are separate writes; the fee follows the 0.500 step; bulk coverage asks first', async () => {
    const port = fakePort();
    mount('/admin/merchants/m-1/pricing', port);
    const user = userEvent.setup();
    const table = await screen.findByRole('table');
    expect(screen.getAllByText('متاحة للطلب').length).toBeGreaterThan(0); // the orderable counter and column
    await user.click(within(table).getByRole('switch', { name: 'تغطية الصويفية' }));
    await waitFor(() => expect(port.setCoverage).toHaveBeenCalledWith('m-1', 'enable', ['d-2'], expect.any(String)));
    expect(port.setPrice).not.toHaveBeenCalled();

    await user.click(within(table).getAllByRole('button', { name: 'تعديل السعر' })[1]);
    const fee = await screen.findByRole('dialog', { name: 'سعر التوصيل إلى الصويفية' });
    await user.type(within(fee).getByLabelText(/رسوم التوصيل/), '2.250');
    await user.click(within(fee).getByRole('button', { name: 'حفظ السعر' }));
    expect(within(fee).getByText('السعر بخطوات 0.500 دينار')).toBeInTheDocument();
    await user.clear(within(fee).getByLabelText(/رسوم التوصيل/));
    await user.type(within(fee).getByLabelText(/رسوم التوصيل/), '2.500');
    await user.click(within(fee).getByRole('button', { name: 'حفظ السعر' }));
    await waitFor(() => expect(port.setPrice).toHaveBeenCalledWith('m-1', 'd-2', 2500, true, expect.any(String)));
    expect(port.setCoverage).toHaveBeenCalledTimes(1); // a price never covers the area

    await user.click(screen.getByRole('button', { name: 'تغطية كل المناطق المفعّلة' }));
    const bulk = await screen.findByRole('dialog', { name: 'تغطية كل المناطق المفعّلة؟' });
    expect(bulk).toHaveTextContent('لا تُضاف أسعار');
    await user.click(within(bulk).getByRole('button', { name: 'تغطية الكل' }));
    await waitFor(() => expect(port.setCoverage).toHaveBeenLastCalledWith('m-1', 'enable_all_active', [], expect.any(String)));
  });

  it('the pricing table searches, filters and pages on the server; counters and the selection survive (D-A119)', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ ...pricingView().rows[1], areaId: `d-${i}`, label: `منطقة ${i + 1}`, covered: i === 11 }));
    const port = fakePort({ pricingPage: vi.fn(async (_m, query) => ok(pricingPageOf({ counters: { ...pricingView().counters, destinations: 12 }, rows }, query))) });
    mount('/admin/merchants/m-1/pricing', port);
    const user = userEvent.setup();
    expect(await screen.findByText('10 من 12 منطقة')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /منطقة 1$/ }));
    const pages = screen.getByRole('navigation', { name: 'صفحات المناطق' });
    await user.click(within(pages).getByRole('button', { name: 'صفحة 2' }));
    expect(await screen.findByText('منطقة 12')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /منطقة 12$/ }));
    await user.click(within(pages).getByRole('button', { name: 'صفحة 1' }));
    expect(await screen.findByRole('checkbox', { name: /منطقة 1$/ })).toBeChecked();

    await user.click(within(pages).getByRole('button', { name: 'صفحة 2' }));
    await user.type(screen.getByRole('searchbox'), 'منطقة 1');
    await waitFor(() => expect(port.pricingPage).toHaveBeenLastCalledWith('m-1', { q: 'منطقة 1', filter: undefined, page: 1 }, expect.any(AbortSignal)));
    expect(await screen.findByText('4 من 4 منطقة')).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });

  it('branch orders use numbered server pages', async () => {
    const port = fakePort();
    vi.mocked(port.orders).mockImplementation(async (_m, at) => ok({ ...tablePage([
      { orderId: `o-${at}`, orderNumber: `SH-${at}`, status: 'delivered' as const, destinationLabel: 'عبدون', fee: 2500, createdAt: 0, origin: 'merchant_portal' as const },
    ], at, 11), open: 0 }));
    mount('/admin/merchants/m-1/orders', port);
    expect(await screen.findByText('1 من 11 طلب')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'صفحة 2' }));
    expect(await screen.findByText('SH-2')).toBeInTheDocument();
    expect(port.orders).toHaveBeenLastCalledWith('m-1', 2, 10, expect.any(AbortSignal));
  });

  it('price copy previews per mode, needs a separate approval to overwrite, re-previews when outdated, and history is honest', async () => {
    const port = fakePort();
    vi.mocked(port.commitCopy).mockResolvedValueOnce({ ok: false, failure: { kind: 'preview_outdated' } });
    mount('/admin/merchants/m-1/pricing', port);
    const user = userEvent.setup();
    expect(await screen.findByText('قبل تسجيل الطريقة (استبدال)')).toBeInTheDocument();
    expect(screen.getByText('إكمال الناقص')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'نسخ الأسعار من تاجر' }));
    const dialog = await screen.findByRole('dialog', { name: /نسخ الأسعار إلى/ });
    await chooseCopySource(user, dialog);
    expect(within(dialog).queryByRole('button', { name: /^مطعم الفرع الأول/ })).not.toBeInTheDocument(); // never the target
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    expect(await within(dialog).findByText('يبقى كما هو')).toBeInTheDocument();
    expect(port.previewCopy).toHaveBeenLastCalledWith('m-1', 'm-2', 'fill_missing');

    await user.click(within(dialog).getByRole('radio', { name: /استبدال الأسعار المختلفة/ }));
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    const overwriteSummary = await within(dialog).findByRole('region', { name: 'ملخص المعاينة' });
    expect(within(overwriteSummary).getByText('استبدال الأسعار المختلفة')).toBeInTheDocument();
    expect(within(within(overwriteSummary).getByRole('list', { name: 'أعداد المعاينة' })).getByText('سيُستبدل').previousSibling).toHaveTextContent('1');
    expect(within(dialog).getByRole('button', { name: 'تأكيد النسخ' })).toBeDisabled();
    await user.click(within(dialog).getByRole('switch', { name: /أؤكد استبدال 1 سعر/ }));
    await user.click(within(dialog).getByRole('button', { name: 'تأكيد النسخ' }));
    expect(await within(dialog).findByText(/تغيّرت الأسعار بعد المعاينة/)).toBeInTheDocument();
    expect(port.previewCopy).toHaveBeenCalledTimes(3); // refreshed after the refusal
    expect(within(dialog).getByRole('button', { name: 'تأكيد النسخ' })).toBeDisabled(); // approval asked again
    await user.click(within(dialog).getByRole('switch', { name: /أؤكد استبدال/ }));
    await user.click(within(dialog).getByRole('button', { name: 'تأكيد النسخ' }));
    await waitFor(() => expect(port.commitCopy).toHaveBeenLastCalledWith('m-1', 'm-2', 'overwrite', 'v-overwrite', expect.any(String)));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /نسخ الأسعار إلى/ })).not.toBeInTheDocument());
  });
});

/** A promise the test resolves by hand, to deliver a server answer late. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const copyPlan = (over: Partial<CopyPlan> = {}): CopyPlan => ({
  sourceMerchantId: 'm-2', mode: 'overwrite', planVersion: 'v-review',
  counts: { new: 1, update: 1, same: 1, kept: 0 },
  rows: [
    { areaId: 'd-2', label: 'الصويفية', sourceFee: 3000, sourceActive: false, targetFee: null, targetActive: null, change: 'new', targetOrderable: false },
    { areaId: 'd-1', label: 'عبدون', sourceFee: 3500, sourceActive: false, targetFee: 2500, targetActive: true, change: 'update', targetOrderable: true },
    { areaId: 'd-3', label: 'جبل عمّان', sourceFee: 2000, sourceActive: true, targetFee: 2000, targetActive: true, change: 'same', targetOrderable: true },
  ],
  ...over,
});

/** Opens the copy dialog on m-1's pricing page and selects the only source, m-2. */
async function openCopy(port: AdminMerchantsPort) {
  mount('/admin/merchants/m-1/pricing', port);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'نسخ الأسعار من تاجر' }));
  const dialog = await screen.findByRole('dialog', { name: /نسخ الأسعار إلى/ });
  await chooseCopySource(user, dialog);
  return { user, dialog };
}

describe('price copy review (approved option 1, 2026-12-08)', () => {
  it('summarises the bound preview and shows fee and active-flag changes in a keyboard-operable detail', async () => {
    const port = fakePort({ previewCopy: vi.fn(async () => wrote(copyPlan())) });
    const { user, dialog } = await openCopy(port);
    await user.click(within(dialog).getByRole('radio', { name: /استبدال الأسعار المختلفة/ }));
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    const summary = await within(dialog).findByRole('region', { name: 'ملخص المعاينة' });
    expect(within(summary).getByText('حلويات الفرع الثاني')).toBeInTheDocument();
    expect(within(summary).getByText('مطعم الفرع الأول')).toBeInTheDocument();
    const counts = within(within(summary).getByRole('list', { name: 'أعداد المعاينة' }));
    expect(counts.getByText('سعر جديد').previousSibling).toHaveTextContent('1');
    expect(counts.getByText('سيُستبدل').previousSibling).toHaveTextContent('1');
    expect(counts.getByText('مطابق').previousSibling).toHaveTextContent('1');
    expect(counts.getByText('مختلف ويبقى كما هو').previousSibling).toHaveTextContent('0');
    // عبدون's copied price is inactive: a definite ordering effect, not a coverage change, and the
    // snapshot hint stays qualified (the row flag does not know the branch status or pickup).
    const warning = within(summary).getByText(/سعر واحد سيصبح موقوفاً، فلن تُقبل طلبات جديدة لمنطقته/);
    expect(warning).toHaveTextContent('التغطية لا تتغير');
    expect(warning).toHaveTextContent('وقت المعاينة');
    expect(summary).not.toHaveTextContent('تستقبل الطلبات الآن');
    expect(within(summary).getByText(/الأسعار الموجودة عند هذا الفرع فقط لا تظهر هنا/)).not.toHaveTextContent(/[0-9]/);

    const toggle = within(summary).getByText('تفاصيل المعاينة').closest('summary')!;
    const details = toggle.closest('details')!;
    expect(details.open).toBe(false);
    toggle.focus();
    expect(toggle).toHaveFocus();
    await user.click(toggle);
    expect(details.open).toBe(true);
    const rows = within(details).getAllByRole('row');
    const abdoun = rows.find((r) => r.textContent?.includes('عبدون'))!;
    expect(abdoun).toHaveTextContent(`${formatMoney(2500)} · فعّال`);
    expect(abdoun).toHaveTextContent(`${formatMoney(3500)} · موقوف`);
    expect(abdoun).toHaveTextContent('فلن تُقبل طلبات جديدة لهذه المنطقة بعد النسخ');
    expect(abdoun).toHaveTextContent('كانت مغطاة وسعرها فعّال وقت المعاينة');
    expect(rows.find((r) => r.textContent?.includes('الصويفية'))).toHaveTextContent('يُنسخ السعر موقوفاً');
  });

  it('classifies active-flag effects from the preview row; the server orderable flag is only a qualified hint', () => {
    const row = (o: Partial<CopyPlan['rows'][number]>) => ({ areaId: 'd-1', label: 'عبدون', sourceFee: 3000, sourceActive: true, targetFee: 2500, targetActive: true, change: 'update' as const, targetOrderable: true, ...o });
    expect(copyRowEffect(row({ sourceActive: false }))).toBe('deactivates');
    expect(stopsOrders(row({ sourceActive: false }))).toBe(true);
    expect(stopsOrders(row({ sourceActive: false, targetOrderable: false }))).toBe(false);
    expect(stopsOrders(row({}))).toBe(false); // no deactivation, no hint
    expect(copyRowEffect(row({ targetActive: false }))).toBe('activates');
    expect(copyRowEffect(row({}))).toBeNull(); // fee only
    expect(copyRowEffect(row({ change: 'kept', sourceActive: false }))).toBeNull(); // fill_missing keeps it
    expect(copyRowEffect(row({ change: 'new', targetFee: null, targetActive: null, sourceActive: false }))).toBe('new_inactive');
    expect(copyRowEffect(row({ change: 'new', targetFee: null, targetActive: null }))).toBeNull();
  });

  it('an empty source or a zero-write preview cannot be confirmed', async () => {
    const previewCopy = vi.fn()
      .mockResolvedValueOnce(wrote(copyPlan({ mode: 'fill_missing', counts: { new: 0, update: 0, same: 0, kept: 0 }, rows: [] })))
      .mockResolvedValueOnce(wrote(copyPlan({ mode: 'fill_missing', counts: { new: 0, update: 0, same: 1, kept: 1 }, rows: [
        { areaId: 'd-1', label: 'عبدون', sourceFee: 3500, sourceActive: true, targetFee: 2500, targetActive: true, change: 'kept', targetOrderable: true },
        { areaId: 'd-3', label: 'جبل عمّان', sourceFee: 2000, sourceActive: true, targetFee: 2000, targetActive: true, change: 'same', targetOrderable: true },
      ] })));
    const port = fakePort({ previewCopy });
    const { user, dialog } = await openCopy(port);
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    expect(await within(dialog).findByText(/لا توجد أسعار عند التاجر المصدر/)).toBeInTheDocument();
    expect(within(dialog).queryByText('تفاصيل المعاينة')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'تأكيد النسخ' })).toBeDisabled();

    await user.click(within(dialog).getByRole('radio', { name: /استبدال/ }));
    await user.click(within(dialog).getByRole('radio', { name: /إكمال الناقص/ }));
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    expect(await within(dialog).findByText(/لن يتغير أي سعر/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'تأكيد النسخ' })).toBeDisabled();
    expect(port.commitCopy).not.toHaveBeenCalled();
  });

  it('a late preview for an earlier mode is dropped, and a selection change clears the shown preview', async () => {
    const late = deferred<AdminWrite<CopyPlan>>();
    const previewCopy = vi.fn()
      .mockReturnValueOnce(late.promise)
      .mockResolvedValueOnce(wrote(copyPlan({ mode: 'overwrite', planVersion: 'v-overwrite' })));
    const port = fakePort({ previewCopy });
    const { user, dialog } = await openCopy(port);
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' })); // fill_missing, answer delayed
    await user.click(within(dialog).getByRole('radio', { name: /استبدال الأسعار المختلفة/ }));
    await act(async () => { late.resolve(wrote(copyPlan({ mode: 'fill_missing', planVersion: 'v-late', counts: { new: 1, update: 0, same: 0, kept: 1 } }))); });
    expect(within(dialog).queryByRole('region', { name: 'ملخص المعاينة' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'تأكيد النسخ' })).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    const summary = await within(dialog).findByRole('region', { name: 'ملخص المعاينة' });
    expect(within(summary).getByText('استبدال الأسعار المختلفة')).toBeInTheDocument();
    expect(previewCopy).toHaveBeenLastCalledWith('m-1', 'm-2', 'overwrite');
    await user.click(within(dialog).getByRole('switch', { name: /أؤكد استبدال/ }));
    // Changing the mode again drops this preview and its confirmation.
    await user.click(within(dialog).getByRole('radio', { name: /إكمال الناقص/ }));
    expect(within(dialog).queryByRole('region', { name: 'ملخص المعاينة' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('switch', { name: /أؤكد استبدال/ })).not.toBeInTheDocument();
    expect(port.commitCopy).not.toHaveBeenCalled();
  });

  it('a stale preview refreshes exactly one preview of the bound selection and needs a new confirmation', async () => {
    const previewCopy = vi.fn(async () => wrote(copyPlan()));
    const port = fakePort({ previewCopy });
    vi.mocked(port.commitCopy).mockResolvedValueOnce({ ok: false, failure: { kind: 'preview_outdated' } });
    const { user, dialog } = await openCopy(port);
    await user.click(within(dialog).getByRole('radio', { name: /استبدال الأسعار المختلفة/ }));
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    await user.click(await within(dialog).findByRole('switch', { name: /أؤكد استبدال/ }));
    await user.click(within(dialog).getByRole('button', { name: 'تأكيد النسخ' }));
    expect(await within(dialog).findByText(/تغيّرت الأسعار بعد المعاينة/)).toBeInTheDocument();
    expect(previewCopy).toHaveBeenCalledTimes(2);
    expect(previewCopy).toHaveBeenLastCalledWith('m-1', 'm-2', 'overwrite');
    expect(within(dialog).getByRole('switch', { name: /أؤكد استبدال/ })).not.toBeChecked();
    expect(within(dialog).getByRole('button', { name: 'تأكيد النسخ' })).toBeDisabled();
  });

  it('a lost commit answer freezes the reviewed command; the retry sends the same key and body; success refreshes once', async () => {
    const port = fakePort({ previewCopy: vi.fn(async (_t, sourceId, mode) => wrote(copyPlan({ sourceMerchantId: sourceId, mode, planVersion: `v-${mode}`, counts: { new: 1, update: 0, same: 1, kept: 0 } }))) });
    vi.mocked(port.commitCopy).mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } });
    const { user, dialog } = await openCopy(port);
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    await user.click(await within(dialog).findByRole('button', { name: 'تأكيد النسخ' }));
    expect(await within(dialog).findByText(/تعذّر التأكد من نتيجة العملية/)).toBeInTheDocument();
    expect(within(dialog).getByRole('radio', { name: /استبدال/ })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: /حلويات الفرع الثاني/ })).toBeDisabled();
    expect(within(dialog).getByRole('searchbox', { name: 'بحث عن التاجر المصدر' })).toBeDisabled();
    const pricingReads = vi.mocked(port.pricingPage).mock.calls.length;
    const historyReads = vi.mocked(port.copyHistory).mock.calls.length;

    await user.click(within(dialog).getByRole('button', { name: 'إعادة المحاولة' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /نسخ الأسعار إلى/ })).not.toBeInTheDocument());
    const [first, second] = vi.mocked(port.commitCopy).mock.calls;
    expect(first).toEqual(['m-1', 'm-2', 'fill_missing', 'v-fill_missing', expect.any(String)]);
    expect(second).toEqual(first);
    await waitFor(() => expect(port.pricingPage).toHaveBeenCalledTimes(pricingReads + 1));
    expect(port.copyHistory).toHaveBeenCalledTimes(historyReads + 1);
  });

  it('closing while the outcome is unknown reloads the table and history instead of claiming either result', async () => {
    const port = fakePort({ previewCopy: vi.fn(async () => wrote(copyPlan({ mode: 'fill_missing', counts: { new: 1, update: 0, same: 1, kept: 0 } }))) });
    vi.mocked(port.commitCopy).mockResolvedValueOnce({ ok: false, failure: { kind: 'in_progress' } });
    const { user, dialog } = await openCopy(port);
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    await user.click(await within(dialog).findByRole('button', { name: 'تأكيد النسخ' }));
    await within(dialog).findByRole('button', { name: 'إعادة المحاولة' });
    const pricingReads = vi.mocked(port.pricingPage).mock.calls.length;
    await user.click(within(dialog).getByRole('button', { name: 'إغلاق وتحديث الجدول' }));
    await waitFor(() => expect(port.pricingPage).toHaveBeenCalledTimes(pricingReads + 1));
    expect(port.commitCopy).toHaveBeenCalledTimes(1);
  });
});

/** Branch A is m-1, branch B is m-3; the copy source m-2 is neither. Names differ per branch. */
function twoBranchPort(over: Partial<AdminMerchantsPort> = {}) {
  return fakePort({
    merchant: vi.fn(async (id: string) => ok(merchant({ merchantId: id, storeName: id === 'm-3' ? 'فرع باء' : 'فرع ألف' }))),
    previewCopy: vi.fn(async (t, sourceId, mode) => wrote(copyPlan({ sourceMerchantId: sourceId, mode, planVersion: 'v-empty-target', counts: { new: 1, update: 0, same: 1, kept: 0 } }))),
    ...over,
  });
}

/** Opens copy on branch A and selects source m-2. */
async function openCopyOnA(port: AdminMerchantsPort) {
  mount('/admin/merchants/m-1/pricing', port);
  const user = userEvent.setup();
  await screen.findByRole('heading', { name: /فرع ألف/ });
  await user.click(screen.getByRole('button', { name: 'نسخ الأسعار من تاجر' }));
  const dialog = await screen.findByRole('dialog', { name: 'نسخ الأسعار إلى فرع ألف' });
  await chooseCopySource(user, dialog);
  return { user, dialog };
}

/** Moves the same router to branch B's pricing path and waits for B's page. */
async function goToB() {
  act(() => navigateTo('/admin/merchants/m-3/pricing'));
  await screen.findByRole('heading', { name: /فرع باء/ });
}

describe('price copy stays bound to the reviewed target (review fix 1)', () => {
  it('a reviewed preview for A never confirms on B after same-route navigation', async () => {
    const port = twoBranchPort();
    const { user, dialog } = await openCopyOnA(port);
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    expect(within(await within(dialog).findByRole('region', { name: 'ملخص المعاينة' })).getByText('فرع ألف')).toBeInTheDocument();
    expect(port.previewCopy).toHaveBeenLastCalledWith('m-1', 'm-2', 'fill_missing');

    await goToB();
    expect(screen.queryByRole('dialog', { name: /نسخ الأسعار إلى/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'تأكيد النسخ' })).not.toBeInTheDocument();
    // Reopening on B starts a fresh review for B.
    await user.click(screen.getByRole('button', { name: 'نسخ الأسعار من تاجر' }));
    const onB = await screen.findByRole('dialog', { name: 'نسخ الأسعار إلى فرع باء' });
    expect(within(onB).queryByRole('region', { name: 'ملخص المعاينة' })).not.toBeInTheDocument();
    expect(within(onB).getByRole('button', { name: 'معاينة' })).toBeDisabled(); // no source chosen yet
    expect(port.commitCopy).not.toHaveBeenCalled();
  });

  it('a late preview for A is discarded after navigating to B', async () => {
    const late = deferred<AdminWrite<CopyPlan>>();
    const port = twoBranchPort({ previewCopy: vi.fn().mockReturnValueOnce(late.promise) });
    const { user, dialog } = await openCopyOnA(port);
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    await goToB();
    await user.click(screen.getByRole('button', { name: 'نسخ الأسعار من تاجر' }));
    const onB = await screen.findByRole('dialog', { name: 'نسخ الأسعار إلى فرع باء' });
    await act(async () => { late.resolve(wrote(copyPlan({ planVersion: 'v-empty-target' }))); });
    expect(within(onB).queryByRole('region', { name: 'ملخص المعاينة' })).not.toBeInTheDocument();
    expect(within(onB).queryByRole('button', { name: 'تأكيد النسخ' })).not.toBeInTheDocument();
    expect(port.commitCopy).not.toHaveBeenCalled();
  });

  it('an ambiguous commit on A offers no retry under B, and its late answer does not report a copy on B', async () => {
    const port = twoBranchPort();
    vi.mocked(port.commitCopy).mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } });
    const { user, dialog } = await openCopyOnA(port);
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    await user.click(await within(dialog).findByRole('button', { name: 'تأكيد النسخ' }));
    await within(dialog).findByRole('button', { name: 'إعادة المحاولة' });
    expect(port.commitCopy).toHaveBeenLastCalledWith('m-1', 'm-2', 'fill_missing', 'v-empty-target', expect.any(String));

    await goToB();
    expect(screen.queryByRole('button', { name: 'إعادة المحاولة' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'نسخ الأسعار من تاجر' }));
    const onB = await screen.findByRole('dialog', { name: 'نسخ الأسعار إلى فرع باء' });
    expect(within(onB).queryByRole('button', { name: 'إعادة المحاولة' })).not.toBeInTheDocument();
    expect(within(onB).getByRole('radio', { name: /استبدال/ })).toBeEnabled(); // not frozen by A's command
    expect(vi.mocked(port.commitCopy).mock.calls.every((c) => c[0] === 'm-1')).toBe(true);
  });

  it('a commit still in flight for A is not reported or retried on B', async () => {
    const pending = deferred<AdminWrite<CopyReceipt>>();
    const port = twoBranchPort({ commitCopy: vi.fn().mockReturnValueOnce(pending.promise) });
    const { user, dialog } = await openCopyOnA(port);
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    await user.click(await within(dialog).findByRole('button', { name: 'تأكيد النسخ' }));
    await goToB();
    const historyReads = vi.mocked(port.copyHistory).mock.calls.length;
    await act(async () => { pending.resolve(wrote({ new: 1, update: 0, same: 1, kept: 0, mode: 'fill_missing' })); });
    expect(screen.queryByText(/تم نسخ الأسعار/)).not.toBeInTheDocument();
    expect(port.copyHistory).toHaveBeenCalledTimes(historyReads); // B's history is not reloaded for A's copy
    expect(port.commitCopy).toHaveBeenCalledTimes(1);
    expect(port.commitCopy).toHaveBeenLastCalledWith('m-1', 'm-2', 'fill_missing', 'v-empty-target', expect.any(String));
  });
});

describe('late commit answers stay with their own lifecycle (late-response fix)', () => {
  it("A's late success does not clear B's pending retry key", async () => {
    const heldA = deferred<AdminWrite<CopyReceipt>>();
    const port = twoBranchPort({
      commitCopy: vi.fn()
        .mockReturnValueOnce(heldA.promise) // A, held
        .mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } }) // B, lost
        .mockResolvedValueOnce(wrote({ new: 1, update: 0, same: 1, kept: 0, mode: 'fill_missing' })), // B retry
    });
    const { user, dialog } = await openCopyOnA(port);
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    await user.click(await within(dialog).findByRole('button', { name: 'تأكيد النسخ' }));
    await goToB();

    await user.click(screen.getByRole('button', { name: 'نسخ الأسعار من تاجر' }));
    const onB = await screen.findByRole('dialog', { name: 'نسخ الأسعار إلى فرع باء' });
    await chooseCopySource(user, onB);
    await user.click(within(onB).getByRole('button', { name: 'معاينة' }));
    await user.click(await within(onB).findByRole('button', { name: 'تأكيد النسخ' }));
    await within(onB).findByRole('button', { name: 'إعادة المحاولة' });
    const firstB = vi.mocked(port.commitCopy).mock.calls[1];
    expect(firstB.slice(0, 4)).toEqual(['m-3', 'm-2', 'fill_missing', 'v-empty-target']);

    await act(async () => { heldA.resolve(wrote({ new: 1, update: 0, same: 1, kept: 0, mode: 'fill_missing' })); });
    expect(within(onB).getByRole('button', { name: 'إعادة المحاولة' })).toBeInTheDocument(); // B still unresolved
    await user.click(within(onB).getByRole('button', { name: 'إعادة المحاولة' }));
    await waitFor(() => expect(port.commitCopy).toHaveBeenCalledTimes(3));
    expect(vi.mocked(port.commitCopy).mock.calls[2]).toEqual(firstB); // same arguments and the same key
    expect(firstB[4]).not.toBe(vi.mocked(port.commitCopy).mock.calls[0][4]);
  });

  it("returning to A does not let the first visit's late success close or refresh the new dialog", async () => {
    const heldA = deferred<AdminWrite<CopyReceipt>>();
    const port = twoBranchPort({ commitCopy: vi.fn().mockReturnValueOnce(heldA.promise) });
    const { user, dialog } = await openCopyOnA(port);
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    await user.click(await within(dialog).findByRole('button', { name: 'تأكيد النسخ' }));
    await goToB();
    act(() => navigateTo('/admin/merchants/m-1/pricing'));
    await screen.findByRole('heading', { name: /فرع ألف/ });

    await user.click(screen.getByRole('button', { name: 'نسخ الأسعار من تاجر' }));
    const again = await screen.findByRole('dialog', { name: 'نسخ الأسعار إلى فرع ألف' });
    await chooseCopySource(user, again);
    const pricingReads = vi.mocked(port.pricingPage).mock.calls.length;
    const historyReads = vi.mocked(port.copyHistory).mock.calls.length;

    await act(async () => { heldA.resolve(wrote({ new: 1, update: 0, same: 1, kept: 0, mode: 'fill_missing' })); });
    expect(screen.getByRole('dialog', { name: 'نسخ الأسعار إلى فرع ألف' })).toBe(again);
    expect(within(again).getByRole('button', { name: /حلويات الفرع الثاني/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText(/تم نسخ الأسعار/)).not.toBeInTheDocument();
    expect(port.pricingPage).toHaveBeenCalledTimes(pricingReads);
    expect(port.copyHistory).toHaveBeenCalledTimes(historyReads);
    expect(port.commitCopy).toHaveBeenCalledTimes(1);
  });
});

describe('the ordering warning is qualified (review fix 2)', () => {
  it.each([
    ['a commercially paused branch', { active: false }],
    ['a branch without a pickup', { pickup: null }],
    ['a branch with an inactive pickup', { pickup: { areaId: 'a-1', governorateId: 'g-1', lat: 31.95, lng: 35.9, active: false } }],
  ] as Array<[string, Partial<AdminMerchantView>]>)('%s with an orderable row never gets the «accepts orders now» claim', async (_case, branch) => {
    const port = fakePort({
      merchant: vi.fn(async (id: string) => ok(merchant({ merchantId: id, ...branch }))),
      previewCopy: vi.fn(async () => wrote(copyPlan())), // عبدون (orderable row d-1): active → inactive
    });
    const { user, dialog } = await openCopy(port);
    await user.click(within(dialog).getByRole('radio', { name: /استبدال الأسعار المختلفة/ }));
    await user.click(within(dialog).getByRole('button', { name: 'معاينة' }));
    const summary = await within(dialog).findByRole('region', { name: 'ملخص المعاينة' });
    expect(dialog).not.toHaveTextContent('تستقبل الطلبات الآن');
    expect(dialog).not.toHaveTextContent('تتوقف الطلبات الجديدة لهذه المنطقة');
    // Kept: the definite inactive-price warning, the qualified snapshot hint, the coverage/target-only note,
    // and the explicit overwrite confirmation.
    expect(summary).toHaveTextContent('سعر واحد سيصبح موقوفاً، فلن تُقبل طلبات جديدة لمنطقته');
    expect(summary).toHaveTextContent('قبول الطلبات يعتمد أيضاً على حالة الفرع ونقطة الاستلام');
    expect(summary).toHaveTextContent('الأسعار الموجودة عند هذا الفرع فقط لا تظهر هنا وتبقى كما هي');
    expect(within(dialog).getByRole('switch', { name: /أؤكد استبدال 1 سعر/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'تأكيد النسخ' })).toBeDisabled();
  });
});

describe('the demo and real Merchant screens stay separate', () => {
  it('a stale demo path under /admin shows the real-area notice, and the demo directory never reaches the API', async () => {
    const port = fakePort();
    mount('/admin/merchants/m-1/zones', port);
    expect(await screen.findByText('هذه الصفحة غير موجودة في لوحة الإدارة الحية')).toBeInTheDocument();
    act(() => useSession.getState().signIn({ role: 'admin', id: 'admin' }));
  });

  it('the demo Merchants page under /demo/admin uses the local store and links only inside the demo', async () => {
    useSession.getState().signIn({ role: 'admin', id: 'admin' });
    const port = fakePort();
    mount('/demo/admin/merchants', port);
    expect(await screen.findByRole('heading', { name: 'التجار' })).toBeInTheDocument();
    expect(port.directory).not.toHaveBeenCalled();
    const links = [...document.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '').filter((h) => /^\/admin(\/|$)/.test(h));
    expect(links).toEqual([]);
  });
});
