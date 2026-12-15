// @vitest-environment jsdom
// D-A124: the address of a tapped point, on both screens, over the real hook, repository and API module.
// `client.request` is the counted boundary: one call there is one SHAHM lookup, so at most one Google call.
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { setBackendForTests, useBackend } from '@/app/backend';
import type { AdminMerchantsPort } from '@/application/adminMerchants';
import type { DestinationPoint } from '@/application/externalDelivery';
import type { LatLng } from '@/domain/types';
import type { LivePickupValue } from '@/features/admin/live/merchants/LivePickupFields';
import type { ApiFailure } from '@/infrastructure/data/api/errors';
import { createPointAddressApi } from '@/infrastructure/data/api/modules/pointAddress/pointAddressApi';
import type { ApiRequest, ApiResult } from '@/infrastructure/data/api/transport';
import { createPointAddressRepository } from '@/infrastructure/data/repositories/pointAddressRepository';
import type { PlaceCandidate } from '@/infrastructure/placeSearch';
import { ADMIN_USER, fakeSession, wiring } from './backendFakes';

const google = vi.hoisted(() => ({ handlers: {} as Record<string, (e?: unknown) => void>, search: vi.fn() }));
vi.mock('@/app/maps', () => {
  class Map {
    addListener(name: string, fn: (e?: unknown) => void) { google.handlers[name] = fn; return { remove: () => { delete google.handlers[name]; } }; }
    panTo() {} getZoom() { return 15; } setZoom() {}
  }
  class Marker { setPosition() {} setMap() {} }
  const maps = { Map, Marker, event: { clearInstanceListeners: () => {} } };
  return {
    googleMapsConfigured: true,
    loadGoogleMaps: async () => maps,
    onGoogleMapsRefused: () => () => {},
    createGooglePlaceSearch: () => (...args: unknown[]) => google.search(...args),
  };
});

const { LivePickupFields } = await import('@/features/admin/live/merchants/LivePickupFields');
const { DestinationSection } = await import('@/features/admin/external-delivery/DestinationSection');

/** What the test changes from outside the field, and what the field reported. */
interface Control { rerender: () => void; changeScope: () => void; clear: () => void; lock: (v: boolean) => void }
const control = {} as Control;

function Pickup() {
  const [value, setValue] = useState<LivePickupValue>({ governorateId: 'g-1', areaId: null, pickup: null, pickupSource: null });
  const [, tick] = useState(0);
  control.rerender = () => tick((n) => n + 1);
  control.changeScope = () => setValue((v) => ({ ...v, governorateId: 'g-2' }));
  control.clear = () => setValue((v) => ({ ...v, pickup: null }));
  return <LivePickupFields value={value} errors={{}} onChange={(patch) => setValue((v) => ({ ...v, ...patch }))} />;
}

function Destination() {
  const [destination, setDestination] = useState<DestinationPoint | null>(null);
  const [building, setBuilding] = useState('');
  const [branch, setBranch] = useState('b-1');
  const [locked, setLocked] = useState(false);
  const [, tick] = useState(0);
  control.rerender = () => tick((n) => n + 1);
  control.changeScope = () => setBranch('b-2');
  control.clear = () => setDestination(null);
  control.lock = setLocked;
  return (
    <DestinationSection destination={destination} buildingDetails={building} errors={{}} onDestination={setDestination}
      onAddress={(position, address) => setDestination((d) => (d?.position === position ? { ...d, address } : d))}
      onBuilding={setBuilding} addressLookup={useBackend()!.pointAddress} branchId={branch} locked={locked} />
  );
}

type Answer = (body: { latitude: number; longitude: number }) => ApiResult | Promise<ApiResult>;
const address = (text: string | null): ApiResult => ({ ok: true, status: 200, headers: new Headers(), body: { formattedAddress: text } });
const problem = (status: number, code: string, retryAfterSeconds: number | null = null): ApiResult =>
  ({ ok: false, failure: { kind: 'problem', status, code, fieldErrors: {}, traceId: null, retryAfterSeconds } satisfies ApiFailure });

let answer: Answer;
let client: ReturnType<typeof fakeSession>;
const lookups = () => vi.mocked(client.request).mock.calls.map(([, request]) => (request as ApiRequest).body);
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const tap = (lat: number, lng = 35.9) => act(() => google.handlers.click({ latLng: { lat: () => lat, lng: () => lng } }));
const retry = () => screen.getByRole('button', { name: 'إعادة جلب العنوان' });

async function mount(Screen: () => JSX.Element) {
  render(<MemoryRouter><Screen /></MemoryRouter>);
  await pass(0);
  expect(google.handlers.click).toBeDefined();
}

