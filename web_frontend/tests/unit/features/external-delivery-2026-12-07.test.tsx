// @vitest-environment jsdom
// Owner 2026-12-07: «إنشاء توصيل خارجي» — real Merchant/pricing reads, Admin-only zone review,
// no map, no fake price, and never a created order (no creation route exists yet).
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { setBackendForTests, type BackendAdmin, type BackendAdminSession, type BackendWiring } from '@/app/backend';
import type { CaptainRegistrationReviewPort } from '@/application/captainRegistrations';
import type { ExternalDeliveryDirectoryPort, ExternalDestinationOption, ExternalMerchantOption } from '@/application/externalDelivery';
import { ExternalDeliveryPage } from '@/features/admin/external-delivery/ExternalDeliveryPage';
import { OrdersPage } from '@/features/admin/OrdersPage';
import { Toaster } from '@/shared/components/toast';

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

function mount(node: ReactNode, w: BackendWiring | null, path = '/admin/orders/external/new') {
  setBackendForTests(w);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin/orders" element={<OrdersPage />} />
        <Route path="/admin/orders/external/new" element={node} />
      </Routes>
      <Toaster />
    </MemoryRouter>,
  );
}
const wiring = (directory?: ExternalDeliveryDirectoryPort): BackendWiring => ({ client: client(), registrations: {} as CaptainRegistrationReviewPort, merchantDirectory: directory });

afterEach(() => setBackendForTests(null));

