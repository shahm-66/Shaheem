// @vitest-environment jsdom
// Real Admin settings (`/admin/settings`): the «إعدادات العمولة» card edits the server's one global
// commission rate (read, validation, confirm, one submission, stale and lost answers, audit history)
// and sits beside an unchanged sign-out. The demo keeps its own editable rate.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { setBackendForTests, type BackendSession } from '@/app/backend';
import { useSession } from '@/app/session';
import { useAppStore } from '@/app/state';
import { AppRoutes } from '@/app/App';
import type { AdminCommissionPort, CommissionRateView } from '@/application/adminCommission';
import type { AdminWrite } from '@/application/adminMerchants';
import { Toaster } from '@/shared/components/toast';
import { COMMISSION_RATE_ERROR } from '@/domain/commission';
import { clearAdminSignOut } from '@/features/auth/backendSignIn';
import { COMMISSION_RATE_STALE, COMMISSION_RATE_UNCHANGED } from '@/features/admin/live/LiveCommissionSettingsSection';
import { OUTCOME_UNKNOWN } from '@/features/admin/live/merchants/messages';
import { ADMIN_USER, MERCHANT_USER, fakeSession, wiring } from './backendFakes';

const V1 = '2026-12-12T08:00:00.000001+00:00';
const V2 = '2026-12-12T09:00:00.000002+00:00';

/** A server holding one rate: a guarded change moves it and records history, like the API. */
function fakeCommission(over: Partial<AdminCommissionPort> = {}) {
  let rate: CommissionRateView = { rateBp: 2000, updatedAt: V1 };
  const changes = [{ changedAt: Date.parse(V1), previousBp: 1500, nextBp: 2000, adminUserId: 'u-9', adminName: 'سارة المديرة' }];
  return {
    set: (next: CommissionRateView) => { rate = next; },
    rate: vi.fn(over.rate ?? (async () => ({ ok: true as const, value: rate }))),
    history: vi.fn(over.history ?? (async () => ({ ok: true as const, value: [...changes] }))),
    changeRate: vi.fn(over.changeRate ?? (async (draft): Promise<AdminWrite<CommissionRateView>> => {
      if (draft.expectedUpdatedAt !== rate.updatedAt) return { ok: false, failure: { kind: 'stale' } };
      changes.unshift({ changedAt: Date.parse(V2), previousBp: rate.rateBp, nextBp: draft.rateBp, adminUserId: 'u-1', adminName: 'مدير' });
      rate = { rateBp: draft.rateBp, updatedAt: V2 };
      return { ok: true, value: rate, replayed: false };
    })),
  };
}

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function mount(path: string, client: BackendSession | null, adminCommission: AdminCommissionPort = fakeCommission()) {
  setBackendForTests(client && wiring({ client, adminCommission }));
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <Where />
      <Toaster />
    </MemoryRouter>,
  );
}

/** The settings Card whose heading is «إعدادات العمولة». */
async function commissionCard() {
  const heading = await screen.findByRole('heading', { level: 2, name: 'إعدادات العمولة' });
  return heading.closest('.rounded-2xl') as HTMLElement;
}

async function openEditor(port = fakeCommission(), client = fakeSession(ADMIN_USER)) {
  mount('/admin/settings', client, port);
  const card = await commissionCard();
  const input = await within(card).findByRole('textbox', { name: 'النسبة الجديدة من رسوم التوصيل (%)' });
  const user = userEvent.setup();
  return {
    port, client, card, input, user,
    current: () => within(card).getByTestId('current-commission-rate').textContent,
    save: () => user.click(within(card).getByRole('button', { name: 'حفظ' })),
    type: async (text: string) => { await user.clear(input); if (text) await user.type(input, text); },
    dialog: () => screen.getByRole('dialog', { name: 'تغيير نسبة العمولة؟' }),
    confirm: () => user.click(within(screen.getByRole('dialog', { name: 'تغيير نسبة العمولة؟' })).getByRole('button', { name: 'تأكيد التغيير' })),
  };
}

beforeEach(() => {
  useAppStore.getState().resetDemo();
  useSession.getState().signOut();
});
afterEach(() => {
  setBackendForTests(null);
  clearAdminSignOut();
});

