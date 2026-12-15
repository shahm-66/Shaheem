// Import resolution for the architecture-boundary tests (review fix, 2026-12-14). Pure functions over a map of
// source path → text, so the tests can run them on the real `src/` and on small in-memory fixtures.
// Paths are the keys `import.meta.glob` returns: absolute from the project root, for example `/src/domain/geo.ts`.

/** A map of source path → file text. */
export type Sources = Record<string, string>;

/** One import or re-export of a file. */
export interface ImportRef {
  /** The text between the quotes, for example `@/domain/geo` or `../domain/geo`. */
  specifier: string;
  /** True for `import type …` and `export type … from`: erased at build time, never loaded. */
  typeOnly: boolean;
  /** True for `import('…')`: loaded on demand, in its own chunk. */
  dynamic?: boolean;
}

/** The architectural layer of a resolved source file, or `other` outside `src/`'s known folders. */
export type Layer = 'domain' | 'application' | 'infrastructure' | 'features' | 'shared' | 'app' | 'other';

// Static imports and re-exports with a `from` clause (one statement, possibly over several lines).
const FROM_CLAUSE = /^\s*(import|export)\s+(type\s+)?(?:[\w$]+\s*,\s*)?(?:\{[^}]*\}|\*(?:\s+as\s+[\w$]+)?|[\w$]+)\s+from\s+['"]([^'"]+)['"]/gm;
// Side-effect imports: `import './x.css';`
const SIDE_EFFECT = /^\s*import\s+['"]([^'"]+)['"]/gm;
// Dynamic imports, including `lazy(() => import('…'))`.
const DYNAMIC = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Every import, re-export, side-effect import and dynamic import of `source`, in no particular order. */
export function extractImports(source: string): ImportRef[] {
  const refs: ImportRef[] = [];
  for (const m of source.matchAll(FROM_CLAUSE)) refs.push({ specifier: m[3], typeOnly: Boolean(m[2]) });
  for (const m of source.matchAll(SIDE_EFFECT)) refs.push({ specifier: m[1], typeOnly: false });
  for (const m of source.matchAll(DYNAMIC)) refs.push({ specifier: m[1], typeOnly: false, dynamic: true });
  return refs;
}

/** Joins and normalizes `.` and `..` segments of a `/`-separated path. */
function normalize(path: string): string {
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return '/' + out.join('/');
}

const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/'));

// The project's resolution order (Vite + TypeScript `moduleResolution: bundler`): the exact path, then the
// TypeScript extensions, then a directory's index file.
const CANDIDATE_SUFFIXES = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];

/**
 * The source file `specifier` points to from `fromPath`, or null for a package (`react`, `zustand/vanilla`)
 * or a target outside `files`. Resolves relative paths from the importing file's folder and the `@/` alias
 * (tsconfig `paths: { "@/*": ["./src/*"] }`), so `../x` is judged by where it lands, never by its spelling.
 */
export function resolveImport(fromPath: string, specifier: string, files: ReadonlySet<string>): string | null {
  let base: string;
  if (specifier.startsWith('@/')) base = normalize('/src/' + specifier.slice(2));
  else if (specifier.startsWith('./') || specifier.startsWith('../')) base = normalize(dirOf(fromPath) + '/' + specifier);
  else return null;
  for (const suffix of CANDIDATE_SUFFIXES) if (files.has(base + suffix)) return base + suffix;
  return null;
}

/** True when the specifier names a package rather than a project file. */
export const isPackage = (specifier: string) => !specifier.startsWith('@/') && !specifier.startsWith('.');

/** The layer of a resolved path, from its first folder under `/src/`. */
export function layerOf(path: string): Layer {
  const folder = path.split('/')[2];
  return (['domain', 'application', 'infrastructure', 'features', 'shared', 'app'] as const).find((l) => l === folder) ?? 'other';
}

/** A resolved project import of one file. */
export interface Edge {
  from: string;
  to: string;
  specifier: string;
  typeOnly: boolean;
  dynamic?: boolean;
}

/** Every import of `path` that resolves to a file in `sources`. */
export function projectEdges(path: string, sources: Sources): Edge[] {
  const files = new Set(Object.keys(sources));
  return extractImports(sources[path] ?? '').flatMap((ref) => {
    const to = resolveImport(path, ref.specifier, files);
    return to ? [{ from: path, to, specifier: ref.specifier, typeOnly: ref.typeOnly, dynamic: ref.dynamic }] : [];
  });
}

