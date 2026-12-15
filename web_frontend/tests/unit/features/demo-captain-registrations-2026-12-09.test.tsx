// @vitest-environment jsdom
// Demo «طلبات تسجيل الكباتن» (Omar's shortcut + D-A115 demo parity): the demo dashboard shortcut opens
// the demo queue; approving creates the demo Captain.
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '@/app/App';
import { useAppStore } from '@/app/state';
import { useSession } from '@/app/session';
import { preloadDemoChunk } from './demoChunk';

// Demo routes load lazily: load the demo chunk once, with its own budget (F5).
preloadDemoChunk();

beforeEach(() => {
  useAppStore.getState().resetDemo();
  useSession.getState().signIn({ role: 'admin', id: 'admin' });
});

describe('demo registration queue', () => {
  it('the dashboard shortcut opens the demo queue, and approval creates the Captain', async () => {
    const user = userEvent.setup();
    useAppStore.getState().submitCaptainRegistration({ fullName: 'سامر خالد', phone: '0791112233', username: 'samer.k', password: 'SilverLantern73_' });
    render(<MemoryRouter initialEntries={['/demo/admin']}><AppRoutes /></MemoryRouter>);
    await user.click(await screen.findByRole('link', { name: 'طلبات تسجيل الكباتن' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'طلبات تسجيل الكباتن' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'موافقة على طلب سامر خالد' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'موافقة' }));
    expect(await screen.findByText('لا توجد طلبات تسجيل بانتظار المراجعة')).toBeInTheDocument();
    expect(useAppStore.getState().captains.some((c) => c.username === 'samer.k')).toBe(true);
  });
});
