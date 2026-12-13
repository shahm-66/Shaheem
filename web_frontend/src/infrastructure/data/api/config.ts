/**
 * The single API configuration source of the web portal (one base URL per build).
 *
 * `VITE_SHAHM_API_BASE_URL` holds the **origin only** — e.g. `http://localhost:5147` locally or
 * `https://<service>.onrender.com`. `/api/v1` and every operation path live in code and are joined
 * exactly once by `apiUrl`, so a future custom domain is only a new value and a new build. A Vite
 * variable is public (it ends up in the bundle): never put a token or any secret in one.
 */

/** The versioned API prefix; operation paths are relative to it. */
export const API_PREFIX = '/api/v1';

/**
 * Plain `http` is accepted only for this machine: passwords travel in the sign-in and account requests,
 * so every hosted server needs `https`. Accepts an `http`/`https` origin (host, optional port, at most a trailing `/`). A path such as
 * `/api/v1`, a query, a fragment or user info makes it invalid → `null`, so a misconfigured build
 * shows "not configured" instead of calling a doubled or wrong path.
 */
export function parseApiBaseUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.protocol === 'http:' && !isLocalHost(url.hostname)) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== '/' && url.pathname !== '') return null;
  // Reject inputs `new URL` silently "fixes" (e.g. a bare host parsed as a scheme).
  if (!/^https?:\/\//i.test(value)) return null;
  return url.origin;
}

const isLocalHost = (host: string) => ['localhost', '127.0.0.1', '[::1]'].includes(host) || host.endsWith('.localhost');

/**
 * `<origin>/api/v1<operationPath>[?query]`. `operationPath` starts with `/` and never repeats the
 * prefix; encode path segments with `encodeURIComponent` before passing them.
 */
export function apiUrl(origin: string, operationPath: string, query?: Record<string, string>): string {
  if (!operationPath.startsWith('/') || operationPath.startsWith('/api/')) {
    throw new Error(`operationPath must start with "/" and must not repeat ${API_PREFIX}: ${operationPath}`);
  }
  const search = query && Object.keys(query).length ? `?${new URLSearchParams(query).toString()}` : '';
  return `${origin}${API_PREFIX}${operationPath}${search}`;
}
