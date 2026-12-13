// @vitest-environment jsdom
// Live Captain wallets (/admin/wallets, D-A109, D-A110): server balances with exact signed fils, the
// server's work flag, failure and retry, refresh re-reads, no demo money, and the recharge / debit
// dialog taken from Omar's screen (no 5 JOD cap, debit may go negative, amount-only recharge).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { setBackendForTests } from '@/app/backend';
import { useSession } from '@/app/session';
import { useAppStore } from '@/app/state';
import { AppRoutes } from '@/app/App';
import type { AdminRead, AdminWrite } from '@/application/adminMerchants';
import type { AdminCaptainWalletsPort, CaptainWalletView, WalletReceiptView } from '@/application/adminCaptainWallets';
import { clearAdminSignOut } from '@/features/auth/backendSignIn';
import { ADMIN_USER, fakeSession, tablePage, wiring } from './backendFakes';

const captain = (over: Partial<CaptainWalletView> = {}): CaptainWalletView => ({
  userId: 'c-1', username: 'cap.one', fullName: 'كابتن أول', phone: '0791234567', active: true, available: false, balanceExact: '4000', allowsNewWork: true, ...over,
});

const never = () => { throw new Error('unexpected wallet write'); };

function mount(list: () => Promise<AdminRead<CaptainWalletView[]>>, writes: Partial<Pick<AdminCaptainWalletsPort, 'recharge' | 'debit'>> = {}) {
  const getPage: AdminCaptainWalletsPort['list'] = async (page) => {
    const result = await list();
    return result.ok ? { ok: true, value: tablePage(result.value, page) } : result;
  };
  const port: AdminCaptainWalletsPort = { list: vi.fn(getPage), recharge: vi.fn(writes.recharge ?? never), debit: vi.fn(writes.debit ?? never) };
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
  it('shows signed exact balances and the server balance check, in the real sidebar, with recharge and debit actions', async () => {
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

    expect(within(positive).getByRole('button', { name: 'شحن المحفظة — كابتن أول' })).toBeEnabled();
    // A debit may make the balance negative (D-A109): the action stays enabled at zero and below.
    expect(within(zero).getByRole('button', { name: 'خصم من المحفظة — كابتن صفر' })).toBeEnabled();
    expect(within(blocked).getByRole('button', { name: 'خصم من المحفظة — كابتن سالب' })).toBeEnabled();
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

const receipt = (over: Partial<WalletReceiptView> = {}): AdminWrite<WalletReceiptView> => ({
  ok: true,
  replayed: false,
  value: { entryId: 'e-1', kind: 'recharge_credit', amountFils: 7500, balanceAfterExact: '11500', allowsNewWork: true, amountNeededForWorkFils: 0, recordedAt: '2026-12-09T15:00:00Z', ...over },
});

async function openAction(name: string) {
  await userEvent.click(await screen.findByRole('button', { name }));
  return screen.findByRole('dialog');
}

describe('live wallet recharge and debit (Omar\'s dialog, D-A109 / D-A110)', () => {
  it('recharge: amount only, above 5 JOD, review with the expected balance, one call, then a re-read', async () => {
    let balance = '4000';
    const port = mount(async () => ({ ok: true, value: [captain({ balanceExact: balance })] }), {
      recharge: async () => { balance = '11500'; return receipt(); },
    });
    const dialog = await openAction('شحن المحفظة — كابتن أول');
    expect(within(dialog).queryByText(/طريقة التحويل|مرجع/)).not.toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/مبلغ الشحن/), '7.5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'مراجعة' }));
    expect(within(dialog).getByText('11.500 د.أ')).toBeInTheDocument();
    expect(within(dialog).queryByText(/5\.000|الحد الأقصى/)).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الشحن' }));

    expect(port.recharge).toHaveBeenCalledTimes(1);
    const [captainId, body, key] = (port.recharge as ReturnType<typeof vi.fn>).mock.calls[0];
    expect([captainId, body]).toEqual(['c-1', { amountFils: 7500 }]);
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText('11.500 د.أ')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(port.list).toHaveBeenCalledTimes(2);
  });

  it('debit: required reason, may go negative, warns before blocking new work', async () => {
    const port = mount(async () => ({ ok: true, value: [captain({ balanceExact: '1000' })] }), {
      debit: async () => receipt({ kind: 'manual_adjustment', amountFils: 3000, balanceAfterExact: '-2000', allowsNewWork: false, amountNeededForWorkFils: 1001 }),
    });
    const dialog = await openAction('خصم من المحفظة — كابتن أول');
    await userEvent.type(within(dialog).getByLabelText(/مبلغ الخصم/), '3');
    await userEvent.click(within(dialog).getByRole('button', { name: 'مراجعة' }));
    expect(within(dialog).getByText('اكتب سبب الخصم')).toBeInTheDocument();
    expect(port.debit).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText(/سبب الخصم/), '  تسوية طلب  ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'مراجعة' }));
    expect(within(dialog).getByText('-2.000 د.أ')).toBeInTheDocument();
    expect(within(dialog).getByRole('note')).toHaveTextContent('لن يتمكن الكابتن من استلام طلبات جديدة');
    await userEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الخصم' }));
    expect((port.debit as ReturnType<typeof vi.fn>).mock.calls[0].slice(0, 2)).toEqual(['c-1', { amountFils: 3000, reason: 'تسوية طلب' }]);
  });

  it('no warning when the debit leaves the balance above −1.000 JOD', async () => {
    mount(async () => ({ ok: true, value: [captain({ balanceExact: '1000' })] }));
    const dialog = await openAction('خصم من المحفظة — كابتن أول');
    await userEvent.type(within(dialog).getByLabelText(/مبلغ الخصم/), '1.999');
    await userEvent.type(within(dialog).getByLabelText(/سبب الخصم/), 'تسوية');
    await userEvent.click(within(dialog).getByRole('button', { name: 'مراجعة' }));
    expect(within(dialog).getByText('-0.999 د.أ')).toBeInTheDocument();
    expect(within(dialog).queryByRole('note')).not.toBeInTheDocument();
  });

  it('refuses empty, zero and over-precise amounts inline, before any call', async () => {
    const port = mount(async () => ({ ok: true, value: [captain()] }));
    const dialog = await openAction('شحن المحفظة — كابتن أول');
    const input = within(dialog).getByLabelText(/مبلغ الشحن/);
    const review = within(dialog).getByRole('button', { name: 'مراجعة' });
    await userEvent.click(review);
    expect(within(dialog).getByText('أدخل المبلغ')).toBeInTheDocument();
    await userEvent.type(input, '0');
    await userEvent.click(review);
    expect(within(dialog).getByText('المبلغ يجب أن يكون أكبر من صفر')).toBeInTheDocument();
    await userEvent.clear(input);
    await userEvent.type(input, '1.2345');
    await userEvent.click(review);
    expect(within(dialog).getByText('المبلغ بثلاث خانات عشرية كحد أقصى (فلس)')).toBeInTheDocument();
    expect(port.recharge).not.toHaveBeenCalled();
  });

  it('a lost answer keeps the same key and body for the retry, so nothing moves twice', async () => {
    let calls = 0;
    const port = mount(async () => ({ ok: true, value: [captain()] }), {
      recharge: async () => (++calls === 1 ? { ok: false, failure: { kind: 'network' } } : receipt({ amountFils: 2000, balanceAfterExact: '6000' })),
    });
    const dialog = await openAction('شحن المحفظة — كابتن أول');
    await userEvent.type(within(dialog).getByLabelText(/مبلغ الشحن/), '2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'مراجعة' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الشحن' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('تعذّر التأكد من نتيجة العملية');
    await userEvent.click(within(dialog).getByRole('button', { name: 'إعادة المحاولة' }));
    const [first, second] = (port.recharge as ReturnType<typeof vi.fn>).mock.calls;
    expect(second).toEqual(first);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a server field refusal returns to the form with the message under the field', async () => {
    mount(async () => ({ ok: true, value: [captain()] }), {
      debit: async () => ({ ok: false, failure: { kind: 'invalid', fields: { amountFils: 'balance_out_of_range' } } }),
    });
    const dialog = await openAction('خصم من المحفظة — كابتن أول');
    await userEvent.type(within(dialog).getByLabelText(/مبلغ الخصم/), '5');
    await userEvent.type(within(dialog).getByLabelText(/سبب الخصم/), 'تسوية');
    await userEvent.click(within(dialog).getByRole('button', { name: 'مراجعة' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'تأكيد الخصم' }));
    expect(await within(dialog).findByText('الرصيد الناتج خارج النطاق المسموح')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/مبلغ الخصم/)).toBeInTheDocument();
  });

  it('a recharge that leaves the balance at −1.000 or lower says the Captain stays blocked', async () => {
    mount(async () => ({ ok: true, value: [captain({ balanceExact: '-2000', allowsNewWork: false })] }));
    const dialog = await openAction('شحن المحفظة — كابتن أول');
    await userEvent.type(within(dialog).getByLabelText(/مبلغ الشحن/), '1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'مراجعة' }));
    expect(within(dialog).getByText('-1.000 د.أ')).toBeInTheDocument();
    expect(within(dialog).getByRole('note')).toHaveTextContent('سيبقى الرصيد دون الحد');
  });
});
