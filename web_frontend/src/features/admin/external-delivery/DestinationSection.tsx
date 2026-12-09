<<<<<<< HEAD
import { useCallback, useRef, useState } from 'react';
import { KeyRound, MapPin, X } from 'lucide-react';
import { mapProvider, reverseGeocode, searchGooglePlaces } from '@/app/maps';
import { DESTINATION_ADDRESS_MAX, type DestinationPoint, type ExternalDraftErrors } from '@/application/externalDelivery';
import type { LatLng } from '@/domain/types';
import { Field, FormSection, Input } from '@/shared/components/ui';
import { LocationSearchField } from '@/features/merchant/location/LocationSearchField';
import { GooglePickupMap } from '../merchants/GooglePickupMap';
=======
import { useCallback, useMemo, useRef, useState } from 'react';
import { KeyRound, MapPin, X } from 'lucide-react';
import { createGooglePlaceSearch, googleMapsConfigured, reverseGeocode } from '@/app/maps';
import { DESTINATION_ADDRESS_MAX, type DestinationPoint, type ExternalDraftErrors } from '@/application/externalDelivery';
import type { LatLng } from '@/domain/types';
import { Button, Field, FormSection, Input } from '@/shared/components/ui';
import { LocationSearchField } from '@/features/merchant/location/LocationSearchField';
import { GoogleDestinationMap } from './GoogleDestinationMap';
>>>>>>> origin/merge/yousef-omar

interface Props {
  destination: DestinationPoint | null;
  buildingDetails: string;
  errors: ExternalDraftErrors;
  onDestination: (d: DestinationPoint | null) => void;
  /** The Google address for a tapped point arrived (applied only if that point is still chosen). */
  onAddress: (position: LatLng, address: string) => void;
  onBuilding: (value: string) => void;
<<<<<<< HEAD
  onBlur: (field: 'destination' | 'buildingDetails') => void;
=======
>>>>>>> origin/merge/yousef-omar
}

/**
 * Section B: the customer's exact destination on **Google Maps** (owner 2026-12-08, D-A108) — a
 * Places search result or a tap on the map, never coordinates guessed from text and never the
 * first suggestion by itself. Google only: without a key, or if Google fails to load, the section
 * says so and offers no other map (no OpenStreetMap fallback for this flow).
 */
