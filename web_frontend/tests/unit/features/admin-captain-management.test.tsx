// @vitest-environment jsdom
// The six Captain actions on the live `/admin/captains`, over a fake port the test controls.
import { afterEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '@/app/App';
import { setBackendForTests } from '@/app/backend';
import { captainRowOf, type AdminCaptainDetailView, type AdminCaptainsPort, type CaptainDirectoryQuery } from '@/application/adminCaptains';
import type { AdminWriteFailure } from '@/application/adminMerchants';
import { ADMIN_USER, fakeSession, tablePage, wiring } from './backendFakes';

const ONE: AdminCaptainDetailView = {
  userId: 'c-1', captainNumber: 'KP-0001', username: 'captain.one', fullName: 'كابتن أول', phone: '0791234567', active: true, available: true, balanceExact: '24500', allowsNewWork: true,
  rating: 4, ratedAt: Date.UTC(2026, 11, 1, 9), notes: 'ملاحظة قديمة', createdAt: Date.UTC(2026, 10, 1, 9),
};
const TWO: AdminCaptainDetailView = { ...ONE, userId: 'c-2', captainNumber: 'KP-0002', username: 'captain.two', fullName: 'كابتن ثاني', phone: '0791234568', active: false, available: false, balanceExact: '0', rating: 0, notes: '' };
const THREE: AdminCaptainDetailView = { ...ONE, userId: 'c-3', captainNumber: 'KP-10000', username: 'captain.three', fullName: 'كابتن ثالث', phone: '0791234569', available: false, balanceExact: null, rating: null, ratedAt: null, notes: '' };

const fail = (failure: AdminWriteFailure) => ({ ok: false as const, failure });

/** A small in-memory server: writes change it, so a re-read shows what was really saved. */
function mount(parts: Partial<AdminCaptainsPort> = {}) {
  const db = new Map([ONE, TWO, THREE].map((c) => [c.userId, { ...c }]));
  const save = (id: string, patch: Partial<AdminCaptainDetailView>) => {
    const value = { ...db.get(id)!, ...patch };
    db.set(id, value);
    return { ok: true as const, value, replayed: false };
  };
  const port = {
    list: vi.fn(async ({ q, status, availability, page }: CaptainDirectoryQuery) => {
      const matching = [...db.values()].map(captainRowOf).filter((c) =>
        (!q || [c.captainNumber, c.username, c.fullName, c.phone].some((value) => value.includes(q)))
        && (!status || c.active === (status === 'active'))
        && (!availability || c.available === (availability === 'available')));
      return { ok: true as const, value: tablePage(matching, page) };
    }),
    detail: vi.fn(async (id: string) => ({ ok: true as const, value: db.get(id)! })),
    eligibility: vi.fn(async (id: string) => {
      const reasons = db.get(id)!.active ? [] : ['account_inactive'];
      return { ok: true as const, value: { eligible: !reasons.length, reasons, checkedAt: Date.UTC(2026, 11, 13, 9) } };
    }),
    updateProfile: vi.fn(async (id: string, draft: object) => save(id, draft)),
    setRating: vi.fn(async (id: string, draft: object) => save(id, draft)),
    setAccountActive: vi.fn(async (id: string, active: boolean) => { save(id, { active }); return { ok: true as const, value: { active, revokedSessions: 2 }, replayed: false }; }),
    resetPassword: vi.fn(async () => ({ ok: true as const, value: { revokedSessions: 3 }, replayed: false })),
    ...parts,
  } as { [K in keyof AdminCaptainsPort]: ReturnType<typeof vi.fn> & AdminCaptainsPort[K] };
  const client = fakeSession(ADMIN_USER);
  setBackendForTests(wiring({ client, adminCaptains: port }));
  render(<MemoryRouter initialEntries={['/admin/captains']}><AppRoutes /></MemoryRouter>);
  return { port, client, db, user: userEvent.setup() };
}

const rowOf = async (name: string | RegExp) => within(await screen.findByRole('row', { name: new RegExp(name) }));
const press = async (user: ReturnType<typeof userEvent.setup>, captain: string, action: string) => user.click((await rowOf(captain)).getByRole('button', { name: new RegExp(action) }));
const dialog = async (name: string | RegExp) => within(await screen.findByRole('dialog', { name }));

afterEach(() => setBackendForTests(null));

it('shows 0, a missing rating and a missing balance as three different things', async () => {
  mount();
  expect((await rowOf('كابتن ثاني')).getByText('0/5')).toBeInTheDocument();
  expect((await rowOf('كابتن ثاني')).getByText('0.000 د.أ')).toBeInTheDocument();
  expect((await rowOf('كابتن ثالث')).getByText('لم يُقيَّم')).toBeInTheDocument();
});

it('filters by the reported availability apart from the account status', async () => {
  const { user } = mount();
  await rowOf('كابتن أول');
  await user.selectOptions(screen.getByRole('combobox', { name: 'فلترة حسب التوفر المعلن' }), 'unavailable');
  expect(screen.queryByText('كابتن أول')).not.toBeInTheDocument();
  await user.selectOptions(screen.getByRole('combobox', { name: 'فلترة حسب حالة الحساب' }), 'active');
  expect(screen.getByText('كابتن ثالث')).toBeInTheDocument();
  expect(screen.queryByText('كابتن ثاني')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'مسح الفلاتر' }));
  expect(screen.getByText('كابتن أول')).toBeInTheDocument();
});

