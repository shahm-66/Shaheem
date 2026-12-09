import { useMemo, useState } from 'react';
import { ListPlus, Shapes } from 'lucide-react';
import { useAppStore } from '@/app/state';
import type { ServiceArea } from '@/domain/types';
import { governorateName } from '@/domain/governorates';
import { topLevelAreas } from '@/domain/regions';
import { Button, Card, EmptyState, Field, OpenDecision, PageHeader, SearchField } from '@/shared/components/ui';
import { GovernorateSelect } from './GovernorateSelect';
import { ZoneDialog, type ZoneEditing } from './ZoneDialog';
import { ZoneStatusDialog } from './ZoneStatusDialog';
import { DeliveryRoutesCard } from './DeliveryRoutesCard';
import { AreaBundleDialog } from './AreaBundleDialog';
import { AreaTreeTable } from './AreaTreeTable';

/**
 * Region catalogue (owner 2026-12-02, D-A94): Governorate → Area → optional subdivision («تفرع»),
<<<<<<< HEAD
 * managed by name with no map or boundary anywhere on this page. Several areas are added at once
 * with «إضافة حزمة مناطق» (D-A100, reviewed before writing) — the page's only add action (owner 2026-12-02:
 * «منطقة جديدة» removed; subdivisions are still added and areas edited from the table). Routes saved earlier are listed below; new
 * routes are no longer created here (owner, 2026-11-25).
=======
 * managed by name with no map or boundary anywhere on this page. Top-level areas are added only with
 * the header's single primary «إضافة حزمة مناطق» (D-A100, reviewed before writing; D-A107 removed the
 * separate «منطقة جديدة», 2026-12-08). The bundle's first card covers a one-area add. Editing and
 * adding a subdivision stay on each row. Routes saved earlier are listed below; new routes are no
 * longer created here (owner, 2026-11-25).
>>>>>>> origin/merge/yousef-omar
 */
export function ServiceAreasPage() {
  const areas = useAppStore((s) => s.areas);
  const [q, setQ] = useState('');
  const [governorateId, setGovernorateId] = useState('');
  const [editing, setEditing] = useState<ZoneEditing | null>(null);
  const [toggling, setToggling] = useState<ServiceArea | null>(null);
  const [bundling, setBundling] = useState(false);

  const needle = q.trim().toLowerCase();
  const inGovernorate = areas.filter((a) => !governorateId || a.governorateId === governorateId);
  // Search matches areas or subdivisions; a matching section keeps its parent visible.
  const visibleIds = useMemo(() => {
    if (!needle) return null;
    const hit = inGovernorate.filter((a) => [a.name, ...a.aliases].some((n) => n.toLowerCase().includes(needle)));
    return new Set([...hit.map((a) => a.id), ...hit.map((a) => a.parentId).filter((id): id is string => !!id)]);
  }, [inGovernorate, needle]);
  const roots = topLevelAreas(inGovernorate)
    .filter((a) => !visibleIds || visibleIds.has(a.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));

  return (
    <>
      <PageHeader
        title="مناطق التوصيل"
        description="المحافظة / المنطقة / التفرع. تُدار بالأسماء يدوياً، ولكل منطقة وتفرع تغطية وسعر مستقلان لكل تاجر من «أسعار التجار»."
<<<<<<< HEAD
        actions={<Button variant="outline-primary" icon={<ListPlus className="h-4 w-4" />} onClick={() => setBundling(true)}>إضافة حزمة مناطق</Button>}
=======
        actions={
          <Button icon={<ListPlus className="h-4 w-4" />} onClick={() => setBundling(true)}>إضافة حزمة مناطق</Button>
        }
>>>>>>> origin/merge/yousef-omar
      />

      <div className="space-y-6">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-end gap-3 border-b border-cream-dark p-4">
            <Field label="المحافظة" htmlFor="areas-gov" className="w-48">
              <GovernorateSelect id="areas-gov" placeholder="كل المحافظات" value={governorateId} onChange={(e) => setGovernorateId(e.target.value)} />
            </Field>
            <SearchField label="بحث في المناطق والتفرعات" className="min-w-0 w-full sm:w-auto sm:min-w-[200px] max-w-sm flex-1" placeholder="ابحث بالاسم أو الاسم البديل" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {roots.length === 0 ? (
            <EmptyState icon={<Shapes className="h-6 w-6" />} title="لا توجد مناطق" description={governorateId ? `لا توجد مناطق في ${governorateName(governorateId)} بعد.` : undefined} />
          ) : (
            <AreaTreeTable
              roots={roots}
              visibleIds={visibleIds}
              onEdit={(zone) => setEditing({ mode: 'edit', zone })}
              onAddSection={(parent) => setEditing({ mode: 'section', parent })}
              onToggle={setToggling}
            />
          )}
        </Card>
        <DeliveryRoutesCard governorateId={governorateId} />
        <OpenDecision id="CR-1.4 §1.2">قائمة المناطق الرسمية لم تُعتمد بعد؛ المناطق الحالية بيانات عرض. حدود المناطق القديمة محفوظة كبيانات سابقة ولا تُعدَّل من هنا.</OpenDecision>
      </div>

      <ZoneDialog editing={editing} onClose={() => setEditing(null)} />
      <ZoneStatusDialog zone={toggling} onClose={() => setToggling(null)} />
      <AreaBundleDialog
        open={bundling}
        onClose={() => setBundling(false)}
        // After success: show the bundle's governorate with no search, so the new roots are visible (rows open expanded).
        onCreated={(id) => { setGovernorateId(id); setQ(''); }}
      />
    </>
  );
}
