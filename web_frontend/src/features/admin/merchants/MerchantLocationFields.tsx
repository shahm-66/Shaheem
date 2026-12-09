import { useState } from 'react';
import { Info } from 'lucide-react';
import { useAppStore } from '@/app/state';
import { pickupLocationError, isUnchangedLegacyLocation } from '@/application/merchantLocation';
import type { LatLng, Merchant } from '@/domain/types';
import { governorateName } from '@/domain/governorates';
import { polygonCentroid } from '@/domain/geo';
import { Field, FormRow, FormSection } from '@/shared/components/ui';
import { PickupPointPicker } from './PickupPointPicker';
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
 * Map and search: Google when a key is configured, otherwise OpenStreetMap (`PickupPointPicker`, D-A113).
 */
export function MerchantLocationFields({ value, existing, error, onChange }: { value: PickupValue; existing?: Merchant; error?: string; onChange: (patch: Partial<PickupValue>) => void }) {
  const areas = useAppStore((s) => s.areas);
  const [focus, setFocus] = useState<LatLng | null>(null);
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
            onChange={(e) => { setFocus(null); onChange({ governorateId: e.target.value || null, areaId: null, pickup: null }); }}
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
          <PickupPointPicker
            value={value.pickup}
            focus={focus}
            boundary={area?.polygon}
            resetKey={value.governorateId}
            fallbackName={area ? `${area.name}، ${governorateName(area.governorateId)}` : 'نقطة على الخريطة'}
            onChange={(p) => onChange({ pickup: p })}
          />
        </div>
      </Field>
    </FormSection>
  );
}
