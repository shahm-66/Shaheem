// Architecture boundaries of the web app (audit 2026-12-14; review fixes the same day). Each check enforces a
// layering rule written in web_frontend/CLAUDE.md, judged on **resolved** import targets
// (tests/unit/architecture/importGraph.ts), never on how an import is spelled:
// - domain imports only domain; application imports only domain and application, and no React bindings;
// - domain and application use no browser APIs;
// - production screens (the real routes in src/app/App.tsx) never load the demo store, its saved state, fixtures
//   or presenter tools; demo screens may; shared code never does;
// - the Delivery Areas table stays presentational.
import { describe, expect, it } from 'vitest';
import {
  componentFiles,
  demoReach,
  isDemoModule,
  layerViolations,
  resolveImport,
  routeConstants,
  runtimeReach,
  topLevelRoutes,
  type LayerRule,
  type Sources,
} from './architecture/importGraph';

const sources = import.meta.glob(['/src/**/*.ts', '/src/**/*.tsx'], { query: '?raw', import: 'default', eager: true }) as Sources;

const LAYER_RULES: LayerRule[] = [
  // Pure rules: no package and no other layer.
  { layer: 'domain', allowedLayers: ['domain'], forbiddenPackage: /.*/ },
  // Use cases and the vanilla store: `zustand/vanilla` and `immer` are allowed; React bindings are not.
  { layer: 'application', allowedLayers: ['domain', 'application'], forbiddenPackage: /^(react|react-dom)(\/|$)|^zustand$|^zustand\/react/ },
];

const APP = '/src/app/App.tsx';

/**
 * Every top-level route of the router, classified. A new top-level route fails the test until it is added here,
 * so a production screen cannot slip outside the check.
 */
const PRODUCTION_ROOTS: Record<string, string> = {
  '/login': 'real Admin sign-in on the SHAHM API',
  '/admin': 'real Admin area behind RequireBackendAdmin, including external orders and registrations (not under live/)',
  '/merchant/connect': 'real Merchant sign-in',
  '/merchant/live': 'real Merchant portal',
};
const DEMO_ROOTS: Record<string, string> = {
  '/demo/login': 'demo sign-in and presenter panel',
  '/demo': 'demo home redirect',
  '/demo/admin': 'demo Admin screens over the demo store',
  '/merchant': 'demo Merchant portal behind the demo session',
  '/captain': 'demo Captain simulator',
};
const REDIRECT_ROOTS = ['/', '*'];

const constants = routeConstants(sources['/src/app/routes.ts']);
const routes = topLevelRoutes(sources[APP], constants);
const filesOf = componentFiles(APP, sources);
const entriesUnder = (roots: Record<string, string>) =>
  routes.filter((r) => r.path in roots).flatMap((r) => r.components.map((c) => filesOf[c]));

describe('layer direction (resolved targets)', () => {
  it('domain and application break no layer rule', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(100);
    expect(layerViolations(sources, LAYER_RULES)).toEqual([]);
  });

  it('domain and application use no browser storage, DOM or network APIs', () => {
    const browser = /\b(window|document|localStorage|sessionStorage|navigator)\.|\bfetch\(/;
    const found = Object.entries(sources)
      .filter(([path]) => path.startsWith('/src/domain/') || path.startsWith('/src/application/'))
      .filter(([, source]) => source.split('\n').some((line) => !/^\s*(\/\/|\*|\/\*)/.test(line) && browser.test(line)))
      .map(([path]) => path);
    expect(found).toEqual([]);
  });
});

