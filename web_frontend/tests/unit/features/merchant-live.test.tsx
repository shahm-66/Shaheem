// @vitest-environment jsdom
// The live Merchant portal: its own entry and session guard, the account in the shell and Settings
// (Slice A), and Slice B — «طلب كابتن» with a server quote whose fee is the fee sent, review and an
// idempotent submit, re-quoting after expiry, the branch's own order lists, the user number, and no
// demo data anywhere.
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { setBackendForTests, type BackendUser } from '@/app/backend';
import type {
  DeliveryQuoteView, MerchantAccountView, MerchantDestinationsView, MerchantOrderGroup, MerchantOrderView, MerchantPortalPort, MerchantReadOutcome, MerchantWriteOutcome,
} from '@/application/merchantPortal';
import { formatMoney } from '@/domain/money';
import { MerchantConnectPage } from '@/features/merchant/live/MerchantConnectPage';
import { LiveMerchantLayout } from '@/features/merchant/live/LiveMerchantLayout';
import { LiveMerchantHome } from '@/features/merchant/live/LiveMerchantHome';
import { LiveMerchantOrdersPage } from '@/features/merchant/live/LiveMerchantOrdersPage';
import { LiveMerchantAreasPage } from '@/features/merchant/live/LiveMerchantAreasPage';
import { LiveMerchantSettingsPage } from '@/features/merchant/live/LiveMerchantSettingsPage';
import {
  CANCEL_CAPTAIN_ARRIVED, CANCEL_OUTCOME_UNKNOWN, DISPATCH_BY_SHAHM_TEAM, NO_ACTIVE_DELIVERIES, ORDER_OUTCOME_UNKNOWN, ORDER_OUTCOME_UNKNOWN_NOTICE,
} from '@/features/merchant/live/messages';
import { toast } from '@/shared/components/toast';
import { useAppStore } from '@/app/state';
import { ADMIN_USER, fakeSession, MERCHANT_USER, tablePage, wiring } from './backendFakes';

vi.mock('@/shared/components/map/BaseMap', () => ({
  BaseMap: ({ label, children }: { label: string; children?: ReactNode }) => <div aria-label={label}>{children}</div>,
}));
vi.mock('react-leaflet', () => ({ Marker: ({ title }: { title?: string }) => <div data-testid="marker" title={title} /> }));

const OTHER_MERCHANT: BackendUser = { userId: 'u-m2', username: 'branch.two', fullName: 'branch.two', role: 'merchant' };

const account = (over: Partial<MerchantAccountView> = {}): MerchantAccountView => ({
  merchantId: 'm-1', username: 'branch.one', storeName: 'مطعم الفرع الأول', category: 'restaurant', storePhone: '0791234567', active: true,
  pickup: { areaId: 'a-1', governorateId: 'g', lat: 31.99, lng: 35.86, active: true }, userNumber: 'U-1001', ...over,
});
const destinations = (over: Partial<MerchantDestinationsView> = {}): MerchantDestinationsView => ({
  orderingAvailable: true, blockers: [], destinations: [{ areaId: 'a-2', label: 'خلدا › الحي الشرقي', fee: 2500 }, { areaId: 'a-3', label: 'عبدون', fee: 3000 }], ...over,
});
const ok = <T,>(value: T): MerchantReadOutcome<T> & MerchantWriteOutcome<T> => ({ ok: true, value });
const quoteFor = (areaId: string, fee: number, quoteId = `q-${areaId}-${fee}`): DeliveryQuoteView =>
  ({ quoteId, areaId, label: areaId === 'a-3' ? 'عبدون' : 'خلدا › الحي الشرقي', fee, expiresAt: Date.now() + 15 * 60_000 });
const order = (over: Partial<MerchantOrderView> = {}): MerchantOrderView => ({
  orderId: 'o-1', orderNumber: 'SH-10001', status: 'pending_dispatch', destinationLabel: 'عبدون', customerName: null, customerPhone: null,
  deliveryNotes: null, fee: 3000, goodsAmount: null, createdAt: Date.parse('2026-12-06T10:00:00Z'), captainFirstName: null, createdByShahmTeam: false, ...over,
});

const GROUPS: Record<MerchantOrderGroup, MerchantOrderView['status'][]> = {
  active: ['accepted', 'heading_to_pickup', 'picked_up', 'on_the_way'],
  waiting: ['pending_dispatch', 'awaiting_captain', 'offered_privately', 'dispatch_expired'],
};

