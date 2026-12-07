// @vitest-environment jsdom
// Owner 2026-12-06 §12: the «إضافة تاجر» pickup map uses Google Maps + Places when a key is set,
// and the current OpenStreetMap map (labelled as such) without one or when Google fails.
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { LatLng } from '@/domain/types';
import type { PlaceCandidate } from '@/infrastructure/placeSearch';
import { createGooglePlaceSearch, reverseGeocode } from '@/infrastructure/maps/googlePlaces';

/** A minimal stand-in for `google.maps`: records the map's click listener and markers. */
function fakeGoogleMaps() {
  const state: { click?: (e: unknown) => void; markers: { position?: LatLng; map: unknown }[]; panned: LatLng[] } = { markers: [], panned: [] };
  class FakeMap {
    zoom = 12;
    addListener(_name: string, fn: (e: unknown) => void) { state.click = fn; return { remove: () => { state.click = undefined; } }; }
    panTo(p: LatLng) { state.panned.push(p); }
    getZoom() { return this.zoom; }
    setZoom(z: number) { this.zoom = z; }
  }
  class FakeMarker {
    rec: { position?: LatLng; map: unknown };
    constructor(o: { map: unknown }) { this.rec = { map: o.map }; state.markers.push(this.rec); }
    setPosition(p: LatLng) { this.rec.position = p; }
    setMap(m: unknown) { this.rec.map = m; }
  }
  const maps = { Map: FakeMap, Marker: FakeMarker, event: { clearInstanceListeners: () => {} } } as unknown as typeof google.maps;
  return { maps, state };
}

const mocks = vi.hoisted(() => ({
  provider: 'google' as 'google' | 'osm',
  load: vi.fn<() => Promise<typeof google.maps>>(),
  reverse: vi.fn<(p: LatLng) => Promise<string | null>>(),
  search: vi.fn(),
}));

vi.mock('@/app/maps', () => ({
  get mapProvider() { return mocks.provider; },
  loadGoogleMaps: () => mocks.load(),
  reverseGeocode: (p: LatLng) => mocks.reverse(p),
  searchGooglePlaces: (...args: unknown[]) => mocks.search(...args),
}));
vi.mock('@/shared/components/map/BaseMap', () => ({
  BaseMap: ({ label, children }: { label: string; children?: ReactNode }) => <div aria-label={label}>{children}</div>,
  FitBounds: () => null,
  InvalidateSize: () => null,
  MapClickHandler: () => null,
}));
vi.mock('react-leaflet', () => ({
  Marker: () => null,
  Polygon: () => null,
  Tooltip: () => null,
  useMap: () => ({ setView: () => {}, getZoom: () => 13 }),
}));

const { MerchantLocationFields } = await import('@/features/admin/merchants/MerchantLocationFields');
type PickupValue = import('@/features/admin/merchants/MerchantLocationFields').PickupValue;

function Harness({ onPickup }: { onPickup?: (p: LatLng | null) => void }) {
  const [value, setValue] = useState<PickupValue>({ governorateId: null, areaId: null, pickup: null });
  return (
    <MemoryRouter>
      <MerchantLocationFields
        value={value}
        onChange={(patch) => setValue((v) => { const next = { ...v, ...patch }; onPickup?.(next.pickup); return next; })}
      />
    </MemoryRouter>
  );
}

afterEach(() => {
  mocks.provider = 'google';
  mocks.load.mockReset();
  mocks.reverse.mockReset();
  mocks.search.mockReset();
  delete (window as { google?: unknown }).google;
});

function withGoogle() {
  const fake = fakeGoogleMaps();
  (window as unknown as { google: { maps: typeof google.maps } }).google = { maps: fake.maps };
  mocks.load.mockResolvedValue(fake.maps);
  return fake;
}

