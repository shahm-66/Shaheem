// @vitest-environment jsdom
// Stabilization correction F5 (2026-12-15). Codex saw demo-route tests fail under default parallel load; that failure was
// never observed on the implementer's machine. This test reproduces its cause on purpose and deterministically: the
// lazily imported demo chunk arrives 1.5 s late (as a cold load in a busy worker can). It proves that a demo screen is NOT
// there synchronously after mounting (so an immediate `getBy…` would fail), that waiting finds it, and that a real
// screen never requests the demo chunk.
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { setBackendForTests } from '@/app/backend';
import { useSession } from '@/app/session';
import { AppRoutes } from '@/app/App';
import { fakeSession, wiring } from './backendFakes';
import { DEMO_CHUNK_BUDGET_MS } from './demoChunk';

const DELAY_MS = 1500;
let demoChunkLoads = 0;

vi.mock('@/app/demoPages', async (importOriginal) => {
  demoChunkLoads++;
  await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
  return importOriginal();
});
vi.mock('@/shared/components/map/BaseMap', () => ({
  BaseMap: ({ label, children }: { label: string; children?: ReactNode }) => <div aria-label={label}>{children}</div>,
}));
vi.mock('react-leaflet', () => ({ Marker: () => null }));

describe('a slow demo chunk (F5 regression)', () => {
  it('a demo screen is absent right after mounting and appears once the chunk has loaded', async () => {
    useSession.getState().signIn({ role: 'admin', id: 'admin' });
    const view = render(<MemoryRouter initialEntries={['/demo/admin/orders']}><AppRoutes /></MemoryRouter>);
    // The race Codex hit: a synchronous query right after mounting finds nothing yet.
    expect(screen.queryByRole('searchbox')).toBeNull();
    // Waiting (with a budget above the delay) finds the real screen.
    // The budget covers the injected delay plus a cold load of the demo module graph in a busy worker.
    expect(await screen.findByRole('searchbox', {}, { timeout: DEMO_CHUNK_BUDGET_MS })).toBeInTheDocument();
    expect(demoChunkLoads).toBe(1);
    view.unmount();
  }, DEMO_CHUNK_BUDGET_MS + 5_000);

  it('a real screen never loads the demo chunk', async () => {
    setBackendForTests(wiring({ client: fakeSession(null) }));
    const loadsBefore = demoChunkLoads;
    render(<MemoryRouter initialEntries={['/login']}><AppRoutes /></MemoryRouter>);
    expect(await screen.findByRole('button', { name: 'دخول' })).toBeInTheDocument();
    // The live sign-in does not wait for, or even request, the demo chunk.
    expect(demoChunkLoads).toBe(loadsBefore);
    setBackendForTests(null);
  });
});