it('keeps recharge and the map as explained placeholders that open nothing', async () => {
  const { user } = mount();
  const row = await rowOf('كابتن أول');
  const recharge = row.getByRole('button', { name: /شحن المحفظة/ });
  const map = row.getByRole('button', { name: /الموقع على الخريطة/ });
  expect(recharge).toHaveAttribute('aria-disabled', 'true');
  expect(map).toHaveAttribute('aria-disabled', 'true');
  expect(map).toHaveAccessibleName(/الخريطة الحية غير متاحة حالياً/);
  await user.click(recharge);
  await user.click(map);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('opens the drawer with the server values and says what has no source yet', async () => {
  const { user, port } = mount();
  await press(user, 'كابتن أول', 'عرض التفاصيل');
  const drawer = await dialog('كابتن أول');
  for (const text of ['KP-0001', 'captain.one', '0791234567', '24.500 د.أ', 'الحساب نشط', 'التوفر المعلن: متاح', 'الخريطة الحية غير متاحة حالياً.', 'تاريخ التسجيل']) expect(drawer.getByText(text)).toBeInTheDocument();
  expect(await drawer.findByText('مؤهل')).toBeInTheDocument();
  expect(drawer.getByText(/سجل التوصيلات المكتملة غير متاح بعد/)).toBeInTheDocument();
  expect(drawer.getByRole('button', { name: 'شحن المحفظة' })).toBeDisabled();
  expect(drawer.getByRole('textbox', { name: /ملاحظات إدارية/ })).toHaveValue('ملاحظة قديمة');
  expect(port.detail).toHaveBeenCalledWith('c-1');
  expect(document.querySelector('input[type="password"]')).toBeNull();
});

it('shows the server eligibility reasons, and a failed read as a failure with a retry', async () => {
  const eligibility = vi.fn()
    .mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } })
    .mockResolvedValue({ ok: true, value: { eligible: false, reasons: ['account_inactive'], checkedAt: 0 } });
  const { user } = mount({ eligibility });
  await press(user, 'كابتن ثاني', 'عرض التفاصيل');
  const drawer = await dialog('كابتن ثاني');
  await user.click(await drawer.findByRole('button', { name: 'إعادة المحاولة' }));
  expect(await drawer.findByText('غير مؤهل')).toBeInTheDocument();
  expect(drawer.queryByText('مؤهل')).not.toBeInTheDocument();
});

