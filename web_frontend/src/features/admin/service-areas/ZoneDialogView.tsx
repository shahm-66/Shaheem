import { useRef, useState } from 'react';
import type { ServiceArea } from '@/domain/types';
import { areaFullPath } from '@/domain/regions';
import { Button, Dialog, Field, Input, Textarea } from '@/shared/components/ui';
import { GovernorateSelect, type GovernorateChoice } from './GovernorateSelect';

/**
 * What the dialog edits: a row's area or subdivision, or a new subdivision under a row's area.
 * Top-level areas are created only through «إضافة حزمة مناطق» (D-A107, 2026-12-08), so there is no
 * standalone "new area" mode.
 */
export type ZoneEditing = { mode: 'section'; parent: ServiceArea } | { mode: 'edit'; zone: ServiceArea };

/** The form's values, as typed; the container decides how to save them. */
export interface ZoneFormValues {
  governorateId: string;
  name: string;
  aliases: string[];
  notes: string;
}

const EMPTY = { governorateId: '', name: '', aliases: '', notes: '' };

/**
 * The edit / new-subdivision form of the Delivery Areas page, presentation only (owner decision 2026-12-02, D-A94:
 * Governorate → Area → Subdivision, no City). An area takes its Governorate; a subdivision inherits it from its
 * parent. Names only — no map, polygon or boundary. Aliases/spellings and internal notes are kept.
 *
 * It reads no store. The demo container (`ZoneDialog`) saves to the demo store; the live one saves through the
 * SHAHM API. `onSubmit` returns true when saved, which closes the dialog; the container shows the toast.
 * `governorateLocked` keeps the governorate shown but not editable (the server fixes it after creation).
 */
export function ZoneDialogView({
  editing,
  areas,
  onClose,
  onSubmit,
  governorates,
  governorateLocked = false,
  parentPath = (parent) => areaFullPath(parent, areas),
  pending = false,
}: {
  editing: ZoneEditing | null;
  /** Every area on the page: the parent of an edited subdivision is found here. */
  areas: ServiceArea[];
  onClose: () => void;
  onSubmit: (values: ZoneFormValues) => boolean | Promise<boolean>;
  governorates?: readonly GovernorateChoice[];
  governorateLocked?: boolean;
  parentPath?: (parent: ServiceArea) => string;
  pending?: boolean;
}) {
  const [form, setForm] = useState(EMPTY);
  const [lastKey, setLastKey] = useState<string | null>(null);
  // Every opening and closing starts a new session; a save answers only the session that sent it (Codex review,
  // 2026-12-14): a late answer for a closed dialog never closes or resets a newer one.
  const [session, setSession] = useState(0);
  const currentSession = useRef(session);
  currentSession.current = session;

  const key = !editing ? null : editing.mode === 'edit' ? editing.zone.id : `s-${editing.parent.id}`;
  if (key !== lastKey) {
    setLastKey(key);
    setSession((n) => n + 1);
    const z = editing?.mode === 'edit' ? editing.zone : null;
    setForm(z ? { governorateId: z.governorateId, name: z.name, aliases: z.aliases.join('، '), notes: z.notes ?? '' } : EMPTY);
  }
  if (!editing) return null;

  const parent = editing.mode === 'section' ? editing.parent : editing.mode === 'edit' && editing.zone.parentId ? areas.find((a) => a.id === editing.zone.parentId) ?? null : null;
  const isSection = !!parent;
  const ready = isSection || !!form.governorateId;

  // A synchronous save (the demo store) closes in the same click, as before; an API save closes when confirmed, and
  // only if this dialog session is still the open one.
  const submit = () => {
    if (pending) return;
    const mine = session;
    const out = onSubmit({ governorateId: form.governorateId, name: form.name, aliases: form.aliases.split(/[،,]/), notes: form.notes });
    if (typeof out === 'boolean') {
      if (out) onClose();
    } else void out.then((saved) => saved && currentSession.current === mine && onClose());
  };

  const title = editing.mode === 'edit' ? (isSection ? 'تعديل التفرع' : 'تعديل المنطقة') : 'تفرع جديد';

  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      description={parent ? `ضمن: ${parentPath(parent)}` : undefined}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={submit} loading={pending}>حفظ</Button>
        </>
      }
    >
      <div className="space-y-4">
        {!isSection && (
          <Field label="المحافظة" required htmlFor="zone-gov">
            <GovernorateSelect id="zone-gov" options={governorates} value={form.governorateId} disabled={governorateLocked} onChange={(e) => setForm({ ...form, governorateId: e.target.value })} />
          </Field>
        )}
        <Field label={isSection ? 'اسم التفرع' : 'اسم المنطقة بالعربية'} required>
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={isSection ? 'مثال: الحي الشرقي' : 'مثال: ضاحية الرشيد'} disabled={!ready} />
        </Field>
        <Field label="أسماء بديلة / تهجئات" optional hint="افصل بينها بفاصلة. تساعد في البحث وتمنع التكرار.">
          <Input value={form.aliases} onChange={(e) => setForm({ ...form, aliases: e.target.value })} placeholder="Rashid Suburb، الرشيد" disabled={!ready} />
        </Field>
        <Field label="ملاحظات داخلية" optional>
          <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} disabled={!ready} />
        </Field>
        {editing.mode !== 'edit' && <p className="text-xs text-ink-muted">بعد الحفظ فعّلها للتجار وحدّد لها سعراً من «أسعار التجار». كل منطقة وتفرع لهما تغطية وسعر مستقلان، ولا يرث التفرع شيئاً من منطقته.</p>}
      </div>
    </Dialog>
  );
}
