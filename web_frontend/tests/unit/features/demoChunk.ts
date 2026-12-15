// Stabilization correction 2026-12-15 (F5): the demo screens are one lazily imported chunk (`src/app/demoPages.ts`).
// The first `import()` of that module graph in a test worker is a cold transform that can take seconds when every
// worker runs in parallel, longer than a `findBy…` wait. A test file that opens a demo route loads the chunk once here,
// with its own explicit budget, so each test then waits only for its screen. The app keeps loading the demo lazily.
import { beforeAll } from 'vitest';

/** The time a cold load of the demo chunk may take in a busy worker. */
export const DEMO_CHUNK_BUDGET_MS = 60_000;

/** Call at the top level of a test file that mounts demo routes. */
export function preloadDemoChunk() {
  beforeAll(async () => {
    await import('@/app/demoPages');
  }, DEMO_CHUNK_BUDGET_MS);
}