describe('merchant pickup map — Google', () => {
  it('loads a real Google map (no OpenStreetMap) and a tap sets the point plus its Google address', async () => {
    const fake = withGoogle();
    mocks.reverse.mockResolvedValue('شارع الجامعة، عمّان');
    const picked: (LatLng | null)[] = [];
    render(<Harness onPickup={(p) => picked.push(p)} />);
    expect(screen.getByRole('region', { name: 'تحديد موقع المتجر على خريطة Google' })).toBeInTheDocument();
    expect(screen.queryByLabelText('تحديد موقع المتجر على الخريطة')).toBeNull();
    await waitFor(() => expect(fake.state.click).toBeDefined());
    act(() => fake.state.click!({ latLng: { lat: () => 32.01, lng: () => 35.87 } }));
    expect(picked.at(-1)).toEqual({ lat: 32.01, lng: 35.87 });
    expect(await screen.findByText('شارع الجامعة، عمّان')).toBeInTheDocument();
    expect(screen.getByText('32.01000, 35.87000')).toBeInTheDocument();
    expect(fake.state.markers.at(-1)?.position).toEqual({ lat: 32.01, lng: 35.87 });
    // No separate pin button.
    expect(screen.queryByRole('button', { name: /دبوس|تحديد الموقع/ })).toBeNull();
  });

  it('a failed reverse geocode keeps the chosen point and lets the Admin continue', async () => {
    const fake = withGoogle();
    mocks.reverse.mockResolvedValue(null);
    render(<Harness />);
    await waitFor(() => expect(fake.state.click).toBeDefined());
    act(() => fake.state.click!({ latLng: { lat: () => 31.9, lng: () => 35.9 } }));
    expect(await screen.findByText(/تعذّر جلب العنوان من Google؛ الإحداثيات محفوظة/)).toBeInTheDocument();
    expect(screen.getByText('31.90000, 35.90000')).toBeInTheDocument();
  });

  it('searching uses Google Places and a chosen result moves the map to its point', async () => {
    const fake = withGoogle();
    const candidate: PlaceCandidate = { id: 'p1', name: 'مطعم السنابل', context: 'خلدا، عمّان', locate: async () => ({ lat: 31.99, lng: 35.83 }) };
    mocks.search.mockResolvedValue([candidate]);
    const picked: (LatLng | null)[] = [];
    render(<Harness onPickup={(p) => picked.push(p)} />);
    await userEvent.type(screen.getByRole('combobox', { name: 'ابحث باسم المتجر أو المنطقة أو العنوان' }), 'السنابل');
    await userEvent.click(await screen.findByRole('option', { name: /مطعم السنابل/ }));
    await waitFor(() => expect(picked.at(-1)).toEqual({ lat: 31.99, lng: 35.83 }));
    expect(mocks.search).toHaveBeenCalled();
    expect(screen.getByText('مطعم السنابل، خلدا، عمّان')).toBeInTheDocument();
    await waitFor(() => expect(fake.state.panned).toContainEqual({ lat: 31.99, lng: 35.83 }));
  });

  it('a result Google cannot locate sets no point and says so', async () => {
    withGoogle();
    mocks.search.mockResolvedValue([{ id: 'x', name: 'مكان', context: '', locate: async () => { throw new Error('no location'); } }]);
    const picked: (LatLng | null)[] = [];
    render(<Harness onPickup={(p) => picked.push(p)} />);
    await userEvent.type(screen.getByRole('combobox', { name: 'ابحث باسم المتجر أو المنطقة أو العنوان' }), 'مكان');
    await userEvent.click(await screen.findByRole('option', { name: /مكان/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('تعذّر تحديد موقع هذه النتيجة');
    expect(picked.filter(Boolean)).toHaveLength(0);
  });

  it('when Google fails to load, the form falls back to the current map with a note', async () => {
    mocks.load.mockRejectedValue(new Error('referrer refused'));
    render(<Harness />);
    expect(await screen.findByText(/تعذّر تحميل خرائط Google؛ تُعرض الخريطة البديلة/)).toBeInTheDocument();
    expect(screen.getByLabelText('تحديد موقع المتجر على الخريطة')).toBeInTheDocument();
  });
});

describe('merchant pickup map — no key', () => {
  it('keeps the current OpenStreetMap map, labelled as such, and never calls Google', () => {
    mocks.provider = 'osm';
    render(<Harness />);
    expect(screen.getByLabelText('تحديد موقع المتجر على الخريطة')).toBeInTheDocument();
    expect(screen.getByText(/الخريطة الحالية \(OpenStreetMap\)/)).toBeInTheDocument();
    expect(mocks.load).not.toHaveBeenCalled();
    expect(screen.queryByText(/الموقع المحدد/)).toBeNull(); // no default point
  });
});

describe('Google Places adapter', () => {
  function fakePlaces(predictions: Array<{ placeId: string; main: string; secondary?: string; location?: LatLng | null }>) {
    const fetchFields = vi.fn(async () => ({}));
    const fetchAutocompleteSuggestions = vi.fn(async () => ({
      suggestions: predictions.map((p) => ({
        placePrediction: {
          placeId: p.placeId,
          text: { text: p.main },
          mainText: { text: p.main },
          secondaryText: p.secondary ? { text: p.secondary } : null,
          toPlace: () => ({ fetchFields, location: p.location ? { lat: () => p.location!.lat, lng: () => p.location!.lng } : null }),
        },
      })),
    }));
    const maps = {
      places: { AutocompleteSuggestion: { fetchAutocompleteSuggestions }, AutocompleteSessionToken: class {} },
    } as unknown as typeof google.maps;
    return { maps, fetchAutocompleteSuggestions, fetchFields };
  }

  it('asks in Arabic, biased to Amman, and resolves a point only when a result is chosen', async () => {
    const f = fakePlaces([{ placeId: 'a', main: 'مطعم', secondary: 'عبدون', location: { lat: 31.95, lng: 35.88 } }]);
    const search = createGooglePlaceSearch(async () => f.maps);
    const [first] = await search('مطعم', new AbortController().signal, { bounded: false });
    expect(f.fetchAutocompleteSuggestions).toHaveBeenCalledWith(expect.objectContaining({ input: 'مطعم', language: 'ar', region: 'jo' }));
    expect(first).toMatchObject({ id: 'a', name: 'مطعم', context: 'عبدون' });
    expect(f.fetchFields).not.toHaveBeenCalled();
    await expect(first.locate()).resolves.toEqual({ lat: 31.95, lng: 35.88 });
    expect(f.fetchFields).toHaveBeenCalledWith({ fields: ['location'] });
  });

  it('a result without a location rejects instead of inventing a point', async () => {
    const f = fakePlaces([{ placeId: 'b', main: 'مكان', location: null }]);
    const [first] = await createGooglePlaceSearch(async () => f.maps)('مكان', new AbortController().signal, { bounded: false });
    await expect(first.locate()).rejects.toThrow();
  });

  it('a cancelled search rejects with AbortError', async () => {
    const f = fakePlaces([]);
    const controller = new AbortController();
    controller.abort();
    await expect(createGooglePlaceSearch(async () => f.maps)('x', controller.signal, { bounded: false })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('reverse geocoding returns the address, or null on any failure', async () => {
    const ok = { Geocoder: class { geocode = async () => ({ results: [{ formatted_address: 'عمّان' }] }); } } as unknown as typeof google.maps;
    const broken = { Geocoder: class { geocode = async () => { throw new Error('REQUEST_DENIED'); }; } } as unknown as typeof google.maps;
    await expect(reverseGeocode({ lat: 31.9, lng: 35.9 }, async () => ok)).resolves.toBe('عمّان');
    await expect(reverseGeocode({ lat: 31.9, lng: 35.9 }, async () => broken)).resolves.toBeNull();
    await expect(reverseGeocode({ lat: 31.9, lng: 35.9 }, async () => { throw new Error('no key'); })).resolves.toBeNull();
  });
});
