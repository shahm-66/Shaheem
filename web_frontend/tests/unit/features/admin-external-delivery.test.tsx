// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '@/app/App';
import { setBackendForTests } from '@/app/backend';
import type { AdminMerchantsPort, AdminMerchantView, AdminRead, AdminWrite, DirectoryQuery, ExternalOrderDraft, ExternalOrderReceipt, ExternalQuoteView, OrderableAreaView } from '@/application/adminMerchants';
import type { TablePage } from '@/application/tablePage';
import { ADMIN_USER, MERCHANT_USER, fakeSession, unusedAdminMerchants, wiring, tablePage } from './backendFakes';

const maps = vi.hoisted(() => ({ enabled: false }));
vi.mock('@/app/maps', () => ({
  get googleMapsConfigured() { return maps.enabled; },
  createGooglePlaceSearch: () => async () => [],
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
const wrote = <T,>(value: T): AdminWrite<T> => ({ ok: true, value, replayed: false });
const quoteOf = (id: string, fee = 3000): ExternalQuoteView => ({ quoteId: id, areaId: 'area-1', label: 'عبدون', fee, expiresAt: Date.now() + 15 * 60_000 });
const receipt: ExternalOrderReceipt = { orderId: 'o-77', orderNumber: 'SH-10077', status: 'pending_dispatch', destinationLabel: 'عبدون', fee: 3000, dispatchState: 'queued' };

/** Scripted quote and create answers; each call takes the next one, then repeats the default. */
interface Script {
  quotes?: AdminWrite<ExternalQuoteView>[];
  creates?: AdminWrite<ExternalOrderReceipt>[];
  /** The branch's orderable areas; the fake searches and pages them ten at a time, as the server does. */
  areas?: OrderableAreaView[];
  areaReads?: AdminRead<TablePage<OrderableAreaView>>[];
  merchants?: AdminMerchantView[];
}

function start(account = ADMIN_USER, initial = path, script: Script = {}) {
  const directory = vi.fn(async ({ q }: DirectoryQuery) => {
    const items = (script.merchants ?? [merchant, inactive, missingPickup]).filter((m) => !q || m.storeName.includes(q));
    return ok({ items, returnedCount: items.length, total: items.length, allMerchants: 3, provisioningEnabled: true, page: 1, pageSize: 10 });
  });
  const areas = script.areas ?? [{ areaId: 'area-1', label: 'عبدون' }];
  const orderableAreas = vi.fn<AdminMerchantsPort['orderableAreas']>(async (_id, { q, page }) => {
    const scripted = script.areaReads?.shift();
    if (scripted) return scripted;
    const found = areas.filter((a) => !q || a.label.includes(q));
    return ok(tablePage(found.slice((page - 1) * 10, page * 10), page, found.length));
  });
  let quotes = 0;
  const externalQuote = vi.fn(async () => script.quotes?.shift() ?? wrote(quoteOf(`q-${++quotes}`)));
  const createExternalOrder = vi.fn(async (_draft: ExternalOrderDraft, _key: string) => script.creates?.shift() ?? wrote(receipt));
  const client = fakeSession(account);
  setBackendForTests(wiring({
    client,
    adminMerchants: { ...unusedAdminMerchants, directory, orderableAreas, externalQuote, createExternalOrder },
    pointAddress: { lookup: vi.fn(async () => ({ ok: true as const, address: 'عنوان اختباري' })) },
    // The live dashboard (entry-point test) reads the pending registrations count.
    registrations: { pendingCount: vi.fn(async () => ok(0)), listPending: vi.fn(async () => ok(tablePage<never>([]))), decide: vi.fn() },
  }));
  render(<MemoryRouter initialEntries={[initial]}><AppRoutes /></MemoryRouter>);
  return { directory, orderableAreas, client, externalQuote, createExternalOrder };
}

/** Chooses the branch, a map point and the area, and confirms the zone review. */
async function fillValidForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByRole('combobox', { name: /التاجر/ }), 'مطعم');
  await user.click(await screen.findByRole('option', { name: /مطعم الاختبار/ }));
  await user.click(screen.getByRole('button', { name: 'اختيار نقطة اختبار' }));
  await user.click(await screen.findByRole('radio', { name: 'عبدون' }));
  await screen.findByText(/محجوزة حتى/);
  await within(screen.getByLabelText('الموقع المحدد للعميل')).findByText('عنوان اختباري');
  await user.click(screen.getByRole('checkbox'));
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

it('uses a bounded server search, requires an explicit choice, and asks for no quote before an area is chosen', async () => {
  const user = userEvent.setup();
  const { directory, orderableAreas, client, externalQuote, createExternalOrder } = start();
  const picker = await screen.findByRole('combobox', { name: /التاجر/ });
  await user.type(picker, 'مطعم');
  await waitFor(() => expect(directory).toHaveBeenCalledWith({ q: 'مطعم', status: 'active', page: 1, pageSize: 10 }, expect.any(AbortSignal)));
  const list = await screen.findByRole('listbox', { name: /نتائج البحث/ });
  expect(await within(list).findByRole('option', { name: /مطعم الاختبار/ })).toBeVisible();
  expect(within(list).queryByText('متجر موقوف')).toBeNull();
  expect(orderableAreas).not.toHaveBeenCalled();
  await user.keyboard('{ArrowDown}{Enter}');
  expect(await screen.findByRole('radio', { name: 'عبدون' })).not.toBeChecked();
  expect(orderableAreas).toHaveBeenCalledTimes(1);
  expect(orderableAreas).toHaveBeenCalledWith('branch-1', { q: undefined, page: 1 }, expect.any(AbortSignal));
  expect(screen.getByText(/خرائط Google غير مهيأة/)).toBeVisible();
  expect(externalQuote).not.toHaveBeenCalled();
  // Reviewing an incomplete form only shows the field messages; nothing is sent.
  await user.click(screen.getByRole('button', { name: 'مراجعة وإنشاء الطلب' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(createExternalOrder).not.toHaveBeenCalled();
  expect(client.request).not.toHaveBeenCalled();
});

it('shows the pickup blocker without reading areas for that branch', async () => {
  const user = userEvent.setup();
  const { orderableAreas } = start();
  await user.type(await screen.findByRole('combobox', { name: /التاجر/ }), 'فرع');
  await user.click(await screen.findByRole('option', { name: /فرع بدون موقع/ }));
  expect((await screen.findByText(/نقطة الاستلام غير متاحة/)).closest('[role=alert]')).toBeVisible();
  expect(orderableAreas).not.toHaveBeenCalled();
});

it('shows the quoted fee and clears the zone confirmation when the map point changes', async () => {
  maps.enabled = true;
  const user = userEvent.setup();
  const { externalQuote, createExternalOrder } = start();
  await fillValidForm(user);
  expect(externalQuote).toHaveBeenCalledWith('branch-1', 'area-1');
  // The area list has no fee; the server's quote is what is shown and charged.
  expect(screen.getByText(/3\.00/)).toBeVisible();
  const confirm = screen.getByRole('checkbox');
  expect(confirm).toBeChecked();
  await user.click(screen.getByRole('button', { name: 'اختيار نقطة اختبار' }));
  expect(confirm).not.toBeChecked();
  await user.click(screen.getByRole('button', { name: 'مراجعة وإنشاء الطلب' }));
  expect(screen.getByText('أكّد مراجعتك للمنطقة.')).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(createExternalOrder).not.toHaveBeenCalled();
});

it('reviews the exact payload, creates the order once and says it waits in the queue', async () => {
  maps.enabled = true;
  const user = userEvent.setup();
  const { createExternalOrder } = start();
  await fillValidForm(user);
  await user.type(screen.getByLabelText(/تفاصيل البناية/), '  عمارة 4 ');
  await user.type(screen.getByLabelText(/هاتف العميل/), '٠٧٩١١١٢٢٢٣');
  await user.click(screen.getByRole('button', { name: 'مراجعة وإنشاء الطلب' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('عنوان اختباري، عمارة 4')).toBeVisible();
  expect(within(dialog).getByText(/لا يعني أن كابتناً قبله/)).toBeVisible();
  await user.click(within(dialog).getByRole('button', { name: 'إنشاء الطلب' }));
  expect(await screen.findByText(/أُنشئ الطلب/)).toBeVisible();
  expect(screen.getByText('SH-10077')).toBeVisible();
  expect(screen.getByText(/في قائمة التوزيع بانتظار كابتن/)).toBeVisible();
  expect(createExternalOrder).toHaveBeenCalledTimes(1);
  const [draft, key] = createExternalOrder.mock.calls[0];
  expect(draft).toEqual({
    merchantId: 'branch-1', quoteId: 'q-1', areaId: 'area-1', lat: 31.95, lng: 35.91, addressText: 'عنوان اختباري', placeId: null,
    buildingDetails: 'عمارة 4', customerPhone: '0791112223', deliveryNotes: null,
  });
  expect(key).toMatch(/^[0-9a-f-]{36}$/);
});

it('a lost answer locks the form and the retry replays the same key and payload', async () => {
  maps.enabled = true;
  const user = userEvent.setup();
  const { createExternalOrder } = start(ADMIN_USER, path, { creates: [{ ok: false, failure: { kind: 'network' } }] });
  await fillValidForm(user);
  await user.click(screen.getByRole('button', { name: 'مراجعة وإنشاء الطلب' }));
  const dialog = await screen.findByRole('dialog');
  await user.click(within(dialog).getByRole('button', { name: 'إنشاء الطلب' }));
  expect(await within(dialog).findByText(/تعذّر التأكد من نتيجة العملية/)).toBeVisible();
  await user.click(within(dialog).getByRole('button', { name: 'إعادة المحاولة' }));
  expect(await screen.findByText('SH-10077')).toBeVisible();
  expect(createExternalOrder).toHaveBeenCalledTimes(2);
  expect(createExternalOrder.mock.calls[1]).toEqual(createExternalOrder.mock.calls[0]);
});

it('an expired quote is replaced, the new fee is shown, and the new confirmation uses a new key', async () => {
  maps.enabled = true;
  const user = userEvent.setup();
  const { createExternalOrder, externalQuote } = start(ADMIN_USER, path, {
    quotes: [wrote(quoteOf('q-old', 3000)), wrote(quoteOf('q-new', 3500))],
    creates: [{ ok: false, failure: { kind: 'quote_expired' } }],
  });
  await fillValidForm(user);
  await user.click(screen.getByRole('button', { name: 'مراجعة وإنشاء الطلب' }));
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'إنشاء الطلب' }));
  expect(await screen.findByText(/انتهت صلاحية سعر التوصيل/)).toBeVisible();
  expect(screen.getByText(/تغيّر سعر التوصيل من 3\.00 .* إلى 3\.50/)).toBeVisible();
  expect(externalQuote).toHaveBeenCalledTimes(2);
  await user.click(screen.getByRole('button', { name: 'مراجعة وإنشاء الطلب' }));
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'إنشاء الطلب' }));
  expect(await screen.findByText('SH-10077')).toBeVisible();
  const [[first, firstKey], [second, secondKey]] = createExternalOrder.mock.calls;
  expect(first.quoteId).toBe('q-old');
  expect(second.quoteId).toBe('q-new');
  expect(secondKey).not.toBe(firstKey);
});

it('«طلب كابتن خارجي» is reachable from the live dashboard and the live sidebar (live routes only)', async () => {
  const user = userEvent.setup();
  start(ADMIN_USER, '/admin');
  const links = await screen.findAllByRole('link', { name: 'طلب كابتن خارجي' });
  expect(links.length).toBeGreaterThanOrEqual(2); // header quick action + sidebar item
  for (const link of links) expect(link).toHaveAttribute('href', '/admin/orders/external/new');
  await user.click(links[0]);
  expect(await screen.findByRole('heading', { name: 'طلب كابتن خارجي' })).toBeVisible();
  expect(screen.getByText(/ثم يدخل قائمة التوزيع/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'مراجعة وإنشاء الطلب' })).toBeEnabled();
});

