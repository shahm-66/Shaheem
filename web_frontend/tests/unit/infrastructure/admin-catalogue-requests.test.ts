// The live Catalogue wiring at the request level (Codex review, 2026-12-14): the real API module and repository over a
// recording session. The table asks for one page with page, pageSize=10 and its filters, and accepts at most ten
// records; a bundle preview is one request, with no catalogue list call to decorate it.
import { describe, expect, it } from 'vitest';
import { createAdminCatalogueApi } from '@/infrastructure/data/api/modules/adminCatalogue/adminCatalogueApi';
import { createAdminCatalogueRepository } from '@/infrastructure/data/repositories/adminCatalogueRepository';
import type { ApiRequest, ApiResult } from '@/infrastructure/data/api/transport';

/** A session that records every request and answers with the next body. */
function recording(...bodies: unknown[]) {
  const calls: { path: string; request: ApiRequest }[] = [];
  const session = {
    async request(path: string, request: ApiRequest = {}): Promise<ApiResult> {
      calls.push({ path, request });
      return { ok: true, status: 200, headers: new Headers(), body: bodies.shift() };
    },
  };
  return { calls, port: createAdminCatalogueRepository(createAdminCatalogueApi(session)) };
}

const record = (id: string, parent: string | null) => ({
  areaId: id, governorateId: 'g', parentAreaId: parent, nameAr: `منطقة ${id}`, nameEn: null, isActive: true, aliases: [], adminNotes: null,
  subdivisionCount: 0, merchantCoverageCount: 0, orderCount: 0,
  parentAreaNameAr: parent ? 'الأم' : null, parentAreaIsActive: parent ? true : null,
});
const page = (items: unknown[], total = items.length) => ({ items, page: 2, pageSize: 10, returnedCount: items.length, total });

describe('Delivery Areas requests', () => {
  it('asks for one server page with page, pageSize=10 and the filters, and maps the parent scalars', async () => {
    const items = Array.from({ length: 10 }, (_, i) => record(`s${i}`, 'big'));
    const { calls, port } = recording(page(items, 26));
    const out = await port.areaDirectory({ governorateId: 'g', q: 'تفرع', page: 2 });
    expect(calls).toEqual([{ path: '/admin/areas/directory', request: { query: { page: '2', pageSize: '10', governorateId: 'g', q: 'تفرع' }, signal: undefined } }]);
    if (!out.ok) throw new Error('read failed');
    expect(out.value.items).toHaveLength(10);
    expect(out.value.total).toBe(26);
    expect(out.value.items[0]).toMatchObject({ parentAreaId: 'big', parentName: 'الأم', parentActive: true });
  });

  it('refuses a page of eleven records or a nested child list as off-contract, never shows it', async () => {
    const eleven = recording({ ...page(Array.from({ length: 11 }, (_, i) => record(`a${i}`, null))), pageSize: 11 });
    expect(await eleven.port.areaDirectory({ page: 1 })).toEqual({ ok: false, failure: { kind: 'unexpected' } });
    const nested = recording(page([{ ...record('a', null), parentAreaNameAr: 'x' }]));
    expect(await nested.port.areaDirectory({ page: 1 })).toEqual({ ok: false, failure: { kind: 'unexpected' } });
  });

  it('a bundle preview is one POST to the preview route and nothing else', async () => {
    const plan = {
      governorateId: 'g', governorateName: 'إربد', isValid: true,
      counts: { newAreas: 1, newSubdivisions: 0, reusedAreas: 0, reusedSubdivisions: 0, errors: 0 },
      areas: [{ status: 'new', existingAreaId: null, errors: [], existingIsActive: null, matchedAreaName: null, subdivisions: [] }],
      errors: {}, catalogueVersion: 'v1', aliasOwners: {},
    };
    const { calls, port } = recording(plan);
    const request = { governorateId: 'g', areas: [{ nameAr: 'كفر يوبا', aliases: [], adminNotes: null, subdivisions: [] }] };
    const out = await port.previewBundle(request);
    expect(out.ok).toBe(true);
    expect(calls).toEqual([{ path: '/admin/areas/bundles/preview', request: { method: 'POST', body: request } }]);
  });
});
