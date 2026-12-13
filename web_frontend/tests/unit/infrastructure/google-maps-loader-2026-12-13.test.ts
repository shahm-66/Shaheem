// @vitest-environment jsdom
// The one Google Maps loader (audit 2026-12-13). Google is a stub here: no request leaves the test.
// Order seen with the real script and a made-up key: the load callback comes first and
// `gm_authFailure` about half a second later, so the refusal must still be heard after loading.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'synthetic-browser-key-0000';
type Win = Window & { google?: unknown; gm_authFailure?: () => void; shahmGoogleMapsReady?: () => void };
const win = window as unknown as Win;
const script = () => document.head.querySelector<HTMLScriptElement>('script[src*="maps.googleapis.com"]');

/** Puts the stub API on the page and runs the load callback, as the real script does. */
function finishLoading() {
  win.google = { maps: { Map: class {}, places: { AutocompleteSuggestion: class {} } } };
  win.shahmGoogleMapsReady!();
}

async function loader(key: string) {
  vi.resetModules();
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', key);
  return import('@/infrastructure/maps/googleMaps');
}

describe('Google Maps loader', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    delete win.google;
    delete win.gm_authFailure;
    script()?.remove();
  });

  it('loads once for several callers, with the Places library, Arabic and Jordan', async () => {
    const { loadGoogleMaps } = await loader(KEY);
    const first = loadGoogleMaps();
    const second = loadGoogleMaps();
    const params = new URL(script()!.src).searchParams;
    expect(document.head.querySelectorAll('script[src*="maps.googleapis.com"]')).toHaveLength(1);
    expect([params.get('key'), params.get('libraries'), params.get('language'), params.get('region')]).toEqual([KEY, 'places', 'ar', 'JO']);
    finishLoading();
    expect(await first).toBe(await second);
  });

  it('without a usable key it rejects and requests nothing', async () => {
    for (const key of ['', 'short', 'has spaces in the middle of it']) {
      const { googleMapsConfigured, loadGoogleMaps } = await loader(key);
      expect(googleMapsConfigured).toBe(false);
      await expect(loadGoogleMaps()).rejects.toThrow();
      expect(script()).toBeNull();
    }
  });

  it('a refusal after loading reaches the open map once, and later loads fail at once', async () => {
    const { loadGoogleMaps, onGoogleMapsRefused } = await loader(KEY);
    const load = loadGoogleMaps();
    finishLoading();
    await load;
    const open = vi.fn();
    const closed = vi.fn();
    onGoogleMapsRefused(open);
    onGoogleMapsRefused(closed)();
    win.gm_authFailure!();
    expect(open).toHaveBeenCalledTimes(1);
    expect(closed).not.toHaveBeenCalled();
    await expect(loadGoogleMaps()).rejects.toThrow(/refused/);
  });

  it('a refusal, a script error or a 12-second silence while loading rejects the load', async () => {
    for (const break_ of [() => win.gm_authFailure!(), () => script()!.onerror!(new Event('error')), () => vi.advanceTimersByTime(12_000)]) {
      const { loadGoogleMaps } = await loader(KEY);
      const load = loadGoogleMaps();
      const failed = expect(load).rejects.toThrow('Google Maps could not load');
      break_();
      await failed;
      expect(script()).toBeNull();
    }
  });
});