it('reports a missing Captain in Captain words and retries the detail', async () => {
  const detail = vi.fn().mockResolvedValueOnce({ ok: false, failure: { kind: 'not_found' } }).mockResolvedValue({ ok: true, value: ONE });
  const { user } = mount({ detail });
  await press(user, 'كابتن أول', 'عرض التفاصيل');
  expect(await screen.findByText('لم يعد حساب هذا الكابتن موجوداً.')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
  expect(await screen.findByText('الحساب نشط')).toBeInTheDocument();
});

it('ignores a detail that arrives after another Captain was opened', async () => {
  let late!: (v: unknown) => void;
  const detail = vi.fn((id: string) => (id === 'c-1' ? new Promise((resolve) => { late = resolve; }) : Promise.resolve({ ok: true, value: TWO })));
  const { user } = mount({ detail: detail as never });
  await press(user, 'كابتن أول', 'عرض التفاصيل');
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await press(user, 'كابتن ثاني', 'عرض التفاصيل');
  const drawer = await dialog('كابتن ثاني');
  await act(async () => late({ ok: true, value: ONE }));
  expect(drawer.getByText('captain.two')).toBeInTheDocument();
  expect(drawer.queryByText('captain.one')).not.toBeInTheDocument();
});

it('rates from the row after reading the saved notes, so they are kept', async () => {
  const { user, port } = mount();
  await press(user, 'كابتن أول', 'تقييم الكابتن');
  const form = await dialog(/تقييم كابتن أول/);
  await user.click(await form.findByRole('radio', { name: '0 من 5' }));
  await user.click(form.getByRole('button', { name: 'حفظ التقييم' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(port.setRating).toHaveBeenCalledWith('c-1', { rating: 0, notes: 'ملاحظة قديمة' }, expect.any(String));
  expect((await rowOf('كابتن أول')).getByText('0/5')).toBeInTheDocument();
});

it('rates from the drawer with two decimals and updates the drawer and the row', async () => {
  const { user, port } = mount();
  await press(user, 'كابتن ثالث', 'عرض التفاصيل');
  const drawer = await dialog('كابتن ثالث');
  const number = await drawer.findByRole('textbox', { name: /التقييم رقماً/ });
  await user.type(number, '4.255');
  await user.click(drawer.getByRole('button', { name: 'حفظ التقييم' }));
  expect(port.setRating).not.toHaveBeenCalled();
  await user.clear(number);
  await user.type(number, '4.25');
  await user.click(drawer.getByRole('button', { name: 'حفظ التقييم' }));
  await waitFor(() => expect(drawer.getAllByText('4.25/5')).toHaveLength(2)); // the detail row and the form
  await user.keyboard('{Escape}');
  expect((await rowOf('كابتن ثالث')).getByText('4.25/5')).toBeInTheDocument();
});

it('retries a rating whose answer was lost with the same key and body', async () => {
  const setRating = vi.fn().mockResolvedValueOnce(fail({ kind: 'network' })).mockResolvedValue({ ok: true, value: { ...ONE, rating: 5 }, replayed: true });
  const { user, port } = mount({ setRating });
  await press(user, 'كابتن أول', 'تقييم الكابتن');
  const form = await dialog(/تقييم كابتن أول/);
  await user.click(await form.findByRole('radio', { name: '5 من 5' }));
  await user.click(form.getByRole('button', { name: 'حفظ التقييم' }));
  const retry = await form.findByRole('button', { name: 'إعادة المحاولة' });
  expect(form.getByRole('radio', { name: '1 من 5' })).toBeDisabled();
  await user.click(retry);
  await waitFor(() => expect(setRating).toHaveBeenCalledTimes(2));
  expect(setRating.mock.calls[1]).toEqual(setRating.mock.calls[0]);
  await waitFor(() => expect(port.list).toHaveBeenCalledTimes(2)); // a replay may be old: read again
});

it('edits the profile, refreshes the table and the open drawer, and never sends a password', async () => {
  const { user, port } = mount();
  await press(user, 'كابتن أول', 'عرض التفاصيل');
  await user.click(await (await dialog('كابتن أول')).findByRole('button', { name: 'تعديل' }));
  const edit = await dialog('تعديل بيانات الكابتن');
  const name = await edit.findByRole('textbox', { name: /الاسم الكامل/ });
  await user.clear(name);
  await user.type(name, 'اسم جديد');
  await user.click(edit.getByRole('button', { name: 'حفظ' }));
  expect(await screen.findByRole('dialog', { name: 'اسم جديد' })).toBeInTheDocument();
  expect(port.updateProfile).toHaveBeenCalledWith('c-1', { fullName: 'اسم جديد', username: 'captain.one', phone: '0791234567' }, expect.any(String));
  await user.keyboard('{Escape}');
  expect((await rowOf('اسم جديد')).getByText('captain.one')).toBeInTheDocument();
});

it('checks the edit form first, and puts a taken username on its field', async () => {
  const updateProfile = vi.fn().mockResolvedValue(fail({ kind: 'username_unavailable' }));
  const { user } = mount({ updateProfile });
  await press(user, 'كابتن أول', 'تعديل البيانات');
  const edit = await dialog('تعديل بيانات الكابتن');
  const username = await edit.findByRole('textbox', { name: /اسم المستخدم/ });
  await user.clear(username);
  await user.type(username, 'cap-one');
  await user.click(edit.getByRole('button', { name: 'حفظ' }));
  expect(updateProfile).not.toHaveBeenCalled();
  await waitFor(() => expect(username).toHaveFocus());
  await user.clear(username);
  await user.type(username, 'captain.two');
  await user.click(edit.getByRole('button', { name: 'حفظ' }));
  await waitFor(() => expect(username).toHaveAttribute('aria-invalid', 'true'));
  expect(updateProfile).toHaveBeenCalledTimes(1);
});

it('resets the password of the named Captain, applies the policy and clears the field', async () => {
  const { user, port } = mount();
  await press(user, 'كابتن أول', 'تعديل البيانات');
  await user.click(await (await dialog('تعديل بيانات الكابتن')).findByRole('button', { name: 'إعادة تعيين كلمة المرور' }));
  const reset = await dialog('إعادة تعيين كلمة المرور');
  expect(reset.getByText('captain.one')).toBeInTheDocument();
  const field = reset.getByLabelText(/كلمة المرور الجديدة/);
  expect(field).toHaveValue('');
  await user.type(field, 'weakpassword');
  await user.click(reset.getByRole('button', { name: 'تعيين كلمة المرور' }));
  expect(port.resetPassword).not.toHaveBeenCalled();
  // Closing with Escape closes only the top dialog and forgets the typed value.
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'إعادة تعيين كلمة المرور' })).not.toBeInTheDocument());
  const edit = await dialog('تعديل بيانات الكابتن');
  await user.click(edit.getByRole('button', { name: 'إعادة تعيين كلمة المرور' }));
  const again = await dialog('إعادة تعيين كلمة المرور');
  expect(again.getByLabelText(/كلمة المرور الجديدة/)).toHaveValue('');
  await user.type(again.getByLabelText(/كلمة المرور الجديدة/), 'SilverLantern73_');
  await user.click(again.getByRole('button', { name: 'تعيين كلمة المرور' }));
  expect(await again.findByText(/انتهت 3 جلسة/)).toBeInTheDocument();
  expect(port.resetPassword).toHaveBeenCalledWith('c-1', 'SilverLantern73_', expect.any(String));
  expect(document.body.innerHTML).not.toContain('SilverLantern73_');
});

