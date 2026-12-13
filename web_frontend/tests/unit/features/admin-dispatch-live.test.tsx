// @vitest-environment jsdom
// Live Admin dispatch (/admin/dispatch, Slice C1, D-A117; review fix 2026-12-12): the guarded route
// in the real sidebar, one queue for Merchant and Admin external (R7) orders, the status filter sent
// to the server, candidate selection from the server's verdicts, one confirmed private offer with its
// Idempotency-Key (a lost answer retries the same key; a double click sends nothing more), and the
// affected row refreshed from the server's answer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { setBackendForTests } from '@/app/backend';
import { useSession } from '@/app/session';
import { useAppStore } from '@/app/state';
import { AppRoutes } from '@/app/App';
import { eligibilityReasonLabel, type AdminDispatchPort, type OfferCandidatesView, type OfferCandidateView, type QueueOrderView } from '@/application/adminDispatch';
import type { AdminWrite } from '@/application/adminMerchants';
import { clearAdminSignOut } from '@/features/auth/backendSignIn';
import { ADMIN_USER, fakeSession, tablePage, wiring } from './backendFakes';

const T0 = Date.parse('2026-12-12T08:00:00Z');
const row = (over: Partial<QueueOrderView> = {}): QueueOrderView => ({
  orderId: 'o-1', orderNumber: 'SH-7', status: 'pending_dispatch', merchantId: 'm-1', storeName: 'مطعم الشام', destinationLabel: 'عبدون',
  fee: 2500, goodsAmount: null, createdAt: T0, origin: 'merchant_portal', openOffer: null, ...over,
});
const external = row({ orderId: 'o-2', orderNumber: 'SH-8', storeName: 'حلويات النور', destinationLabel: 'الصويفية', origin: 'admin_external' });
const cand = (over: Partial<OfferCandidateView> = {}): OfferCandidateView => ({
  captainUserId: 'c-1', username: 'cap.one', fullName: 'كابتن أول', eligible: true, reasons: [],
  locationAgeSeconds: 10, distanceMeters: 1200, ...over,
});
const candidates = (list: OfferCandidateView[] = [cand(), cand({ captainUserId: 'c-2', username: 'cap.two', fullName: 'كابتن متأخر', eligible: false, reasons: ['location_stale'], locationAgeSeconds: null, distanceMeters: null })]): OfferCandidatesView =>
  ({ orderId: 'o-1', orderNumber: 'SH-7', status: 'pending_dispatch', offerable: true, candidates: list,
    page: 1, pageSize: 10, returnedCount: list.length, total: list.length, eligibleTotal: list.filter((c) => c.eligible).length });
const offered = (r: QueueOrderView = row()): QueueOrderView => ({
  ...r, status: 'offered_privately',
  openOffer: { offerId: 'f-1', captainUserId: 'c-1', captainName: 'كابتن أول', createdAt: T0 + 60_000, expiresAt: T0 + 180_000, remainingSeconds: 120 },
});

function mount(port: Partial<AdminDispatchPort>, client = fakeSession(ADMIN_USER), at = '/admin/dispatch') {
  const full: AdminDispatchPort = {
    queue: vi.fn(port.queue ?? (async () => ({ ok: true as const, value: tablePage([row(), external]) }))),
    candidates: vi.fn(port.candidates ?? (async () => ({ ok: true as const, value: candidates() }))),
    privateOffer: vi.fn(port.privateOffer ?? (async () => { throw new Error('unexpected private offer'); })),
  };
  setBackendForTests(wiring({ client, adminDispatch: full }));
  render(<MemoryRouter initialEntries={[at]}><AppRoutes /></MemoryRouter>);
  return full;
}

const rowOf = async (orderNumber: string) => (await screen.findByText(orderNumber)).closest('tr') as HTMLElement;

async function chooseFirstCaptain(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(await rowOf('SH-7')).getByRole('button', { name: 'عرض خاص — SH-7' }));
  const dialog = await screen.findByRole('dialog', { name: 'عرض خاص — SH-7' });
  await user.click(await within(dialog).findByRole('radio', { name: /كابتن أول/ }));
  await user.click(within(dialog).getByRole('button', { name: 'مراجعة العرض' }));
  return dialog;
}

beforeEach(() => {
  useAppStore.getState().resetDemo();
  useSession.getState().signOut();
});
afterEach(() => {
  setBackendForTests(null);
  clearAdminSignOut();
});

