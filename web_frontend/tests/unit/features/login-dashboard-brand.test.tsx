// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useAppStore } from '@/app/state';
import { useSession } from '@/app/session';
import { LoginPage } from '@/features/auth/LoginPage';
import { DemoLoginPage } from '@/features/auth/DemoLoginPage';
import { setBackendForTests } from '@/app/backend';
import { fakeSession, wiring } from './backendFakes';
import { DashboardPage } from '@/features/admin/dashboard/DashboardPage';
import { scheduledForToday } from '@/application/dashboard';

describe('login brand copy and car', () => {
  // The real /login shows its form only with an API configured (since 2026-12-07); a signed-out fake keeps the form check meaningful.
  beforeEach(() => { useSession.getState().signOut(); setBackendForTests(wiring({ client: fakeSession(null) })); });
  afterEach(() => setBackendForTests(null));

<<<<<<< HEAD
  it('shows «Delivery» under the logo and the unvocalized tagline; «Shaheem» and the old line are gone', () => {
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    expect(screen.getAllByText('Delivery').length).toBeGreaterThan(0); // shown in capitals via CSS
    expect(screen.queryByText(/Shaheem/)).not.toBeInTheDocument(); // owner 2026-12-03: «Shaheem» removed from the title
=======
  // Owner decision 2026-12-08 (D-A108): «DELIVERY» under the SHAHM logo, then the unvocalized tagline,
  // on both the real (/login) and demo (/demo/login) entries, in the desktop panel and the phone header.
  it.each([['/login', LoginPage], ['/demo/login', DemoLoginPage]] as const)('%s shows «DELIVERY» under the logo and the unvocalized tagline', async (_path, Page) => {
    render(<MemoryRouter><Page /></MemoryRouter>);
    const titles = screen.getAllByText('Delivery'); // shown in capitals by CSS
    expect(titles).toHaveLength(2); // desktop panel + phone header
    for (const t of titles) {
      expect(t).toHaveAttribute('lang', 'en');
      expect(t).toHaveAttribute('dir', 'ltr');
      expect(t).toHaveClass('uppercase', 'text-secondary');
      // Directly beneath the logo: the title follows the logo image in the same lockup.
      expect(t.previousElementSibling).toHaveAttribute('alt', 'شهم — SHAHM');
    }
    expect(screen.queryByText(/Shaheem Delivery|شهم درايف/)).not.toBeInTheDocument();
>>>>>>> origin/merge/yousef-omar
    const taglines = screen.getAllByText('نوصلها بشهامة ونحفظها بأمانة');
    expect(taglines).toHaveLength(2);
    // No Arabic tashkeel anywhere in the rendered tagline (U+064B–U+0652, incl. shadda and sukun).
    for (const t of taglines) {
      expect(t.textContent).not.toMatch(/[\u064B-\u0652]/);
      expect(t).toHaveClass('text-secondary');
    }
    expect(screen.queryByText(/منصة تشغيل التوصيل للأعمال/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'تسجيل الدخول' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'دخول' })).toBeInTheDocument();
  });

  it('keeps the original driving SHAHM car (decorative, behind the copy) and no framed photo', () => {
    const { container } = render(<MemoryRouter><LoginPage /></MemoryRouter>);
    const lane = container.querySelector('.shahm-car-lane');
    expect(lane).toHaveAttribute('aria-hidden', 'true');
    expect(lane?.querySelector('.shahm-car-run img.shahm-car')).toHaveAttribute('src', '/brand/shahm-car.png');
    expect(container.querySelector('img[src="/brand/shahm-login-car.jpg"]')).toBeNull();
    expect(container.querySelector('figure')).toBeNull();
  });
});

describe('Admin dashboard «الطلبات المؤجلة اليوم»', () => {
  const NOW = Date.UTC(2026, 10, 18, 7, 0); // 10:00 Amman
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    useAppStore.getState().resetDemo();
    useSession.getState().signIn({ role: 'admin', id: 'admin' });
  });
  afterEach(() => vi.useRealTimers());

  const value = () => screen.getByText('الطلبات المؤجلة اليوم').nextSibling?.textContent;

  it('shows the application count and follows creation and cancellation', () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    const before = scheduledForToday(useAppStore.getState().orders, NOW);
    expect(value()).toBe(String(before));

    let id = '';
    act(() => {
      const r = useAppStore.getState().createOrder('m-sanabel', { areaId: 'a-khalda', requestType: 'scheduled', scheduledPickupAt: Date.UTC(2026, 10, 18, 12, 0) });
      if (!r.ok) throw new Error(r.error);
      id = r.value.id;
    });
    expect(value()).toBe(String(before + 1));

    act(() => {
      const r = useAppStore.getState().createOrder('m-sanabel', { areaId: 'a-khalda', requestType: 'scheduled', scheduledPickupAt: Date.UTC(2026, 10, 19, 12, 0) });
      if (!r.ok) throw new Error(r.error);
    });
    expect(value()).toBe(String(before + 1)); // tomorrow's pickup does not count

    act(() => {
      const r = useAppStore.getState().cancelOrder(id, 'اختبار');
      if (!r.ok) throw new Error(r.error);
    });
    expect(value()).toBe(String(before));
  });

  it('keeps the cleaned-up dashboard: no chart, broadcast banner, alerts or availability sections', () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>);
    for (const gone of [/آخر 7 أيام/, /التنبيهات التشغيلية/, /توفر الكباتن/]) expect(screen.queryByText(gone)).not.toBeInTheDocument();
<<<<<<< HEAD
    // D-A103: the Captain quick action opens the registration review; there is no direct «إضافة كابتن».
    for (const action of ['طلب كابتن خارجي', 'إضافة تاجر', 'طلبات تسجيل الكباتن']) expect(screen.getByRole('link', { name: action })).toBeInTheDocument();
    // Owner 2026-12-08: «توزيع يدوي» is no longer a Dashboard quick action.
    expect(screen.queryByRole('link', { name: 'توزيع يدوي' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'طلبات تسجيل الكباتن' })).toHaveAttribute('href', '/admin/captain-registrations');
=======
    // D-A103: there is no direct «إضافة كابتن». Since 2026-12-07 this demo dashboard no longer links to
    // the real registration queue; that link lives only in the real Admin navigation.
    for (const action of ['إضافة تاجر', 'توزيع يدوي']) expect(screen.getByRole('link', { name: action })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'طلبات تسجيل الكباتن' })).not.toBeInTheDocument();
    expect([...document.querySelectorAll('a')].filter((a) => /^\/admin(\/|$)/.test(a.getAttribute('href') ?? ''))).toEqual([]);
>>>>>>> origin/merge/yousef-omar
    expect(screen.queryByRole('link', { name: 'إضافة كابتن' })).not.toBeInTheDocument();
  });
});