/** A scripted Merchant port: answers are taken in order, then the defaults repeat. */
function fakeMerchantPort(
  accounts: Array<MerchantReadOutcome<MerchantAccountView>> = [],
  dest: Array<MerchantReadOutcome<MerchantDestinationsView>> = [],
  writes: {
    quotes?: Array<MerchantWriteOutcome<DeliveryQuoteView>>;
    creates?: Array<MerchantWriteOutcome<MerchantOrderView>>;
    orders?: Array<MerchantReadOutcome<MerchantOrderView[]>>;
    cancels?: Array<MerchantWriteOutcome<MerchantOrderView>>;
  } = {},
) {
  const port: MerchantPortalPort = {
    account: vi.fn(async () => accounts.shift() ?? ok(account())),
    destinations: vi.fn(async () => dest.shift() ?? ok(destinations())),
    quote: vi.fn(async (areaId: string) => writes.quotes?.shift() ?? ok(quoteFor(areaId, areaId === 'a-3' ? 3000 : 2500))),
    createOrder: vi.fn(async () => writes.creates?.shift() ?? ok(order())),
    // The home's group reads filter the first scripted list, as the server does; the orders page consumes the script.
    orders: vi.fn(async ({ group, page }: { group?: MerchantOrderGroup; page: number }) => {
      const out = (group ? writes.orders?.[0] : writes.orders?.shift()) ?? ok<MerchantOrderView[]>([]);
      if (!out.ok) return out;
      const rows = out.value.filter((o) => !group || GROUPS[group].includes(o.status));
      return ok(tablePage(rows.slice((page - 1) * 10, page * 10), page, rows.length));
    }),
    cancelOrder: vi.fn(async () => writes.cancels?.shift() ?? ok(order({ status: 'cancelled', cancelledAt: Date.now() }))),
  };
  return port;
}

function mount(path: string, parts: Parameters<typeof wiring>[0] | null) {
  setBackendForTests(parts && wiring(parts));
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<p>صفحة الدخول التجريبية</p>} />
        <Route path="/merchant/connect" element={<MerchantConnectPage />} />
        <Route path="/merchant/live" element={<LiveMerchantLayout />}>
          <Route index element={<LiveMerchantHome />} />
          <Route path="orders" element={<LiveMerchantOrdersPage />} />
          <Route path="areas" element={<LiveMerchantAreasPage />} />
          <Route path="settings" element={<LiveMerchantSettingsPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  setBackendForTests(null);
  vi.restoreAllMocks();
});

