import { useRef, useState } from 'react';
import type { AdminCataloguePort, AreaUpdateInput, CatalogueArea } from '@/application/adminCatalogue';
import type { ServiceArea } from '@/domain/types';
import { toast } from '@/shared/components/toast';
import { useWriteAttempt } from '../merchants/useWriteAttempt';
import { ZoneStatusDialogView } from '../../service-areas/ZoneStatusDialogView';
import { areaWriteMessage } from './messages';

/**
 * The live container of «إيقاف / تفعيل المنطقة»: the shared dialog with the server's counts, saved as the area's full
 * editable set with only `isActive` changed. Stopping an area stops its subdivisions through the server's
 * orderability chain; their own switches are not changed.
 */
export function LiveZoneStatusDialog({
  port,
  zone,
  row,
  onClose,
  onSaved,
}: {
  port: AdminCataloguePort;
  zone: ServiceArea | null;
  row: CatalogueArea | null;
  onClose: () => void;
  onSaved: (row: CatalogueArea) => void;
}) {
  const attempt = useWriteAttempt<AreaUpdateInput>();
  // Each zone shown is its own session (Codex review, 2026-12-14): «pending» and the error toast belong to the session
  // that sent the change; a late success still updates the list, a late failure is not shown in a newer dialog.
  const [seen, setSeen] = useState(zone?.id ?? null);
  const [opening, setOpening] = useState(0);
  if ((zone?.id ?? null) !== seen) {
    setSeen(zone?.id ?? null);
    setOpening((n) => n + 1);
  }
  const currentOpening = useRef(opening);
  currentOpening.current = opening;
  const [pendingOpening, setPendingOpening] = useState<number | null>(null);

  const confirm = async (active: boolean) => {
    if (!row) return false;
    const mine = opening;
    setPendingOpening(mine);
    const body = { nameAr: row.name, nameEn: row.nameEn, aliases: row.aliases, adminNotes: row.adminNotes, isActive: active };
    const out = await attempt.run(body, (b, key) => port.updateArea(row.areaId, b, key));
    const current = currentOpening.current === mine;
    setPendingOpening((p) => (p === mine ? null : p));
    if (!out.ok) {
      if (current) toast.error(areaWriteMessage(out.failure, !!row.parentAreaId));
      return false;
    }
    toast.success('تم تحديث حالة المنطقة');
    if (current) attempt.reset();
    onSaved(out.value);
    return true;
  };

  return (
    <ZoneStatusDialogView
      zone={zone}
      merchantsUsing={row?.merchantCoverageCount ?? 0}
      sections={row?.subdivisionCount ?? 0}
      orderCount={row?.orderCount ?? 0}
      onConfirm={confirm}
      onClose={() => { attempt.reset(); onClose(); }}
      pending={pendingOpening !== null && pendingOpening === opening}
    />
  );
}
