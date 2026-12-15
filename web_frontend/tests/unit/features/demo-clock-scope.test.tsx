// @vitest-environment jsdom
// Stabilization 2026-12-15 (Phase 8.1): the demo's one-second simulation clock runs only under the demo routes
// (DemoRuntime). Real screens never start it, so they never read or write localStorage once a second.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { setBackendForTests } from '@/app/backend';
import { App } from '@/app/App';
import { fakeSession, wiring } from './backendFakes';
import { preloadDemoChunk } from './demoChunk';

// Demo routes load lazily: load the demo chunk once, with its own budget (F5).
preloadDemoChunk();

vi.mock('@/shared/components/map/BaseMap', () => ({
  BaseMap: ({ label, children }: { label: string; children?: ReactNode }) => <div aria-label={label}>{children}</div>,
}));
vi.mock('react-leaflet', () => ({ Marker: () => null }));

/** The key the demo clock writes on every tick (`startSimulationClock`, leader election between tabs). */
const TICK_KEY = 'shahm-demo-tick-leader';

/**
 * Mounts the whole app (`App`, as `main.tsx` does) at `path`, waits a little over one clock period and returns how
 * often the tick key was written. The whole app, so a clock started at its root would be counted too.
 */
async function tickWritesOn(path: string, ready: () => Promise<unknown>) {
  setBackendForTests(wiring({ client: fakeSession(null) }));
  // A leader record left by an earlier case (valid for 3 s) would make a running clock skip its writes.
  localStorage.removeItem(TICK_KEY);
  window.history.pushState({}, '', path);
  const setItem = vi.spyOn(Storage.prototype, 'setItem');
  const view = render(<App />);
  await ready();
  await new Promise((resolve) => setTimeout(resolve, 1300));
  const writes = setItem.mock.calls.filter(([key]) => key === TICK_KEY).length;
  view.unmount();
  setItem.mockRestore();
  return writes;
}

afterEach(() => setBackendForTests(null));

describe('demo clock scope', () => {
  it('the real Admin sign-in never starts the demo clock', async () => {
    expect(await tickWritesOn('/login', () => screen.findByRole('button', { name: 'دخول' }))).toBe(0);
  });

  it('the real Merchant entry never starts the demo clock', async () => {
    expect(await tickWritesOn('/merchant/connect', () => screen.findByRole('heading', { name: 'دخول التاجر إلى خادم شهم' }))).toBe(0);
  });

  it('a demo route does start it (so the checks above are not vacuous)', async () => {
    expect(await tickWritesOn('/demo/login', () => screen.findByText('أدوات وحسابات العرض'))).toBeGreaterThan(0);
  });
});