<<<<<<< HEAD
export function DestinationSection({ destination, buildingDetails, errors, onDestination, onAddress, onBuilding, onBlur }: Props) {
  const [mapFailed, setMapFailed] = useState(false);
  const [lookup, setLookup] = useState<'idle' | 'loading' | 'failed'>('idle');
  const lastTap = useRef<LatLng | null>(null);
  const onMapFail = useCallback(() => setMapFailed(true), []);

  const tapped = (position: LatLng) => {
=======
export function DestinationSection({ destination, buildingDetails, errors, onDestination, onAddress, onBuilding }: Props) {
  const [mapFailed, setMapFailed] = useState(false);
  const [searchReset, setSearchReset] = useState(0);
  const searcher = useMemo(() => createGooglePlaceSearch(), [searchReset]);
  const [lookup, setLookup] = useState<'idle' | 'loading' | 'failed'>('idle');
  const lastTap = useRef<LatLng | null>(null);
  const onMapFail = useCallback(() => {
    lastTap.current = null;
    setMapFailed(true);
  }, []);

  const tapped = (position: LatLng) => {
    setSearchReset((n) => n + 1);
>>>>>>> origin/merge/yousef-omar
    lastTap.current = position;
    setLookup('loading');
    onDestination({ position, address: '', placeId: null });
    void reverseGeocode(position).then((address) => {
      if (lastTap.current !== position) return; // a newer choice won
      if (address) { onAddress(position, address); setLookup('idle'); }
      else setLookup('failed');
    });
  };

<<<<<<< HEAD
  const unavailable = mapProvider !== 'google' || mapFailed;

  return (
    <FormSection title="ب. موقع العميل">
=======
  const unavailable = !googleMapsConfigured || mapFailed;

  return (
    <FormSection title="موقع العميل">
>>>>>>> origin/merge/yousef-omar
      {unavailable ? (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>
            {mapFailed
              ? 'تعذّر تحميل خرائط Google (المفتاح أو النطاق المسموح أو الاتصال). لا يمكن تحديد موقع العميل الآن.'
              : 'خرائط Google غير مهيأة هنا: اضبط VITE_GOOGLE_MAPS_API_KEY (مفتاح متصفح مقيّد بالنطاق). لا يمكن تحديد موقع العميل بدونها، ولا تُستخدم خريطة بديلة.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <LocationSearchField
<<<<<<< HEAD
            label="ابحث عن موقع العميل"
            placeholder="ابحث باسم المكان أو الشارع أو البناية…"
            searcher={searchGooglePlaces}
=======
            key={searchReset}
            label="ابحث عن موقع العميل"
            placeholder="ابحث باسم المكان أو الشارع أو البناية…"
            searcher={searcher}
>>>>>>> origin/merge/yousef-omar
            invalid={!!errors.destination}
            onSelect={(p) => {
              lastTap.current = null;
              setLookup('idle');
              onDestination({ position: p.position, address: [p.name, p.context].filter(Boolean).join('، '), placeId: p.id || null });
            }}
          />
<<<<<<< HEAD
          <GooglePickupMap
            value={destination?.position ?? null}
            onChange={tapped}
            onFail={onMapFail}
            label="تحديد موقع العميل على خريطة Google"
            markerTitle="موقع العميل المحدد"
=======
          <GoogleDestinationMap
            value={destination?.position ?? null}
            onChange={tapped}
            onFail={onMapFail}
>>>>>>> origin/merge/yousef-omar
          />
          <p className="text-xs text-ink-muted">اختر نتيجة من البحث أو اضغط على الخريطة لتحديد الموقع؛ اضغط مرة أخرى لتعديله.</p>
        </div>
      )}

<<<<<<< HEAD
      <SelectedDestination destination={destination} lookup={lookup} error={errors.destination} onClear={() => { lastTap.current = null; setLookup('idle'); onDestination(null); onBlur('destination'); }} />

      <Field label="تفاصيل البناية" optional error={errors.buildingDetails} hint="اسم أو رقم البناية، الطابق، الشقة أو علامة قريبة.">
        <Input value={buildingDetails} onChange={(e) => onBuilding(e.target.value)} onBlur={() => onBlur('buildingDetails')} maxLength={DESTINATION_ADDRESS_MAX} aria-invalid={!!errors.buildingDetails} />
=======
      {mapFailed && <Button variant="outline" size="sm" onClick={() => setMapFailed(false)}>إعادة تحميل الخريطة</Button>}
      <SelectedDestination destination={destination} lookup={lookup} error={errors.destination} onClear={() => { lastTap.current = null; setSearchReset((n) => n + 1); setLookup('idle'); onDestination(null); }} />

      <Field label="تفاصيل البناية" optional error={errors.buildingDetails} hint="اسم أو رقم البناية، الطابق، الشقة أو علامة قريبة.">
        <Input value={buildingDetails} onChange={(e) => onBuilding(e.target.value)} maxLength={DESTINATION_ADDRESS_MAX} aria-invalid={!!errors.buildingDetails} />
>>>>>>> origin/merge/yousef-omar
      </Field>
    </FormSection>
  );
}

function SelectedDestination({ destination, lookup, error, onClear }: { destination: DestinationPoint | null; lookup: 'idle' | 'loading' | 'failed'; error?: string; onClear: () => void }) {
  if (!destination) {
    return error ? <p role="alert" className="text-[13px] font-medium text-red-700">{error}</p> : null;
  }
  const { position, address } = destination;
  return (
    <div className="flex items-start gap-3 rounded-xl border border-cream-dark bg-cream/50 px-4 py-3 text-sm" aria-label="الموقع المحدد للعميل">
      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-bold text-ink">
          {address || (lookup === 'loading' ? 'جارٍ جلب العنوان من Google…' : 'موقع محدد على الخريطة')}
        </p>
        {!address && lookup === 'failed' && <p className="text-xs text-amber-800">لم يُرجع Google عنواناً لهذا الموقع؛ الموقع محفوظ، أضف وصفاً في تفاصيل البناية.</p>}
        <p className="text-xs text-ink-muted"><span dir="ltr">{position.lat.toFixed(5)}, {position.lng.toFixed(5)}</span></p>
      </div>
      <button
        type="button"
        onClick={onClear}
        className="flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-bold text-ink-soft hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300"
      >
        <X className="h-3.5 w-3.5" aria-hidden /> مسح الموقع
      </button>
    </div>
  );
}
