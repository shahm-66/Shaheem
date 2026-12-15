import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { createGooglePlaceSearch, googleMapsConfigured } from '@/app/maps';
import type { PickupSource } from '@/application/adminMerchants';
import { pointKey, type PointAddressPort } from '@/application/pointAddress';
import type { LatLng } from '@/domain/types';
import { LocationSearchField } from '@/features/merchant/location/LocationSearchField';
import { LocationPicker } from '../LocationPicker';
import { PointAddressStatus } from '../point-address/PointAddressStatus';
import { usePointAddress } from '../point-address/usePointAddress';
import { GooglePickupMap } from './GooglePickupMap';

/**
 * The Merchant pickup point: search + map + the chosen point (D-A113 §6, ported from Omar's
 * `GooglePickupMap` and merged with our Google adapter). Used by the live `/admin/merchants`
 * create/edit (`LivePickupFields`) and the demo merchant form (`MerchantLocationFields`).
 *
 * - With a Google key (`VITE_GOOGLE_MAPS_API_KEY`): Google Maps + Places search; a tapped point also
 *   gets its address from the SHAHM server (`addressLookup`, D-A124; a failure keeps the point). A
 *   search result already has its own name and asks for nothing.
 * - Without a key, or when Google fails to load: the OpenStreetMap map and Photon search, labelled
 *   as such (never presented as Google).
 *
 * The point is chosen only by a tap or a search result (no draggable marker), anywhere valid.
 * Only the coordinates are saved; the address shown here is a display aid and is never stored.
 * Each choice also reports where it came from (`PickupSource`, D-A129): `google_places` / `google_map_tap` while the Google
 * map and searcher are in use, otherwise `photon` / `openstreetmap`. It is decided by which provider produced the point,
 * never by a default, and it changes nothing on screen.
 */
export interface PointLabels {
  search: string;
  googleMap: string;
  osmMap: string;
  marker: string;
}

export const PICKUP_LABELS: PointLabels = {
  search: 'ابحث باسم المتجر أو المنطقة أو العنوان',
  googleMap: 'تحديد موقع المتجر على خريطة Google',
  osmMap: 'تحديد موقع المتجر على الخريطة',
  marker: 'موقع الاستلام المحدد',
};

export const CUSTOMER_POINT_LABELS: PointLabels = {
  search: 'ابحث عن موقع العميل',
  googleMap: 'تحديد موقع العميل على خريطة Google',
  osmMap: 'تحديد موقع العميل على الخريطة',
  marker: 'موقع العميل المحدد',
};

export function PickupPointPicker({
  value,
  onChange,
  focus,
  boundary,
  fallbackName,
  resetKey,
  labels = PICKUP_LABELS,
  onAddress,
  addressLookup,
}: {
  value: LatLng | null;
  /** The chosen point and the provider it came from. */
  onChange: (p: LatLng, source: PickupSource) => void;
  /** Moves the map without choosing a point. */
  focus?: LatLng | null;
  /** Outlines the selected Area on the OpenStreetMap map (reference only). */
  boundary?: LatLng[];
  /** Shown for the chosen point when no place name or Google address is known. */
  fallbackName: string;
  /** A change (e.g. the governorate) clears the remembered place name. */
  resetKey?: unknown;
  /** Texts for another point (the demo external request's customer point uses `CUSTOMER_POINT_LABELS`). */
  labels?: PointLabels;
  /** Receives the known place name / Google address of the chosen point (null when unknown). */
  onAddress?: (address: string | null) => void;
  /** The server's address lookup for a tapped point. Without it (demo portal) no address is asked for. */
  addressLookup?: PointAddressPort;
}) {
  /** The chosen search result's name; a tapped point's address lives in `address.state`. */
  const [searchName, setSearchName] = useState<string | null>(null);
  const address = usePointAddress(addressLookup);
  const placeName = searchName ?? (address.state.status === 'found' ? address.state.address : null);
  const [googleFailed, setGoogleFailed] = useState(false);
  const googleActive = googleMapsConfigured && !googleFailed;
  // One searcher per mount: `usePlaceSearch` restarts when the searcher's identity changes.
  const googleSearch = useMemo(() => (googleActive ? createGooglePlaceSearch() : undefined), [googleActive]);
  const { cancel, reset } = address;
  // A new key drops a suggestion whose point is still being read, so it cannot replace a newer choice.
  const [searchRun, setSearchRun] = useState(0);
  const onGoogleFail = useCallback(() => {
    cancel(); // a Google address is not shown beside the OpenStreetMap map
    setGoogleFailed(true);
  }, [cancel]);

  useEffect(() => {
    reset();
    setSearchName(null);
    setSearchRun((n) => n + 1);
  }, [resetKey, reset]);

  // The form cleared or replaced the point itself, so the known name belongs to another point.
  const chosen = useRef<string | null>(value && pointKey(value));
  const key = value && pointKey(value);
  useEffect(() => {
    if (key === chosen.current) return;
    chosen.current = key;
    cancel();
    setSearchName(null);
    setSearchRun((n) => n + 1);
  }, [key, cancel]);

  const report = useRef(onAddress);
  report.current = onAddress;
  useEffect(() => { report.current?.(placeName); }, [placeName]);

  /** A tap chooses the point at once; its address follows when available. */
  const tapped = (p: LatLng) => {
    setSearchName(null);
    setSearchRun((n) => n + 1);
    chosen.current = pointKey(p);
    onChange(p, googleActive ? 'google_map_tap' : 'openstreetmap');
    if (googleActive) address.tapped(p);
  };

  return (
    <>
      <LocationSearchField
        key={searchRun}
        label={labels.search}
        placeholder={labels.search}
        bounded={false}
        searcher={googleSearch}
        onSelect={(p) => {
          cancel();
          chosen.current = pointKey(p.position);
          setSearchName([p.name, p.context].filter(Boolean).join('، '));
          // The searcher that produced this result: Google Places when it was given, otherwise Photon.
          onChange(p.position, googleSearch ? 'google_places' : 'photon');
        }}
      />
      {googleActive ? (
        <GooglePickupMap value={value} focus={focus} onChange={tapped} onFail={onGoogleFail} label={labels.googleMap} markerTitle={labels.marker} />
      ) : (
        <>
          <LocationPicker value={value} focus={focus} boundary={boundary} onChange={tapped} label={labels.osmMap} markerTitle={labels.marker} />
          <p className="text-xs text-ink-muted" role={googleFailed ? 'status' : undefined}>
            {googleFailed ? 'تعذّر تحميل خرائط Google؛ تُعرض الخريطة البديلة (OpenStreetMap).' : 'الخريطة الحالية (OpenStreetMap) — تُستبدل بخرائط Google عند ضبط مفتاح Google Maps.'}
          </p>
        </>
      )}
      {value && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-cream px-3 py-2 text-sm" aria-live="polite">
          <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <span>الموقع المحدد: <b>{placeName ?? fallbackName}</b></span>
          <span dir="ltr" className="text-xs text-ink-muted">{value.lat.toFixed(5)}, {value.lng.toFixed(5)}</span>
          {searchName && <span className="basis-full text-xs text-ink-muted">العنوان من نتيجة البحث المختارة.</span>}
          <PointAddressStatus state={address.state} onRetry={address.retry} />
        </div>
      )}
    </>
  );
}