describe('resolver regression fixtures', () => {
  const files = new Set(['/src/domain/a.ts', '/src/domain/b.ts', '/src/domain/dir/index.ts', '/src/domain/sub/c.ts', '/src/application/x.ts']);

  it('resolves relative, aliased, extensionless and index imports to the real file', () => {
    expect(resolveImport('/src/domain/sub/c.ts', '../a', files)).toBe('/src/domain/a.ts');
    expect(resolveImport('/src/domain/a.ts', './dir', files)).toBe('/src/domain/dir/index.ts');
    expect(resolveImport('/src/domain/a.ts', '@/application/x', files)).toBe('/src/application/x.ts');
    expect(resolveImport('/src/domain/sub/c.ts', '../../application/x', files)).toBe('/src/application/x.ts');
    expect(resolveImport('/src/domain/a.ts', 'react', files)).toBeNull();
  });

  const fixture = (domainSource: Record<string, string>): Sources => ({
    '/src/domain/b.ts': 'export const b = 1;',
    '/src/application/x.ts': 'export const x = 1;',
    ...domainSource,
  });

  it('rejects a relative domain → application import', () => {
    const found = layerViolations(fixture({ '/src/domain/a.ts': "import { x } from '../application/x';" }), LAYER_RULES);
    expect(found).toEqual(["/src/domain/a.ts → ../application/x (/src/application/x.ts)"]);
  });

  it('rejects a ../ path that lands in a forbidden layer, even when type-only', () => {
    const found = layerViolations(fixture({ '/src/domain/sub/c.ts': "import type { X } from '../../application/x';" }), LAYER_RULES);
    expect(found).toHaveLength(1);
  });

  it('allows a relative import within the same layer', () => {
    expect(layerViolations(fixture({ '/src/domain/a.ts': "import { b } from './b';" }), LAYER_RULES)).toEqual([]);
  });

  it('allows a ../ path that lands in an allowed layer', () => {
    expect(layerViolations(fixture({ '/src/domain/sub/c.ts': "import { b } from '../b';" }), LAYER_RULES)).toEqual([]);
  });

  it('allows the permitted direction application → domain, relative or aliased', () => {
    const found = layerViolations(
      { '/src/domain/b.ts': 'export const b = 1;', '/src/application/x.ts': "import { b } from '../domain/b';\nimport { b as c } from '@/domain/b';" },
      LAYER_RULES,
    );
    expect(found).toEqual([]);
  });
});

describe('demo separation', () => {
  it('classifies every top-level route as production, demo or redirect', () => {
    const unclassified = routes.map((r) => r.path).filter((p) => !(p in PRODUCTION_ROOTS) && !(p in DEMO_ROOTS) && !REDIRECT_ROOTS.includes(p));
    expect(unclassified).toEqual([]);
    for (const r of routes.filter((r) => REDIRECT_ROOTS.includes(r.path))) expect(r.components).toEqual([]);
  });

  it('covers production screens outside the live folders', () => {
    const entries = entriesUnder(PRODUCTION_ROOTS);
    expect(entries).not.toContain(undefined);
    for (const screen of [
      '/src/features/auth/LoginPage.tsx',
      '/src/features/auth/RequireBackendAdmin.tsx',
      '/src/features/admin/external-delivery/ExternalDeliveryPage.tsx',
      '/src/features/admin/captain-registrations/CaptainRegistrationsPage.tsx',
      '/src/features/admin/live/merchants/LiveMerchantsPage.tsx',
      '/src/features/admin/live/areas/LiveServiceAreasPage.tsx',
      '/src/features/merchant/live/MerchantConnectPage.tsx',
      '/src/features/merchant/live/LiveMerchantHome.tsx',
    ]) {
      expect(entries).toContain(screen);
    }
  });

  it('production screens never load demo modules', () => {
    expect(demoReach(entriesUnder(PRODUCTION_ROOTS), sources)).toEqual([]);
  });

  it('demo screens still use the demo store', () => {
    // Positive control: the check is scoped, not a global ban.
    const demoEntries = entriesUnder(DEMO_ROOTS);
    expect(demoEntries).toContain('/src/features/admin/external-delivery/DemoExternalDeliveryPage.tsx');
    expect(runtimeReach(['/src/features/admin/external-delivery/DemoExternalDeliveryPage.tsx'], sources).has('/src/app/state.ts')).toBe(true);
  });

  it('shared code never loads demo modules (except the documented demo hooks file)', () => {
    const shared = Object.keys(sources).filter((p) => p.startsWith('/src/shared/') && p !== '/src/shared/hooks/application.ts');
    expect(shared.length).toBeGreaterThan(20);
    expect(demoReach(shared, sources)).toEqual([]);
  });

  describe('fixtures', () => {
    const app = `import { lazy } from 'react';
import { DemoExternalDeliveryPage } from '@/features/admin/external-delivery/DemoExternalDeliveryPage';
const ExternalDeliveryPage = lazy(() => import('@/features/admin/external-delivery/ExternalDeliveryPage'));
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/admin" element={<Shell />}>
        <Route path="orders/external/new" element={<Suspense fallback={<p />}><ExternalDeliveryPage /></Suspense>} />
      </Route>
      <Route path={DEMO_ADMIN} element={<DemoExternalDeliveryPage />} />
    </Routes>
  );
}`;
    const world = (externalPage: string): Sources => ({
      [APP]: app,
      '/src/app/state.ts': 'export const useAppStore = 1;',
      '/src/features/admin/external-delivery/ExternalDeliveryPage.tsx': externalPage,
      '/src/features/admin/external-delivery/DemoExternalDeliveryPage.tsx': "import { useAppStore } from '@/app/state';",
      '/src/shared/components/Badge.tsx': "import { useAppStore } from '../../app/state';",
    });
    const entriesOf = (s: Sources, roots: string[]) => {
      const files = componentFiles(APP, s);
      return topLevelRoutes(s[APP], { DEMO_ADMIN: '/demo/admin' })
        .filter((r) => roots.includes(r.path))
        .flatMap((r) => r.components.map((c) => files[c]))
        .filter(Boolean);
    };

    it('rejects a production external-order screen that imports the demo store', () => {
      const s = world("import { useAppStore } from '@/app/state';\nexport default function ExternalDeliveryPage() {}");
      expect(entriesOf(s, ['/admin'])).toContain('/src/features/admin/external-delivery/ExternalDeliveryPage.tsx');
      expect(demoReach(entriesOf(s, ['/admin']), s)).toHaveLength(1);
    });

    it('accepts the same screen without that import, and the demo screen with it', () => {
      const s = world('export default function ExternalDeliveryPage() {}');
      expect(demoReach(entriesOf(s, ['/admin']), s)).toEqual([]);
      expect(entriesOf(s, ['/demo/admin'])).toEqual(['/src/features/admin/external-delivery/DemoExternalDeliveryPage.tsx']);
    });

    it('rejects a shared component that imports the demo store through a relative path', () => {
      const s = world('export default function ExternalDeliveryPage() {}');
      expect(demoReach(['/src/shared/components/Badge.tsx'], s)).toEqual(['/src/shared/components/Badge.tsx → /src/app/state.ts']);
    });

    it('ignores a type-only import of a demo module (erased by the build)', () => {
      const s = world("import type { X } from '@/app/state';\nexport default function ExternalDeliveryPage() {}");
      expect(demoReach(entriesOf(s, ['/admin']), s)).toEqual([]);
    });
  });
});

