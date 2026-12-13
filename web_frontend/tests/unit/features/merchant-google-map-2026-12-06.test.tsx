// @vitest-environment jsdom
// D-A113 §6 (ported from Omar's branch, owner 2026-12-06 §12): the Merchant pickup point uses
// Google Maps + Places when a key is configured, on the demo form (`MerchantLocationFields`) and
// the live `/admin/merchants` form (`LivePickupFields`); without a key, or when Google fails to
// load, the OpenStreetMap map and Photon search stay, labelled as such. Only coordinates are saved.
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { setBackendForTests } from '@/app/backend';
import type { AdminMerchantsPort } from '@/application/adminMerchants';
import type { PointAddressPort } from '@/application/pointAddress';
import type { LatLng } from '@/domain/types';
import type { PlaceCandidate } from '@/infrastructure/placeSearch';
import { ADMIN_USER, fakeSession, wiring } from './backendFakes';

/** A minimal stand-in for `google.maps`: records the map's click listener, markers and pans. */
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
  configured: true,
  load: vi.fn<() => Promise<typeof google.maps>>(),
  lookup: vi.fn<PointAddressPort['lookup']>(),
  search: vi.fn(),
  refused: new Set<() => void>(),
}));

vi.mock('@/app/maps', () => ({
  get googleMapsConfigured() { return mocks.configured; },
  loadGoogleMaps: () => mocks.load(),
  onGoogleMapsRefused: (fn: () => void) => { mocks.refused.add(fn); return () => mocks.refused.delete(fn); },
  createGooglePlaceSearch: () => (...args: unknown[]) => mocks.search(...args),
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
const photon = vi.hoisted(() => vi.fn(async () => []));
vi.mock('@/infrastructure/placeSearch', async (original) => ({
  ...(await original<typeof import('@/infrastructure/placeSearch')>()),
  searchPhotonCandidates: photon,
}));

const { MerchantLocationFields } = await import('@/features/admin/merchants/MerchantLocationFields');
const { LivePickupFields } = await import('@/features/admin/live/merchants/LivePickupFields');
type PickupValue = import('@/features/admin/merchants/MerchantLocationFields').PickupValue;
type LivePickupValue = import('@/features/admin/live/merchants/LivePickupFields').LivePickupValue;

function DemoHarness({ onPickup }: { onPickup?: (p: LatLng | null) => void }) {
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

const ok = <T,>(value: T) => ({ ok: true as const, value });
function LiveHarness({ onPickup }: { onPickup?: (p: LatLng | null) => void }) {
  const [value, setValue] = useState<LivePickupValue>({ governorateId: null, areaId: null, pickup: null });
  return (
    <MemoryRouter>
      <LivePickupFields
        value={value}
        errors={{}}
        onChange={(patch) => setValue((v) => { const next = { ...v, ...patch }; onPickup?.(next.pickup); return next; })}
      />
    </MemoryRouter>
  );
}
function withLiveBackend() {
  const port = {
    governorates: vi.fn(async () => ok([{ governorateId: 'g-1', name: 'عمّان', active: true }])),
    areas: vi.fn(async () => ok([{ areaId: 'a-1', governorateId: 'g-1', parentAreaId: null, name: 'خلدا', active: true }])),
  } as unknown as AdminMerchantsPort;
  setBackendForTests(wiring({ client: fakeSession(ADMIN_USER), adminMerchants: port, pointAddress: { lookup: mocks.lookup } }));
}

afterEach(() => {
  cleanup();
  mocks.configured = true;
  mocks.load.mockReset();
  mocks.lookup.mockReset();
  mocks.search.mockReset();
  photon.mockClear();
  setBackendForTests(null);
  delete (window as { google?: unknown }).google;
});

function withGoogle() {
  const fake = fakeGoogleMaps();
  (window as unknown as { google: { maps: typeof google.maps } }).google = { maps: fake.maps };
  mocks.load.mockResolvedValue(fake.maps);
  return fake;
}

describe('demo merchant pickup map — Google key configured', () => {
  it('loads a Google map (no OpenStreetMap) and a tap sets the point; the demo asks no server for its address', async () => {
    const fake = withGoogle();
    const picked: (LatLng | null)[] = [];
    render(<DemoHarness onPickup={(p) => picked.push(p)} />);
    expect(screen.getByRole('region', { name: 'تحديد موقع المتجر على خريطة Google' })).toBeInTheDocument();
    expect(screen.queryByLabelText('تحديد موقع المتجر على الخريطة')).toBeNull();
    await waitFor(() => expect(fake.state.click).toBeDefined());
    act(() => fake.state.click!({ latLng: { lat: () => 32.01, lng: () => 35.87 } }));
    expect(picked.at(-1)).toEqual({ lat: 32.01, lng: 35.87 });
    expect(await screen.findByText(/جلب عنوان النقطة غير متاح في النسخة التجريبية/)).toBeInTheDocument();
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(screen.getByText('32.01000, 35.87000')).toBeInTheDocument();
    expect(fake.state.markers.at(-1)?.position).toEqual({ lat: 32.01, lng: 35.87 });
    // No separate pin button.
    expect(screen.queryByRole('button', { name: /دبوس|تحديد الموقع/ })).toBeNull();
  });

  it('searching uses Google Places (not Photon) and a chosen result moves the map to its point', async () => {
    const fake = withGoogle();
    const candidate: PlaceCandidate = { id: 'p1', name: 'مطعم السنابل', context: 'خلدا، عمّان', locate: async () => ({ lat: 31.99, lng: 35.83 }) };
    mocks.search.mockResolvedValue([candidate]);
    const picked: (LatLng | null)[] = [];
    render(<DemoHarness onPickup={(p) => picked.push(p)} />);
    await userEvent.type(screen.getByRole('combobox', { name: 'ابحث باسم المتجر أو المنطقة أو العنوان' }), 'السنابل');
    await userEvent.click(await screen.findByRole('option', { name: /مطعم السنابل/ }));
    await waitFor(() => expect(picked.at(-1)).toEqual({ lat: 31.99, lng: 35.83 }));
    expect(mocks.search).toHaveBeenCalled();
    expect(photon).not.toHaveBeenCalled();
    expect(screen.getByText('مطعم السنابل، خلدا، عمّان')).toBeInTheDocument();
    await waitFor(() => expect(fake.state.panned).toContainEqual({ lat: 31.99, lng: 35.83 }));
  });

  it('a result Google cannot locate sets no point and says so', async () => {
    withGoogle();
    mocks.search.mockResolvedValue([{ id: 'x', name: 'مكان', context: '', locate: async () => { throw new Error('no location'); } }]);
    const picked: (LatLng | null)[] = [];
    render(<DemoHarness onPickup={(p) => picked.push(p)} />);
    await userEvent.type(screen.getByRole('combobox', { name: 'ابحث باسم المتجر أو المنطقة أو العنوان' }), 'مكان');
    await userEvent.click(await screen.findByRole('option', { name: /مكان/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('تعذّر تحديد موقع هذه النتيجة');
    expect(picked.filter(Boolean)).toHaveLength(0);
  });

  it('when Google fails to load, the form falls back to OpenStreetMap with a note', async () => {
    mocks.load.mockRejectedValue(new Error('referrer refused'));
    render(<DemoHarness />);
    expect(await screen.findByText(/تعذّر تحميل خرائط Google؛ تُعرض الخريطة البديلة/)).toBeInTheDocument();
    expect(screen.getByLabelText('تحديد موقع المتجر على الخريطة')).toBeInTheDocument();
  });

  it('when Google refuses the key after the map was drawn, the form falls back and keeps the point', async () => {
    const fake = fakeGoogleMaps();
    mocks.load.mockResolvedValue(fake.maps);
    const picked: (LatLng | null)[] = [];
    render(<DemoHarness onPickup={(p) => picked.push(p)} />);
    await waitFor(() => expect(fake.state.click).toBeDefined());
    act(() => fake.state.click!({ latLng: { lat: () => 31.97, lng: () => 35.9 } }));
    expect(mocks.refused.size).toBe(1);
    act(() => mocks.refused.forEach((fn) => fn()));
    expect(await screen.findByText(/تعذّر تحميل خرائط Google؛ تُعرض الخريطة البديلة/)).toBeInTheDocument();
    expect(screen.queryByLabelText('تحديد موقع المتجر على خريطة Google')).not.toBeInTheDocument();
    expect(picked).toEqual([{ lat: 31.97, lng: 35.9 }]);
    expect(mocks.refused.size).toBe(0);
  });
});

describe('demo merchant pickup map — no key', () => {
  it('keeps the OpenStreetMap map and Photon search, labelled as such, and never calls Google', async () => {
    mocks.configured = false;
    render(<DemoHarness />);
    expect(screen.getByLabelText('تحديد موقع المتجر على الخريطة')).toBeInTheDocument();
    expect(screen.getByText(/الخريطة الحالية \(OpenStreetMap\)/)).toBeInTheDocument();
    expect(screen.queryByText(/الموقع المحدد/)).toBeNull(); // no default point
    await userEvent.type(screen.getByRole('combobox', { name: 'ابحث باسم المتجر أو المنطقة أو العنوان' }), 'خلدا');
    await waitFor(() => expect(photon).toHaveBeenCalled());
    expect(mocks.search).not.toHaveBeenCalled();
    expect(mocks.load).not.toHaveBeenCalled();
  });
});

describe('live /admin/merchants pickup fields', () => {
  it('with a key: Google map + Places search choose the point (coordinates only)', async () => {
    withLiveBackend();
    const fake = withGoogle();
    mocks.lookup.mockResolvedValue({ ok: true, address: 'دوار الداخلية، عمّان' });
    mocks.search.mockResolvedValue([{ id: 'p2', name: 'حلويات النخبة', context: 'الشميساني', locate: async () => ({ lat: 31.97, lng: 35.9 }) }]);
    const picked: (LatLng | null)[] = [];
    render(<LiveHarness onPickup={(p) => picked.push(p)} />);
    expect(screen.getByRole('region', { name: 'تحديد موقع المتجر على خريطة Google' })).toBeInTheDocument();
    await userEvent.type(screen.getByRole('combobox', { name: 'ابحث باسم المتجر أو المنطقة أو العنوان' }), 'النخبة');
    await userEvent.click(await screen.findByRole('option', { name: /حلويات النخبة/ }));
    await waitFor(() => expect(picked.at(-1)).toEqual({ lat: 31.97, lng: 35.9 }));
    expect(screen.getByText('حلويات النخبة، الشميساني')).toBeInTheDocument();
    await waitFor(() => expect(fake.state.click).toBeDefined());
    act(() => fake.state.click!({ latLng: { lat: () => 31.96, lng: () => 35.88 } }));
    expect(picked.at(-1)).toEqual({ lat: 31.96, lng: 35.88 });
    expect(await screen.findByText('دوار الداخلية، عمّان')).toBeInTheDocument();
  });

  it('a failed address lookup keeps the chosen point and lets the Admin continue', async () => {
    withLiveBackend();
    const fake = withGoogle();
    mocks.lookup.mockResolvedValue({ ok: false, failure: { kind: 'temporary' } });
    render(<LiveHarness />);
    await waitFor(() => expect(fake.state.click).toBeDefined());
    act(() => fake.state.click!({ latLng: { lat: () => 31.9, lng: () => 35.9 } }));
    expect(await screen.findByText(/تعذّر الاتصال بخدمة العناوين مؤقتاً\. الموقع المحدد محفوظ ويمكنك المتابعة/)).toBeInTheDocument();
    expect(screen.getByText('31.90000, 35.90000')).toBeInTheDocument();
  });

  it('without a key: the OpenStreetMap picker and Photon search stay', async () => {
    withLiveBackend();
    mocks.configured = false;
    render(<LiveHarness />);
    expect(screen.getByLabelText('تحديد موقع المتجر على الخريطة')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'تحديد موقع المتجر على خريطة Google' })).toBeNull();
    await userEvent.type(screen.getByRole('combobox', { name: 'ابحث باسم المتجر أو المنطقة أو العنوان' }), 'خلدا');
    await waitFor(() => expect(photon).toHaveBeenCalled());
    expect(mocks.load).not.toHaveBeenCalled();
  });
});
