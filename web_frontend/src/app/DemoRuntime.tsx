import { Suspense, useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { enableCrossTabSync } from '@/app/state';
import { useSimulationClock } from '@/shared/hooks/application';

/**
 * The demo's runtime (stabilization 2026-12-15): the one-second simulation clock and the cross-tab sync of the demo
 * store run only while a demo route is on screen (`/demo/*`, the demo Merchant portal `/merchant/*` and the Captain
 * simulator `/captain`). Real screens never start them, so they never touch localStorage once a second.
 * It is the layout of every demo route and loads with the demo's own chunk.
 */
export function DemoRuntime() {
  useSimulationClock();
  useEffect(() => enableCrossTabSync(), []);
  // The fallback is empty on purpose: the demo chunk is small and local, and no new text or spinner is added.
  return (
    <Suspense fallback={null}>
      <Outlet />
    </Suspense>
  );
}
