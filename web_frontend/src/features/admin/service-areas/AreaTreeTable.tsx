import { useState, type ReactNode } from 'react';
import { ChevronDown, CornerDownLeft, Pencil, Plus } from 'lucide-react';
import type { AreaUsage } from '@/application/queries';
import type { ServiceArea } from '@/domain/types';
import { childrenOf } from '@/domain/regions';
import { governorateName } from '@/domain/governorates';
import { Badge, DataTable, IconAction, RowActions, Toggle } from '@/shared/components/ui';
import { cn } from '@/shared/lib/cn';

const HEADERS = ['المنطقة', 'المحافظة', 'تفرعات', 'تجار يغطّونها', 'طلبات', 'الحالة'];
const LEGEND = [
  { icon: <Pencil />, label: 'تعديل الاسم والأسماء البديلة والملاحظات' },
  { icon: <Plus />, label: 'إضافة تفرع إلى المنطقة' },
];

/**
 * Areas with their sub-areas (CR v1.4 §1.3): a top-level row expands to its sections.
 * `visibleIds` limits rows to search/filter matches; a parent of a matching section stays shown.
 *
 * Presentation only: it reads no store. The page that owns the data passes every area (to find sections
 * and parents) and `usageOf` (the Merchant and order counts), so the Demo page and a future API-backed
 * page can render the same table.
 */
export function AreaTreeTable({
  areas,
  roots,
  visibleIds,
  usageOf,
  governorateNameOf = governorateName,
  onEdit,
  onAddSection,
  onToggle,
  toolbar,
  sectionCountOf,
  orphans,
}: {
  /** Every area the page holds; sections and parent status are looked up here. */
  areas: ServiceArea[];
  roots: ServiceArea[];
  visibleIds: Set<string> | null;
  /** Merchant and order counts of one area. */
  usageOf: (areaId: string) => AreaUsage;
  /** The governorate's display name; the demo default reads the static list, the live page the server's. */
  governorateNameOf?: (governorateId: string) => string;
  onEdit: (area: ServiceArea) => void;
  onAddSection: (parent: ServiceArea) => void;
  onToggle: (area: ServiceArea) => void;
  /** Optional table toolbar (the live page's «n من total» counter); the demo passes none. */
  toolbar?: ReactNode;
  /**
   * An area's subdivision count. Default: the subdivisions in `areas` (the demo has them all). The live page passes the
   * server's count, because one page may hold only some of an area's subdivisions.
   */
  sectionCountOf?: (area: ServiceArea) => number;
  /**
   * Subdivisions on this page whose area row is on another page (live page, Codex review 2026-12-14). Each is shown once,
   * first, as a normal subdivision row with «ضمن: <area>» under its name; the area is never repeated as a row. Their
   * areas are in `areas` only for that label and the parent-status badge.
   */
  orphans?: ServiceArea[];
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const toggleOpen = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const row = (a: ServiceArea, depth: 0 | 1, sectionCount: number, shown = sectionCount, parentLabel?: string) => {
    // One usage calculation per row; both count cells read it.
    const usage = usageOf(a.id);
    const parentOff = depth === 1 && areas.find((p) => p.id === a.parentId)?.status !== 'active';
    return (
      <tr key={a.id} className={cn(a.status !== 'active' && 'opacity-70')}>
        <td className="px-4 py-3">
          <div className={cn('flex items-start gap-2', depth === 1 && 'ps-6')}>
            {depth === 0 ? (
              <button
                type="button"
                onClick={() => toggleOpen(a.id)}
                disabled={shown === 0}
                aria-expanded={shown > 0 ? !collapsed.has(a.id) : undefined}
                aria-label={`تفرعات ${a.name}`}
                className="mt-0.5 rounded p-0.5 text-ink-muted hover:bg-cream disabled:invisible"
              >
                <ChevronDown className={cn('h-4 w-4 transition-transform', collapsed.has(a.id) && 'rtl:rotate-90 ltr:-rotate-90')} />
              </button>
            ) : (
              <CornerDownLeft className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" aria-hidden />
            )}
            <div>
              <p className="font-bold">{a.name}</p>
              {a.aliases.length > 0 && <p className="text-xs text-ink-muted">{a.aliases.join('، ')}</p>}
              {a.notes && <p className="text-xs text-ink-muted">{a.notes}</p>}
              {parentLabel && <p className="text-xs text-ink-muted">ضمن: {parentLabel}</p>}
            </div>
          </div>
        </td>
        <td className="whitespace-nowrap px-4 py-3 text-xs text-ink-soft">{governorateNameOf(a.governorateId)}</td>
        <td className="px-4 py-3">{depth === 0 ? sectionCount : '—'}</td>
        <td className="px-4 py-3">{usage.merchants}</td>
        <td className="px-4 py-3">{usage.orders}</td>
        <td className="px-4 py-3">
          <div className="flex items-center gap-2">
            <Toggle checked={a.status === 'active'} onChange={() => onToggle(a)} aria-label={`تفعيل ${a.name}`} />
            <Badge tone={a.status === 'active' && !parentOff ? 'success' : 'neutral'}>{a.status !== 'active' ? 'متوقفة' : parentOff ? 'المنطقة الأم متوقفة' : 'نشطة'}</Badge>
          </div>
        </td>
        <RowActions>
          <IconAction icon={<Pencil />} label={`تعديل ${a.name}`} onClick={() => onEdit(a)} />
          {depth === 0 && <IconAction icon={<Plus />} label={`إضافة تفرع إلى ${a.name}`} tone="primary" onClick={() => onAddSection(a)} />}
        </RowActions>
      </tr>
    );
  };

  return (
    <DataTable headers={HEADERS} actionsLegend={LEGEND} minWidth={860} toolbar={toolbar}>
          {(orphans ?? []).map((s) => row(s, 1, 0, 0, areas.find((p) => p.id === s.parentId)?.name))}
          {roots.flatMap((root) => {
            const sections = childrenOf(areas, root.id);
            const shownSections = visibleIds ? sections.filter((s) => visibleIds.has(s.id)) : sections;
            const open = !collapsed.has(root.id) || (visibleIds !== null && shownSections.length > 0);
            // Demo: the button follows all subdivisions, as before. Live: it follows those on this page.
            const count = sectionCountOf ? sectionCountOf(root) : sections.length;
            return [row(root, 0, count, sectionCountOf ? shownSections.length : count), ...(open ? shownSections.map((s) => row(s, 1, 0)) : [])];
          })}
    </DataTable>
  );
}