describe('إنشاء توصيل خارجي', () => {
  it('is reachable from the Orders page header', async () => {
    mount(<ExternalDeliveryPage />, null, '/admin/orders');
    await userEvent.click(screen.getByRole('link', { name: /إنشاء توصيل خارجي/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'إنشاء توصيل خارجي' })).toBeInTheDocument();
  });

  it('without the API shows the whole form with a not-connected state, no sample merchants, no map and a disabled create', () => {
    mount(<ExternalDeliveryPage />, null);
    expect(screen.getByText(/قائمة التجار تُقرأ من خادم شهم فقط/)).toBeInTheDocument();
    const merchantSelect = screen.getByRole('combobox', { name: /^التاجر/ });
    expect(merchantSelect).toBeDisabled();
    expect(within(merchantSelect).getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: /منطقة العميل/ })).toBeEnabled();
    expect(screen.getByText('مراجعة منطقة التوصيل — للإدارة فقط', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('سيُؤكَّد سعر التوصيل بعد ربط الخادم.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'إنشاء الطلب' })).toBeDisabled();
    expect(screen.queryByRole('region', { name: /خريطة/ })).toBeNull();
    expect(document.querySelector('.leaflet-container, [aria-label*="خريطة"]')).toBeNull();
  });

  it('lists real merchants, derives the single branch and pickup, and loads only that merchant’s destinations', async () => {
    const directory = port();
    mount(<ExternalDeliveryPage />, wiring(directory));
    const merchantSelect = await screen.findByRole('combobox', { name: /^التاجر/ });
    expect(await within(merchantSelect).findByRole('option', { name: 'مطعم الريم' })).toBeEnabled();
    expect(within(merchantSelect).getByRole('option', { name: 'حلويات السلطان — التاجر غير مفعّل' })).toBeDisabled();

    await userEvent.selectOptions(merchantSelect, 'm1');
    expect(directory.destinations).toHaveBeenCalledWith('m1');
    expect(screen.getByRole('combobox', { name: /الفرع/ })).toHaveDisplayValue('مطعم الريم — نقطة الاستلام');
    expect(await screen.findByText('31.95000, 35.91000')).toBeInTheDocument();
    expect(screen.getAllByText('عمّان / الشميساني').length).toBeGreaterThan(0);

    const area = screen.getByRole('combobox', { name: /منطقة التوصيل المضبوطة/ });
    expect(within(area).getByRole('option', { name: 'عمّان / الشميساني — غير مغطاة لهذا التاجر' })).toBeDisabled();
  });

  it('shows the server price for the chosen area, a manual (never validated) review state, and still creates nothing', async () => {
    mount(<ExternalDeliveryPage />, wiring(port()));
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: /^التاجر/ }), 'm1');
    const area = screen.getByRole('combobox', { name: /منطقة التوصيل المضبوطة/ });
    await within(area).findByRole('option', { name: 'عمّان / خلدا' });
    await userEvent.selectOptions(area, 'a2');
    expect(screen.getByText('1.50 د.أ')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('checkbox', { name: /راجعتُ عنوان العميل/ }));
    expect(screen.getAllByText('اختيار يدوي من الإدارة').length).toBeGreaterThan(0);
    expect(screen.getByText('تحقق الخادم: بانتظار الربط')).toBeInTheDocument();
    expect(screen.queryByText(/تم التحقق|تم إنشاء|بنجاح/)).toBeNull();

    await userEvent.type(screen.getByRole('textbox', { name: /منطقة العميل/ }), 'خلدا');
    await userEvent.type(screen.getByRole('textbox', { name: /البناية/ }), 'عمارة 12');
    await userEvent.click(screen.getByRole('button', { name: 'التحقق من المدخلات' }));
    expect(screen.getByText(/المدخلات مكتملة. لم يُنشأ أي طلب/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'إنشاء الطلب' })).toBeDisabled();
  });

  it('shows required-field errors next to the fields; the customer phone stays optional', async () => {
    mount(<ExternalDeliveryPage />, wiring(port()));
    await screen.findByRole('option', { name: 'مطعم الريم' });
    await userEvent.click(screen.getByRole('button', { name: 'التحقق من المدخلات' }));
    expect(screen.getByText('اختر التاجر.')).toBeInTheDocument();
    expect(screen.getByText('أدخل منطقة العميل أو الحي.')).toBeInTheDocument();
    expect(screen.getByText('أدخل اسم أو رقم البناية أو وصفاً للعنوان.')).toBeInTheDocument();
    expect(screen.queryByText(/رقم هاتف العميل/)).toBeNull();
    expect(screen.getByRole('combobox', { name: /^التاجر/ })).toHaveFocus();

    await userEvent.type(screen.getByRole('textbox', { name: /هاتف العميل/ }), '123');
    await userEvent.tab();
    expect(screen.getByText(/رقم هاتف العميل يجب/)).toBeInTheDocument();
  });

  it('changing the merchant clears the chosen area and its confirmation', async () => {
    const directory = port({ merchants: vi.fn(async () => ({ ok: true as const, value: [MERCHANTS[0], { ...MERCHANTS[0], merchantId: 'm3', storeName: 'أفران' }] })) });
    mount(<ExternalDeliveryPage />, wiring(directory));
    const merchantSelect = await screen.findByRole('combobox', { name: /^التاجر/ });
    await within(merchantSelect).findByRole('option', { name: 'مطعم الريم' });
    await userEvent.selectOptions(merchantSelect, 'm1');
    const area = screen.getByRole('combobox', { name: /منطقة التوصيل المضبوطة/ });
    await within(area).findByRole('option', { name: 'عمّان / خلدا' });
    await userEvent.selectOptions(area, 'a2');
    await userEvent.click(screen.getByRole('checkbox', { name: /راجعتُ/ }));
    await userEvent.selectOptions(merchantSelect, 'm3');
    expect(screen.getByRole('combobox', { name: /منطقة التوصيل المضبوطة/ })).toHaveValue('');
    expect(screen.getByRole('checkbox', { name: /راجعتُ/ })).not.toBeChecked();
  });

  it('reports a failed merchant read with a retry, never sample data', async () => {
    const merchants = vi.fn()
      .mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } })
      .mockResolvedValueOnce({ ok: true, value: MERCHANTS });
    mount(<ExternalDeliveryPage />, wiring(port({ merchants })));
    expect(await screen.findByText(/تعذّر تحميل التجار/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByRole('option', { name: 'مطعم الريم' })).toBeInTheDocument();
  });

  it('with a server but no directory port, stays in the not-connected state', () => {
    mount(<ExternalDeliveryPage />, wiring(undefined));
    expect(screen.getByText(/قائمة التجار تُقرأ من خادم شهم فقط/)).toBeInTheDocument();
  });
});
