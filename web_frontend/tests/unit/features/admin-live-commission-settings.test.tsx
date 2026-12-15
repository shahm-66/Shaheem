// @vitest-environment jsdom
// Real Admin settings (`/admin/settings`) with the read-only «إعدادات العمولة» card (commission
// settings review, 2026-12-09): unavailable status, one fixed example at the default rate, no
// editable finance control, sign-out unchanged, and the demo's editable rate kept where it is.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { setBackendForTests, type BackendSession } from '@/app/backend';
import { useSession } from '@/app/session';
import { useAppStore } from '@/app/state';
import { AppRoutes } from '@/app/App';
import { DEFAULT_COMMISSION_BP } from '@/domain/commission';
import { clearAdminSignOut } from '@/features/auth/backendSignIn';
import { COMMISSION_EDIT_UNAVAILABLE, COMMISSION_EXAMPLE_FEE_FILS } from '@/features/admin/live/LiveCommissionSettingsSection';
import { ADMIN_USER, fakeSession, wiring } from './backendFakes';
import { preloadDemoChunk } from './demoChunk';

// Demo routes load lazily: load the demo chunk once, with its own budget (F5).
preloadDemoChunk();

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function mount(path: string, client: BackendSession | null) {
  setBackendForTests(client && wiring({ client }));
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <Where />
    </MemoryRouter>,
  );
}

/** The settings Card whose heading is «إعدادات العمولة». */
async function commissionCard() {
  const heading = await screen.findByRole('heading', { level: 2, name: 'إعدادات العمولة' });
  return heading.closest('.rounded-2xl') as HTMLElement;
}

beforeEach(() => {
  useAppStore.getState().resetDemo();
  useSession.getState().signOut();
});
afterEach(() => {
  setBackendForTests(null);
  clearAdminSignOut();
});

describe('real Admin settings: commission card', () => {
  it('sits between the account and sign-out sections of the guarded page', async () => {
    mount('/admin/settings', fakeSession(ADMIN_USER));
    await screen.findByRole('heading', { level: 1, name: 'الإعدادات' });
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['الحساب', 'إعدادات العمولة', 'تسجيل الخروج']);
  });

  it('shows the unavailable status and only the fixed example at the default rate', async () => {
    expect(COMMISSION_EXAMPLE_FEE_FILS).toBe(2_500);
    expect(DEFAULT_COMMISSION_BP).toBe(2_000);
    mount('/admin/settings', fakeSession(ADMIN_USER));
    const card = await commissionCard();
    expect(within(card).getByText(COMMISSION_EDIT_UNAVAILABLE)).toBeInTheDocument();
    expect(card).toHaveTextContent('ليست النسبة المطبّقة في الخادم');
    expect(card).toHaveTextContent('لا تُنشئ أي خصم أو أرباح');
    const values = (label: string) => within(card).getByText(label).closest('div')!.parentElement!.querySelector('[dir="ltr"]')!.textContent;
    expect(values('رسوم التوصيل')).toBe('2.500 د.أ');
    expect(values('النسبة الافتراضية للمعاينة')).toBe('20%');
    expect(values('عمولة المثال')).toBe('0.500 د.أ');
    // All three rows are marked read-only.
    expect(within(card).getAllByLabelText('للعرض فقط')).toHaveLength(3);
  });

  it('has no editable finance control: no input, no switch, no button, nothing focusable', async () => {
    mount('/admin/settings', fakeSession(ADMIN_USER));
    const card = await commissionCard();
    expect(within(card).queryAllByRole('textbox')).toHaveLength(0);
    expect(within(card).queryAllByRole('spinbutton')).toHaveLength(0);
    expect(within(card).queryAllByRole('switch')).toHaveLength(0);
    expect(within(card).queryAllByRole('button')).toHaveLength(0);
    expect(card.querySelectorAll('input, select, textarea, button, a[href], [tabindex]')).toHaveLength(0);
    // The page's only button is still sign-out; there is no save.
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toContain('تسجيل الخروج');
    expect(screen.queryByRole('button', { name: 'حفظ' })).not.toBeInTheDocument();
  });

  it('keyboard: Tab passes over the card and reaches sign-out, which still asks and signs out', async () => {
    const client = fakeSession(ADMIN_USER);
    mount('/admin/settings', client);
    const card = await commissionCard();
    const user = userEvent.setup();
    const signOut = screen.getAllByRole('button', { name: 'تسجيل الخروج' }).at(-1)!;
    for (let i = 0; i < 60 && document.activeElement !== signOut; i += 1) {
      await user.tab();
      expect(card.contains(document.activeElement)).toBe(false);
    }
    expect(signOut).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.click(within(screen.getByRole('dialog', { name: 'تأكيد تسجيل الخروج' })).getByRole('button', { name: 'تسجيل الخروج' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/login'));
    expect(client.signOut).toHaveBeenCalledTimes(1);
  });

  it('the demo settings keep the editable rate and its preview', async () => {
    useSession.getState().signIn({ role: 'admin', id: 'admin' });
    mount('/demo/admin/settings', null);
    const card = await commissionCard();
    expect(within(card).getByLabelText('نسبة العمولة (%)')).toHaveValue('20');
    expect(within(card).getByRole('button', { name: 'حفظ' })).toBeInTheDocument();
    expect(within(card).queryByText(COMMISSION_EDIT_UNAVAILABLE)).not.toBeInTheDocument();
  });
});