describe('the real scan catches a new violation (in-memory override, no file is edited)', () => {
  it('a demo-store import added to the real external-order screen', () => {
    const page = '/src/features/admin/external-delivery/ExternalDeliveryPage.tsx';
    const changed = { ...sources, [page]: "import { useAppStore } from '@/app/state';\n" + sources[page] };
    const hits = demoReach(entriesUnder(PRODUCTION_ROOTS), changed);
    expect(hits.some((chain) => chain.startsWith(page))).toBe(true);
  });

  it('a relative domain → application import added to a real domain file', () => {
    const file = '/src/domain/geo.ts';
    expect(sources[file]).toBeDefined();
    const changed = { ...sources, [file]: "import { areaUsage } from '../application/queries';\n" + sources[file] };
    expect(layerViolations(changed, LAYER_RULES)).toEqual(['/src/domain/geo.ts → ../application/queries (/src/application/queries.ts)']);
  });
});

describe('presentational Delivery Areas table', () => {
  it('reads no store', () => {
    const table = sources['/src/features/admin/service-areas/AreaTreeTable.tsx'];
    expect(table).toBeDefined();
    expect(table).not.toMatch(/useAppStore|getAppData|@\/app\//);
  });
});

describe('demo chunk split (stabilization 2026-12-15)', () => {
  it('nothing the app entry loads up front is a demo module: the demo arrives only through import()', () => {
    const upFront = [...runtimeReach(['/src/main.tsx'], sources, { staticOnly: true }).entries()];
    expect(upFront.length).toBeGreaterThan(100);
    expect(upFront.filter(([file]) => isDemoModule(file)).map(([, chain]) => chain.join(' → '))).toEqual([]);
  });

  it('the same reach with import() included does load the demo, so the check above is not vacuous', () => {
    expect([...runtimeReach(['/src/main.tsx'], sources).keys()].some(isDemoModule)).toBe(true);
  });

  it('a static import of the demo pages in App.tsx (in memory only) would be caught', () => {
    const changed = { ...sources, '/src/app/App.tsx': "import { DashboardPage } from '@/app/demoPages';\n" + sources['/src/app/App.tsx'] };
    expect([...runtimeReach(['/src/main.tsx'], changed, { staticOnly: true }).keys()].filter(isDemoModule)).toContain('/src/app/demoPages.ts');
  });

  it('every demo route sits under the DemoRuntime layout, and no real route does', () => {
    const runtime = '/src/app/DemoRuntime.tsx';
    for (const r of routes.filter((r) => r.path in DEMO_ROOTS)) expect(r.components.map((c) => filesOf[c])).toContain(runtime);
    for (const r of routes.filter((r) => r.path in PRODUCTION_ROOTS)) expect(r.components.map((c) => filesOf[c])).not.toContain(runtime);
  });
});