beforeEach(() => {
  vi.useFakeTimers();
  answer = () => address('شارع الاختبار، عمّان');
  client = fakeSession(ADMIN_USER);
  client.request = vi.fn(async (_path: string, request?: ApiRequest) => answer(request!.body as { latitude: number; longitude: number }));
  const empty = vi.fn(async () => ({ ok: true as const, value: [] }));
  setBackendForTests(wiring({
    client,
    adminMerchants: { governorates: empty, areas: empty } as unknown as AdminMerchantsPort,
    pointAddress: createPointAddressRepository(createPointAddressApi(client), client),
  }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setBackendForTests(null);
  google.handlers = {};
  google.search.mockReset();
});

describe.each([['merchant pickup', Pickup], ['external destination', Destination]])('%s', (_name, Screen) => {
  it('one settled tap makes one lookup with the exact point and shows the address', async () => {
    await mount(Screen);
    await tap(31.954712345, 35.934398765);
    expect(screen.getByText('31.95471, 35.93440')).toBeInTheDocument(); // at once, before any lookup
    await pass(399);
    expect(client.request).not.toHaveBeenCalled();
    await pass(1);
    expect(screen.getByText('شارع الاختبار، عمّان')).toBeInTheDocument();
    expect(screen.getByText('عنوان تقريبي من Google للنقطة المحددة على الخريطة.')).toBeInTheDocument();
    expect(client.request).toHaveBeenCalledExactlyOnceWith('/admin/point-address-lookups', expect.objectContaining({ method: 'POST', body: { latitude: 31.954712345, longitude: 35.934398765 } }));
  });

  it('quick taps cost one lookup, for the last point', async () => {
    await mount(Screen);
    for (const lat of [31.91, 31.92, 31.93, 31.94, 31.95]) { await tap(lat); await pass(150); }
    await pass(1000);
    expect(lookups()).toEqual([{ latitude: 31.95, longitude: 35.9 }]);
  });

  it('panning, zooming and re-rendering ask for nothing', async () => {
    await mount(Screen);
    expect(Object.keys(google.handlers)).toEqual(['click']); // no drag, zoom or bounds listener exists
    act(() => control.rerender());
    await pass(2000);
    expect(client.request).not.toHaveBeenCalled();
    await tap(31.95);
    await pass(1000);
    act(() => control.rerender());
    await pass(2000);
    expect(client.request).toHaveBeenCalledTimes(1);
  });

  it('tapping the same point again reuses its running lookup and its answer', async () => {
    let finish!: (r: ApiResult) => void;
    answer = () => new Promise((resolve) => { finish = resolve; });
    await mount(Screen);
    await tap(31.95);
    await pass(400);
    await tap(31.95);
    await pass(1000);
    expect(client.request).toHaveBeenCalledTimes(1);
    await act(async () => finish(address('عنوان واحد')));
    expect(screen.getByText('عنوان واحد')).toBeInTheDocument();
    await tap(31.95);
    await pass(1000);
    expect(screen.getByText('عنوان واحد')).toBeInTheDocument();
    expect(client.request).toHaveBeenCalledTimes(1);
  });

  it('a late answer cannot replace a newer tap, and the older request is cancelled', async () => {
    const finish: ((r: ApiResult) => void)[] = [];
    answer = () => new Promise((resolve) => finish.push(resolve));
    await mount(Screen);
    await tap(31.91);
    await pass(400);
    await tap(31.92);
    expect(vi.mocked(client.request).mock.calls[0][1]?.signal?.aborted).toBe(true);
    await pass(400);
    await act(async () => finish[1](address('العنوان الجديد')));
    await act(async () => finish[0](address('العنوان القديم')));
    expect(screen.getByText('العنوان الجديد')).toBeInTheDocument();
    expect(screen.queryByText('العنوان القديم')).toBeNull();
  });

  it('a suggestion brings its own address, asks for nothing and beats a running lookup', async () => {
    const place: PlaceCandidate = { id: 'p-1', name: 'قلعة عمّان', context: 'جبل القلعة', locate: async () => ({ lat: 31.9547, lng: 35.9343 }) };
    google.search.mockResolvedValue([place]);
    await mount(Screen);
    await tap(31.91);
    const box = screen.getByRole('combobox', { name: /ابحث/ });
    fireEvent.change(box, { target: { value: 'قلعة' } });
    await pass(350);
    fireEvent.mouseDown(screen.getByRole('option', { name: /قلعة عمّان/ }));
    await pass(2000);
    expect(screen.getByText('قلعة عمّان، جبل القلعة')).toBeInTheDocument();
    expect(screen.getByText('العنوان من نتيجة البحث المختارة.')).toBeInTheDocument();
    expect(screen.getByText('31.95470, 35.93430')).toBeInTheDocument();
    expect(client.request).not.toHaveBeenCalled();
  });

  it('a suggestion whose point arrives late cannot replace a newer tap', async () => {
    let locate!: (p: LatLng) => void;
    google.search.mockResolvedValue([{ id: 'p-1', name: 'قلعة عمّان', context: '', locate: () => new Promise<LatLng>((resolve) => { locate = resolve; }) }]);
    await mount(Screen);
    fireEvent.change(screen.getByRole('combobox', { name: /ابحث/ }), { target: { value: 'قلعة' } });
    await pass(500);
    fireEvent.mouseDown(screen.getByRole('option', { name: /قلعة عمّان/ }));
    await tap(31.91);
    await act(async () => locate({ lat: 31.9547, lng: 35.9343 }));
    await pass(400);
    expect(screen.getByText('31.91000, 35.90000')).toBeInTheDocument();
    expect(screen.getByText('شارع الاختبار، عمّان')).toBeInTheDocument();
  });

  it('a cleared form ignores the running lookup', async () => {
    let finish!: (r: ApiResult) => void;
    answer = () => new Promise((resolve) => { finish = resolve; });
    await mount(Screen);
    await tap(31.95);
    await pass(400);
    act(() => control.clear());
    await act(async () => finish(address('عنوان متأخر')));
    await pass(1000);
    expect(screen.queryByText('عنوان متأخر')).toBeNull();
    expect(screen.queryByText('31.95000, 35.90000')).toBeNull();
    expect(client.request).toHaveBeenCalledTimes(1);
  });

  it('changing the branch or governorate stops the lookup, keeps the point and offers it again', async () => {
    await mount(Screen);
    await tap(31.95);
    await pass(200);
    act(() => control.changeScope());
    await pass(1000);
    expect(client.request).not.toHaveBeenCalled();
    expect(screen.getByText(/لم يُجلب عنوان النقطة\./)).toBeInTheDocument();
    expect(screen.getByText('31.95000, 35.90000')).toBeInTheDocument();
    fireEvent.click(retry());
    await pass(0);
    expect(screen.getByText('شارع الاختبار، عمّان')).toBeInTheDocument();
    expect(client.request).toHaveBeenCalledTimes(1);
  });

  it('signing out stops a waiting lookup and drops a running one', async () => {
    let finish!: (r: ApiResult) => void;
    answer = () => new Promise((resolve) => { finish = resolve; });
    await mount(Screen);
    await tap(31.95);
    await pass(400);
    await act(async () => { await client.signOut(); });
    await act(async () => finish(address('عنوان بعد الخروج')));
    expect(screen.queryByText('عنوان بعد الخروج')).toBeNull();
    expect(client.request).toHaveBeenCalledTimes(1);
  });

  it('closing the form before the taps settle sends nothing', async () => {
    await mount(Screen);
    await tap(31.95);
    cleanup();
    await pass(2000);
    expect(client.request).not.toHaveBeenCalled();
  });

  it('no address is an answer, worded apart from a failure and without a retry', async () => {
    answer = () => address(null);
    await mount(Screen);
    await tap(31.95);
    await pass(400);
    expect(screen.getByText(/لا يوجد لدى Google عنوان لهذه النقطة/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'إعادة جلب العنوان' })).toBeNull();
  });

  it.each<[string, ApiResult, RegExp]>([
    ['refused', problem(503, 'address_lookup_unavailable'), /خدمة العناوين غير متاحة: إعدادها ناقص أو رفضتها Google/],
    ['quota', problem(503, 'address_lookup_quota_exhausted', 90), /انتهت الحصة المتاحة.*يمكن إعادة المحاولة بعد 90 ثانية/],
    ['rate limit', problem(429, 'rate_limited', 20), /طلبات عناوين كثيرة.*يمكن إعادة المحاولة بعد 20 ثانية/],
    ['provider failure', problem(502, 'address_lookup_failed'), /تعذّر الاتصال بخدمة العناوين مؤقتاً/],
    ['offline', { ok: false, failure: { kind: 'network' } }, /تعذّر الاتصال بخدمة العناوين مؤقتاً/],
    ['unreadable', { ok: true, status: 200, headers: new Headers(), body: {} }, /تعذّر الاتصال بخدمة العناوين مؤقتاً/],
    ['ended session', problem(401, 'invalid_session'), /انتهت جلسة الدخول/],
  ])('%s: its own message, the point stays and nothing is retried alone', async (_case, result, message) => {
    answer = () => result;
    await mount(Screen);
    await tap(31.95);
    await pass(400);
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByText(/لا يوجد لدى Google عنوان/)).toBeNull();
    expect(screen.queryByText(/عنوان تقريبي/)).toBeNull();
    expect(screen.getByText('31.95000, 35.90000')).toBeInTheDocument();
    await pass(10 * 60_000);
    expect(client.request).toHaveBeenCalledTimes(1);
  });

  it('repeated retry clicks make one call', async () => {
    answer = () => problem(502, 'address_lookup_failed');
    await mount(Screen);
    await tap(31.95);
    await pass(400);
    answer = () => address('بعد الإعادة');
    const button = retry();
    act(() => { button.click(); button.click(); button.click(); });
    await pass(0);
    expect(screen.getByText('بعد الإعادة')).toBeInTheDocument();
    expect(client.request).toHaveBeenCalledTimes(2);
  });

  it('waits out a limit: retry is off and a new tap sends nothing until it ends', async () => {
    answer = () => problem(429, 'rate_limited', 30);
    await mount(Screen);
    await tap(31.95);
    await pass(400);
    expect(retry()).toBeDisabled();
    await tap(31.96);
    await pass(400);
    expect(client.request).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/يمكن إعادة المحاولة بعد 30 ثانية/)).toBeInTheDocument();
    await pass(30_000);
    answer = () => address('بعد الانتظار');
    expect(retry()).toBeEnabled();
    fireEvent.click(retry());
    await pass(0);
    expect(screen.getByText('بعد الانتظار')).toBeInTheDocument();
    expect(lookups().at(-1)).toEqual({ latitude: 31.96, longitude: 35.9 });
    expect(client.request).toHaveBeenCalledTimes(2);
  });
});

