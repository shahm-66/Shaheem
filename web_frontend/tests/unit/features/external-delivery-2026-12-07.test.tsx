// @vitest-environment jsdom
// «إنشاء توصيل خارجي» (D-A107, revised 2026-12-08 / D-A108): real Merchant/pricing reads, one
// searchable Merchant selector, Google-only map destination, Admin-only zone review without any
// geographic claim, fee from the server, payout pending — and never a created or dispatched order.
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { LatLng } from '@/domain/types';

const maps = vi.hoisted(() => ({ provider: 'google' as 'google' | 'osm', address: 'شارع وصفي التل، خلدا' as string | null }));
vi.mock('@/app/maps', () => ({
  get mapProvider() { return maps.provider; },
  loadGoogleMaps: vi.fn(),
  searchGooglePlaces: vi.fn(),
  reverseGeocode: vi.fn(async () => maps.address),
}));
const TAP: LatLng = { lat: 31.99, lng: 35.85 };
vi.mock('@/features/admin/merchants/GooglePickupMap', () => ({
  GooglePickupMap: ({ label, onChange, onFail }: { label: string; onChange: (p: LatLng) => void; onFail: () => void }) => (
    <div role="region" aria-label={label}>
      <button type="button" onClick={() => onChange(TAP)}>نقرة على الخريطة</button>
      <button type="button" onClick={onFail}>فشل التحميل</button>
    </div>
  ),
}));
vi.mock('@/features/merchant/location/LocationSearchField', () => ({
  LocationSearchField: ({ onSelect }: { onSelect: (p: { id: string; name: string; context: string; position: LatLng }) => void }) => (
    <button type="button" onClick={() => onSelect({ id: 'gp-1', name: 'مجمع الحسيني', context: 'خلدا', position: { lat: 31.98, lng: 35.86 } })}>اختيار نتيجة بحث</button>
  ),
}));

const { setBackendForTests } = await import('@/app/backend');
const { ExternalDeliveryPage } = await import('@/features/admin/external-delivery/ExternalDeliveryPage');
const { OrdersPage } = await import('@/features/admin/OrdersPage');
const { DashboardPage } = await import('@/features/admin/dashboard/DashboardPage');
const { Toaster } = await import('@/shared/components/toast');
import type { BackendAdmin, BackendAdminSession, BackendWiring } from '@/app/backend';
import type { CaptainRegistrationReviewPort } from '@/application/captainRegistrations';
import type { ExternalDeliveryDirectoryPort, ExternalDestinationOption, ExternalMerchantOption } from '@/application/externalDelivery';

const ADMIN: BackendAdmin = { userId: 'u-1', username: 'admin', fullName: 'مدير' };
const client = (): BackendAdminSession => ({
  signIn: vi.fn(),
  restore: vi.fn(async () => ADMIN),
  signOut: vi.fn(),
  request: vi.fn(),
  currentAdmin: () => ADMIN,
  onChange: () => () => {},
});

const MERCHANTS: ExternalMerchantOption[] = [
  { merchantId: 'm1', storeName: 'مطعم الريم', merchantActive: true, loginActive: true, pickup: { areaId: 'a1', latitude: 31.95, longitude: 35.91, isActive: true } },
  { merchantId: 'm2', storeName: 'حلويات السلطان', merchantActive: false, loginActive: true, pickup: { areaId: 'a1', latitude: 31.9, longitude: 35.9, isActive: true } },
  { merchantId: 'm3', storeName: 'أفران الشام', merchantActive: true, loginActive: true, pickup: null },
];
const DESTINATIONS: ExternalDestinationOption[] = [
  { areaId: 'a1', label: 'عمّان / الشميساني', orderable: false, covered: false, areaActive: true, deliveryFeeFils: null },
  { areaId: 'a2', label: 'عمّان / خلدا', orderable: true, covered: true, areaActive: true, deliveryFeeFils: 1_500 },
];

function port(over: Partial<ExternalDeliveryDirectoryPort> = {}): ExternalDeliveryDirectoryPort {
  return {
    merchants: vi.fn(async () => ({ ok: true as const, value: MERCHANTS })),
    destinations: vi.fn(async () => ({ ok: true as const, value: DESTINATIONS })),
    ...over,
  };
}
const wiring = (directory?: ExternalDeliveryDirectoryPort): BackendWiring => ({ client: client(), registrations: {} as CaptainRegistrationReviewPort, merchantDirectory: directory });

