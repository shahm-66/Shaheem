// @vitest-environment jsdom
// «طلبات تسجيل الكباتن» (D-A103): configuration and session states (the session itself is owned by
// `/login` and `RequireBackendAdmin` since 2026-12-07), the queue, both terminal
// decisions, the competing reviewer, retry with the same idempotency key and the per-row lock.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { setBackendForTests, type BackendAdmin, type BackendAdminSession, type BackendWiring } from '@/app/backend';
import type { TablePage } from '@/application/tablePage';
import { ADMIN_USER, fakeSession, tablePage, wiring } from './backendFakes';
import type {
  CaptainRegistrationReviewPort,
  CaptainRegistrationRow,
  RegistrationDecision,
  ReviewOutcome,
  RegistrationDecisionResult,
} from '@/application/captainRegistrations';
import { CaptainRegistrationsPage } from '@/features/admin/captain-registrations/CaptainRegistrationsPage';
import { RequireBackendAdmin } from '@/features/auth/RequireBackendAdmin';
import { Toaster } from '@/shared/components/toast';

const row = (id: string, fullName: string, phoneNumber: string): CaptainRegistrationRow => ({
  requestId: id, fullName, phoneNumber, username: `user.${id}`, status: 'pending', submittedAt: '2026-12-06T09:00:00Z', decidedAt: null,
});
const ADMIN: BackendAdmin = ADMIN_USER;

/** A fake client whose session the test controls (shared, role-aware). */
const fakeClient = (initial: BackendAdmin | null): BackendAdminSession => fakeSession(initial);

/** A scripted review port: `queue` is the server state; `decisions` are the next decide answers. */
function fakePort(queue: CaptainRegistrationRow[]) {
  const state = { queue: [...queue], lists: 0, decisions: [] as Array<ReviewOutcome<RegistrationDecisionResult> | Promise<ReviewOutcome<RegistrationDecisionResult>>>, listAnswers: [] as Array<ReviewOutcome<TablePage<CaptainRegistrationRow>>> };
  const decide = vi.fn(async (requestId: string, decision: RegistrationDecision, _key: string): Promise<ReviewOutcome<RegistrationDecisionResult>> => {
    const scripted = state.decisions.shift();
    if (scripted) return scripted;
    state.queue = state.queue.filter((r) => r.requestId !== requestId);
    return { ok: true, value: { requestId, status: decision === 'approve' ? 'approved' : 'rejected', changed: true, decidedAt: '2026-12-06T10:00:00Z', captainUserId: decision === 'approve' ? 'c-1' : null } };
  });
  const port: CaptainRegistrationReviewPort = {
    pendingCount: vi.fn(async () => ({ ok: true as const, value: state.queue.length })),
    listPending: vi.fn(async (page: number) => {
      state.lists++;
      return state.listAnswers.shift() ?? { ok: true as const, value: tablePage(state.queue.slice((page - 1) * 10, page * 10), page, state.queue.length) };
    }),
    decide,
  };
  return { port, state, decide };
}

function mount(parts: Pick<BackendWiring, 'client' | 'registrations'> | null) {
  setBackendForTests(parts && wiring(parts));
  return render(
    <MemoryRouter initialEntries={['/admin/captain-registrations']}>
      <Routes>
        <Route path="/admin/captain-registrations" element={<CaptainRegistrationsPage />} />
      </Routes>
      <Toaster />
    </MemoryRouter>,
  );
}

afterEach(() => setBackendForTests(null));

