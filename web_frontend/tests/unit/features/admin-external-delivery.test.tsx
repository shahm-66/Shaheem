// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '@/app/App';
import { setBackendForTests } from '@/app/backend';
import type { AdminMerchantView, DirectoryQuery } from '@/application/adminMerchants';
import { ADMIN_USER, MERCHANT_USER, fakeSession, unusedAdminMerchants, wiring } from './backendFakes';

const maps = vi.hoisted(() => ({ enabled: false }));
vi.mock('@/app/maps', () => ({
  get googleMapsConfigured() { return maps.enabled; },
  createGooglePlaceSearch: () => async () => [],
  reverseGeocode: async () => 'عنوان اختباري',
}));
vi.mock('@/features/admin/external-delivery/GoogleDestinationMap', () => ({
  GoogleDestinationMap: ({ onChange }: { onChange: (p: { lat: number; lng: number }) => void }) => (
    <button type="button" onClick={() => onChange({ lat: 31.95, lng: 35.91 })}>اختيار نقطة اختبار</button>
  ),
}));

const path = '/admin/orders/external/new';
const merchant: AdminMerchantView = {
  merchantId: 'branch-1', userId: 'user-1', username: 'branch.one', storeName: 'مطعم الاختبار', category: 'restaurant',
  categoryCode: 'restaurant', categoryLabel: 'مطاعم', categorySelectable: true, phone: '0790000111',
  active: true, loginActive: true, pickup: { areaId: 'pickup-1', governorateId: 'amman', lat: 31.97, lng: 35.91, active: true },
  pickupAreaLabel: 'خلدا', pickupGovernorateName: 'عمّان', orderCount: 0, openOrderCount: 0,
  createdAt: 0, updatedAt: '2026-12-08T18:00:00Z',
};
const inactive: AdminMerchantView = { ...merchant, merchantId: 'inactive', storeName: 'متجر موقوف', loginActive: false };
const missingPickup: AdminMerchantView = { ...merchant, merchantId: 'missing', storeName: 'فرع بدون موقع', pickup: null };
const ok = <T,>(value: T) => ({ ok: true as const, value });

function start(account = ADMIN_USER, initial = path) {
  const directory = vi.fn(async ({ q }: DirectoryQuery) => {
    const items = [merchant, inactive, missingPickup].filter((m) => !q || m.storeName.includes(q));
    return ok({ items, total: items.length, allMerchants: 3, page: 1, pageSize: 25 });
  });
  const pricing = vi.fn(async () => ok({
    counters: { destinations: 2, activeDestinations: 2, covered: 1, priced: 1, orderable: 1 },
    rows: [
      { areaId: 'area-1', governorateId: 'amman', label: 'عبدون', areaActive: true, covered: true, fee: 2500, priceActive: true, orderable: true },
      { areaId: 'area-2', governorateId: 'amman', label: 'غير مغطاة', areaActive: true, covered: false, fee: null, priceActive: null, orderable: false },
    ],
  }));
  const client = fakeSession(account);
  setBackendForTests(wiring({
    client,
    adminMerchants: { ...unusedAdminMerchants, directory, pricing },
    // The live dashboard (entry-point test) reads the pending registrations count.
    registrations: { listPending: vi.fn(async () => ok([])), decide: vi.fn() },
  }));
  render(<MemoryRouter initialEntries={[initial]}><AppRoutes /></MemoryRouter>);
  return { directory, pricing, client };
}

afterEach(() => {
  setBackendForTests(null);
  maps.enabled = false;
});