it('suspends after a confirmation that names the Captain, and leaves the availability alone', async () => {
  const { user, port } = mount();
  await press(user, 'كابتن أول', 'عرض التفاصيل');
  const drawer = await dialog('كابتن أول');
  await drawer.findByText('مؤهل');
  await user.click(drawer.getByRole('switch', { name: /حساب الكابتن مفعّل/ }));
  const confirm = await dialog('إيقاف حساب الكابتن؟');
  expect(confirm.getByText('captain.one')).toBeInTheDocument();
  expect(port.setAccountActive).not.toHaveBeenCalled();
  await user.click(confirm.getByRole('button', { name: 'إيقاف الحساب' }));
  expect(await drawer.findByText('موقوف الدخول')).toBeInTheDocument();
  expect(drawer.getByText('التوفر المعلن: متاح')).toBeInTheDocument();
  expect(await drawer.findByText('غير مؤهل')).toBeInTheDocument(); // read again from the server
  expect(port.setAccountActive).toHaveBeenCalledWith('c-1', false, expect.any(String));
});

it('keeps the account active when the server refuses during an active delivery', async () => {
  const { user } = mount({ setAccountActive: vi.fn().mockResolvedValue(fail({ kind: 'active_delivery' })) });
  await press(user, 'كابتن أول', 'إيقاف الحساب');
  const confirm = await dialog('إيقاف حساب الكابتن؟');
  await user.click(confirm.getByRole('button', { name: 'إيقاف الحساب' }));
  expect(await confirm.findByRole('alert')).toHaveTextContent(/توصيل/);
  await user.click(confirm.getByRole('button', { name: 'تراجع' }));
  expect((await rowOf('كابتن أول')).getByText('نشط')).toBeInTheDocument();
});

