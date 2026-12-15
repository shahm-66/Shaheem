import { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useBackend } from '@/app/backend';
import { toServiceArea, type AreaDirectoryQuery, type CatalogueDirectoryArea } from '@/application/adminCatalogue';
import type { ServiceArea } from '@/domain/types';
import { areaLabel } from '@/domain/regions';
import { Button, EmptyState } from '@/shared/components/ui';
import { TablePagination } from '@/shared/components/ui/TablePagination';
import { usePageClamp } from '@/shared/hooks/usePageClamp';
import { useSearchTerm } from '@/shared/hooks/useSearchTerm';
import { useAdminRead } from '../merchants/useAdminRead';
import { ServiceAreasScreen } from '../../service-areas/ServiceAreasScreen';
import { LiveZoneDialog } from './LiveZoneDialog';
import { LiveZoneStatusDialog } from './LiveZoneStatusDialog';
import { LiveAreaBundleDialog } from './LiveAreaBundleDialog';
import { AREAS_LOAD_FAILED, AREAS_LOADING, areasReadMessage } from './messages';

/** The fallback of an unknown governorate id, the same words as the demo's static lookup. */
const UNKNOWN_GOVERNORATE = 'غير محددة';

/**
 * Live Delivery Areas (`/admin/areas`, D-A125, 2026-12-14) over the SHAHM Catalogue API, behind the real Admin
 * guard. The same screen as the demo page (`ServiceAreasScreen`). The table is the server's paged directory
 * (`GET /admin/areas/directory`, D-A119): at most ten top-level areas per page, each with all its subdivisions, so a
 * page never separates a parent from its children. The governorate filter and the search box are the server query
 * (search applied 300 ms after typing, page 1 on every new filter); the server's counters drive «n من total» and the
 * shared pagination. Governorates are a small options list read whole. Writes go through the API and the page is
 * read again. Nothing here reads the demo store, its fixtures or its saved state; the demo-only saved-routes card
 * and open-decision note are not shown.
 */
export function LiveServiceAreasPage() {
  const port = useBackend()!.adminCatalogue;
  const [governorateId, setGovernorateId] = useState('');
  const [pageNumber, setPageNumber] = useState(1);
  const search = useSearchTerm({ onApply: () => setPageNumber(1) });
  const governorates = useAdminRead((signal) => port.governorates(signal), 'governorates');
  const query: AreaDirectoryQuery = { governorateId: governorateId || undefined, q: search.term || undefined, page: pageNumber };
  const directory = useAdminRead((signal) => port.areaDirectory(query, signal), JSON.stringify(query), 'areas');
  const data = directory.state.status === 'ok' ? directory.state.value : null;
  usePageClamp(data, pageNumber, setPageNumber);

  // The page's records (at most ten persisted areas and subdivisions) as the shared presentation model. A subdivision
  // whose area is on another page is shown once with «ضمن: <area>»; its area is known only from the item's scalar
  // context (name, status) and is kept as a lookup for that label and the badge, never as a row.
  const rows = useMemo<CatalogueDirectoryArea[]>(() => data?.items ?? [], [data]);
  const byId = useMemo(() => new Map(rows.map((r) => [r.areaId, r])), [rows]);
  const orphanRows = useMemo(() => rows.filter((r) => r.parentAreaId !== null && !byId.has(r.parentAreaId)), [rows, byId]);
  const lookupParents = useMemo<ServiceArea[]>(() => {
    const seen = new Map<string, ServiceArea>();
    for (const r of orphanRows) {
      seen.set(r.parentAreaId!, {
        id: r.parentAreaId!, governorateId: r.governorateId, parentId: null, name: r.parentName ?? '', aliases: [], polygon: [],
        status: r.parentActive === false ? 'inactive' : 'active', createdAt: 0, updatedAt: 0,
      });
    }
    return [...seen.values()];
  }, [orphanRows]);
  const areas = useMemo<ServiceArea[]>(() => [...lookupParents, ...rows.map(toServiceArea)], [lookupParents, rows]);
  const page = useMemo(() => ({
    roots: rows.filter((r) => r.parentAreaId === null).map(toServiceArea),
    sectionCountOf: (a: ServiceArea) => byId.get(a.id)?.subdivisionCount ?? 0,
    orphans: orphanRows.map(toServiceArea),
  }), [rows, byId, orphanRows]);

  const choices = useMemo(
    () => (governorates.state.status === 'ok' ? governorates.state.value.map((g) => ({ id: g.governorateId, name: g.name })) : []),
    [governorates.state],
  );
  const governorateNameOf = (id: string) => choices.find((g) => g.id === id)?.name ?? UNKNOWN_GOVERNORATE;
  const parentPath = (parent: ServiceArea) => `${governorateNameOf(parent.governorateId)} › ${areaLabel(parent, areas)}`;

  const failed = governorates.state.status === 'failed' ? governorates.state.failure : directory.state.status === 'failed' ? directory.state.failure : null;
  const loading = !failed && (governorates.state.status === 'loading' || directory.state.status === 'loading');
  const retry = () => { if (governorates.state.status !== 'ok') governorates.reload(); if (directory.state.status !== 'ok') directory.reload(); };
  const refresh = () => directory.reload(true);

  const content = failed ? (
    <EmptyState icon={<RotateCcw className="h-6 w-6" />} title={AREAS_LOAD_FAILED} description={areasReadMessage(failed)}
      action={<Button variant="outline" onClick={retry}>إعادة المحاولة</Button>} />
  ) : loading ? (
    <p role="status" className="px-5 py-10 text-center text-sm text-ink-muted">{AREAS_LOADING}</p>
  ) : undefined;

  return (
    <div aria-busy={directory.busy || undefined}>
      <ServiceAreasScreen
        areas={areas}
        usageOf={(id) => ({ merchants: byId.get(id)?.merchantCoverageCount ?? 0, orders: byId.get(id)?.orderCount ?? 0 })}
        governorates={choices}
        governorateNameOf={governorateNameOf}
        content={content}
        filter={{
          q: search.text,
          setQ: search.setText,
          governorateId,
          setGovernorateId: (id) => { setGovernorateId(id); setPageNumber(1); },
        }}
        page={page}
        tableToolbar={data && <span aria-live="polite">{data.returnedCount} من {data.total} منطقة</span>}
        afterTable={data && <TablePagination label="صفحات مناطق التوصيل" page={data.page} pageSize={data.pageSize} total={data.total} onPageChange={setPageNumber} />}
        dialogs={(d) => (
          <>
            <LiveZoneDialog
              port={port}
              editing={d.editing}
              areas={areas}
              rows={byId}
              governorates={choices}
              parentPath={parentPath}
              onClose={d.closeEditing}
              onSaved={refresh}
            />
            <LiveZoneStatusDialog
              port={port}
              zone={d.toggling}
              row={d.toggling ? byId.get(d.toggling.id) ?? null : null}
              onClose={d.closeToggling}
              onSaved={refresh}
            />
            <LiveAreaBundleDialog
              port={port}
              open={d.bundling}
              governorates={choices}
              governorateName={governorateNameOf}
              onClose={d.closeBundling}
              onCreated={(id) => { d.bundleCreated(id); search.set(''); refresh(); }}
            />
          </>
        )}
      />
    </div>
  );
}