it('uses the real Admin guard and does not read the directory with a Merchant session', async () => {
  const { directory } = start(MERCHANT_USER);
  expect(await screen.findByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible();
  expect(directory).not.toHaveBeenCalled();
});

it('uses a bounded server search, requires an explicit choice, and shows unavailable maps and disabled creation', async () => {
  const user = userEvent.setup();
  const { directory, pricing, client } = start();
  const picker = await screen.findByRole('combobox', { name: /التاجر/ });
  await user.type(picker, 'مطعم');
  await waitFor(() => expect(directory).toHaveBeenCalledWith({ q: 'مطعم', status: 'active', page: 1, pageSize: 25 }));
  const list = await screen.findByRole('listbox', { name: /نتائج البحث/ });
  expect(await within(list).findByRole('option', { name: /مطعم الاختبار/ })).toBeVisible();
  expect(within(list).queryByText('متجر موقوف')).toBeNull();
  expect(pricing).not.toHaveBeenCalled();
  await user.keyboard('{ArrowDown}{Enter}');
  expect(await screen.findByRole('option', { name: 'عبدون' })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: 'غير مغطاة' })).toBeNull();
  expect(pricing).toHaveBeenCalledWith('branch-1');
  expect(screen.getByText(/خرائط Google غير مهيأة/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'إنشاء الطلب وإرساله للتوزيع' })).toBeDisabled();
  expect(client.request).not.toHaveBeenCalled();
});

it('shows the pickup blocker without reading prices for that branch', async () => {
  const user = userEvent.setup();
  const { pricing } = start();
  await user.click(await screen.findByRole('combobox', { name: /التاجر/ }));
  await user.click(await screen.findByRole('option', { name: /فرع بدون موقع/ }));
  expect((await screen.findByText(/نقطة الاستلام غير متاحة/)).closest('[role=alert]')).toBeVisible();
  expect(pricing).not.toHaveBeenCalled();
});

it('keeps the fee server-sourced and clears the zone confirmation when the map point changes', async () => {
  maps.enabled = true;
  const user = userEvent.setup();
  start();
  await user.click(await screen.findByRole('combobox', { name: /التاجر/ }));
  await user.click(await screen.findByRole('option', { name: /مطعم الاختبار/ }));
  const map = screen.getByRole('button', { name: 'اختيار نقطة اختبار' });
  await user.click(map);
  await user.selectOptions(await screen.findByRole('combobox', { name: /منطقة التوصيل/ }), 'area-1');
  const confirm = screen.getByRole('checkbox');
  await user.click(confirm);
  await user.click(screen.getByRole('button', { name: 'التحقق من المدخلات' }));
  expect(screen.getByText('مدخلات المعاينة مكتملة.')).toBeVisible();
  expect(screen.getByText(/2\.50/)).toBeVisible();
  await user.click(map);
  expect(confirm).not.toBeChecked();
  expect(screen.queryByText('مدخلات المعاينة مكتملة.')).toBeNull();
  expect(screen.getByRole('button', { name: 'إنشاء الطلب وإرساله للتوزيع' })).toBeDisabled();
});

it('«طلب كابتن خارجي» is reachable from the live dashboard and the live sidebar (live routes only)', async () => {
  const user = userEvent.setup();
  start(ADMIN_USER, '/admin');
  const links = await screen.findAllByRole('link', { name: 'طلب كابتن خارجي' });
  expect(links.length).toBeGreaterThanOrEqual(2); // header quick action + sidebar item
  for (const link of links) expect(link).toHaveAttribute('href', '/admin/orders/external/new');
  await user.click(links[0]);
  expect(await screen.findByRole('heading', { name: 'طلب كابتن خارجي' })).toBeVisible();
  expect(screen.getByText(/معاينة فقط/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'إنشاء الطلب وإرساله للتوزيع' })).toBeDisabled();
});

it('the live dashboard has Omar\'s «طلبات تسجيل الكباتن» quick action, to the live queue only', async () => {
  start(ADMIN_USER, '/admin');
  await screen.findAllByRole('link', { name: 'طلب كابتن خارجي' });
  const quick = screen.getAllByRole('link', { name: 'طلبات تسجيل الكباتن' });
  expect(quick.length).toBeGreaterThanOrEqual(1);
  for (const link of quick) expect(link).toHaveAttribute('href', '/admin/captain-registrations');
});
