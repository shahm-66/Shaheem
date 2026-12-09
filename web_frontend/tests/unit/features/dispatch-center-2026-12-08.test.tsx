// @vitest-environment jsdom
// D-A111 (Omar's owner spec 2026-12-08): demo Distribution Center layout only — three columns, no KPI cards or explanations.
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { useAppStore } from '@/app/state';
import { useSession } from '@/app/session';
import { DispatchPage } from '@/features/admin/dispatch/DispatchPage';
import { ORDER_GROUP_LABEL } from '@/domain/orderStatus';

const SECTIONS = ['العروض القائمة', 'الطلبات المؤجلة', 'بحاجة لتدخل الإدارة'];
const mount = () => render(<MemoryRouter><DispatchPage /></MemoryRouter>);

beforeEach(() => {
  useAppStore.getState().resetDemo();
  useSession.getState().signIn({ role: 'admin', id: 'admin' });
});

describe('Distribution Center layout', () => {
  it('shows exactly the three operational columns, in order, under the page title only', () => {
    mount();
    expect(screen.getByRole('heading', { level: 1, name: 'مركز التوزيع' })).toBeInTheDocument();
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(SECTIONS);
    for (const title of SECTIONS) expect(within(screen.getByRole('region', { name: title })).getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
  });

  it('drops the KPI cards and the static explanations', () => {
    mount();
    expect(screen.queryByText(ORDER_GROUP_LABEL.active)).not.toBeInTheDocument();
    for (const gone of [/جولات تلقائية/, /الجولة 1:/, /طابور الطلبات، الجولات القائمة/, /لا تُعرض تلقائياً على الكباتن/, /انتهت جولات التوزيع دون قبول/, /البداية 3 كم/]) {
      expect(screen.queryByText(gone)).not.toBeInTheDocument();
    }
  });

  it('keeps the Admin actions on the orders that need them', async () => {
    mount();
    const needsAdmin = screen.getByRole('region', { name: 'بحاجة لتدخل الإدارة' });
    expect(within(needsAdmin).getAllByRole('button', { name: 'إسناد خاص' }).length).toBeGreaterThan(0);
    expect(within(needsAdmin).getByText(/^السبب:/)).toBeInTheDocument();
    await userEvent.click(within(needsAdmin).getAllByRole('button', { name: 'إسناد خاص' })[0]);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('a scheduled order lands in «الطلبات المؤجلة» with its WhatsApp copy and commitment actions', () => {
    const r = useAppStore.getState().createOrder('m-sanabel', { areaId: 'a-khalda', requestType: 'scheduled', scheduledPickupAt: Date.now() + 86_400_000 });
    if (!r.ok) throw new Error(r.error);
    mount();
    const scheduled = screen.getByRole('region', { name: 'الطلبات المؤجلة' });
    expect(within(scheduled).getByText(r.value.reference)).toBeInTheDocument();
    expect(within(scheduled).getByRole('button', { name: 'نسخ رسالة واتساب' })).toBeInTheDocument();
    expect(within(scheduled).getByRole('button', { name: 'تأكيد التزام كابتن' })).toBeInTheDocument();
  });

  it('publishing a queued order moves it to «العروض القائمة» with its live round', async () => {
    mount();
    const needsAdmin = screen.getByRole('region', { name: 'بحاجة لتدخل الإدارة' });
    const before = within(needsAdmin).getAllByRole('listitem').length;
    await userEvent.click(within(needsAdmin).getAllByRole('button', { name: 'نشر للعموم' })[0]);
    const offers = screen.getByRole('region', { name: 'العروض القائمة' });
    expect(within(offers).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(within(offers).getByText(/^الجولة \d من \d$/)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'بحاجة لتدخل الإدارة' })).queryAllByRole('listitem').length).toBe(before - 1);
  });

  it('shows one-line empty states when there are no orders', () => {
    useAppStore.setState({ orders: [] });
    mount();
    expect(screen.getByText('لا توجد عروض قائمة حالياً')).toBeInTheDocument();
    expect(screen.getByText('لا توجد طلبات مؤجلة حالياً')).toBeInTheDocument();
    expect(screen.getByText('لا توجد طلبات بحاجة لتدخل الإدارة حالياً')).toBeInTheDocument();
    for (const title of SECTIONS) expect(within(screen.getByRole('region', { name: title })).getByText('0')).toBeInTheDocument();
  });
});
