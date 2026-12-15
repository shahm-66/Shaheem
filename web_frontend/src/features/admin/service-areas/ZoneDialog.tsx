import { useAppStore } from '@/app/state';
import { reportResult } from '@/shared/components/toast';
import { ZoneDialogView, type ZoneEditing, type ZoneFormValues } from './ZoneDialogView';

export type { ZoneEditing } from './ZoneDialogView';

/**
 * The demo container of the area / subdivision form: saves to the demo store. The form itself is the shared
 * `ZoneDialogView`, also used by the live Delivery Areas page with the SHAHM API.
 */
export function ZoneDialog({ editing, onClose }: { editing: ZoneEditing | null; onClose: () => void }) {
  const areas = useAppStore((s) => s.areas);
  const createZone = useAppStore((s) => s.createZone);
  const updateZone = useAppStore((s) => s.updateZone);

  const save = (base: ZoneFormValues) => {
    if (!editing) return false;
    // Same rule as the form: a subdivision is a row whose parent is on the page.
    const parent = editing.mode === 'section' ? editing.parent : editing.zone.parentId ? areas.find((a) => a.id === editing.zone.parentId) ?? null : null;
    const isSection = !!parent;
    const result =
      editing.mode === 'edit'
        ? updateZone(editing.zone.id, isSection ? { name: base.name, aliases: base.aliases, notes: base.notes } : base)
        : createZone({ ...base, parentId: editing.parent.id });
    return reportResult(result, editing.mode === 'edit' ? 'تم الحفظ' : 'تمت إضافة التفرع');
  };

  return <ZoneDialogView editing={editing} areas={areas} onClose={onClose} onSubmit={save} />;
}