it('the live dashboard has Omar\'s «طلبات تسجيل الكباتن» quick action, to the live queue only', async () => {
  start(ADMIN_USER, '/admin');
  await screen.findAllByRole('link', { name: 'طلب كابتن خارجي' });
  const quick = screen.getAllByRole('link', { name: 'طلبات تسجيل الكباتن' });
  expect(quick.length).toBeGreaterThanOrEqual(1);
  for (const link of quick) expect(link).toHaveAttribute('href', '/admin/captain-registrations');
});

const many = Array.from({ length: 23 }, (_, i): OrderableAreaView => ({ areaId: `a-${i + 1}`, label: `منطقة ${String(i + 1).padStart(2, '0')}` }));
const chooseBranch = async (user: ReturnType<typeof userEvent.setup>, name = /مطعم الاختبار/) => {
  await user.type(await screen.findByRole('combobox', { name: /التاجر/ }), 'مطعم');
  await user.click(await screen.findByRole('option', { name }));
};

it('an area beyond the first page is reachable, and the choice stays while searching and paging', async () => {
  const user = userEvent.setup();
  const { orderableAreas, externalQuote } = start(ADMIN_USER, path, { areas: many });
  await chooseBranch(user);
  expect(await screen.findAllByRole('radio')).toHaveLength(10);
  const pages = screen.getByRole('navigation', { name: 'صفحات مناطق التوصيل' });
  await user.click(within(pages).getByRole('button', { name: /3/ }));
  await user.click(await screen.findByRole('radio', { name: 'منطقة 23' }));
  expect(externalQuote).toHaveBeenCalledWith('branch-1', 'a-23');
  // The search goes to the server from page one; the chosen area is kept and no new quote is asked for.
  const search = screen.getByRole('searchbox', { name: /مناطق التوصيل/ });
  await user.type(search, 'منطقة 05');
  expect(await screen.findByRole('radio', { name: 'منطقة 05' })).not.toBeChecked();
  await waitFor(() => expect(screen.getAllByRole('radio')).toHaveLength(1));
  expect(orderableAreas).toHaveBeenLastCalledWith('branch-1', { q: 'منطقة 05', page: 1 }, expect.any(AbortSignal));
  expect(screen.getByText(/المنطقة المختارة:/)).toHaveTextContent('منطقة 23');
  expect(externalQuote).toHaveBeenCalledTimes(1);
  // A search without a match says so and still keeps the choice.
  await user.type(search, 'x');
  expect(await screen.findByText('لا توجد منطقة مطابقة متاحة للطلب.')).toBeVisible();
  expect(screen.getByText(/المنطقة المختارة:/)).toHaveTextContent('منطقة 23');
});