/**
 * Every file reachable from `entries` through imports that are loaded at run time (type-only imports are
 * skipped: they are erased by the build). Maps each reached file to the chain that first reached it.
 */
export function runtimeReach(entries: string[], sources: Sources, options: { staticOnly?: boolean } = {}): Map<string, string[]> {
  const reached = new Map<string, string[]>();
  const queue: string[][] = entries.filter((e) => e in sources).map((e) => [e]);
  for (const chain of queue) reached.set(chain[0], chain);
  while (queue.length > 0) {
    const chain = queue.shift()!;
    for (const edge of projectEdges(chain[chain.length - 1], sources)) {
      if (edge.typeOnly || (options.staticOnly && edge.dynamic) || reached.has(edge.to)) continue;
      const next = [...chain, edge.to];
      reached.set(edge.to, next);
      queue.push(next);
    }
  }
  return reached;
}

// ---- Layer direction ----------------------------------------------------------------------------------------

/** Which project layers each checked layer may import, and which packages it must not. */
export interface LayerRule {
  layer: Layer;
  allowedLayers: Layer[];
  forbiddenPackage: RegExp;
}

/**
 * Imports that break a layer rule, judged on the **resolved** target: `../x` and `@/x` count by the file they
 * reach. Type-only imports count too, because a type is still a dependency on that layer.
 */
export function layerViolations(sources: Sources, rules: LayerRule[]): string[] {
  const files = new Set(Object.keys(sources));
  return Object.keys(sources).flatMap((path) => {
    const rule = rules.find((r) => r.layer === layerOf(path));
    if (!rule) return [];
    return extractImports(sources[path]).flatMap((ref) => {
      if (isPackage(ref.specifier)) return rule.forbiddenPackage.test(ref.specifier) ? [`${path} → ${ref.specifier}`] : [];
      const to = resolveImport(path, ref.specifier, files);
      if (to === null) return [`${path} → ${ref.specifier} (unresolved)`];
      return rule.allowedLayers.includes(layerOf(to)) ? [] : [`${path} → ${ref.specifier} (${to})`];
    });
  });
}

// ---- Routes and demo separation -----------------------------------------------------------------------------

/** One top-level `<Route>` of the router: its path and the components its element tree names. */
export interface TopRoute {
  path: string;
  components: string[];
}

/** `export const NAME = '/path';` values, to read `path={DEMO_ADMIN}`. */
export function routeConstants(source: string): Record<string, string> {
  return Object.fromEntries([...source.matchAll(/export const ([A-Z_]+) = '([^']+)'/g)].map((m) => [m[1], m[2]]));
}

/** End index (exclusive) of the JSX opening tag that starts at `start`, skipping `{…}` attribute values. */
function tagEnd(source: string, start: number): { end: number; selfClosing: boolean } {
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return { end: i + 1, selfClosing: source[i - 1] === '/' };
  }
  throw new Error('Unclosed JSX tag at ' + start);
}

/**
 * The top-level routes inside `<Routes>…</Routes>` of the router source, each with every component named in its
 * subtree (elements, guards, layouts and child routes). Nested routes belong to their top-level parent.
 */