describe('entry and session guard', () => {
  it('unconfigured API: the connect page explains it and the portal never shows demo data', async () => {
    mount('/merchant/live', null);
    expect(await screen.findByText(/الاتصال بخادم شهم غير مُعدّ/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'تسجيل الدخول' })).not.toBeInTheDocument();
  });

  it('no Merchant session → the connect page; signing in as merchant_web opens the portal', async () => {
    const client = fakeSession(null);
    mount('/merchant/live', { client, merchant: fakeMerchantPort() });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/اسم المستخدم/), 'branch.one');
    await user.type(screen.getByLabelText(/كلمة المرور/, { selector: 'input' }), 'pw');
    await user.click(screen.getByRole('button', { name: 'تسجيل الدخول' }));
    expect(client.signIn).toHaveBeenCalledWith('branch.one', 'pw', 'merchant');
    expect(await screen.findAllByText('مطعم الفرع الأول')).not.toHaveLength(0);
  });

  it('wrong credentials or an Admin account are refused with a generic message; the password is cleared', async () => {
    mount('/merchant/connect', { client: fakeSession(null), merchant: fakeMerchantPort() });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/اسم المستخدم/), 'admin'); // an Admin username, signing in as a Merchant
    await user.type(screen.getByLabelText(/كلمة المرور/, { selector: 'input' }), 'pw');
    await user.click(screen.getByRole('button', { name: 'تسجيل الدخول' }));
    expect(await screen.findByText(/تحقّق من اسم المستخدم وكلمة المرور لحساب المتجر/)).toBeInTheDocument();
    expect(screen.getByLabelText(/كلمة المرور/, { selector: 'input' })).toHaveValue('');
  });

  it('empty fields are reported inline without a request', async () => {
    const client = fakeSession(null);
    mount('/merchant/connect', { client, merchant: fakeMerchantPort() });
    await userEvent.click(await screen.findByRole('button', { name: 'تسجيل الدخول' }));
    expect(screen.getByText('اسم المستخدم مطلوب')).toBeInTheDocument();
    expect(client.signIn).not.toHaveBeenCalled();
  });

  it('a reload restores the Merchant from the cookie without asking for the password', async () => {
    const client = fakeSession(null);
    vi.mocked(client.restore).mockImplementation(async () => {
      await client.signIn('branch.one', 'x', 'merchant'); // the fake: the cookie belongs to this Merchant
      return { status: 'restored', user: client.currentUser()! };
    });
    mount('/merchant/live/settings', { client, merchant: fakeMerchantPort() });
    expect(await screen.findByText('branch.one', { selector: 'span' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'تسجيل الدخول' })).not.toBeInTheDocument();
  });

  it('an Admin session in this browser is not a Merchant session', async () => {
    mount('/merchant/live', { client: fakeSession(ADMIN_USER), merchant: fakeMerchantPort() });
    expect(await screen.findByRole('button', { name: 'تسجيل الدخول' })).toBeInTheDocument();
  });

  it('a failed account read offers a retry and never shows a shell with guessed data', async () => {
    const port = fakeMerchantPort([{ ok: false, failure: { kind: 'unavailable' } }]);
    mount('/merchant/live', { client: fakeSession(MERCHANT_USER), merchant: port });
    expect(await screen.findByText('خادم شهم غير متاح مؤقتاً.')).toBeInTheDocument();
    expect(screen.queryByText('مطعم الفرع الأول')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findAllByText('مطعم الفرع الأول')).not.toHaveLength(0);
  });
});