it('the area list shows a failure with a retry, and an honest empty state', async () => {
  const user = userEvent.setup();
  const { orderableAreas } = start(ADMIN_USER, path, { areas: [], areaReads: [{ ok: false, failure: { kind: 'network' } }] });
  await chooseBranch(user);
  await user.click(await screen.findByRole('button', { name: 'إعادة المحاولة' }));
  expect(await screen.findByText('لا توجد مناطق مغطاة بأسعار مفعّلة لهذا التاجر.')).toBeVisible();
  expect(orderableAreas).toHaveBeenCalledTimes(2);
});

it('a refused session on the area read returns to sign-in', async () => {
  const user = userEvent.setup();
  const { client } = start(ADMIN_USER, path, { areaReads: [{ ok: false, failure: { kind: 'session' } }] });
  await chooseBranch(user);
  await waitFor(() => expect(client.signOut).toHaveBeenCalled());
  expect(await screen.findByRole('heading', { name: 'تسجيل الدخول' })).toBeVisible();
});

it('changing the branch clears the area and drops the late answer of the previous branch', async () => {
  const user = userEvent.setup();
  const second: AdminMerchantView = { ...merchant, merchantId: 'branch-2', storeName: 'فرع ثان' };
  const { orderableAreas } = start(ADMIN_USER, path, { merchants: [merchant, second] });
  let late!: () => void;
  orderableAreas.mockImplementationOnce(() => new Promise((resolve) => { late = () => resolve(ok(tablePage([{ areaId: 'old', label: 'منطقة الفرع الأول' }]))); }));
  await chooseBranch(user);
  expect(await screen.findByText('جارٍ تحميل المناطق…')).toBeVisible();
  const picker = screen.getByRole('combobox', { name: /التاجر/ });
  await user.clear(picker);
  await user.type(picker, 'فرع ثان');
  await user.click(await screen.findByRole('option', { name: /فرع ثان/ }));
  expect(await screen.findByRole('radio', { name: 'عبدون' })).not.toBeChecked();
  await act(async () => late());
  expect(screen.queryByRole('radio', { name: 'منطقة الفرع الأول' })).toBeNull();
  expect(orderableAreas).toHaveBeenLastCalledWith('branch-2', { q: undefined, page: 1 }, expect.any(AbortSignal));
});

it('when the area stops taking orders, the choice is cleared and a fresh list is read', async () => {
  maps.enabled = true;
  const user = userEvent.setup();
  const { orderableAreas } = start(ADMIN_USER, path, { creates: [{ ok: false, failure: { kind: 'ordering_unavailable', blockers: [], destination: true } }] });
  await fillValidForm(user);
  await user.click(screen.getByRole('button', { name: 'مراجعة وإنشاء الطلب' }));
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'إنشاء الطلب' }));
  expect(await screen.findByText('لم تُختر منطقة بعد.')).toBeVisible();
  await waitFor(() => expect(orderableAreas).toHaveBeenCalledTimes(2));
  expect(await screen.findByRole('radio', { name: 'عبدون' })).not.toBeChecked();
});
