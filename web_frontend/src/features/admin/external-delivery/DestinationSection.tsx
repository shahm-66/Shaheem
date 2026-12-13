import { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyRound, MapPin, X } from 'lucide-react';
import { createGooglePlaceSearch, googleMapsConfigured } from '@/app/maps';
import type { DestinationPoint, ExternalDraftErrors } from '@/application/externalDelivery';
import type { PointAddressPort } from '@/application/pointAddress';
import type { LatLng } from '@/domain/types';
import { Button, Field, FormSection, Input } from '@/shared/components/ui';
import { LocationSearchField } from '@/features/merchant/location/LocationSearchField';
import { PointAddressStatus } from '../point-address/PointAddressStatus';
import { usePointAddress, type PointAddressState } from '../point-address/usePointAddress';
import { GoogleDestinationMap } from './GoogleDestinationMap';

interface Props {
  destination: DestinationPoint | null;
  buildingDetails: string;
  errors: ExternalDraftErrors;
  onDestination: (d: DestinationPoint | null) => void;
  /** The Google address for a tapped point arrived (applied only if that point is still chosen). */
  onAddress: (position: LatLng, address: string) => void;
  onBuilding: (value: string) => void;
  /** The server's address lookup for a tapped point (D-A124). */
  addressLookup: PointAddressPort | undefined;
  /** The chosen branch. Changing it stops a lookup that is still running. */
  branchId: string;
  /** The form is locked: taps change nothing and ask for nothing. */
  locked: boolean;
}

/**
 * Section B: the customer's exact destination on **Google Maps** (owner 2026-12-08, D-A108) — a
 * Places search result or a tap on the map, never coordinates guessed from text and never the
 * first suggestion by itself. Google only: without a key, or if Google fails to load, the section
 * says so and offers no other map (no OpenStreetMap fallback for this flow).
 */
export function DestinationSection({ destination, buildingDetails, errors, onDestination, onAddress, onBuilding, addressLookup, branchId, locked }: Props) {
  const [mapFailed, setMapFailed] = useState(false);
  const [searchReset, setSearchReset] = useState(0);
  const searcher = useMemo(() => createGooglePlaceSearch(), [searchReset]);
  const lookup = usePointAddress(addressLookup, onAddress);
  const { cancel, stop } = lookup;
  const onMapFail = useCallback(() => {
    stop();
    setMapFailed(true);
  }, [stop]);

  useEffect(() => stop(), [branchId, locked, stop]);
  const cleared = !destination;
  useEffect(() => { if (cleared) cancel(); }, [cleared, cancel]);

  const tapped = (position: LatLng) => {
    if (locked) return;
    setSearchReset((n) => n + 1);
    onDestination({ position, address: '', placeId: null });
    lookup.tapped(position);
  };

  const unavailable = !googleMapsConfigured || mapFailed;

  return (
    <FormSection title="موقع العميل">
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
            key={searchReset}
            label="ابحث عن موقع العميل"
            placeholder="ابحث باسم المكان أو الشارع أو البناية…"
            searcher={searcher}
            invalid={!!errors.destination}
            onSelect={(p) => {
              cancel(); // the suggestion brings its own address
              onDestination({ position: p.position, address: [p.name, p.context].filter(Boolean).join('، '), placeId: p.id || null });
            }}
          />
          <GoogleDestinationMap
            value={destination?.position ?? null}
            onChange={tapped}
            onFail={onMapFail}
          />
          <p className="text-xs text-ink-muted">اختر نتيجة من البحث أو اضغط على الخريطة لتحديد الموقع؛ اضغط مرة أخرى لتعديله.</p>
        </div>
      )}

      {mapFailed && <Button variant="outline" size="sm" onClick={() => setMapFailed(false)}>إعادة تحميل الخريطة</Button>}
      <SelectedDestination destination={destination} lookup={lookup.state} onRetry={lookup.retry} error={errors.destination} onClear={() => { cancel(); setSearchReset((n) => n + 1); onDestination(null); }} />

      <Field label="تفاصيل البناية" optional error={errors.buildingDetails} hint="اسم أو رقم البناية، الطابق، الشقة أو علامة قريبة. العنوان وتفاصيل البناية معاً حتى 500 حرف.">
        <Input value={buildingDetails} onChange={(e) => onBuilding(e.target.value)} aria-invalid={!!errors.buildingDetails} />
      </Field>
    </FormSection>
  );
}

function SelectedDestination({ destination, lookup, onRetry, error, onClear }: { destination: DestinationPoint | null; lookup: PointAddressState; onRetry: () => void; error?: string; onClear: () => void }) {
  if (!destination) {
    return error ? <p role="alert" className="text-[13px] font-medium text-red-700">{error}</p> : null;
  }
  const { position, address } = destination;
  return (
    <div className="flex items-start gap-3 rounded-xl border border-cream-dark bg-cream/50 px-4 py-3 text-sm" aria-label="الموقع المحدد للعميل">
      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-bold text-ink">{address || 'موقع محدد على الخريطة'}</p>
        {address && lookup.status === 'idle' && <p className="text-xs text-ink-muted">العنوان من نتيجة البحث المختارة.</p>}
        <PointAddressStatus state={lookup} onRetry={onRetry} kept="الموقع المحدد محفوظ؛ أضف وصفاً في تفاصيل البناية." />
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
