// @vitest-environment jsdom
// «طلبات تسجيل الكباتن» (D-A103): configuration and session states, the queue, both terminal
// decisions, the competing reviewer, retry with the same idempotency key and the per-row lock.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { setBackendForTests, type BackendAdmin, type BackendAdminSession, type BackendWiring } from '@/app/backend';
import type {
  CaptainRegistrationReviewPort,
  CaptainRegistrationRow,
  RegistrationDecision,
  ReviewOutcome,
  RegistrationDecisionResult,
} from '@/application/captainRegistrations';
import { CaptainRegistrationsPage } from '@/features/admin/captain-registrations/CaptainRegistrationsPage';
import { Toaster } from '@/shared/components/toast';

const row = (id: string, fullName: string, phoneNumber: string): CaptainRegistrationRow => ({
  requestId: id, fullName, phoneNumber, username: `user.${id}`, status: 'pending', submittedAt: '2026-12-06T09:00:00Z', decidedAt: null,
});
const ADMIN: BackendAdmin = { userId: 'u-1', username: 'admin', fullName: 'مدير' };

/** A fake client whose session the test controls. */
function fakeClient(initial: BackendAdmin | null) {
  let admin = initial;
  const listeners = new Set<(a: BackendAdmin | null) => void>();
  const set = (next: BackendAdmin | null) => { admin = next; listeners.forEach((l) => l(next)); };
  const client: BackendAdminSession = {
    signIn: vi.fn(async (username: string) => {
      if (username !== 'admin') return { ok: false as const, failure: 'invalid_credentials' as const };
      set(ADMIN);
      return { ok: true as const, admin: ADMIN };
    }),
    restore: vi.fn(async () => admin),
    signOut: vi.fn(async () => set(null)),
    request: vi.fn(),
    currentAdmin: () => admin,
    onChange: (l) => { listeners.add(l); return () => listeners.delete(l); },
  };
  return client;
}

/** A scripted review port: `queue` is the server state; `decisions` are the next decide answers. */
function fakePort(queue: CaptainRegistrationRow[]) {
  const state = { queue: [...queue], lists: 0, decisions: [] as Array<ReviewOutcome<RegistrationDecisionResult> | Promise<ReviewOutcome<RegistrationDecisionResult>>>, listAnswers: [] as Array<ReviewOutcome<CaptainRegistrationRow[]>> };
  const decide = vi.fn(async (requestId: string, decision: RegistrationDecision, _key: string): Promise<ReviewOutcome<RegistrationDecisionResult>> => {
    const scripted = state.decisions.shift();
    if (scripted) return scripted;
    state.queue = state.queue.filter((r) => r.requestId !== requestId);
    return { ok: true, value: { requestId, status: decision === 'approve' ? 'approved' : 'rejected', changed: true, decidedAt: '2026-12-06T10:00:00Z', captainUserId: decision === 'approve' ? 'c-1' : null } };
  });
  const port: CaptainRegistrationReviewPort = {
    listPending: vi.fn(async () => {
      state.lists++;
      return state.listAnswers.shift() ?? { ok: true as const, value: [...state.queue] };
    }),
    decide,
  };
  return { port, state, decide };
}

function mount(wiring: BackendWiring | null) {
  setBackendForTests(wiring);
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

  it('without a backend session it asks for an Admin sign-in, then loads the queue', async () => {
    const client = fakeClient(null);
    const { port } = fakePort([row('r-1', 'سامر خليل', '0791112223')]);
    mount({ client, registrations: port });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'تسجيل الدخول' }));
    expect(screen.getByText('اسم المستخدم مطلوب')).toBeInTheDocument();
    expect(screen.getByLabelText(/^اسم المستخدم/)).toHaveFocus();

    await user.type(screen.getByLabelText(/^اسم المستخدم/), 'someone');
    await user.type(screen.getByLabelText(/^كلمة المرور/, { selector: 'input' }), 'wrong');
    await user.click(screen.getByRole('button', { name: 'تسجيل الدخول' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('تعذّر تسجيل الدخول');
    expect(screen.getByLabelText(/^كلمة المرور/, { selector: 'input' })).toHaveValue('');

    await user.clear(screen.getByLabelText(/^اسم المستخدم/));
    await user.type(screen.getByLabelText(/^اسم المستخدم/), 'admin');
    await user.type(screen.getByLabelText(/^كلمة المرور/, { selector: 'input' }), 'right');
    await user.click(screen.getByRole('button', { name: 'تسجيل الدخول' }));
    expect(await screen.findByText('سامر خليل')).toBeInTheDocument();
  });

  it('names the backend account and signs out of the server only after confirmation', async () => {
    const client = fakeClient(ADMIN);
    const { port } = fakePort([row('r-1', 'سامر خليل', '0791112223')]);
    mount({ client, registrations: port });
    const user = userEvent.setup();
    expect(await screen.findByText('admin')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'الخروج من الخادم' }));
    const dialog = screen.getByRole('dialog', { name: 'تأكيد الخروج من خادم شهم' });
    expect(client.signOut).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'الخروج' }));
    expect(client.signOut).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'تسجيل الدخول' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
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

  it('a failed first load offers a retry; a lost session returns to the sign-in card', async () => {
    const { port, state } = fakePort([row('r-1', 'سامر خليل', '0791112223')]);
    state.listAnswers.push({ ok: false, failure: { kind: 'unavailable' } });
    const client = fakeClient(ADMIN);
    mount({ client, registrations: port });
    expect(await screen.findByText('تعذّر تحميل طلبات التسجيل')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('سامر خليل')).toBeInTheDocument();

    state.decisions.push({ ok: false, failure: { kind: 'session' } });
    await user.click(screen.getByRole('button', { name: 'موافقة على طلب سامر خليل' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'موافقة' }));
    expect(await screen.findByRole('heading', { name: 'الدخول إلى خادم شهم' })).toBeInTheDocument();
    expect(client.signOut).toHaveBeenCalled();
  });
});
