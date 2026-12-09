import { useState } from 'react';
import { useAppStore } from '@/app/state';
import type { ServiceArea } from '@/domain/types';
import { areaFullPath } from '@/domain/regions';
import { Button, Dialog, Field, Input, Textarea } from '@/shared/components/ui';
import { reportResult } from '@/shared/components/toast';
import { GovernorateSelect } from './GovernorateSelect';

/**
 * What the dialog edits: a row's area or subdivision, or a new subdivision under a row's area.
 * Top-level areas are created only through «إضافة حزمة مناطق» (D-A107, 2026-12-08), so there is no
 * standalone "new area" mode.
 */
export type ZoneEditing = { mode: 'section'; parent: ServiceArea } | { mode: 'edit'; zone: ServiceArea };

const EMPTY = { governorateId: '', name: '', aliases: '', notes: '' };

/**
 * Edit an area or a subdivision, or add a subdivision to an area (owner decision 2026-12-02, D-A94:
 * Governorate → Area → Subdivision, no City). An area takes its Governorate; a subdivision inherits it
 * from its parent. New top-level areas come from the bundle dialog (D-A107).
 * Names only — no map, polygon or boundary. Aliases/spellings and internal notes are kept.
 */
export function ZoneDialog({ editing, onClose }: { editing: ZoneEditing | null; onClose: () => void }) {
  const areas = useAppStore((s) => s.areas);
  const createZone = useAppStore((s) => s.createZone);
  const updateZone = useAppStore((s) => s.updateZone);
  const [form, setForm] = useState(EMPTY);
  const [lastKey, setLastKey] = useState<string | null>(null);

  const key = !editing ? null : editing.mode === 'edit' ? editing.zone.id : `s-${editing.parent.id}`;
  if (key !== lastKey) {
    setLastKey(key);
    const z = editing?.mode === 'edit' ? editing.zone : null;
    setForm(z ? { governorateId: z.governorateId, name: z.name, aliases: z.aliases.join('، '), notes: z.notes ?? '' } : EMPTY);
  }
  if (!editing) return null;

  const parent = editing.mode === 'section' ? editing.parent : editing.mode === 'edit' && editing.zone.parentId ? areas.find((a) => a.id === editing.zone.parentId) ?? null : null;
  const isSection = !!parent;
  const ready = isSection || !!form.governorateId;

  const submit = () => {
    const base = { governorateId: form.governorateId, name: form.name, aliases: form.aliases.split(/[،,]/), notes: form.notes };
    const result =
      editing.mode === 'edit'
        ? updateZone(editing.zone.id, isSection ? { name: base.name, aliases: base.aliases, notes: base.notes } : base)
        : createZone({ ...base, parentId: editing.parent.id });
    if (reportResult(result, editing.mode === 'edit' ? 'تم الحفظ' : 'تمت إضافة التفرع')) onClose();
  };

  const title = editing.mode === 'edit' ? (isSection ? 'تعديل التفرع' : 'تعديل المنطقة') : 'تفرع جديد';

  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      description={parent ? `ضمن: ${areaFullPath(parent, areas)}` : undefined}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={submit}>حفظ</Button>
        </>
      }
    >
      <div className="space-y-4">
        {!isSection && (
          <Field label="المحافظة" required htmlFor="zone-gov">
            <GovernorateSelect id="zone-gov" value={form.governorateId} onChange={(e) => setForm({ ...form, governorateId: e.target.value })} />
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
