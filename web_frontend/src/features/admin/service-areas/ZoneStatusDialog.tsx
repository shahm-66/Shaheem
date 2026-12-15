import { useAppStore } from '@/app/state';
import { areaUsage } from '@/application/queries';
import type { ServiceArea } from '@/domain/types';
import { reportResult } from '@/shared/components/toast';
import { ZoneStatusDialogView } from './ZoneStatusDialogView';

/**
 * The demo container of «إيقاف / تفعيل المنطقة»: counts and saves with the demo store. The dialog itself is the
 * shared `ZoneStatusDialogView`, also used by the live Delivery Areas page with the server's counts.
 */
export function ZoneStatusDialog({ zone, onClose }: { zone: ServiceArea | null; onClose: () => void }) {
  const setStatus = useAppStore((s) => s.setServiceAreaStatus);
  const coverage = useAppStore((s) => s.coverage);
  const areas = useAppStore((s) => s.areas);
  const orders = useAppStore((s) => s.orders);
  const usage = zone ? areaUsage({ coverage, orders }, zone.id) : { merchants: 0, orders: 0 };
  const sections = zone ? areas.filter((a) => a.parentId === zone.id).length : 0;

  return (
    <ZoneStatusDialogView
      zone={zone}
      merchantsUsing={usage.merchants}
      sections={sections}
      orderCount={usage.orders}
      onConfirm={(active) => !!zone && reportResult(setStatus(zone.id, active), 'تم تحديث حالة المنطقة')}
      onClose={onClose}
    />
  );
}
