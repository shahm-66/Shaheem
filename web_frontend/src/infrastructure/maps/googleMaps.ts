/**
 * Google Maps JavaScript API adapter (owner, 2026-12-06): one script load for the whole app, keyed by
 * `VITE_GOOGLE_MAPS_API_KEY`. A Vite variable ends up in the bundle, so the key must be a **browser
 * key restricted by HTTP referrer and to the Maps JavaScript API** in Google Cloud — never a server
 * key, never committed. Without a key the app keeps its current map provider (see `mapProvider`).
 */

/** Map providers the presentation can render. */
export type MapProviderId = 'google' | 'osm';

/** A usable key: non-empty, no spaces, plausible length. Anything else counts as "not configured". */
export function parseGoogleMapsKey(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  return value && /^[A-Za-z0-9_-]{20,}$/.test(value) ? value : null;
}

const configuredKey = parseGoogleMapsKey(import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined);

/** Which provider this build uses: Google when a key is configured, otherwise the current OpenStreetMap maps. */
export const mapProvider: MapProviderId = configuredKey ? 'google' : 'osm';

type GoogleWindow = Window & { google?: { maps?: typeof google.maps }; __shahmGoogleMapsReady?: () => void };

let loading: Promise<typeof google.maps> | null = null;

/**
 * Loads the Maps JavaScript API once (Arabic, Jordan region) and resolves with `google.maps`. Every
 * caller shares the same promise, so no component ever adds a second script tag. Rejects when no key
 * is configured or the script fails (network, invalid key, referrer refused).
 */
export function loadGoogleMaps(key: string | null = configuredKey, doc: Document = document): Promise<typeof google.maps> {
  const win = doc.defaultView as GoogleWindow | null;
  if (win?.google?.maps) return Promise.resolve(win.google.maps);
  if (loading) return loading;
  if (!key || !win) return Promise.reject(new Error('google maps key not configured'));
  loading = new Promise<typeof google.maps>((resolve, reject) => {
    win.__shahmGoogleMapsReady = () => (win.google?.maps ? resolve(win.google.maps) : reject(new Error('google maps unavailable')));
    const script = doc.createElement('script');
    // `places` = Places API (New) search for the merchant form; the Geocoder is part of the core API.
    const params = new URLSearchParams({ key, v: 'weekly', language: 'ar', region: 'JO', libraries: 'places', loading: 'async', callback: '__shahmGoogleMapsReady' });
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
    script.async = true;
    script.dataset.shahmMaps = 'google';
    script.onerror = () => {
      loading = null; // a later attempt may try again (e.g. after the network returns)
      reject(new Error('google maps script failed'));
    };
    doc.head.append(script);
  });
  return loading;
}

/** Test seam: forget a previous load attempt. */
export const resetGoogleMapsLoaderForTests = () => { loading = null; };
