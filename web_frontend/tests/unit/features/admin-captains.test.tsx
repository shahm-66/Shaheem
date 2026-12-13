// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '@/app/App';
import { setBackendForTests } from '@/app/backend';
import type { AdminCaptainRowView, AdminCaptainsPort } from '@/application/adminCaptains';
import { ADMIN_USER, fakeSession, tablePage, wiring } from './backendFakes';

const captains: AdminCaptainRowView[] = [
  { userId: 'c-1', captainNumber: 'KP-0001', username: 'captain.one', fullName: 'كابتن أول', phone: '0791234567', active: true, available: true, balanceExact: '24500', allowsNewWork: true, rating: 4.5 },
  { userId: 'c-2', captainNumber: 'KP-12345', username: 'captain.two', fullName: 'كابتن ثاني', phone: '0791234568', active: false, available: false, balanceExact: null, allowsNewWork: false, rating: null },
];

function mount(list: AdminCaptainsPort['list']) {
  const backend = wiring({ client: fakeSession(ADMIN_USER) });
  backend.adminCaptains = { ...backend.adminCaptains, list };
  setBackendForTests(backend);
  render(<MemoryRouter initialEntries={['/admin/captains']}><AppRoutes /></MemoryRouter>);
}

afterEach(() => setBackendForTests(null));

it('shows the live Captain table and lets the Admin search and filter returned accounts', async () => {
  const user = userEvent.setup();
  const list = vi.fn<AdminCaptainsPort['list']>(async ({ q, status, page }) => {
    const matching = captains.filter((c) => (!q || c.phone.includes(q)) && (!status || c.active === (status === 'active')));
    return { ok: true, value: tablePage(matching, page) };
  });
  mount(list);
  expect(await screen.findByRole('heading', { name: 'قائمة الكباتن' })).toBeInTheDocument();
  const nav = within(screen.getByTestId('shell-sidebar')).getByRole('navigation');
  expect(within(nav).getByRole('link', { name: 'قائمة الكباتن' })).toHaveAttribute('aria-current', 'page');
  const table = within(await screen.findByRole('table'));
  const row = table.getByRole('row', { name: /كابتن أول/ });
  expect(within(row).getByText('متاح')).toBeInTheDocument();
  expect(within(row).getByText('24.500 د.أ')).toBeInTheDocument();
  const search = screen.getByRole('searchbox', { name: 'بحث عن كابتن' });
  await user.type(search, '0791234568');
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ q: '0791234568', page: 1 }), expect.any(AbortSignal)));
  expect(await screen.findByText('كابتن ثاني')).toBeInTheDocument();
  expect(screen.queryByText('كابتن أول')).not.toBeInTheDocument();
  await user.selectOptions(screen.getByRole('combobox', { name: 'فلترة حسب حالة الحساب' }), 'active');
  expect(await screen.findByText('لا توجد نتائج مطابقة')).toBeInTheDocument();
  await user.clear(search);
  expect(await screen.findByText('كابتن أول')).toBeInTheDocument();
  expect(screen.queryByText('كابتن ثاني')).not.toBeInTheDocument();
});

it('distinguishes a failed list read from a successful empty list after retry', async () => {
  const list = vi.fn<AdminCaptainsPort['list']>()
    .mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } })
    .mockResolvedValueOnce({ ok: true, value: tablePage([]) });
  mount(list);
  expect(await screen.findByText('تعذّر تحميل قائمة الكباتن')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
  expect(await screen.findByText('لا يوجد كباتن بعد')).toBeInTheDocument();
  expect(list).toHaveBeenCalledTimes(2);
});

it('loads only the selected page and displays the server returned count', async () => {
  const list = vi.fn<AdminCaptainsPort['list']>(async ({ page }) => ({
    ok: true, value: tablePage([captains[page - 1]], page, 12),
  }));
  mount(list);
  expect(await screen.findByText('1 من 12 كابتن')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'صفحة 2' }));
  expect(await screen.findByText('كابتن ثاني')).toBeInTheDocument();
  expect(screen.queryByText('كابتن أول')).not.toBeInTheDocument();
  expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }), expect.any(AbortSignal));
});

it('puts the permanent number first and the declared availability before the account status', async () => {
  const list = vi.fn<AdminCaptainsPort['list']>(async ({ page }) => ({ ok: true, value: tablePage(captains, page) }));
  mount(list);
  const table = within(await screen.findByRole('table'));
  const headers = table.getAllByRole('columnheader').map((h) => h.textContent);
  expect(headers[0]).toBe('رقم الكابتن');
  expect(headers.indexOf('التوفر المعلن')).toBe(headers.indexOf('حالة الحساب') - 1);
  for (const c of captains) {
    const cells = within(table.getByRole('row', { name: new RegExp(c.fullName) })).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent(c.captainNumber);
    expect(within(cells[0]).getByText(c.captainNumber)).toHaveAttribute('dir', 'ltr');
    expect(cells[headers.indexOf('التوفر المعلن')]).toHaveTextContent(c.available ? 'متاح' : 'غير متاح');
    expect(cells[headers.indexOf('حالة الحساب')]).toHaveTextContent(c.active ? 'نشط' : 'موقوف الدخول');
  }
  const filters = screen.getAllByRole('combobox').map((f) => f.getAttribute('aria-label'));
  expect(filters).toEqual(['فلترة حسب التوفر المعلن', 'فلترة حسب حالة الحساب']);
  // The typed code goes to the server as it is; matching it is the server's job.
  await userEvent.type(screen.getByRole('searchbox', { name: 'بحث عن كابتن' }), 'kp-0001');
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'kp-0001', page: 1 }), expect.any(AbortSignal)));
});
