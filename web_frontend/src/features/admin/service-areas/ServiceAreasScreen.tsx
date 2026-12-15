import { useMemo, useState, type ReactNode } from 'react';
import { ListPlus, Shapes } from 'lucide-react';
import type { AreaUsage } from '@/application/queries';
import type { ServiceArea } from '@/domain/types';
import { governorateName } from '@/domain/governorates';
import { topLevelAreas } from '@/domain/regions';
import { Button, Card, EmptyState, Field, PageHeader, SearchField } from '@/shared/components/ui';
import { GovernorateSelect, type GovernorateChoice } from './GovernorateSelect';
import type { ZoneEditing } from './ZoneDialogView';
import { AreaTreeTable } from './AreaTreeTable';

/** What the page hands its dialogs: which row is being edited or toggled, and whether the bundle dialog is open. */
export interface ServiceAreasDialogs {
  editing: ZoneEditing | null;
  closeEditing: () => void;
  toggling: ServiceArea | null;
  closeToggling: () => void;
  bundling: boolean;
  closeBundling: () => void;
  /** After a bundle was created: show its governorate with no search, so the new roots are visible. */
  bundleCreated: (governorateId: string) => void;
}

/**
 * Region catalogue (owner 2026-12-02, D-A94): Governorate → Area → optional subdivision («تفرع»),
 * managed by name with no map or boundary anywhere on this page. Top-level areas are added only with
 * the header's single primary «إضافة حزمة مناطق» (D-A100, reviewed before writing; D-A107 removed the
 * separate «منطقة جديدة», 2026-12-08). The bundle's first card covers a one-area add. Editing and
 * adding a subdivision stay on each row.
 *
 * The page's layout, filters and search, presentation only (2026-12-14). It reads no store: the demo page
 * (`ServiceAreasPage`) and the live page (`LiveServiceAreasPage`) pass the areas, counts and governorates, and
 * render their own dialogs through `dialogs`. `content` replaces the table area while the live page loads or
 * after a failed read; `belowTable` and `footer` hold the demo-only routes card and open-decision note.
 *
 * Two modes. The demo passes every area and the screen filters and searches them itself. The live page passes
 * `filter` (the governorate and search box are then its server query) and `page` (one server page of top-level groups,
 * at most ten, D-A119), with `tableToolbar` (the «n من total» counter) and `afterTable` (the shared pagination).
 */
export function ServiceAreasScreen({
  areas,
  usageOf,
  governorates,
  governorateNameOf = governorateName,
  content,
  belowTable,
  footer,
  dialogs,
  filter,
  page,
  tableToolbar,
  afterTable,
}: {
  areas: ServiceArea[];
  usageOf: (areaId: string) => AreaUsage;
  governorates?: readonly GovernorateChoice[];
  governorateNameOf?: (governorateId: string) => string;
  content?: ReactNode;
  belowTable?: (governorateId: string) => ReactNode;
  footer?: ReactNode;
  dialogs: (state: ServiceAreasDialogs) => ReactNode;
  /** Controlled filters (live page): the values shown and where changes go. Absent: the screen keeps its own. */
  filter?: { q: string; setQ: (q: string) => void; governorateId: string; setGovernorateId: (id: string) => void };
  /**
   * One server page (live page): its areas in order, the server's subdivision counts, and the subdivisions whose area
   * is on another page (shown first, once, with «ضمن: …»). The rows are the server's choice, so no local search applies.
   */
  page?: { roots: ServiceArea[]; sectionCountOf: (area: ServiceArea) => number; orphans: ServiceArea[] };
  tableToolbar?: ReactNode;
  afterTable?: ReactNode;
}) {
  const [ownQ, setOwnQ] = useState('');
  const [ownGovernorateId, setOwnGovernorateId] = useState('');
  const q = filter?.q ?? ownQ;
  const setQ = filter?.setQ ?? setOwnQ;
  const governorateId = filter?.governorateId ?? ownGovernorateId;
  const setGovernorateId = filter?.setGovernorateId ?? setOwnGovernorateId;
  const [editing, setEditing] = useState<ZoneEditing | null>(null);
  const [toggling, setToggling] = useState<ServiceArea | null>(null);
  const [bundling, setBundling] = useState(false);

  const needle = q.trim().toLowerCase();
  const inGovernorate = areas.filter((a) => !governorateId || a.governorateId === governorateId);
  // Search matches areas or subdivisions; a matching section keeps its parent visible (demo; the live page's server
  // does the same and sends the result as `page`).
  const ownVisibleIds = useMemo(() => {
    if (page || !needle) return null;
    const hit = inGovernorate.filter((a) => [a.name, ...a.aliases].some((n) => n.toLowerCase().includes(needle)));
    return new Set([...hit.map((a) => a.id), ...hit.map((a) => a.parentId).filter((id): id is string => !!id)]);
  }, [page, inGovernorate, needle]);
  const visibleIds = page ? null : ownVisibleIds;
  const roots = page
    ? page.roots
    : topLevelAreas(inGovernorate)
        .filter((a) => !visibleIds || visibleIds.has(a.id))
        .sort((a, b) => a.name.localeCompare(b.name, 'ar'));

  return (
    <>
      <PageHeader
        title="مناطق التوصيل"
        description="المحافظة / المنطقة / التفرع. تُدار بالأسماء يدوياً، ولكل منطقة وتفرع تغطية وسعر مستقلان لكل تاجر من «أسعار التجار»."
        actions={
          <Button icon={<ListPlus className="h-4 w-4" />} onClick={() => setBundling(true)}>إضافة حزمة مناطق</Button>
        }
      />

      <div className="space-y-6">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-end gap-3 border-b border-cream-dark p-4">
            <Field label="المحافظة" htmlFor="areas-gov" className="w-48">
              <GovernorateSelect id="areas-gov" placeholder="كل المحافظات" options={governorates} value={governorateId} onChange={(e) => setGovernorateId(e.target.value)} />
            </Field>
            <SearchField label="بحث في المناطق والتفرعات" className="min-w-0 w-full sm:w-auto sm:min-w-[200px] max-w-sm flex-1" placeholder="ابحث بالاسم أو الاسم البديل" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {content ?? (roots.length === 0 && !page?.orphans.length ? (
            <EmptyState icon={<Shapes className="h-6 w-6" />} title="لا توجد مناطق" description={governorateId ? `لا توجد مناطق في ${governorateNameOf(governorateId)} بعد.` : undefined} />
          ) : (
            <AreaTreeTable
              areas={areas}
              roots={roots}
              visibleIds={visibleIds}
              usageOf={usageOf}
              governorateNameOf={governorateNameOf}
              onEdit={(zone) => setEditing({ mode: 'edit', zone })}
              onAddSection={(parent) => setEditing({ mode: 'section', parent })}
              onToggle={setToggling}
              toolbar={tableToolbar}
              sectionCountOf={page?.sectionCountOf}
              orphans={page?.orphans}
            />
          ))}
          {!content && afterTable}
        </Card>
        {belowTable?.(governorateId)}
        {footer}
      </div>

      {dialogs({
        editing,
        closeEditing: () => setEditing(null),
        toggling,
        closeToggling: () => setToggling(null),
        bundling,
        closeBundling: () => setBundling(false),
        bundleCreated: (id) => { setGovernorateId(id); setQ(''); },
      })}
    </>
  );
}
