// Shared by the opt-in live tests: Node's fetch keeps no cookies, so this plays one browser tab —
// a cookie jar for the HttpOnly refresh cookie plus the Origin a page on the Vite dev server sends.

export const PAGE_ORIGIN = 'http://localhost:5173';

/** A fetch that behaves like one browser tab: a cookie jar plus the page Origin. */
export function browserLikeFetch() {
  const jar = new Map<string, string>();
  const impl: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set('Origin', PAGE_ORIGIN);
    if (jar.size) headers.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    const response = await fetch(input, { ...init, headers });
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attrs.some((a) => /max-age=0|expires=thu, 01 jan 1970/i.test(a.trim()));
      if (!value || expired) jar.delete(name);
      else jar.set(name, value);
    }
    return response;
  };
  return { impl, jar };
}