describe('external destination only', () => {
  it('an arriving address leaves the typed building details alone', async () => {
    await mount(Destination);
    await tap(31.95);
    fireEvent.change(screen.getByLabelText(/تفاصيل البناية/), { target: { value: 'عمارة 4' } });
    await pass(400);
    expect(screen.getByText('شارع الاختبار، عمّان')).toBeInTheDocument();
    expect(screen.getByLabelText(/تفاصيل البناية/)).toHaveValue('عمارة 4');
  });

  it('a locked form ignores taps and stops a waiting lookup', async () => {
    await mount(Destination);
    await tap(31.95);
    act(() => control.lock(true));
    await tap(31.99);
    await pass(1000);
    expect(client.request).not.toHaveBeenCalled();
    expect(screen.getByText('31.95000, 35.90000')).toBeInTheDocument();
  });
});

describe('the lookup port', () => {
  it('shares one request between callers asking for the same point, not for a nearby one', async () => {
    const finish: ((r: ApiResult) => void)[] = [];
    answer = () => new Promise((resolve) => finish.push(resolve));
    const port = createPointAddressRepository(createPointAddressApi(client), client);
    const signal = () => new AbortController().signal;
    const same = [port.lookup({ lat: 31.95, lng: 35.9 }, signal()), port.lookup({ lat: 31.95, lng: 35.9 }, signal())];
    const near = port.lookup({ lat: 31.9500001, lng: 35.9 }, signal());
    expect(client.request).toHaveBeenCalledTimes(2);
    finish[0](address('أ'));
    finish[1](address('ب'));
    expect(await Promise.all(same)).toEqual([{ ok: true, address: 'أ' }, { ok: true, address: 'أ' }]);
    expect(await near).toEqual({ ok: true, address: 'ب' });
    // Nothing is kept after the answer.
    void port.lookup({ lat: 31.95, lng: 35.9 }, signal());
    expect(client.request).toHaveBeenCalledTimes(3);
  });

  it('a new session does not inherit the waiting time or the answer of the old one', async () => {
    answer = () => problem(503, 'address_lookup_quota_exhausted');
    const port = createPointAddressRepository(createPointAddressApi(client), client);
    const look = () => port.lookup({ lat: 31.95, lng: 35.9 }, new AbortController().signal);
    expect(await look()).toEqual({ ok: false, failure: { kind: 'quota', retryAfterSeconds: 60 } });
    await client.signOut();
    let finish!: (r: ApiResult) => void;
    answer = () => new Promise((resolve) => { finish = resolve; });
    const late = look();
    await client.signIn('admin', 'x', 'admin');
    finish(address('للجلسة السابقة'));
    expect(await late).toEqual({ ok: false, failure: { kind: 'cancelled' } });
  });
});
