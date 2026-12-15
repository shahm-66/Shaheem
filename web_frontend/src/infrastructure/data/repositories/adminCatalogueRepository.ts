import type { AdminRead } from '@/application/adminMerchants';
import { TABLE_PAGE_SIZE } from '@/application/tablePage';
import type { AdminCataloguePort, CatalogueArea, CatalogueWrite, CatalogueWriteFailure } from '@/application/adminCatalogue';
import type { ApiFailure } from '../api/errors';
import type { AdminCatalogueApi, CatalogueAreaDto } from '../api/modules/adminCatalogue/adminCatalogueApi';
import type { ApiResult } from '../api/transport';
import { adminReadFailureOf, adminWriteFailureOf } from './adminMerchantsRepository';

/**
 * The live Catalogue port (`application/adminCatalogue.ts`) over the Admin Catalogue API module. Maps DTOs to view
 * models and API failures to the shared typed failures, plus `area_name_conflict`. A failed read is always a
 * failure: never an empty list, never demo data.
 */
const catalogueWriteFailureOf = (failure: ApiFailure): CatalogueWriteFailure =>
  failure.kind === 'problem' && failure.code === 'area_name_conflict' ? { kind: 'name_conflict' } : adminWriteFailureOf(failure);

const read = <T, U>(result: ApiResult<T>, map: (value: T) => U): AdminRead<U> =>
  result.ok ? { ok: true, value: map(result.body) } : { ok: false, failure: adminReadFailureOf(result.failure) };

const written = <T, U>(result: ApiResult<T>, map: (value: T) => U): CatalogueWrite<U> =>
  result.ok
    ? { ok: true, value: map(result.body), replayed: result.headers.get('Idempotent-Replayed') === 'true' }
    : { ok: false, failure: catalogueWriteFailureOf(result.failure) };

const areaOf = (a: CatalogueAreaDto): CatalogueArea => ({
  areaId: a.areaId,
  governorateId: a.governorateId,
  parentAreaId: a.parentAreaId,
  name: a.nameAr,
  nameEn: a.nameEn,
  active: a.isActive,
  aliases: a.aliases,
  adminNotes: a.adminNotes,
  subdivisionCount: a.subdivisionCount,
  merchantCoverageCount: a.merchantCoverageCount,
  orderCount: a.orderCount,
});

export function createAdminCatalogueRepository(api: AdminCatalogueApi): AdminCataloguePort {
  return {
    async governorates(signal) {
      return read(await api.governorates(signal), (gs) => gs.map((g) => ({ governorateId: g.governorateId, name: g.nameAr, active: g.isActive })));
    },
    async areaDirectory({ governorateId, q, page }, signal) {
      const query: Record<string, string> = { page: String(page), pageSize: String(TABLE_PAGE_SIZE) };
      if (governorateId) query.governorateId = governorateId;
      if (q) query.q = q;
      return read(await api.areaDirectory(query, signal), (p) => ({
        ...p,
        items: p.items.map((a) => ({ ...areaOf(a), parentName: a.parentAreaNameAr, parentActive: a.parentAreaIsActive })),
      }));
    },
    async createArea(input, key) {
      return written(await api.createArea(input, key), areaOf);
    },
    async updateArea(areaId, input, key) {
      return written(await api.updateArea(areaId, input, key), areaOf);
    },
    async previewBundle(request) {
      return written(await api.previewBundle(request), (p) => p);
    },
    async commitBundle(request, catalogueVersion, key) {
      return written(await api.commitBundle(request, catalogueVersion, key), (r) => ({
        governorateId: r.governorateId,
        newAreas: r.counts.newAreas,
        newSubdivisions: r.counts.newSubdivisions,
        reused: r.counts.reusedAreas + r.counts.reusedSubdivisions,
      }));
    },
  };
}