describe('captain registration review page', () => {
  it('without VITE_SHAHM_API_BASE_URL it explains the missing connection and shows no demo data', () => {
    mount(null);
    expect(screen.getByRole('heading', { level: 1, name: 'طلبات تسجيل الكباتن' })).toBeInTheDocument();
    expect(screen.getByText('الربط بخادم شهم غير مهيأ')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('reads ten requests per page and steps back when a decision empties the last page (D-A119)', async () => {
    const { port } = fakePort(Array.from({ length: 11 }, (_, i) => row(`r-${i + 1}`, `متقدم رقم ${i + 1}`, '0791112223')));
    mount({ client: fakeClient(ADMIN), registrations: port });
    expect(await screen.findByText(/^10 من 11 طلب بانتظار المراجعة/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'صفحة 2' }));
    expect(await screen.findByText('متقدم رقم 11')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^موافقة.*متقدم رقم 11/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /موافقة/ }));
    expect(await screen.findByText('متقدم رقم 1')).toBeInTheDocument();
    expect(port.listPending).toHaveBeenLastCalledWith(1);
    expect(screen.queryByRole('button', { name: 'صفحة 2' })).not.toBeInTheDocument();
  });

  it('has no sign-in of its own: outside the guard, without an Admin session, it links to /login and reads nothing', async () => {
    // Since 2026-12-07 the real `/login` signs the Admin in and `RequireBackendAdmin` guards the page.
    const { port, state } = fakePort([row('r-1', 'سامر خليل', '0791112223')]);
    mount({ client: fakeClient(null), registrations: port });
    expect(await screen.findByRole('link', { name: 'تسجيل الدخول' })).toHaveAttribute('href', '/login');
    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(state.lists).toBe(0);
  });

  it('with the Admin session it loads the queue directly, with no second sign-in or server session bar', async () => {
    const { port } = fakePort([row('r-1', 'سامر خليل', '0791112223')]);
    mount({ client: fakeClient(ADMIN), registrations: port });
    expect(await screen.findByText('سامر خليل')).toBeInTheDocument();
    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'الخروج من الخادم' })).not.toBeInTheDocument();
  });

  it('shows full name and phone prominently, the username, and nothing credential-like', async () => {
    const { port } = fakePort([row('r-1', 'سامر خليل', '0791112223'), row('r-2', 'ليلى حداد', '0782223334')]);
    mount({ client: fakeClient(ADMIN), registrations: port });
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['الاسم الكامل', 'رقم الهاتف', 'اسم المستخدم', 'وقت التقديم', 'القرار']);
    const phone = within(table).getAllByText('0791112223').find((el) => el.tagName === 'SPAN' && el.getAttribute('dir') === 'ltr');
    expect(phone).toBeTruthy();
    expect(within(table).getByText('user.r-1')).toBeInTheDocument();
    expect(table.textContent).not.toMatch(/كلمة المرور|password/i);
    expect(screen.getByText('2 طلب بانتظار المراجعة')).toBeInTheDocument();
  });

  it('approve: confirmation, one server call, success toast and a re-read queue', async () => {
    const { port, state, decide } = fakePort([row('r-1', 'سامر خليل', '0791112223')]);
    mount({ client: fakeClient(ADMIN), registrations: port });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'موافقة على طلب سامر خليل' }));
    const dialog = screen.getByRole('dialog', { name: 'تأكيد الموافقة' });
    expect(dialog).toHaveTextContent('غير متاح');
    expect(decide).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'موافقة' }));
    expect(await screen.findByText(/تمت الموافقة على سامر خليل/)).toBeInTheDocument();
    expect(decide).toHaveBeenCalledTimes(1);
    expect(decide.mock.calls[0].slice(0, 2)).toEqual(['r-1', 'approve']);
    expect(state.lists).toBe(2);
    expect(await screen.findByText('لا توجد طلبات تسجيل بانتظار المراجعة')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('reject: cancel sends nothing; confirm records the rejection', async () => {
    const { port, decide } = fakePort([row('r-1', 'سامر خليل', '0791112223')]);
    mount({ client: fakeClient(ADMIN), registrations: port });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'رفض طلب سامر خليل' }));
    await user.click(within(screen.getByRole('dialog', { name: 'تأكيد الرفض' })).getByRole('button', { name: 'تراجع' }));
    expect(decide).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'رفض طلب سامر خليل' }));
    const dialog = screen.getByRole('dialog', { name: 'تأكيد الرفض' });
    expect(dialog).toHaveTextContent('يبقى اسم المستخدم محجوزاً');
    await user.click(within(dialog).getByRole('button', { name: 'رفض' }));
    expect(await screen.findByText('تم رفض طلب سامر خليل.')).toBeInTheDocument();
    expect(decide.mock.calls[0][1]).toBe('reject');
  });

  it('a competing reviewer: the real outcome is shown and the queue refreshes', async () => {
    const { port, state } = fakePort([row('r-1', 'سامر خليل', '0791112223'), row('r-2', 'ليلى حداد', '0782223334')]);
    mount({ client: fakeClient(ADMIN), registrations: port });
    const user = userEvent.setup();
    await screen.findByText('سامر خليل');
    // Another Admin approved r-1 meanwhile.
    state.queue = state.queue.filter((r) => r.requestId !== 'r-1');
    state.decisions.push({ ok: false, failure: { kind: 'already_decided', status: 'approved' } });
    await user.click(screen.getByRole('button', { name: 'رفض طلب سامر خليل' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'رفض' }));
    expect(await screen.findByText(/اتخذ مدير آخر قراراً في هذا الطلب قبلك: تمت الموافقة/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('سامر خليل')).not.toBeInTheDocument());
    expect(screen.getByText('ليلى حداد')).toBeInTheDocument();
  });

  it('a lost answer keeps the dialog open and the retry reuses the same idempotency key', async () => {
    const { port, state, decide } = fakePort([row('r-1', 'سامر خليل', '0791112223')]);
    mount({ client: fakeClient(ADMIN), registrations: port });
    const user = userEvent.setup();
    state.decisions.push({ ok: false, failure: { kind: 'network' } });
    await user.click(await screen.findByRole('button', { name: 'موافقة على طلب سامر خليل' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'موافقة' }));
    expect(await screen.findByText(/تعذّر الاتصال بخادم شهم/)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'تأكيد الموافقة' })).toBeInTheDocument();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'موافقة' }));
    await screen.findByText(/تمت الموافقة على سامر خليل/);
    expect(decide).toHaveBeenCalledTimes(2);
    expect(decide.mock.calls[1][2]).toBe(decide.mock.calls[0][2]);
  });

  it('a saving row disables its own actions only', async () => {
    const { port, state } = fakePort([row('r-1', 'سامر خليل', '0791112223'), row('r-2', 'ليلى حداد', '0782223334')]);
    let release!: (v: ReviewOutcome<RegistrationDecisionResult>) => void;
    state.decisions.push(new Promise((r) => { release = r; }));
    mount({ client: fakeClient(ADMIN), registrations: port });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'موافقة على طلب سامر خليل' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'موافقة' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'رفض طلب سامر خليل' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'موافقة على طلب ليلى حداد' })).toBeEnabled();
    await act(async () => release({ ok: true, value: { requestId: 'r-1', status: 'approved', changed: false, decidedAt: null, captainUserId: null } }));
    expect(await screen.findByText(/كان هذا القرار مسجلاً مسبقاً/)).toBeInTheDocument();
  });

  it('a failed first load offers a retry; a lost session ends the backend session and the guard returns to /login', async () => {
    const { port, state } = fakePort([row('r-1', 'سامر خليل', '0791112223')]);
    state.listAnswers.push({ ok: false, failure: { kind: 'unavailable' } });
    const client = fakeClient(ADMIN);
    setBackendForTests(wiring({ client, registrations: port }));
    render(
      <MemoryRouter initialEntries={['/admin/captain-registrations']}>
        <Routes>
          <Route path="/login" element={<p>صفحة الدخول</p>} />
          <Route path="/admin/captain-registrations" element={<RequireBackendAdmin><CaptainRegistrationsPage /></RequireBackendAdmin>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('تعذّر تحميل طلبات التسجيل')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('سامر خليل')).toBeInTheDocument();

    state.decisions.push({ ok: false, failure: { kind: 'session' } });
    await user.click(screen.getByRole('button', { name: 'موافقة على طلب سامر خليل' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'موافقة' }));
    expect(await screen.findByText('صفحة الدخول')).toBeInTheDocument();
    expect(client.signOut).toHaveBeenCalled();
    expect(screen.queryByText('سامر خليل')).not.toBeInTheDocument();
  });
});
