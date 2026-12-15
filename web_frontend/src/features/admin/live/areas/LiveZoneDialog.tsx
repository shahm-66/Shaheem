import { useRef, useState } from 'react';
import type { AdminCataloguePort, AreaCreateInput, AreaUpdateInput, CatalogueArea } from '@/application/adminCatalogue';
import type { ServiceArea } from '@/domain/types';
import { toast } from '@/shared/components/toast';
import { useWriteAttempt } from '../merchants/useWriteAttempt';
import type { GovernorateChoice } from '../../service-areas/GovernorateSelect';
import { ZoneDialogView, type ZoneEditing, type ZoneFormValues } from '../../service-areas/ZoneDialogView';
import { areaWriteMessage } from './messages';

/**
 * The live container of the area / subdivision form (`/admin/areas`): the shared `ZoneDialogView` over the SHAHM
 * API. Editing sends the full editable set and keeps what the form does not show (English name, status); the
 * governorate stays visible but locked, because the server fixes it after creation. A new subdivision is created
 * active under its parent. One `Idempotency-Key` per attempt; an unknown outcome keeps it for the retry. The server
 * checks every name; nothing is validated here.
 */
export function LiveZoneDialog({
  port,
  editing,
  areas,
  rows,
  governorates,
  parentPath,
  onClose,
  onSaved,
}: {
  port: AdminCataloguePort;
  editing: ZoneEditing | null;
  areas: ServiceArea[];
  /** The server rows behind `areas`, for the fields the form does not show. */
  rows: Map<string, CatalogueArea>;
  governorates: readonly GovernorateChoice[];
  parentPath: (parent: ServiceArea) => string;
  onClose: () => void;
  /** A confirmed save; `created` re-reads the list, an edit replaces the row with the server's answer. */
  onSaved: (row: CatalogueArea, created: boolean) => void;
}) {
  // One attempt per kind of write, each keeping its own key and exact body until the outcome is known.
  const editAttempt = useWriteAttempt<AreaUpdateInput>();
  const createAttempt = useWriteAttempt<AreaCreateInput>();
  // Each opening is its own session (Codex review, 2026-12-14). «pending», the error toast and the attempts belong to
  // the session that started the save; a late answer for a closed one still refreshes the list and confirms a success,
  // but never shows its failure in, blocks, or resets a newer dialog.
  const [seen, setSeen] = useState(editing);
  const [opening, setOpening] = useState(0);
  if (editing !== seen) {
    setSeen(editing);
    setOpening((n) => n + 1);
  }
  const currentOpening = useRef(opening);
  currentOpening.current = opening;
  const [pendingOpening, setPendingOpening] = useState<number | null>(null);

  const close = () => { editAttempt.reset(); createAttempt.reset(); onClose(); };

  const save = async (values: ZoneFormValues) => {
    if (!editing) return false;
    const aliases = values.aliases.map((a) => a.trim()).filter(Boolean);
    const adminNotes = values.notes.trim() || null;
    const section = editing.mode === 'section' || !!(editing.mode === 'edit' && editing.zone.parentId);
    const mine = opening;
    setPendingOpening(mine);
    const out =
      editing.mode === 'edit'
        ? await (() => {
            const row = rows.get(editing.zone.id)!;
            const body = { nameAr: values.name, nameEn: row.nameEn, aliases, adminNotes, isActive: row.active };
            return editAttempt.run(body, (b, key) => port.updateArea(row.areaId, b, key));
          })()
        : await createAttempt.run(
            { governorateId: editing.parent.governorateId, parentAreaId: editing.parent.id, nameAr: values.name, nameEn: null, aliases, adminNotes, isActive: true },
            (b, key) => port.createArea(b, key),
          );
    const current = currentOpening.current === mine;
    setPendingOpening((p) => (p === mine ? null : p));
    if (!out.ok) {
      // A refusal for a dialog that was closed meanwhile is not shown: nothing was saved, and the open dialog is another.
      if (current) toast.error(areaWriteMessage(out.failure, section));
      return false;
    }
    toast.success(editing.mode === 'edit' ? 'تم الحفظ' : 'تمت إضافة التفرع');
    if (current) {
      editAttempt.reset();
      createAttempt.reset();
    }
    onSaved(out.value, editing.mode !== 'edit');
    return true;
  };

  return (
    <ZoneDialogView
      editing={editing}
      areas={areas}
      onClose={close}
      onSubmit={save}
      governorates={governorates}
      governorateLocked
      parentPath={parentPath}
      pending={pendingOpening !== null && pendingOpening === opening}
    />
  );
}
