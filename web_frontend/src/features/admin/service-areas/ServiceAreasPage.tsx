import { useAppStore } from '@/app/state';
import { areaUsage } from '@/application/queries';
import { OpenDecision } from '@/shared/components/ui';
import { ServiceAreasScreen } from './ServiceAreasScreen';
import { ZoneDialog } from './ZoneDialog';
import { ZoneStatusDialog } from './ZoneStatusDialog';
import { DeliveryRoutesCard } from './DeliveryRoutesCard';
import { AreaBundleDialog } from './AreaBundleDialog';

/**
 * The demo Delivery Areas page (`/demo/admin/areas`): the shared `ServiceAreasScreen` over the demo store, with the
 * demo dialogs. Routes saved earlier are listed below the table; new routes are no longer created here (owner,
 * 2026-11-25). The live page (`/admin/areas`) uses the same screen over the SHAHM API.
 */
export function ServiceAreasPage() {
  // The demo page is the data container: it reads the demo store and hands plain data to the screen.
  const areas = useAppStore((s) => s.areas);
  const coverage = useAppStore((s) => s.coverage);
  const orders = useAppStore((s) => s.orders);

  return (
    <ServiceAreasScreen
      areas={areas}
      usageOf={(id) => areaUsage({ coverage, orders }, id)}
      belowTable={(governorateId) => <DeliveryRoutesCard governorateId={governorateId} />}
      footer={<OpenDecision id="CR-1.4 §1.2">قائمة المناطق الرسمية لم تُعتمد بعد؛ المناطق الحالية بيانات عرض. حدود المناطق القديمة محفوظة كبيانات سابقة ولا تُعدَّل من هنا.</OpenDecision>}
      dialogs={(d) => (
        <>
          <ZoneDialog editing={d.editing} onClose={d.closeEditing} />
          <ZoneStatusDialog zone={d.toggling} onClose={d.closeToggling} />
          <AreaBundleDialog open={d.bundling} onClose={d.closeBundling} onCreated={d.bundleCreated} />
        </>
      )}
    />
  );
}
