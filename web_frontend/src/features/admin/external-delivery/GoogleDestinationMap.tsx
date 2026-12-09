import { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import { loadGoogleMaps } from '@/app/maps';
import type { LatLng } from '@/domain/types';
import { useGoogleMap } from '@/shared/components/map/useGoogleMap';

const PICKED_ZOOM = 15;

/** Shows the exact Google point selected for the external delivery review. */
export function GoogleDestinationMap({
  value,
  onChange,
  onFail,
}: {
  value: LatLng | null;
  onChange: (p: LatLng) => void;
  onFail: () => void;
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
    marker.current ??= new maps.Marker({ map, clickable: false, title: 'موقع العميل المحدد' });
    marker.current.setPosition(value);
    map.panTo(value);
    if ((map.getZoom() ?? 0) < PICKED_ZOOM) map.setZoom(PICKED_ZOOM);
  }, [map, maps, value]);

  useEffect(() => () => marker.current?.setMap(null), []);

  return (
    <div className="relative">
      <div ref={container} role="region" aria-label="تحديد موقع العميل على خريطة Google" className="h-52 w-full overflow-hidden rounded-xl border border-cream-deep bg-cream sm:h-64" />
      {status === 'loading' && (
        <p role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-ink-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> جارٍ تحميل خرائط Google…
        </p>
      )}
    </div>
  );
}
