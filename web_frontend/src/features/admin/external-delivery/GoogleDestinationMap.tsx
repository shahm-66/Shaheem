import type { LatLng } from '@/domain/types';
import { GooglePickupMap } from '../merchants/GooglePickupMap';

/** Shows the exact Google point selected for the external delivery review (same map as the Merchant pickup, D-A113). */
export function GoogleDestinationMap({ value, onChange, onFail }: { value: LatLng | null; onChange: (p: LatLng) => void; onFail: () => void }) {
  return (
    <GooglePickupMap
      value={value}
      onChange={onChange}
      onFail={onFail}
      label="تحديد موقع العميل على خريطة Google"
      markerTitle="موقع العميل المحدد"
    />
  );
}
