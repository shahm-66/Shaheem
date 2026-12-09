import { useEffect, useRef, useState, type RefObject } from 'react';
import type { LatLng } from '@/domain/types';

export type GoogleMapsLoader = () => Promise<typeof google.maps>;
export type GoogleMapStatus = 'loading' | 'ready' | 'failed';

/** Amman, used only to frame an empty map; never stored or shown as a location. */
const DEFAULT_CENTER: LatLng = { lat: 31.9539, lng: 35.9106 };

/**
 * Creates one Google map in `container` once the API is loaded, and disposes of it (listeners
 * included) on unmount. Returns the loaded API too, so callers never depend on the `google` global. RTL-friendly controls; no Street View or map-type switcher.
 */
export function useGoogleMap(container: RefObject<HTMLDivElement>, load: GoogleMapsLoader, center?: LatLng, zoom = 13) {
  const [status, setStatus] = useState<GoogleMapStatus>('loading');
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [api, setApi] = useState<typeof google.maps | null>(null);
  const initial = useRef({ center: center ?? DEFAULT_CENTER, zoom });

  useEffect(() => {
    let live = true;
    let created: google.maps.Map | null = null;
    let loaded: typeof google.maps | null = null;
    load()
      .then((maps) => {
        if (!live || !container.current) return;
        loaded = maps;
        created = new maps.Map(container.current, {
          center: initial.current.center,
          zoom: initial.current.zoom,
          clickableIcons: false,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: false,
          gestureHandling: 'cooperative',
        });
        setApi(maps);
        setMap(created);
        setStatus('ready');
      })
      .catch(() => live && setStatus('failed'));
    return () => {
      live = false;
      if (created && loaded) loaded.event.clearInstanceListeners(created);
    };
  }, [container, load]);

  /** `maps` is the loaded API: build markers from it rather than from the `google` global. */
  return { map, maps: api, status };
}
