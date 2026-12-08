import { useState } from 'react';
import { MapPin } from 'lucide-react';
import { useBackend } from '@/app/backend';
import { areaOptionLabel, selectablePickupAreas, type AdminReadFailure } from '@/application/adminMerchants';
import type { LatLng } from '@/domain/types';
import { Button, Field, FormRow, FormSection, Select } from '@/shared/components/ui';
import { LocationSearchField } from '@/features/merchant/location/LocationSearchField';
import { LocationPicker } from '../../LocationPicker';
import { readFailureMessage } from './messages';
import { useAdminRead } from './useAdminRead';

export interface LivePickupValue {
  governorateId: string | null;
  areaId: string | null;
  pickup: LatLng | null;
}

/** (0,0) and anything outside the coordinate ranges is "not set" (`PICKUP_REQUIRED` rule; the server refuses it too). */
export const isUsablePoint = (p: LatLng | null): p is LatLng =>
  !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && !(p.lat === 0 && p.lng === 0);

function ReadError({ failure, onRetry }: { failure: AdminReadFailure; onRetry: () => void }) {
  return (
    <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-800">
      {readFailureMessage(failure)}
      <Button size="sm" variant="ghost" onClick={onRetry}>إعادة المحاولة</Button>
    </p>
  );
}

/**
 * Governorate → Area (or subdivision) → pickup point, from the live catalogue (D-A94). The point comes
 * from a map tap or a place-search result (anywhere valid; never limited by delivery areas, no
 * geofence). Place search is a convenience: when it fails, tapping the map still works. The server
 * derives the governorate from the area; the governorate picker only narrows the area list.
 */
export function LivePickupFields({
  value,
  errors,
  onChange,
  title = 'موقع المتجر / الاستلام',
}: {
  value: LivePickupValue;
  errors: { areaId?: string; pickup?: string };
  onChange: (patch: Partial<LivePickupValue>) => void;
  title?: string;
}) {
  const backend = useBackend();
  const port = backend?.adminMerchants;
  const governorates = useAdminRead(() => port!.governorates(), 'governorates');
  const areas = useAdminRead(
    () => (value.governorateId ? port!.areas(value.governorateId) : Promise.resolve({ ok: true as const, value: [] })),
    value.governorateId ?? '',
  );
  const [placeName, setPlaceName] = useState<string | null>(null);
  const areaList = areas.state.status === 'ok' ? areas.state.value : [];
  const selectable = selectablePickupAreas(areaList);
  // An existing (possibly now inactive) area stays visible so the form shows what is stored.
  const current = areaList.find((a) => a.areaId === value.areaId);
  const options = current && !selectable.includes(current) ? [current, ...selectable] : selectable;

  return (
    <FormSection title={title}>
      <FormRow>
        <Field label="المحافظة" required htmlFor="live-merchant-governorate">
          {governorates.state.status === 'failed' ? (
            <ReadError failure={governorates.state.failure} onRetry={() => governorates.reload()} />
          ) : (
            <Select
              id="live-merchant-governorate"
              value={value.governorateId ?? ''}
              disabled={governorates.state.status === 'loading'}
              onChange={(e) => { setPlaceName(null); onChange({ governorateId: e.target.value || null, areaId: null }); }}
            >
              <option value="">{governorates.state.status === 'loading' ? 'جارٍ تحميل المحافظات…' : 'اختر المحافظة'}</option>
              {governorates.state.status === 'ok' &&
                governorates.state.value
                  .filter((g) => g.active || g.governorateId === value.governorateId)
                  .map((g) => <option key={g.governorateId} value={g.governorateId}>{g.active ? g.name : `${g.name} (موقوفة)`}</option>)}
            </Select>
          )}
        </Field>
        <Field label="المنطقة" required error={errors.areaId} htmlFor="live-merchant-area">
          {areas.state.status === 'failed' ? (
            <ReadError failure={areas.state.failure} onRetry={() => areas.reload()} />
          ) : (
            <Select
              id="live-merchant-area"
              value={value.areaId ?? ''}
              disabled={!value.governorateId || areas.state.status === 'loading'}
              aria-invalid={!!errors.areaId}
              onChange={(e) => onChange({ areaId: e.target.value || null })}
            >
              <option value="">{!value.governorateId ? 'اختر المحافظة أولاً' : areas.state.status === 'loading' ? 'جارٍ تحميل المناطق…' : options.length ? 'اختر المنطقة' : 'لا توجد مناطق مفعّلة في هذه المحافظة'}</option>
              {options.map((a) => <option key={a.areaId} value={a.areaId}>{areaOptionLabel(a, areaList)}{a.active ? '' : ' (موقوفة)'}</option>)}
            </Select>
          )}
        </Field>
      </FormRow>
      <Field
        label="موقع المتجر على الخريطة"
        required
        error={errors.pickup}
        hint="اضغط على مكان المتجر في الخريطة أو ابحث عنه. يمكن التسجيل في أي موقع؛ مناطق التوصيل والأسعار تُحدَّد لاحقاً."
      >
        <div className="space-y-2" data-invalid={!!errors.pickup} tabIndex={errors.pickup ? -1 : undefined}>
          <LocationSearchField
            label="ابحث باسم المتجر أو المنطقة أو العنوان"
            placeholder="ابحث باسم المتجر أو المنطقة أو العنوان"
            bounded={false}
            onSelect={(p) => { setPlaceName([p.name, p.context].filter(Boolean).join('، ')); onChange({ pickup: p.position }); }}
          />
          <LocationPicker value={isUsablePoint(value.pickup) ? value.pickup : null} onChange={(p) => { setPlaceName(null); onChange({ pickup: p }); }} />
          {isUsablePoint(value.pickup) && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-cream px-3 py-2 text-sm" aria-live="polite">
              <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden />
              <span>الموقع المحدد: <b>{placeName ?? (current ? areaOptionLabel(current, areaList) : 'نقطة على الخريطة')}</b></span>
              <span dir="ltr" className="text-xs text-ink-muted">{value.pickup.lat.toFixed(5)}, {value.pickup.lng.toFixed(5)}</span>
            </p>
          )}
        </div>
      </Field>
    </FormSection>
  );
}
