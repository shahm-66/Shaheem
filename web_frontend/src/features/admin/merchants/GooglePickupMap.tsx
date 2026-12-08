import { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import { loadGoogleMaps } from '@/app/maps';
import type { LatLng } from '@/domain/types';
import { useGoogleMap } from '@/shared/components/map/useGoogleMap';

const PICKED_ZOOM = 15;

/**
 * Merchant pickup point on **Google Maps** (owner, 2026-12-06): a tap on the map chooses the point;
 * a search result chooses it from the form. The marker only shows the choice (not draggable, no
 * separate pin button). `focus` moves the map without choosing. `onFail` lets the form fall back to
 * the current map when the API cannot load (bad key, referrer refused, offline). `label` and
 * `markerTitle` let the same picker choose another point (the external-delivery customer
 * destination, owner 2026-12-08).
 */
export function GooglePickupMap({
  value,
  focus,
  onChange,
  onFail,
  label = 'تحديد موقع المتجر على خريطة Google',
  markerTitle = 'موقع الاستلام المحدد',
}: {
  value: LatLng | null;
  focus?: LatLng | null;
  onChange: (p: LatLng) => void;
  onFail: () => void;
  label?: string;
  markerTitle?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const { map, maps, status } = useGoogleMap(container, loadGoogleMaps, value ?? undefined, value ? PICKED_ZOOM : 12);
  const marker = useRef<google.maps.Marker | null>(null);
  const change = useRef(onChange);
  change.current = onChange;

  useEffect(() => {
    if (status === 'failed') onFail();
  }, [status, onFail]);

  // Tap to choose.
  useEffect(() => {
    if (!map) return;
    const listener = map.addListener('click', (e: google.maps.MapMouseEvent) => {
      if (e.latLng) change.current({ lat: e.latLng.lat(), lng: e.latLng.lng() });
    });
    return () => listener.remove();
  }, [map]);

  // Show the chosen point and bring it into view.
  useEffect(() => {
    if (!map || !maps) return;
    if (!value) {
      marker.current?.setMap(null);
      marker.current = null;
      return;
    }
    marker.current ??= new maps.Marker({ map, clickable: false, title: markerTitle });
    marker.current.setPosition(value);
    map.panTo(value);
    if ((map.getZoom() ?? 0) < PICKED_ZOOM) map.setZoom(PICKED_ZOOM);
  }, [map, maps, value, markerTitle]);

  useEffect(() => {
    if (map && focus) map.panTo(focus);
  }, [map, focus]);

  useEffect(() => () => marker.current?.setMap(null), []);

  return (
    <div className="relative">
      <div ref={container} role="region" aria-label={label} className="h-52 w-full overflow-hidden rounded-xl border border-cream-deep bg-cream sm:h-64" />
      {status === 'loading' && (
        <p role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-ink-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> جارٍ تحميل خرائط Google…
        </p>
      )}
    </div>
  );
}
