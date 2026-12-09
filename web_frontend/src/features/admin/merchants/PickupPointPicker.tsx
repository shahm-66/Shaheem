import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { createGooglePlaceSearch, googleMapsConfigured, reverseGeocode } from '@/app/maps';
import type { LatLng } from '@/domain/types';
import { LocationSearchField } from '@/features/merchant/location/LocationSearchField';
import { LocationPicker } from '../LocationPicker';
import { GooglePickupMap } from './GooglePickupMap';

/**
 * The Merchant pickup point: search + map + the chosen point (D-A113 §6, ported from Omar's
 * `GooglePickupMap` and merged with our Google adapter). Used by the live `/admin/merchants`
 * create/edit (`LivePickupFields`) and the demo merchant form (`MerchantLocationFields`).
 *
 * - With a Google key (`VITE_GOOGLE_MAPS_API_KEY`): Google Maps + Places search; a tapped point also
 *   gets its Google address (reverse geocoding; a failure keeps the point).
 * - Without a key, or when Google fails to load: the OpenStreetMap map and Photon search, labelled
 *   as such (never presented as Google).
 *
 * The point is chosen only by a tap or a search result (no draggable marker), anywhere valid.
 * Only the coordinates are saved; the address shown here is a display aid and is never stored.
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
}: {
  value: LatLng | null;
  onChange: (p: LatLng) => void;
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
}) {
  const [placeName, setPlaceName] = useState<string | null>(null);
  const [geocodeFailed, setGeocodeFailed] = useState(false);
  const [googleFailed, setGoogleFailed] = useState(false);
  const googleActive = googleMapsConfigured && !googleFailed;
  // One searcher per mount: `usePlaceSearch` restarts when the searcher's identity changes.
  const googleSearch = useMemo(() => (googleActive ? createGooglePlaceSearch() : undefined), [googleActive]);
  const lastTap = useRef<LatLng | null>(null);
  const onGoogleFail = useCallback(() => {
    lastTap.current = null;
    setGoogleFailed(true);
  }, []);

  useEffect(() => {
    lastTap.current = null;
    setPlaceName(null);
    setGeocodeFailed(false);
  }, [resetKey]);

  const report = useRef(onAddress);
  report.current = onAddress;
  useEffect(() => { report.current?.(placeName); }, [placeName]);

  /** A tap chooses the point at once; the Google address follows when available. */
  const tapped = (p: LatLng) => {
    setPlaceName(null);
    setGeocodeFailed(false);
    onChange(p);
    if (!googleActive) return;
    lastTap.current = p;
    void reverseGeocode(p).then((address) => {
      if (lastTap.current !== p) return; // a newer choice won
      if (address) setPlaceName(address);
      else setGeocodeFailed(true);
    });
  };

  return (
    <>
      <LocationSearchField
        label={labels.search}
        placeholder={labels.search}
        bounded={false}
        searcher={googleSearch}
        onSelect={(p) => {
          lastTap.current = null;
          setGeocodeFailed(false);
          setPlaceName([p.name, p.context].filter(Boolean).join('، '));
          onChange(p.position);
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
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-cream px-3 py-2 text-sm" aria-live="polite">
          <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <span>الموقع المحدد: <b>{placeName ?? fallbackName}</b></span>
          <span dir="ltr" className="text-xs text-ink-muted">{value.lat.toFixed(5)}, {value.lng.toFixed(5)}</span>
          {geocodeFailed && <span className="basis-full text-xs text-ink-muted">تعذّر جلب العنوان من Google؛ الإحداثيات محفوظة ويمكنك المتابعة.</span>}
        </p>
      )}
    </>
  );
}