describe('«طلب كابتن» on the server', () => {
  it('the fee shown is the server quote for the selected area; the review sends the quote, never a fee', async () => {
    const port = fakeMerchantPort();
    mount('/merchant/live', { client: fakeSession(MERCHANT_USER), merchant: port });
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText(/منطقة التوصيل/), 'a-3');
    expect(port.quote).toHaveBeenCalledWith('a-3');
    expect(await screen.findByText('رسوم التوصيل إلى عبدون')).toBeInTheDocument();
    // The options carry no fee: the quote is the only fee on the form.
    expect(screen.getByRole('option', { name: 'عبدون' })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/اسم العميل/), ' سارة ');
    await user.type(screen.getByLabelText(/رقم هاتف العميل/), '079 111 2223');
    await user.type(screen.getByLabelText(/مجموع الطلب/), '12.350');
    const submit = screen.getByRole('button', { name: `تأكيد طلب كابتن · ${formatMoney(3000)}` });
    expect(submit).toHaveAccessibleDescription(DISPATCH_BY_SHAHM_TEAM);
    await user.click(submit);
    const dialog = await screen.findByRole('dialog', { name: 'تأكيد طلب الكابتن' });
    expect(within(dialog).getByText('عبدون')).toBeInTheDocument();
    expect(port.createOrder).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'إرسال الطلب' }));
    await waitFor(() => expect(port.createOrder).toHaveBeenCalledTimes(1));
    const [draft, key] = vi.mocked(port.createOrder).mock.calls[0];
    expect(draft).toEqual({ quoteId: 'q-a-3-3000', areaId: 'a-3', customerName: 'سارة', customerPhone: '0791112223', deliveryNotes: undefined, goodsAmount: 12350 });
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(draft)).not.toMatch(/fee/i);
    // Success: the dialog closes, the form resets and the order lists are read again.
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText(/منطقة التوصيل/)).toHaveValue('');
    // Both home lists (active and waiting) are read twice.
    expect(port.orders).toHaveBeenCalledTimes(4);
  });

  it('blank goods total is omitted and 0 is sent as an explicit zero', async () => {
    const port = fakeMerchantPort();
    mount('/merchant/live', { client: fakeSession(MERCHANT_USER), merchant: port });
    const user = userEvent.setup();
    for (const [typed, expected] of [['', undefined], ['0', 0]] as const) {
      await user.selectOptions(await screen.findByLabelText(/منطقة التوصيل/), 'a-2');
      await screen.findByText('رسوم التوصيل إلى خلدا › الحي الشرقي');
      if (typed) await user.type(screen.getByLabelText(/مجموع الطلب/), typed);
      await user.click(screen.getByRole('button', { name: /^تأكيد طلب كابتن/ }));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'إرسال الطلب' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(vi.mocked(port.createOrder).mock.calls.at(-1)![0].goodsAmount).toBe(expected);
    }
  });

  it('a lost answer is retried with the same key, so the server replays instead of creating a second order', async () => {
    const port = fakeMerchantPort([], [], { creates: [{ ok: false, failure: { kind: 'network' } }, ok(order())] });
    mount('/merchant/live', { client: fakeSession(MERCHANT_USER), merchant: port });
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText(/منطقة التوصيل/), 'a-3');
    await screen.findByText('رسوم التوصيل إلى عبدون');
    await user.click(screen.getByRole('button', { name: /^تأكيد طلب كابتن/ }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'إرسال الطلب' }));
    // A lost answer is "could not confirm", never "not created": the order may already be saved.
    const unknown = await screen.findByRole('dialog', { name: 'تعذّر التأكد من حفظ الطلب' });
    expect(within(unknown).getByText(ORDER_OUTCOME_UNKNOWN)).toBeInTheDocument();
    expect(within(unknown).queryByText(/لم يُنشأ الطلب/)).not.toBeInTheDocument();
    await user.click(within(unknown).getByRole('button', { name: 'إعادة المحاولة' }));
    await waitFor(() => expect(port.createOrder).toHaveBeenCalledTimes(2));
    const [first, second] = vi.mocked(port.createOrder).mock.calls;
    expect(second[1]).toBe(first[1]);
    expect(second[0]).toEqual(first[0]);
  });

  it('regression: saved on the server, answer lost, review closed and reopened — the retry replays the same key and payload and gets the original order', async () => {
    const success = vi.spyOn(toast, 'success');
    // The server saved SH-10042 but the answer never arrived; the replay returns that same order.
    const port = fakeMerchantPort([], [], { creates: [{ ok: false, failure: { kind: 'network' } }, ok(order({ orderId: 'o-42', orderNumber: 'SH-10042' }))] });
    mount('/merchant/live', { client: fakeSession(MERCHANT_USER), merchant: port });
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText(/منطقة التوصيل/), 'a-3');
    await screen.findByText('رسوم التوصيل إلى عبدون');
    await user.type(screen.getByLabelText(/اسم العميل/), 'سارة');
    await user.type(screen.getByLabelText(/مجموع الطلب/), '12.350');
    await user.click(screen.getByRole('button', { name: /^تأكيد طلب كابتن/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'إرسال الطلب' }));
    const unknown = await screen.findByRole('dialog', { name: 'تعذّر التأكد من حفظ الطلب' });
    await user.click(within(unknown).getByRole('button', { name: 'رجوع إلى النموذج' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // The form says the last order is unconfirmed. Draft edits are separate from the sent attempt.
    expect(screen.getByText(ORDER_OUTCOME_UNKNOWN_NOTICE)).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/اسم العميل/));
    await user.type(screen.getByLabelText(/اسم العميل/), 'اسم معدّل');
    await user.click(screen.getByRole('button', { name: /^تأكيد طلب كابتن/ }));
    const reopened = await screen.findByRole('dialog', { name: 'تعذّر التأكد من حفظ الطلب' });
    expect(within(reopened).getByText('سارة')).toBeInTheDocument();
    expect(within(reopened).queryByText('اسم معدّل')).not.toBeInTheDocument();
    await user.click(within(reopened).getByRole('button', { name: 'إعادة المحاولة' }));
    await waitFor(() => expect(port.createOrder).toHaveBeenCalledTimes(2));
    const [first, second] = vi.mocked(port.createOrder).mock.calls;
    expect(second[1]).toBe(first[1]);
    expect(second[0]).toEqual(first[0]);
    expect(second[0]).toEqual({ quoteId: 'q-a-3-3000', areaId: 'a-3', customerName: 'سارة', customerPhone: undefined, deliveryNotes: undefined, goodsAmount: 12350 });
    // Recovery never asks for a fresh quote.
    expect(port.quote).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(success).toHaveBeenCalledWith('تم إنشاء الطلب SH-10042', expect.anything()));
    await waitFor(() => expect(screen.queryByText(ORDER_OUTCOME_UNKNOWN_NOTICE)).not.toBeInTheDocument());
  });

  it('an unconfirmed attempt is replayed even after its quote expiry time; only a definitive refusal starts a new quote and a new key', async () => {
    // Quote already past its expiry time when the retry happens: the client still replays as sent.
    const expired = { ...quoteFor('a-3', 3000, 'q-old'), expiresAt: Date.now() - 1 };
    const port = fakeMerchantPort([], [], {
      quotes: [ok(expired), ok(quoteFor('a-3', 3500, 'q-new'))],
      creates: [{ ok: false, failure: { kind: 'unavailable' } }, { ok: false, failure: { kind: 'quote_expired' } }, ok(order({ fee: 3500 }))],
    });
    mount('/merchant/live', { client: fakeSession(MERCHANT_USER), merchant: port });
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText(/منطقة التوصيل/), 'a-3');
    await screen.findByText('رسوم التوصيل إلى عبدون');
    await user.click(screen.getByRole('button', { name: /^تأكيد طلب كابتن/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'إرسال الطلب' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'تعذّر التأكد من حفظ الطلب' })).getByRole('button', { name: 'رجوع إلى النموذج' }));
    await user.click(screen.getByRole('button', { name: 'التحقق من الطلب السابق' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'تعذّر التأكد من حفظ الطلب' })).getByRole('button', { name: 'إعادة المحاولة' }));
    // The server says the original attempt made no order (quote expired): new quote, explicit confirmation.
    const updated = await screen.findByRole('dialog', { name: 'تم تحديث رسوم التوصيل' });
    expect(port.createOrder).toHaveBeenCalledTimes(2);
    const [first, replay] = vi.mocked(port.createOrder).mock.calls;
    expect(replay[1]).toBe(first[1]);
    expect(replay[0]).toEqual(first[0]);
    expect(replay[0].quoteId).toBe('q-old');
    await user.click(within(updated).getByRole('button', { name: 'تأكيد بالرسوم الجديدة' }));
    await waitFor(() => expect(port.createOrder).toHaveBeenCalledTimes(3));
    const fresh = vi.mocked(port.createOrder).mock.calls[2];
    expect(fresh[0].quoteId).toBe('q-new');
    expect(fresh[1]).not.toBe(first[1]);
  });

  it('an expired quote is replaced: the new fee is shown with the old one and nothing is sent until confirmed again', async () => {
    const port = fakeMerchantPort([], [], {
      quotes: [ok(quoteFor('a-3', 3000, 'q-old')), ok(quoteFor('a-3', 3500, 'q-new'))],
      creates: [{ ok: false, failure: { kind: 'quote_expired' } }, ok(order({ fee: 3500 }))],
    });
    mount('/merchant/live', { client: fakeSession(MERCHANT_USER), merchant: port });
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText(/منطقة التوصيل/), 'a-3');
    await screen.findByText('رسوم التوصيل إلى عبدون');
    await user.click(screen.getByRole('button', { name: /^تأكيد طلب كابتن/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'إرسال الطلب' }));
    const updated = await screen.findByRole('dialog', { name: 'تم تحديث رسوم التوصيل' });
    expect(within(updated).getByText(/انتهت صلاحية رسوم التوصيل المعروضة/)).toBeInTheDocument();
    expect(port.createOrder).toHaveBeenCalledTimes(1);
    await user.click(within(updated).getByRole('button', { name: 'تأكيد بالرسوم الجديدة' }));
    await waitFor(() => expect(port.createOrder).toHaveBeenCalledTimes(2));
    const [first, second] = vi.mocked(port.createOrder).mock.calls;
    expect(second[0].quoteId).toBe('q-new');
    expect(second[1]).not.toBe(first[1]);
  });

  it('invalid phone or goods total stops before the review; a refused destination re-reads the destinations', async () => {
    const port = fakeMerchantPort([], [], { quotes: [ok(quoteFor('a-3', 3000)), { ok: false, failure: { kind: 'ordering_unavailable', blockers: [], destination: true } }] });
    mount('/merchant/live', { client: fakeSession(MERCHANT_USER), merchant: port });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^تأكيد طلب كابتن/ }));
    expect(screen.getByText('اختر منطقة التوصيل.')).toBeInTheDocument();
    expect(screen.getByLabelText(/منطقة التوصيل/)).toHaveFocus();
    await user.selectOptions(screen.getByLabelText(/منطقة التوصيل/), 'a-3');
    await screen.findByText('رسوم التوصيل إلى عبدون');
    await user.type(screen.getByLabelText(/رقم هاتف العميل/), '0612345678');
    await user.type(screen.getByLabelText(/مجموع الطلب/), '1.2345');
    await user.click(screen.getByRole('button', { name: /^تأكيد طلب كابتن/ }));
    expect(screen.getByText(/يبدأ بـ 07/)).toBeInTheDocument();
    expect(screen.getByText(/ثلاث خانات عشرية/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/منطقة التوصيل/), 'a-2');
    expect(await screen.findByText(/لم تعد متاحة لحسابك/)).toBeInTheDocument();
    await waitFor(() => expect(port.destinations).toHaveBeenCalledTimes(2));
  });

  it('the home lists orders waiting for a Captain and says why there are no active deliveries', async () => {
    const port = fakeMerchantPort([], [], { orders: [ok([order(), order({ orderId: 'o-2', orderNumber: 'SH-10002', status: 'cancelled' })])] });
    mount('/merchant/live', { client: fakeSession(MERCHANT_USER), merchant: port });
    expect(await screen.findByText('SH-10001')).toBeInTheDocument();
    expect(screen.queryByText('SH-10002')).not.toBeInTheDocument();
    expect(screen.getByText(NO_ACTIVE_DELIVERIES)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'عرض كل الطلبات' })).toHaveAttribute('href', '/merchant/live/orders');
  });

  it('the home pages active deliveries and previews five waiting orders with the full count', async () => {
    const many = (n: number, status: MerchantOrderView['status'], from: number) => Array.from({ length: n }, (_, i) => order({ orderId: `${status}-${i}`, orderNumber: `SH-${from + i}`, status }));
    const port = fakeMerchantPort([], [], { orders: [ok([...many(11, 'accepted', 100), ...many(7, 'pending_dispatch', 200)])] });
    mount('/merchant/live', { client: fakeSession(MERCHANT_USER), merchant: port });
    expect(await screen.findByText('SH-204')).toBeInTheDocument();
    expect(screen.queryByText('SH-205')).not.toBeInTheDocument();
    expect(screen.getByText('آخر 5 من 7 طلب بانتظار كابتن.')).toBeInTheDocument();
    expect(screen.queryByText('SH-110')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'صفحة 2' }));
    expect(await screen.findByText('SH-110')).toBeInTheDocument();
    expect(port.orders).toHaveBeenLastCalledWith({ group: 'active', page: 2 }, expect.any(AbortSignal));
    expect(screen.getByText('SH-204')).toBeInTheDocument();
  });

  it('zero orderable destinations: the server blockers are shown and the form is disabled, the portal stays usable', async () => {
    const port = fakeMerchantPort([], [ok(destinations({ orderingAvailable: false, blockers: ['pickup_missing', 'no_orderable_destination'], destinations: [] }))]);
    mount('/merchant/live', { client: fakeSession(MERCHANT_USER), merchant: port });
    expect(await screen.findByText(/لم يحدد فريق شهم موقع الاستلام/)).toBeInTheDocument();
    expect(screen.getByText(/لا توجد مناطق توصيل مفعّلة ومسعّرة/)).toBeInTheDocument();
    expect(screen.getByLabelText(/منطقة التوصيل/)).toBeDisabled();
    expect(screen.getByRole('link', { name: 'الإعدادات' })).toBeInTheDocument();
  });

  it('a failed destinations read is an error with a retry — never an empty or demo list', async () => {
    const port = fakeMerchantPort([], [{ ok: false, failure: { kind: 'network' } }]);
    mount('/merchant/live', { client: fakeSession(MERCHANT_USER), merchant: port });
    expect(await screen.findByText(/تعذّر الاتصال بخادم شهم/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/منطقة التوصيل/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByLabelText(/منطقة التوصيل/)).toBeEnabled();
  });
});

