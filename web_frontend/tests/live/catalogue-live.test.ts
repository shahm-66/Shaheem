/**
 * Opt-in live acceptance for the live Delivery Areas wiring (D-A125, 2026-12-14): the real transport, session and
 * Catalogue repository against a running **local** SHAHM API with migration R9. Skipped unless `SHAHM_LIVE_API`
 * is set, so `npm test` never needs a server. Never point it at a hosted environment: it creates synthetic areas.
 *
 *   SHAHM_LIVE_API=http://127.0.0.1:5181 SHAHM_LIVE_ADMIN_USER=<admin> \
 *   SHAHM_LIVE_ADMIN_PASSWORD_FILE=<file> npx vitest run tests/live/catalogue-live.test.ts
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createBackendWiring } from '@/app/backend';
import type { BundleRequest } from '@/application/adminCatalogue';
import { browserLikeFetch } from './browser';

const API = process.env.SHAHM_LIVE_API;
const ADMIN_USER = process.env.SHAHM_LIVE_ADMIN_USER ?? '';
const PASSWORD_FILE = process.env.SHAHM_LIVE_ADMIN_PASSWORD_FILE ?? '';
const SEEDED = ['عمّان', 'إربد', 'الزرقاء', 'البلقاء', 'مادبا', 'جرش', 'عجلون', 'المفرق', 'الكرك', 'الطفيلة', 'معان', 'العقبة'];

describe.skipIf(!API)('live Delivery Areas wiring against a local API (opt-in)', () => {
  it('reads the seeded governorates, plans and commits a bundle, edits, adds and refuses as the server rules', async () => {
    const tab = browserLikeFetch();
    const backend = createBackendWiring(API!, tab.impl);
    expect((await backend.client.signIn(ADMIN_USER, readFileSync(PASSWORD_FILE, 'utf8').trim())).ok).toBe(true);
    const port = backend.adminCatalogue;

    const governorates = await port.governorates();
    if (!governorates.ok) throw new Error('governorates failed');
    expect(governorates.value.slice(0, 12).map((g) => g.name)).toEqual(SEEDED);
    const jerash = governorates.value[5].governorateId;

    // The number of records in the governorate, from the paged table's total.
    const count = async () => {
      const page = await port.areaDirectory({ governorateId: jerash, page: 1 });
      if (!page.ok) throw new Error('directory failed');
      return page.value.total;
    };
    const tag = randomBytes(3).toString('hex');
    const request: BundleRequest = {
      governorateId: jerash,
      areas: [{ nameAr: `منطقة ${tag}`, aliases: [], adminNotes: 'حية', subdivisions: [{ nameAr: `تفرع ${tag}` }] }],
    };
    const before = await count();
    const preview = await port.previewBundle(request);
    if (!preview.ok) throw new Error('preview failed');
    expect(preview.value.isValid).toBe(true);
    expect(await count()).toBe(before);

    const key = crypto.randomUUID();
    const commit = await port.commitBundle(request, preview.value.catalogueVersion, key);
    expect(commit).toMatchObject({ ok: true, value: { newAreas: 1, newSubdivisions: 1 } });
    expect(await port.commitBundle(request, preview.value.catalogueVersion, key)).toMatchObject({ ok: true, replayed: true });
    expect(await port.commitBundle(request, preview.value.catalogueVersion, crypto.randomUUID())).toMatchObject({ ok: false, failure: { kind: 'preview_outdated' } });
    expect(await count()).toBe(before + 2);
    // The paged table holds the new area and its subdivision as two records, at most ten per page.
    const table = await port.areaDirectory({ governorateId: jerash, q: tag, page: 1 });
    if (!table.ok) throw new Error('directory failed');
    expect(table.value.items.map((a) => a.name)).toEqual([`منطقة ${tag}`, `تفرع ${tag}`]);
    expect(table.value.pageSize).toBeLessThanOrEqual(10);
    const rows = table.value.items;

    const root = rows.find((a) => a.name === `منطقة ${tag}`)!;
    expect([root.subdivisionCount, root.merchantCoverageCount, root.orderCount]).toEqual([1, 0, 0]);
    const edit = await port.updateArea(root.areaId, { nameAr: root.name, nameEn: root.nameEn, aliases: ['بديل'], adminNotes: root.adminNotes, isActive: root.active }, crypto.randomUUID());
    expect(edit).toMatchObject({ ok: true, value: { aliases: ['بديل'], adminNotes: 'حية', subdivisionCount: 1 } });
    const sub = { governorateId: jerash, parentAreaId: root.areaId, nameAr: `ثاني ${tag}`, nameEn: null, aliases: [], adminNotes: null, isActive: true };
    expect(await port.createArea(sub, crypto.randomUUID())).toMatchObject({ ok: true, value: { parentAreaId: root.areaId } });
    expect(await port.createArea(sub, crypto.randomUUID())).toMatchObject({ ok: false, failure: { kind: 'name_conflict' } });
    await backend.client.signOut();
  });
});