it('reactivates a suspended Captain', async () => {
  const { user, port } = mount();
  await press(user, 'كابتن ثاني', 'تفعيل الحساب');
  await user.click((await dialog('تفعيل حساب الكابتن؟')).getByRole('button', { name: 'تفعيل الحساب' }));
  await waitFor(() => expect(port.setAccountActive).toHaveBeenCalledWith('c-2', true, expect.any(String)));
  const row = await rowOf('كابتن ثاني');
  expect(await row.findByText('نشط')).toBeInTheDocument();
  expect(row.getByText('غير متاح')).toBeInTheDocument();
});

it('sends one request for a double click while it is pending', async () => {
  const setAccountActive = vi.fn(() => new Promise<never>(() => {}));
  const { user } = mount({ setAccountActive });
  await press(user, 'كابتن أول', 'إيقاف الحساب');
  await user.dblClick((await dialog('إيقاف حساب الكابتن؟')).getByRole('button', { name: 'إيقاف الحساب' }));
  expect(setAccountActive).toHaveBeenCalledTimes(1);
});

it.each(['rating', 'status', 'profile'] as const)('ends the session when the server refuses it during a %s write', async (what) => {
  const ended = vi.fn().mockResolvedValue(fail({ kind: 'session' }));
  const { user, client } = mount({ setRating: ended, setAccountActive: ended, updateProfile: ended });
  if (what === 'rating') {
    await press(user, 'كابتن أول', 'تقييم الكابتن');
    await user.click(await (await dialog(/تقييم كابتن أول/)).findByRole('button', { name: 'حفظ التقييم' }));
  } else if (what === 'status') {
    await press(user, 'كابتن أول', 'إيقاف الحساب');
    await user.click((await dialog('إيقاف حساب الكابتن؟')).getByRole('button', { name: 'إيقاف الحساب' }));
  } else {
    await press(user, 'كابتن أول', 'تعديل البيانات');
    await user.click(await (await dialog('تعديل بيانات الكابتن')).findByRole('button', { name: 'حفظ' }));
  }
  await waitFor(() => expect(client.signOut).toHaveBeenCalled());
  expect(await screen.findByRole('button', { name: /تسجيل الدخول|دخول/ })).toBeInTheDocument();
});