describe('live dispatch (/admin/dispatch)', () => {
  it('is a guarded route in the real sidebar listing Merchant and external orders together, with the filter sent to the server', async () => {
    const port = mount({});
    expect(await screen.findByRole('heading', { name: 'مركز التوزيع' })).toBeInTheDocument();
    const nav = within(screen.getByTestId('shell-sidebar')).getByRole('navigation', { name: 'التنقل الرئيسي للإدارة' });
    expect(within(nav).getByRole('link', { name: 'مركز التوزيع' })).toHaveAttribute('href', '/admin/dispatch');
    expect(within(await rowOf('SH-7')).queryByText('طلب خارجي')).not.toBeInTheDocument();
    expect(within(await rowOf('SH-8')).getByText('طلب خارجي')).toBeInTheDocument();
    expect(port.queue).toHaveBeenLastCalledWith({ status: undefined, page: 1 }, expect.any(AbortSignal));

    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('الحالة'), 'offered_privately');
    await waitFor(() => expect(port.queue).toHaveBeenLastCalledWith({ status: 'offered_privately', page: 1 }, expect.any(AbortSignal)));
  });

  it('pages the queue on the server, keeps the rows while a page loads, and returns to page one on a filter change (D-A119)', async () => {
    let release: () => void = () => {};
    const port = mount({
      queue: async ({ page }) => {
        if (page === 2) await new Promise<void>((done) => { release = done; });
        return { ok: true, value: tablePage([page === 2 ? external : row()], page, 11) };
      },
    });
    const user = userEvent.setup();
    expect(await screen.findByText('1 من 11 طلب منتظر')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'صفحة 2' }));
    expect(port.queue).toHaveBeenLastCalledWith({ status: undefined, page: 2 }, expect.any(AbortSignal));
    expect(screen.getByText('SH-7')).toBeInTheDocument(); // the previous rows stay until the answer
    act(() => release());
    expect(await screen.findByText('SH-8')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'صفحة 2' })).toHaveAttribute('aria-current', 'page');

    await user.selectOptions(screen.getByLabelText('الحالة'), 'pending_dispatch');
    await waitFor(() => expect(port.queue).toHaveBeenLastCalledWith({ status: 'pending_dispatch', page: 1 }, expect.any(AbortSignal)));
    expect(vi.mocked(port.queue).mock.calls).not.toContainEqual([{ status: 'pending_dispatch', page: 2 }]);
  });

  it('a page that no longer exists opens the last one that does', async () => {
    let total = 11;
    const port = mount({ queue: async ({ page }) => ({ ok: true, value: tablePage(page === 1 ? [row()] : [], page, total) }) });
    await rowOf('SH-7');
    total = 1;
    await userEvent.click(screen.getByRole('button', { name: 'صفحة 2' }));
    await waitFor(() => expect(port.queue).toHaveBeenLastCalledWith({ status: undefined, page: 1 }, expect.any(AbortSignal)));
    expect(await screen.findByText('1 من 1 طلب منتظر')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'صفحة 2' })).not.toBeInTheDocument();
  });

  it('searches and pages Captains on the server and keeps the chosen one while browsing', async () => {
    const far = cand({ captainUserId: 'c-11', username: 'cap.far', fullName: 'كابتن بعيد' });
    const port = mount({
      candidates: async (_ref, { q, page }) => ({
        ok: true,
        value: q ? { ...candidates([]), total: 0 } : { ...candidates(page === 1 ? [cand()] : [far]), page, total: 11, eligibleTotal: 11 },
      }),
    });
    const user = userEvent.setup();
    await user.click(within(await rowOf('SH-7')).getByRole('button', { name: 'عرض خاص — SH-7' }));
    const dialog = await screen.findByRole('dialog', { name: 'عرض خاص — SH-7' });
    await user.click(await within(dialog).findByRole('radio', { name: /كابتن أول/ }));
    expect(within(dialog).getByText(/11 من 11/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'صفحة 2' }));
    expect(await within(dialog).findByRole('radio', { name: /كابتن بعيد/ })).not.toBeChecked();
    expect(within(dialog).getByRole('status')).toHaveTextContent('الكابتن المختار: كابتن أول');

    const search = within(dialog).getByRole('searchbox', { name: 'بحث عن كابتن' });
    await user.type(search, 'سامر');
    expect(await within(dialog).findByText('لا يوجد كابتن مطابق للبحث.')).toBeInTheDocument();
    expect(port.candidates).toHaveBeenLastCalledWith('SH-7', { q: 'سامر', page: 1 }, expect.any(AbortSignal));
    expect(search).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: 'مراجعة العرض' })).toBeEnabled();
  });

  it('never opens without a server Admin session', async () => {
    const port = mount({}, fakeSession(null));
    expect(await screen.findByLabelText('اسم المستخدم')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'مركز التوزيع' })).not.toBeInTheDocument();
    expect(port.queue).not.toHaveBeenCalled();
  });

  it('a row with a live offer shows its Captain and cannot be offered again', async () => {
    mount({ queue: async () => ({ ok: true, value: tablePage([offered()]) }) });
    const r = await rowOf('SH-7');
    expect(within(r).getByText('عرض خاص قائم')).toBeInTheDocument();
    expect(within(r).getByText(/كابتن أول/)).toBeInTheDocument();
    expect(within(r).getByRole('button', { name: /^عرض خاص — SH-7 — يوجد عرض خاص قائم/ })).toHaveAttribute('aria-disabled', 'true');
  });

  it('lists candidates with the server reasons, sends one confirmed offer and refreshes the row from the answer', async () => {
    let offeredYet = false;
    const port = mount({
      queue: async () => ({ ok: true, value: tablePage(offeredYet ? [offered(), external] : [row(), external]) }),
      privateOffer: async () => { offeredYet = true; return { ok: true, replayed: false, value: offered() }; },
    });
    const user = userEvent.setup();
    await user.click(within(await rowOf('SH-7')).getByRole('button', { name: 'عرض خاص — SH-7' }));
    const dialog = await screen.findByRole('dialog', { name: 'عرض خاص — SH-7' });
    expect(port.candidates).toHaveBeenCalledWith('SH-7', { q: undefined, page: 1 }, expect.any(AbortSignal));
    const late = await within(dialog).findByRole('radio', { name: /كابتن متأخر/ });
    expect(late).toBeDisabled();
    expect(within(dialog).getByText(eligibilityReasonLabel('location_stale'))).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'مراجعة العرض' })).toBeDisabled();

    await user.click(within(dialog).getByRole('radio', { name: /كابتن أول/ }));
    await user.click(within(dialog).getByRole('button', { name: 'مراجعة العرض' }));
    const confirm = within(dialog).getByRole('button', { name: 'تأكيد إرسال العرض' });
    await user.dblClick(confirm);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(port.privateOffer).toHaveBeenCalledTimes(1);
    const [ref, captain, key] = vi.mocked(port.privateOffer).mock.calls[0];
    expect([ref, captain]).toEqual(['SH-7', 'c-1']);
    expect(key).toMatch(/\S{8,}/);
    expect(await within(await rowOf('SH-7')).findByText('عرض خاص قائم')).toBeInTheDocument();
  });

  it('a lost answer locks the choice and the retry sends the same order, Captain and key', async () => {
    const answers: Awaited<ReturnType<AdminDispatchPort['privateOffer']>>[] = [
      { ok: false, failure: { kind: 'network' } },
      { ok: true, replayed: true, value: offered() },
    ];
    const port = mount({ privateOffer: async () => answers.shift()! });
    const user = userEvent.setup();
    const dialog = await chooseFirstCaptain(user);
    await user.click(within(dialog).getByRole('button', { name: 'تأكيد إرسال العرض' }));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    const retry = within(dialog).getByRole('button', { name: 'إعادة المحاولة' });
    expect(within(dialog).queryByRole('button', { name: 'رجوع' })).not.toBeInTheDocument();
    await user.click(retry);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const calls = vi.mocked(port.privateOffer).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(calls[0]);
  });

  it('a Captain who is no longer eligible gets the server reason, fresh candidates and a new choice', async () => {
    const answer: AdminWrite<QueueOrderView> = { ok: false, failure: { kind: 'captain_not_eligible', reasons: ['wallet_blocked'] } };
    const port = mount({ privateOffer: async () => answer });
    const user = userEvent.setup();
    const dialog = await chooseFirstCaptain(user);
    await user.click(within(dialog).getByRole('button', { name: 'تأكيد إرسال العرض' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(eligibilityReasonLabel('wallet_blocked'));
    await waitFor(() => expect(port.candidates).toHaveBeenCalledTimes(2));
    expect(within(dialog).getByRole('button', { name: 'مراجعة العرض' })).toBeDisabled();
  });

  it('an order that is no longer dispatchable re-reads the queue and cannot be confirmed again', async () => {
    const port = mount({ privateOffer: async () => ({ ok: false, failure: { kind: 'order_not_dispatchable', status: 'offered_privately' } }) });
    const user = userEvent.setup();
    const dialog = await chooseFirstCaptain(user);
    await user.click(within(dialog).getByRole('button', { name: 'تأكيد إرسال العرض' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('لم يعد الطلب بانتظار التوزيع');
    await waitFor(() => expect(port.queue).toHaveBeenCalledTimes(2));
    expect(within(dialog).getByRole('button', { name: 'تأكيد إرسال العرض' })).toBeDisabled();
  });
});