describe('real Admin settings: commission rate', () => {
  it('sits between the account and sign-out sections and shows the server rate and history', async () => {
    const { card, input, current } = await openEditor();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['الحساب', 'إعدادات العمولة', 'تسجيل الخروج']);
    expect(current()).toBe('20%');
    expect(input).toHaveValue('20');
    const row = await within(card).findByRole('listitem');
    expect(row).toHaveTextContent('من 15% إلى 20%');
    expect(row).toHaveTextContent('سارة المديرة');
    expect(row).toHaveTextContent('2026');
  });

  it('saves after confirmation, then shows the new rate, the success message and the new history row', async () => {
    const { port, card, input, type, save, dialog, confirm, current } = await openEditor();
    await type('25.5');
    await save();
    expect(port.changeRate).not.toHaveBeenCalled();
    expect(dialog()).toHaveTextContent('من 20% إلى 25.5%');
    await confirm();
    expect(port.changeRate).toHaveBeenCalledExactlyOnceWith({ rateBp: 2550, expectedUpdatedAt: V1 }, expect.stringMatching(/^[0-9a-f-]{36}$/));
    await waitFor(() => expect(current()).toBe('25.5%'));
    expect(input).toHaveValue('25.5');
    expect(await screen.findByText('أصبحت نسبة العمولة 25.5%')).toBeInTheDocument();
    await waitFor(() => expect(within(card).getAllByRole('listitem')[0]).toHaveTextContent('من 20% إلى 25.5%'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each(['', 'abc', '-5', '100.01', '12.345', 'NaN', 'Infinity', '1e1'])('refuses «%s» beside the field and sends nothing', async (text) => {
    const { port, input, type, save } = await openEditor();
    await type(text);
    await save();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription(COMMISSION_RATE_ERROR);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(port.changeRate).not.toHaveBeenCalled();
  });

  it('refuses the current rate, and cancel restores it and clears the error', async () => {
    const { card, port, input, type, save, user } = await openEditor();
    const cancel = within(card).getByRole('button', { name: 'إلغاء' });
    expect(cancel).toBeDisabled();
    await save();
    expect(input).toHaveAccessibleDescription(COMMISSION_RATE_UNCHANGED);
    await type('30');
    await user.click(cancel);
    expect(input).toHaveValue('20');
    expect(input).toHaveAttribute('aria-invalid', 'false');
    expect(port.changeRate).not.toHaveBeenCalled();
  });

  it('backing out of the confirmation sends nothing and keeps the typed value', async () => {
    const { port, input, type, save, user, dialog } = await openEditor();
    await type('30');
    await save();
    await user.click(within(dialog()).getByRole('button', { name: 'تراجع' }));
    expect(port.changeRate).not.toHaveBeenCalled();
    expect(input).toHaveValue('30');
  });

  it('sends one request while a save is running', async () => {
    let finish!: (out: AdminWrite<CommissionRateView>) => void;
    const port = fakeCommission({ changeRate: () => new Promise((resolve) => { finish = resolve; }) });
    const { type, save, dialog, confirm, user } = await openEditor(port);
    await type('30');
    await save();
    await confirm();
    for (const button of within(dialog()).getAllByRole('button', { name: /تأكيد التغيير|تراجع/ })) {
      expect(button).toBeDisabled();
      await user.click(button);
    }
    expect(port.changeRate).toHaveBeenCalledTimes(1);
    finish({ ok: true, value: { rateBp: 3000, updatedAt: V2 }, replayed: false });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('a lost answer keeps the dialog open and the retry sends the same key and body', async () => {
    const port = fakeCommission();
    port.changeRate.mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } });
    const { type, save, dialog, confirm, current } = await openEditor(port);
    await type('30');
    await save();
    await confirm();
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(OUTCOME_UNKNOWN);
    expect(current()).toBe('20%');
    await confirm();
    await waitFor(() => expect(current()).toBe('30%'));
    expect(port.changeRate.mock.calls[1]).toEqual(port.changeRate.mock.calls[0]);
  });

  it('closing after a lost answer reads the rate again', async () => {
    const port = fakeCommission({ changeRate: async () => ({ ok: false, failure: { kind: 'network' } }) });
    const { type, save, dialog, confirm, current, user } = await openEditor(port);
    await type('30');
    await save();
    await confirm();
    await within(dialog()).findByRole('alert');
    port.set({ rateBp: 3000, updatedAt: V2 });
    await user.click(within(dialog()).getByRole('button', { name: 'تراجع' }));
    await waitFor(() => expect(current()).toBe('30%'));
  });

  it('another Admin changed the rate first: explains it at the field, reloads and keeps the typed value', async () => {
    const { port, input, type, save, confirm, current } = await openEditor();
    await type('30');
    port.set({ rateBp: 1800, updatedAt: V2 });
    await save();
    await confirm();
    await waitFor(() => expect(current()).toBe('18%'));
    expect(input).toHaveAccessibleDescription(COMMISSION_RATE_STALE);
    expect(input).toHaveValue('30');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await save();
    await confirm();
    await waitFor(() => expect(current()).toBe('30%'));
    expect(port.changeRate).toHaveBeenLastCalledWith({ rateBp: 3000, expectedUpdatedAt: V2 }, expect.any(String));
  });

  it('a server refusal of the value is shown at the field, and a refused role in the dialog', async () => {
    const port = fakeCommission();
    port.changeRate.mockResolvedValueOnce({ ok: false, failure: { kind: 'invalid', fields: { commissionRateBps: 'commission_rate_out_of_range' } } });
    port.changeRate.mockResolvedValueOnce({ ok: false, failure: { kind: 'forbidden' } });
    const { input, type, save, confirm, dialog, current } = await openEditor(port);
    await type('30');
    await save();
    await confirm();
    await waitFor(() => expect(input).toHaveAccessibleDescription(COMMISSION_RATE_ERROR));
    await save();
    await confirm();
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('لا يملك صلاحية إدارة العمولة');
    expect(current()).toBe('20%');
  });

  it('a failed read offers a retry and never shows a rate or an editor', async () => {
    const port = fakeCommission();
    port.rate.mockResolvedValueOnce({ ok: false, failure: { kind: 'unavailable' } });
    mount('/admin/settings', fakeSession(ADMIN_USER), port);
    const card = await commissionCard();
    const alert = await within(card).findByRole('alert');
    expect(within(card).queryByTestId('current-commission-rate')).not.toBeInTheDocument();
    expect(within(card).queryByRole('textbox')).not.toBeInTheDocument();
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await within(card).findByTestId('current-commission-rate')).toHaveTextContent('20%');
  });

  it('a failed history leaves the editor usable; an empty one says so', async () => {
    const port = fakeCommission();
    port.history.mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } });
    port.history.mockResolvedValueOnce({ ok: true, value: [] });
    const { card, user } = await openEditor(port);
    await user.click(within(await within(card).findByRole('alert')).getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await within(card).findByText('لا توجد تغييرات بعد')).toBeInTheDocument();
  });

  it.each([['nobody', null], ['a Merchant', MERCHANT_USER]])('%s never reaches the setting', async (_who, who) => {
    const port = fakeCommission();
    mount('/admin/settings', fakeSession(who), port);
    await waitFor(() => expect(screen.getByTestId('where').textContent).not.toBe('/admin/settings'));
    expect(port.rate).not.toHaveBeenCalled();
    expect(screen.queryByText('إعدادات العمولة')).not.toBeInTheDocument();
  });

  it('sign-out still asks first and signs out', async () => {
    const { client, user } = await openEditor();
    await user.click(screen.getAllByRole('button', { name: 'تسجيل الخروج' }).at(-1)!);
    await user.click(within(screen.getByRole('dialog', { name: 'تأكيد تسجيل الخروج' })).getByRole('button', { name: 'تسجيل الخروج' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/login'));
    expect(client.signOut).toHaveBeenCalledTimes(1);
  });

  it('the demo settings keep their own editable rate and preview', async () => {
    useSession.getState().signIn({ role: 'admin', id: 'admin' });
    mount('/demo/admin/settings', null);
    const card = await commissionCard();
    expect(within(card).getByLabelText('نسبة العمولة (%)')).toHaveValue('20');
    expect(within(card).getByRole('button', { name: 'حفظ' })).toBeInTheDocument();
  });
});
