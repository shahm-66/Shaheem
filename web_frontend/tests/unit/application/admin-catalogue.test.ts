// The live Catalogue mappings (D-A125, 2026-12-14): the server's bundle plan as the shared review model, with the
// demo's wording; the names and the stopped badge come from the preview itself (Codex review), and the strict parsing
// of the area counts.
import { describe, expect, it } from 'vitest';
import { bundlePlanFromPreview, bundleRequestOf, governorateOnlyPlan, type BundlePreview } from '@/application/adminCatalogue';
import { BUNDLE_ALIAS_COLLISION, BUNDLE_ALIAS_MATCH, BUNDLE_REPEATED, type BundleDraft } from '@/application/areaBundle';
import { parseCatalogueArea } from '@/infrastructure/data/api/modules/adminCatalogue/adminCatalogueApi';

const draft: BundleDraft = {
  governorateId: 'g',
  roots: [
    { key: 'r1', name: ' خلدا ', aliases: '', notes: '', children: [{ key: 'c1', name: 'الشرقي', aliases: '', notes: '' }] },
    { key: 'r2', name: 'الخالديه', aliases: '', notes: '', children: [] },
    { key: 'r3', name: 'تلاع العلي', aliases: 'خلدا، الشميساني', notes: 'ملاحظة', children: [] },
  ],
};
const preview: BundlePreview = {
  governorateId: 'g', governorateName: 'عمّان', isValid: false,
  counts: { newAreas: 0, newSubdivisions: 1, reusedAreas: 1, reusedSubdivisions: 0, errors: 3 },
  areas: [
    { status: 'existing', existingAreaId: 'a-1', errors: [], existingIsActive: false, matchedAreaName: null,
      subdivisions: [{ status: 'error', existingAreaId: null, errors: ['repeated_in_bundle'], existingIsActive: null, matchedAreaName: null }] },
    { status: 'error', existingAreaId: null, errors: ['alias_only_match'], existingIsActive: null, matchedAreaName: 'خلدا', subdivisions: [] },
    { status: 'new', existingAreaId: null, errors: [], existingIsActive: null, matchedAreaName: null, subdivisions: [] },
  ],
  errors: { 'areas[0].subdivisions[0].nameAr': ['repeated_in_bundle'], 'areas[1].nameAr': ['alias_only_match'], 'areas[2].aliases[0]': ['alias_conflict'] },
  catalogueVersion: 'v9',
  aliasOwners: { 'areas[2].aliases[0]': 'خلدا' },
};

describe('bundlePlanFromPreview', () => {
  const plan = bundlePlanFromPreview(preview, draft);

  it('keeps the server statuses and counts, and its version as the fingerprint', () => {
    expect(plan.roots.map((r) => r.status)).toEqual(['existing', 'new', 'new']);
    expect(plan.roots[0].existingInactive).toBe(true);
    expect([plan.newRoots, plan.newChildren, plan.reused, plan.fingerprint]).toEqual([0, 1, 1, 'v9']);
  });

  it('uses the demo wording, naming the area the preview names', () => {
    expect(plan.roots[0].children[0].error).toBe(BUNDLE_REPEATED);
    expect(plan.roots[1].error).toBe(BUNDLE_ALIAS_MATCH('خلدا'));
    expect(plan.roots[2].error).toBe(BUNDLE_ALIAS_COLLISION('خلدا', 'خلدا'));
    expect(plan.errors).toBe(3);
  });

  it('sends names, aliases and notes as the server reads them; subdivisions carry a name only', () => {
    expect(bundleRequestOf(draft).areas[2]).toEqual({ nameAr: 'تلاع العلي', aliases: ['خلدا', 'الشميساني'], adminNotes: 'ملاحظة', subdivisions: [] });
    expect(bundleRequestOf(draft).areas[0].subdivisions).toEqual([{ nameAr: 'الشرقي' }]);
  });

  it('a draft with no governorate shows only the governorate error', () => {
    const only = governorateOnlyPlan({ ...draft, governorateId: '' });
    expect([only.governorateError, only.errors]).toEqual(['اختر المحافظة', 1]);
  });
});

describe('parseCatalogueArea', () => {
  const dto = { areaId: 'a', governorateId: 'g', parentAreaId: null, nameAr: 'خلدا', nameEn: null, isActive: true, aliases: [], adminNotes: null, subdivisionCount: 0, merchantCoverageCount: 2, orderCount: 5 };
  it('reads the three counts', () => {
    expect(parseCatalogueArea(dto)).toMatchObject({ merchantCoverageCount: 2, orderCount: 5 });
  });
  it('rejects an answer without the counts, or with a negative one, instead of showing 0', () => {
    expect(parseCatalogueArea({ ...dto, orderCount: undefined })).toBeNull();
    expect(parseCatalogueArea({ ...dto, merchantCoverageCount: -1 })).toBeNull();
  });
});

describe('bundlePlanFromPreview without names', () => {
  it('keeps the generic wording when the preview names no area, and shows no badge for an active match', () => {
    const plain = bundlePlanFromPreview({
      ...preview,
      areas: [
        { ...preview.areas[0], existingIsActive: true },
        { ...preview.areas[1], matchedAreaName: null },
        preview.areas[2],
      ],
      aliasOwners: {},
    }, draft);
    expect(plain.roots[0].existingInactive).toBe(false);
    expect(plain.roots[1].error).toBe('يطابق اسماً بديلاً لمنطقة موجودة — غيّر الاسم أو استخدم الاسم الأساسي');
    expect(plain.roots[2].error).toBe('الاسم البديل «خلدا» مستخدم في المحافظة نفسها');
  });
});