describe('«دعم شهم» in the live portal (2026-12-08)', () => {
  it('shows the unavailable state even when the demo has support contacts configured', async () => {
    useAppStore.setState({ supportContacts: [{ id: 's1', channel: 'whatsapp', label: 'واتساب الدعم التجريبي', value: '0791234567', enabled: true, order: 1 }] } as never);
    mount('/merchant/live', { client: fakeSession(MERCHANT_USER), merchant: fakeMerchantPort() });
    await userEvent.click(within(await screen.findByTestId('shell-sidebar')).getByRole('button', { name: 'دعم شهم' }));
    const dialog = screen.getByRole('dialog', { name: 'تواصل مع شهم' });
    expect(dialog).toHaveTextContent('قنوات التواصل مع شهم غير متاحة بعد');
    expect(dialog).not.toHaveTextContent('واتساب الدعم التجريبي');
    expect(within(dialog).queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('areas, orders and settings', () => {
  it('«المناطق والأسعار» lists the server destinations with search', async () => {
    mount('/merchant/live/areas', { client: fakeSession(MERCHANT_USER), merchant: fakeMerchantPort() });
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    await userEvent.type(screen.getByLabelText('بحث في مناطقك'), 'عبدون');
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2);
  });

  it('«الطلبات» uses numbered server pages (D-A119)', async () => {
    const list = Array.from({ length: 11 }, (_, i) => order({ orderId: `o-${i}`, orderNumber: `SH-${100 + i}` }));
    const port = fakeMerchantPort([], [], { orders: [ok(list), ok(list)] });
    mount('/merchant/live/orders', { client: fakeSession(MERCHANT_USER), merchant: port });
    expect(await screen.findByText('10 من 11 طلب')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'صفحة 2' }));
    expect(await screen.findByText('SH-110')).toBeInTheDocument();
    expect(port.orders).toHaveBeenLastCalledWith({ page: 2 }, expect.any(AbortSignal));
  });

  it('«الطلبات» lists the branch orders with fee and goods amount (0 kept apart from not entered)', async () => {
    const port = fakeMerchantPort([], [], { orders: [ok([order({ goodsAmount: 12350 }), order({ orderId: 'o-2', orderNumber: 'SH-10002', goodsAmount: 0 }), order({ orderId: 'o-3', orderNumber: 'SH-10003' })])] });
    mount('/merchant/live/orders', { client: fakeSession(MERCHANT_USER), merchant: port });
    await screen.findByText('SH-10001');
    const items = ['SH-10001', 'SH-10002', 'SH-10003'].map((n) => screen.getByText(n).closest('li')!);
    expect(within(items[0]).getByText(formatMoney(12350))).toBeInTheDocument();
    expect(within(items[1]).getByText(formatMoney(0))).toBeInTheDocument();
    expect(within(items[2]).getByText('غير مضاف')).toBeInTheDocument();
  });

  // Slice C2 (D-A91, D-A96): cancel before the Captain's first arrival; the server decides.
  it('«الطلبات»: cancel is offered only before arrival, shows the first name only, and re-reads after success', async () => {
    const port = fakeMerchantPort([], [], {
      orders: [
        ok([
          order({ status: 'accepted', captainFirstName: 'سامي', createdByShahmTeam: true }),
          order({ orderId: 'o-2', orderNumber: 'SH-10002', status: 'accepted', captainFirstName: 'ليث', pickupArrivedAt: Date.parse('2026-12-06T10:05:00Z') }),
          order({ orderId: 'o-3', orderNumber: 'SH-10003', status: 'delivered' }),
        ]),
        ok([order({ status: 'cancelled', cancelledAt: Date.now() })]),
      ],
    });
    mount('/merchant/live/orders', { client: fakeSession(MERCHANT_USER), merchant: port });
    await screen.findByText('SH-10001');
    const items = ['SH-10001', 'SH-10002', 'SH-10003'].map((n) => screen.getByText(n).closest('li')!);
    expect(within(items[0]).getByText('سامي')).toBeInTheDocument();
    // R7: an order SHAHM's team created is labelled, and the branch can still cancel it before arrival.
    expect(within(items[0]).getByText('أنشأه فريق شهم')).toBeInTheDocument();
    expect(within(items[1]).queryByText('أنشأه فريق شهم')).toBeNull();
    expect(within(items[1]).getByText('ليث')).toBeInTheDocument();
    expect(within(items[1]).queryByRole('button', { name: /إلغاء الطلب/ })).toBeNull();
    expect(within(items[2]).queryByRole('button', { name: /إلغاء الطلب/ })).toBeNull();

    await userEvent.click(within(items[0]).getByRole('button', { name: 'إلغاء الطلب SH-10001' }));
    await userEvent.click(await screen.findByRole('button', { name: 'تأكيد الإلغاء' }));
    await waitFor(() => expect(port.orders).toHaveBeenCalledTimes(2));
    expect(port.cancelOrder).toHaveBeenCalledTimes(1);
    expect(vi.mocked(port.cancelOrder).mock.calls[0][0]).toBe('o-1');
  });

  it('cancel: a lost answer keeps the same key for the retry; a refusal shows the server reason', async () => {
    const port = fakeMerchantPort([], [], {
      orders: [ok([order({ status: 'offered_privately' })])],
      cancels: [{ ok: false, failure: { kind: 'network' } }, { ok: false, failure: { kind: 'captain_arrived' } }],
    });
    mount('/merchant/live/orders', { client: fakeSession(MERCHANT_USER), merchant: port });
    await userEvent.click(await screen.findByRole('button', { name: 'إلغاء الطلب SH-10001' }));
    await userEvent.click(await screen.findByRole('button', { name: 'تأكيد الإلغاء' }));
    expect(await screen.findByText(CANCEL_OUTCOME_UNKNOWN)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'تأكيد الإلغاء' }));
    expect(await screen.findByText(CANCEL_CAPTAIN_ARRIVED)).toBeInTheDocument();
    const keys = vi.mocked(port.cancelOrder).mock.calls.map((c) => c[1]);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it('«الطلبات»: an empty history and a failed read are different states', async () => {
    const port = fakeMerchantPort([], [], { orders: [{ ok: false, failure: { kind: 'unavailable' } }] });
    mount('/merchant/live/orders', { client: fakeSession(MERCHANT_USER), merchant: port });
    expect(await screen.findByText('خادم شهم غير متاح مؤقتاً.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('لا توجد طلبات بعد')).toBeInTheDocument();
  });

  it('settings show the account read-only; a missing pickup is said, not drawn', async () => {
    const port = fakeMerchantPort([ok(account({ pickup: null, active: false, category: null }))]);
    mount('/merchant/live/settings', { client: fakeSession(MERCHANT_USER), merchant: port });
    expect(await screen.findByText('لم يحدده فريق شهم بعد')).toBeInTheDocument();
    expect(screen.getByText('غير مفعّل')).toBeInTheDocument();
    expect(screen.queryByTestId('marker')).not.toBeInTheDocument();
  });

  it('settings draw the stored pickup marker when it is a real coordinate', async () => {
    mount('/merchant/live/settings', { client: fakeSession(MERCHANT_USER), merchant: fakeMerchantPort() });
    expect(await screen.findByTestId('marker')).toBeInTheDocument();
    expect(screen.getByText(/اسم المنطقة غير متاح من الخادم بعد/)).toBeInTheDocument();
    expect(screen.getByText('U-1001')).toBeInTheDocument();
  });

  it('sign-out asks first, revokes the server session and returns to the Merchant entry', async () => {
    const client = fakeSession(MERCHANT_USER);
    mount('/merchant/live/settings', { client, merchant: fakeMerchantPort() });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'تسجيل الخروج' }));
    const dialog = screen.getByRole('dialog', { name: 'تأكيد تسجيل الخروج' });
    expect(client.signOut).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'تسجيل الخروج' }));
    expect(client.signOut).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('heading', { name: 'دخول التاجر إلى خادم شهم' })).toBeInTheDocument();
    expect(screen.queryByText('مطعم الفرع الأول')).not.toBeInTheDocument();
  });

  it('a session switch to another Merchant reloads the account; the previous store is never shown', async () => {
    const client = fakeSession(MERCHANT_USER, [MERCHANT_USER, OTHER_MERCHANT]);
    const port = fakeMerchantPort([ok(account()), ok(account({ merchantId: 'm-2', username: 'branch.two', storeName: 'حلويات الفرع الثاني' }))]);
    mount('/merchant/live/settings', { client, merchant: port });
    expect(await screen.findAllByText('مطعم الفرع الأول')).not.toHaveLength(0);
    await act(async () => { await client.signIn('branch.two', 'pw', 'merchant'); });
    await waitFor(() => expect(screen.getAllByText('حلويات الفرع الثاني')).not.toHaveLength(0));
    expect(screen.queryByText('مطعم الفرع الأول')).not.toBeInTheDocument();
    expect(port.account).toHaveBeenCalledTimes(2);
  });
});