function mount(w: BackendWiring | null, path = '/admin/orders/external/new', extra?: ReactNode) {
  setBackendForTests(w);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin" element={<DashboardPage />} />
        <Route path="/admin/orders" element={<OrdersPage />} />
        <Route path="/admin/orders/external/new" element={<ExternalDeliveryPage />} />
      </Routes>
      {extra}
      <Toaster />
    </MemoryRouter>,
  );
}

async function chooseMerchant(name: string) {
  const box = await screen.findByRole('combobox', { name: /التاجر/ });
  await userEvent.click(box);
  await userEvent.click(await screen.findByRole('option', { name: new RegExp(name) }));
}

afterEach(() => {
  setBackendForTests(null);
  maps.provider = 'google';
  maps.address = 'شارع وصفي التل، خلدا';
});

describe('entry points', () => {
  it('the Dashboard «طلب كابتن خارجي» and the Orders «إنشاء توصيل خارجي» open the same screen', async () => {
    mount(null, '/admin');
    await userEvent.click(screen.getByRole('link', { name: 'طلب كابتن خارجي' }));
    expect(screen.getByRole('heading', { level: 1, name: 'إنشاء توصيل خارجي' })).toBeInTheDocument();
    mount(null, '/admin/orders');
    expect(screen.getAllByRole('link', { name: /إنشاء توصيل خارجي/ })[0]).toHaveAttribute('href', '/admin/orders/external/new');
  });
});

