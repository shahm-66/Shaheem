/** The one loader of the Google Maps browser API (Merchant pickup map and the external-delivery destination). */
const rawKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim();
const key = rawKey && /^[A-Za-z0-9_-]{20,}$/.test(rawKey) ? rawKey : null;
export const googleMapsConfigured = key !== null;

type MapsWindow = Window & {
  google?: { maps?: typeof google.maps };
  shahmGoogleMapsReady?: () => void;
  gm_authFailure?: () => void;
};

let pending: Promise<typeof google.maps> | null = null;
let refused = false;
const refusalListeners = new Set<() => void>();

/**
 * Google checks the key when the first map is drawn, after the script has loaded, and reports a
 * refusal (bad key, referrer not allowed, billing) only through `gm_authFailure`. The handler
 * therefore stays for the life of the page. A refused page cannot recover without a reload.
 */
function onAuthFailure() {
  refused = true;
  pending = null;
  for (const listener of [...refusalListeners]) listener();
}

/** Calls `listener` if Google refuses the key after the API has loaded. Returns the unsubscribe function. */
export function onGoogleMapsRefused(listener: () => void): () => void {
  refusalListeners.add(listener);
  return () => { refusalListeners.delete(listener); };
}

/** Share one load, release it after failure, and never leave the UI waiting indefinitely. */
export function loadGoogleMaps(): Promise<typeof google.maps> {
  const win = window as MapsWindow;
  if (refused) return Promise.reject(new Error('Google Maps refused the key'));
  if (pending) return pending;
  if (win.google?.maps?.Map && win.google.maps.places?.AutocompleteSuggestion) {
    return Promise.resolve(win.google.maps);
  }
  if (!key) return Promise.reject(new Error('Google Maps is not configured'));

  pending = new Promise<typeof google.maps>((resolve, reject) => {
    const script = document.createElement('script');
    const cleanup = () => {
      window.clearTimeout(timeout);
      delete win.shahmGoogleMapsReady;
      refusalListeners.delete(fail);
      script.onerror = null;
    };
    const fail = () => {
      cleanup();
      script.remove();
      pending = null;
      reject(new Error('Google Maps could not load'));
    };
    const timeout = window.setTimeout(fail, 12_000);
    refusalListeners.add(fail);
    win.gm_authFailure = onAuthFailure;
    win.shahmGoogleMapsReady = () => {
      const maps = win.google?.maps;
      if (!maps?.Map || !maps.places?.AutocompleteSuggestion) return fail();
      cleanup();
      resolve(maps);
    };
    script.onerror = fail;
    const params = new URLSearchParams({
      key, v: 'weekly', language: 'ar', region: 'JO', libraries: 'places', loading: 'async', callback: 'shahmGoogleMapsReady',
    });
    script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
    script.async = true;
    document.head.append(script);
  });
  return pending;
}
