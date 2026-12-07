import { useCallback, useRef, useState } from 'react';
import { Info, MapPin } from 'lucide-react';
import { useAppStore } from '@/app/state';
import { mapProvider, reverseGeocode, searchGooglePlaces } from '@/app/maps';
import { pickupLocationError, isUnchangedLegacyLocation } from '@/application/merchantLocation';
import type { LatLng, Merchant } from '@/domain/types';
import { governorateName } from '@/domain/governorates';
import { polygonCentroid } from '@/domain/geo';
import { Field, FormRow, FormSection } from '@/shared/components/ui';
import { LocationSearchField } from '@/features/merchant/location/LocationSearchField';
import { LocationPicker } from '../LocationPicker';
import { GooglePickupMap } from './GooglePickupMap';
import { AreaSelect } from '../service-areas/AreaSelect';
import { GovernorateSelect } from '../service-areas/GovernorateSelect';

export interface PickupValue {
  governorateId: string | null;
  areaId: string | null;
  pickup: LatLng | null;
}

/**
 * Governorate → Area (or Subdivision) → pickup point (owner decisions 2026-11-25 and 2026-12-02,
 * D-A94; no City layer). This is the **Merchant pickup point** the Captain drives to — not a customer
 * location. It is chosen by tapping the map or picking a search result (shop name, area or address,
 * anywhere valid — never limited by delivery zones, boundaries or priced areas). No draggable pin.
 * Changing the Governorate clears the Area and point; the Area is never derived from the coordinate.
 *
 * Map provider (owner, 2026-12-06): Google Maps + Places search when `VITE_GOOGLE_MAPS_API_KEY` is
 * configured — a tapped point also gets its Google address (reverse geocoding; a failure keeps the
 * point). Without a key, or if Google fails to load, the current OpenStreetMap map and search stay,
 * labelled as such (never presented as Google). Only the coordinates are saved; the stored address
 * label still comes from Governorate + Area (current data model).
 */
export function MerchantLocationFields({ value, existing, error, onChange }: { value: PickupValue; existing?: Merchant; error?: string; onChange: (patch: Partial<PickupValue>) => void }) {
  const areas = useAppStore((s) => s.areas);
  const [focus, setFocus] = useState<LatLng | null>(null);
  const [placeName, setPlaceName] = useState<string | null>(null);
  const [geocodeFailed, setGeocodeFailed] = useState(false);
  const [googleFailed, setGoogleFailed] = useState(false);
  const googleActive = mapProvider === 'google' && !googleFailed;
  const lastTap = useRef<LatLng | null>(null);
  const onGoogleFail = useCallback(() => setGoogleFailed(true), []);

  /** A tap chooses the point at once; the Google address follows when available. */
  const tapped = (p: LatLng) => {
    setPlaceName(null);
    setGeocodeFailed(false);
    onChange({ pickup: p });
    if (!googleActive) return;
    lastTap.current = p;
    void reverseGeocode(p).then((address) => {
      if (lastTap.current !== p) return; // a newer tap won
      if (address) setPlaceName(address);
      else setGeocodeFailed(true);
    });
  };
  const area = areas.find((a) => a.id === value.areaId);
  const legacy = !!existing && !existing.areaId;
  const liveError =
    value.pickup && area && !(legacy && isUnchangedLegacyLocation(existing, { ...value, pickup: value.pickup }))
      ? pickupLocationError(areas, { ...value, pickup: value.pickup })
      : null;

  return (
    <FormSection title="موقع المتجر / الاستلام">
      {legacy && (
        <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> سجل قديم بعنوان نصي: «{existing.address}». يبقى كما هو إلى أن تختار المحافظة والمنطقة.
        </p>
      )}
      <FormRow>
        <Field label="المحافظة" required={!legacy} htmlFor="merchant-governorate">
          <GovernorateSelect
            id="merchant-governorate"
            value={value.governorateId ?? ''}
            onChange={(e) => { setFocus(null); setPlaceName(null); onChange({ governorateId: e.target.value || null, areaId: null, pickup: null }); }}
          />
        </Field>
        <Field label="المنطقة" required={!legacy} htmlFor="merchant-area">
          <AreaSelect
            id="merchant-area"
            areas={areas}
            scope={{ by: 'governorate', id: value.governorateId ?? '' }}
            placeholder="اختر المنطقة"
            value={value.areaId ?? ''}
            onChange={(e) => {
              const next = areas.find((a) => a.id === e.target.value);
              if (next && next.polygon.length >= 3 && !value.pickup) setFocus(polygonCentroid(next.polygon));
              onChange({ areaId: e.target.value || null });
            }}
          />
        </Field>
      </FormRow>
      <Field
        label="موقع المتجر على الخريطة"
        required={!legacy}
        error={error || liveError || undefined}
        hint="اضغط على مكان المتجر في الخريطة أو ابحث عنه. يمكن التسجيل في أي موقع؛ مناطق التوصيل تُفعَّل من «أسعار التجار»."
      >
        <div className="space-y-2" data-invalid={!!(error || liveError)} tabIndex={error || liveError ? -1 : undefined}>
          <LocationSearchField
            label="ابحث باسم المتجر أو المنطقة أو العنوان"
            placeholder="ابحث باسم المتجر أو المنطقة أو العنوان"
            bounded={false}
            searcher={googleActive ? searchGooglePlaces : undefined}
            onSelect={(p) => { lastTap.current = null; setGeocodeFailed(false); setPlaceName([p.name, p.context].filter(Boolean).join('، ')); onChange({ pickup: p.position }); }}
          />
          {googleActive ? (
            <GooglePickupMap value={value.pickup} focus={focus} onChange={tapped} onFail={onGoogleFail} />
          ) : (
            <>
              <LocationPicker value={value.pickup} focus={focus} boundary={area?.polygon} onChange={tapped} />
              <p className="text-xs text-ink-muted" role={googleFailed ? 'status' : undefined}>
                {googleFailed ? 'تعذّر تحميل خرائط Google؛ تُعرض الخريطة البديلة (OpenStreetMap).' : 'الخريطة الحالية (OpenStreetMap) — تُستبدل بخرائط Google عند ضبط مفتاح Google Maps.'}
              </p>
            </>
          )}
          {value.pickup && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-cream px-3 py-2 text-sm" aria-live="polite">
              <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden />
              <span>الموقع المحدد: <b>{placeName ?? (area ? `${area.name}، ${governorateName(area.governorateId)}` : 'نقطة على الخريطة')}</b></span>
              <span dir="ltr" className="text-xs text-ink-muted">{value.pickup.lat.toFixed(5)}, {value.pickup.lng.toFixed(5)}</span>
              {geocodeFailed && <span className="basis-full text-xs text-ink-muted">تعذّر جلب العنوان من Google؛ الإحداثيات محفوظة ويمكنك المتابعة.</span>}
            </p>
          )}
        </div>
      </Field>
    </FormSection>
  );
}