describe('إنشاء توصيل خارجي', () => {
  it('without the API: a compact not-connected state, no merchant controls, no sample data, create disabled', () => {
    mount(null);
    expect(screen.getByText(/خادم شهم غير مربوط هنا/)).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /التاجر/ })).toBeNull();
    expect(screen.getByText('اختر التاجر أولاً؛ تظهر هنا مناطقه المغطاة والمسعّرة.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'إنشاء الطلب وإرساله للتوزيع' })).toBeDisabled();
  });

  it('one searchable merchant control: only active merchants, typing filters, nothing is chosen silently', async () => {
    mount(wiring(port()));
    const box = await screen.findByRole('combobox', { name: /التاجر/ });
    expect(screen.queryByRole('searchbox')).toBeNull();
    await userEvent.type(box, 'الريم');
    const list = screen.getByRole('listbox', { name: 'التجار' });
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['مطعم الريم']);
    await userEvent.clear(box);
    expect(within(screen.getByRole('listbox', { name: 'التجار' })).queryByText('حلويات السلطان')).toBeNull();
    expect(screen.queryByLabelText('نقطة الاستلام')).toBeNull();
  });

  it('the single branch is selected automatically with its pickup; a merchant without a pickup blocks the order', async () => {
    const directory = port();
    mount(wiring(directory));
    await chooseMerchant('مطعم الريم');
    expect(directory.destinations).toHaveBeenCalledWith('m1');
    const pickup = await screen.findByLabelText('نقطة الاستلام');
    expect(within(pickup).getByText('مطعم الريم — الفرع الوحيد')).toBeInTheDocument();
    expect(await within(pickup).findByText('عمّان / الشميساني')).toBeInTheDocument();

    await chooseMerchant('أفران الشام');
    expect(screen.getByText(/لا توجد نقطة استلام\. لا يمكن إنشاء الطلب/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'فتح صفحة التجار' })).toHaveAttribute('href', '/admin/merchants');
  });

  it('Google destination: a search result or a map tap sets the point; a tap gets its Google address', async () => {
    mount(wiring(port()));
    await screen.findByRole('combobox', { name: /التاجر/ });
    expect(screen.getByRole('region', { name: 'تحديد موقع العميل على خريطة Google' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'اختيار نتيجة بحث' }));
    const chosen = screen.getByLabelText('الموقع المحدد للعميل');
    expect(within(chosen).getByText('مجمع الحسيني، خلدا')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'نقرة على الخريطة' }));
    expect(await within(screen.getByLabelText('الموقع المحدد للعميل')).findByText('شارع وصفي التل، خلدا')).toBeInTheDocument();
    expect(screen.getByText('31.99000, 35.85000')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'مسح الموقع' }));
    expect(screen.queryByLabelText('الموقع المحدد للعميل')).toBeNull();
  });

  it('without a Google key (or when Google fails) there is no map and no OpenStreetMap fallback', async () => {
    maps.provider = 'osm';
    mount(wiring(port()));
    expect(await screen.findByText(/خرائط Google غير مهيأة هنا/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /خريطة/ })).toBeNull();
    expect(document.querySelector('.leaflet-container')).toBeNull();
  });

  it('a failed Google load shows its own message', async () => {
    mount(wiring(port()));
    await userEvent.click(await screen.findByRole('button', { name: 'فشل التحميل' }));
    expect(screen.getByText(/تعذّر تحميل خرائط Google/)).toBeInTheDocument();
  });

  it('zone review is Admin-only and honest; the fee is the server price; payout and commission stay pending', async () => {
    mount(wiring(port()));
    await chooseMerchant('مطعم الريم');
    expect(screen.getByText('لا يوجد تحقق جغرافي آلي')).toBeInTheDocument();
    const area = await screen.findByRole('combobox', { name: /منطقة التوصيل/ });
    expect(within(area).getByRole('option', { name: 'عمّان / الشميساني — غير مغطاة لهذا التاجر' })).toBeDisabled();
    await userEvent.selectOptions(area, 'a2');
    expect(screen.getAllByText('1.50 د.أ').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('بانتظار ربط خدمة العمولة')).toHaveLength(2);

    await userEvent.click(screen.getByRole('checkbox', { name: /راجعتُ موقع العميل/ }));
    expect(screen.getByText('تم تأكيد المراجعة من الإدارة')).toBeInTheDocument();
    expect(screen.queryByText(/تم التحقق|تم إنشاء|بنجاح|تم الإرسال/)).toBeNull();
  });

  it('a complete form still creates nothing; required errors sit next to their fields; the phone stays optional', async () => {
    mount(wiring(port()));
    await screen.findByRole('combobox', { name: /التاجر/ });
    await userEvent.click(screen.getByRole('button', { name: 'التحقق من المدخلات' }));
    expect(screen.getByText('اختر التاجر.')).toBeInTheDocument();
    expect(screen.getByText('حدّد موقع العميل: اختر نتيجة بحث أو اضغط على الخريطة.')).toBeInTheDocument();
    expect(screen.queryByText(/رقم هاتف العميل/)).toBeNull();
    expect(screen.getByRole('combobox', { name: /التاجر/ })).toHaveFocus();

    await chooseMerchant('مطعم الريم');
    await userEvent.click(screen.getByRole('button', { name: 'اختيار نتيجة بحث' }));
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: /منطقة التوصيل/ }), 'a2');
    await userEvent.click(screen.getByRole('checkbox', { name: /راجعتُ/ }));
    await userEvent.click(screen.getByRole('button', { name: 'التحقق من المدخلات' }));
    expect(screen.getByText(/المدخلات مكتملة. لم يُنشأ أي طلب ولم يُرسل لأي كابتن/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'إنشاء الطلب وإرساله للتوزيع' })).toBeDisabled();

    await userEvent.type(screen.getByRole('textbox', { name: /هاتف العميل/ }), '123');
    await userEvent.tab();
    expect(screen.getByText(/رقم هاتف العميل يجب/)).toBeInTheDocument();
  });

  it('changing the merchant or the destination clears the area confirmation', async () => {
    mount(wiring(port()));
    await chooseMerchant('مطعم الريم');
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: /منطقة التوصيل/ }), 'a2');
    await userEvent.click(screen.getByRole('checkbox', { name: /راجعتُ/ }));
    await userEvent.click(screen.getByRole('button', { name: 'نقرة على الخريطة' }));
    expect(screen.getByRole('checkbox', { name: /راجعتُ/ })).not.toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'مسح اختيار التاجر' }));
    expect(screen.queryByRole('combobox', { name: /منطقة التوصيل/ })).toBeNull();
  });

  it('reports a failed merchant read with a retry, never sample data', async () => {
    const merchants = vi.fn()
      .mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } })
      .mockResolvedValueOnce({ ok: true, value: MERCHANTS });
    mount(wiring(port({ merchants })));
    expect(await screen.findByText(/تعذّر تحميل التجار/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByRole('combobox', { name: /التاجر/ })).toBeInTheDocument();
  });

  it('an empty merchant list says so (different from not connected)', async () => {
    mount(wiring(port({ merchants: vi.fn(async () => ({ ok: true as const, value: [] })) })));
    expect(await screen.findByText(/لا يوجد تاجر مفعّل على الخادم بعد/)).toBeInTheDocument();
  });
});