export function topLevelRoutes(appSource: string, constants: Record<string, string>): TopRoute[] {
  const open = appSource.indexOf('<Routes>');
  const close = appSource.indexOf('</Routes>');
  if (open < 0 || close < 0) throw new Error('No <Routes> block');
  const body = appSource.slice(open + '<Routes>'.length, close);
  const routes: TopRoute[] = [];
  let depth = 0;
  let current: { start: number; tag: string } | null = null;
  const token = /<Route\b|<\/Route>/g;
  for (let m = token.exec(body); m; m = token.exec(body)) {
    if (m[0] === '</Route>') {
      depth--;
      if (depth === 0 && current) {
        routes.push(describe(current.tag, body.slice(current.start, m.index)));
        current = null;
      }
      continue;
    }
    const { end, selfClosing } = tagEnd(body, m.index);
    // A pathless layout route (`<Route element={…}>` around other routes): its children are top-level routes,
    // each also naming the layout's own components (2026-12-15: the demo's `DemoRuntime`).
    if (depth === 0 && !selfClosing && !/\bpath=/.test(body.slice(m.index, end))) {
      const layoutTag = body.slice(m.index, end);
      let inner = 1;
      const nested = /<Route\b|<\/Route>/g;
      nested.lastIndex = end;
      let n = nested.exec(body);
      for (; n; n = nested.exec(body)) {
        if (n[0] === '</Route>') { if (--inner === 0) break; continue; }
        const t = tagEnd(body, n.index);
        if (!t.selfClosing) inner++;
        nested.lastIndex = t.end;
      }
      if (!n) throw new Error('Unclosed layout route');
      const layoutNames = names(layoutTag);
      for (const child of topLevelRoutes('<Routes>' + body.slice(end, n.index) + '</Routes>', constants))
        routes.push({ path: child.path, components: [...new Set([...layoutNames, ...child.components])] });
      token.lastIndex = n.index + '</Route>'.length;
      continue;
    }
    if (depth === 0) {
      if (selfClosing) routes.push(describe(body.slice(m.index, end), body.slice(m.index, end)));
      else current = { start: m.index, tag: body.slice(m.index, end) };
    }
    if (!selfClosing) depth++;
    token.lastIndex = end;
  }
  return routes;

  function describe(tag: string, block: string): TopRoute {
    const literal = /\bpath="([^"]+)"/.exec(tag)?.[1];
    const constant = /\bpath=\{([A-Z_]+)\}/.exec(tag)?.[1];
    const path = literal ?? (constant ? constants[constant] : undefined);
    if (!path) throw new Error('Route without a readable path: ' + tag.slice(0, 80));
    return { path, components: names(block) };
  }

  function names(block: string): string[] {
    return [...new Set([...block.matchAll(/<([A-Z][\w$]*)/g)].map((n) => n[1]).filter((n) => !['Route', 'Navigate', 'Suspense'].includes(n)))];
  }
}

/** The file each component of the router source is imported from, static or `lazy(() => import(…))`. */
export function componentFiles(appPath: string, sources: Sources): Record<string, string> {
  const source = sources[appPath];
  const files = new Set(Object.keys(sources));
  const out: Record<string, string> = {};
  for (const m of source.matchAll(/^import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]/gm)) {
    const to = resolveImport(appPath, m[2], files);
    if (!to) continue;
    for (const name of m[1].split(',').map((n) => n.trim().replace(/^type\s+/, ''))) if (name) out[name] = to;
  }
  for (const m of source.matchAll(/const\s+([A-Z][\w$]*)\s*=\s*lazy\(\s*\(\)\s*=>\s*import\(\s*['"]([^'"]+)['"]\s*\)\s*\)/g)) {
    const to = resolveImport(appPath, m[2], files);
    if (to) out[m[1]] = to;
  }
  // Lazy pages picked by name from one loaded module (`const demo = () => import('@/app/demoPages')` and
  // `const X = demoPage('X')`): the component is the file that module re-exports the name from.
  const reexports: Record<string, string> = {};
  for (const loader of source.matchAll(/const\s+[\w$]+\s*=\s*\(\)\s*=>\s*import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const module = resolveImport(appPath, loader[1], files);
    if (!module) continue;
    for (const e of sources[module].matchAll(/^export\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]/gm)) {
      const file = resolveImport(module, e[2], files);
      if (file) for (const name of e[1].split(',').map((n) => n.trim())) if (name) reexports[name] = file;
    }
  }
  for (const m of source.matchAll(/const\s+([A-Z][\w$]*)\s*=\s*[\w$]+\(\s*'([\w$]+)'\s*\)/g)) if (reexports[m[2]]) out[m[1]] = reexports[m[2]];
  return out;
}

/** Files that make up the demo: its store, saved state, fixtures, credentials and presenter tools. */
export const isDemoModule = (path: string) =>
  [
    '/src/app/state.ts',
    '/src/shared/hooks/application.ts',
    '/src/application/store.ts',
    '/src/application/demoCredentials.ts',
    '/src/infrastructure/seed.ts',
    '/src/infrastructure/browserState.ts',
    '/src/app/DemoRuntime.tsx',
    '/src/app/demoPages.ts',
  ].includes(path) || path.startsWith('/src/features/demo/');

/** For each entry file, the run-time import chain to the first demo module it reaches, if any. */
export function demoReach(entries: string[], sources: Sources): string[] {
  return entries.flatMap((entry) => {
    const reach = runtimeReach([entry], sources);
    const hit = [...reach.keys()].find(isDemoModule);
    return hit ? [reach.get(hit)!.join(' → ')] : [];
  });
}
