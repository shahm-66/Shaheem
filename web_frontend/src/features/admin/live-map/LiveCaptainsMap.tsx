import { useEffect, useRef, useState } from 'react';
import { Marker, Tooltip } from 'react-leaflet';
import type { LiveMapCaptain } from '@/application/captainLocations';
import { loadGoogleMaps, mapProvider } from '@/app/maps';
import { BaseMap } from '@/shared/components/map/BaseMap';
import { CAPTAIN_STATUS_COLOR, captainIcon } from '@/shared/components/map/markers';
import { useGoogleMap } from '@/shared/components/map/useGoogleMap';

const MAP_CLASS = 'h-[clamp(260px,55dvh,620px)]';

/**
 * The live map's drawing surface. Only fresh positions are pinned (stale ones are listed beside the
 * map). Google Maps when a key is configured; the current OpenStreetMap map otherwise, or if Google
 * fails to load (with a note). Markers are keyed by Captain id, so a refresh moves a marker instead
 * of adding one.
 */
export function LiveCaptainsMap({ captains, selectedId, onSelect }: { captains: LiveMapCaptain[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const [googleFailed, setGoogleFailed] = useState(false);
  const pins = captains.filter((c) => !c.stale);
  if (mapProvider === 'google' && !googleFailed) return <GoogleCaptainsMap pins={pins} selectedId={selectedId} onSelect={onSelect} onFail={() => setGoogleFailed(true)} />;
  return (
    <div className="space-y-2">
      {googleFailed && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">تعذّر تحميل خرائط Google؛ تُعرض الخريطة البديلة.</p>}
      <BaseMap className={MAP_CLASS} zoom={12} label="خريطة الكباتن المتاحين">
        {pins.map((c) => (
          <Marker
            key={c.captainUserId}
            position={[c.position.lat, c.position.lng]}
            icon={captainIcon('available', 'reported', selectedId === c.captainUserId)}
            eventHandlers={{ click: () => onSelect(c.captainUserId) }}
            keyboard
            title={c.fullName}
          >
            <Tooltip direction="top" offset={[0, -18]}>{c.fullName} — متاح</Tooltip>
          </Marker>
        ))}
      </BaseMap>
    </div>
  );
}

function GoogleCaptainsMap({ pins, selectedId, onSelect, onFail }: { pins: LiveMapCaptain[]; selectedId: string | null; onSelect: (id: string) => void; onFail: () => void }) {
  const container = useRef<HTMLDivElement>(null);
  const { map, maps, status } = useGoogleMap(container, loadGoogleMaps, undefined, 12);
  const markers = useRef(new Map<string, google.maps.Marker>());

  useEffect(() => { if (status === 'failed') onFail(); }, [status, onFail]);

  useEffect(() => {
    if (!map || !maps) return;
    const live = new Set(pins.map((p) => p.captainUserId));
    for (const [id, m] of markers.current) {
      if (!live.has(id)) { maps.event.clearInstanceListeners(m); m.setMap(null); markers.current.delete(id); }
    }
    for (const p of pins) {
      const selected = p.captainUserId === selectedId;
      const icon: google.maps.Symbol = { path: maps.SymbolPath.CIRCLE, scale: selected ? 11 : 9, fillColor: CAPTAIN_STATUS_COLOR.available, fillOpacity: 1, strokeColor: '#ffffff', strokeWeight: 3 };
      const existing = markers.current.get(p.captainUserId);
      if (existing) {
        existing.setPosition(p.position);
        existing.setIcon(icon);
        continue;
      }
      const marker = new maps.Marker({ map, position: p.position, title: `${p.fullName} — متاح`, icon });
      marker.addListener('click', () => onSelect(p.captainUserId));
      markers.current.set(p.captainUserId, marker);
    }
  }, [map, maps, pins, selectedId, onSelect]);

  useEffect(() => () => {
    for (const m of markers.current.values()) { maps?.event.clearInstanceListeners(m); m.setMap(null); }
    markers.current.clear();
  }, [maps]);

  return (
    <div className="relative">
      <div ref={container} className={`${MAP_CLASS} w-full overflow-hidden rounded-2xl bg-cream-dark`} role="region" aria-label="خريطة الكباتن المتاحين" />
      {status === 'loading' && <p role="status" className="absolute inset-0 grid place-items-center text-sm text-ink-muted">جارٍ تحميل خرائط Google…</p>}
    </div>
  );
}
