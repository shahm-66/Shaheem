import type { ID, ServiceArea } from '@/domain/types';
import type { AdminRead, AdminWriteFailure } from './adminMerchants';
import type { TablePage } from './tablePage';
import {
  BUNDLE_ALIAS_COLLISION,
  BUNDLE_ALIAS_MATCH,
  BUNDLE_AMBIGUOUS,
  BUNDLE_NAME_REQUIRED,
  BUNDLE_REPEATED,
  type BundleDraft,
  type BundlePlan,
  type BundlePlanNode,
  type BundlePlanRoot,
} from './areaBundle';

/**
 * Live Admin Delivery Areas (D-A94, D-A95, D-A100, D-A125; 2026-12-14): the port over the SHAHM Catalogue API and
 * the pure mappings the live page needs. The server owns every rule: names, siblings, aliases, the bundle plan and
 * its catalogue version. The browser never plans a bundle itself; it only turns the server's plan into the review
 * model the shared dialog already shows, with the same Arabic messages as the demo.
 */

/** A governorate from `GET /admin/governorates`, in the server's order (D-A125). */
export interface CatalogueGovernorate {
  governorateId: ID;
  name: string;
  active: boolean;
}

/** An area or subdivision from `GET /admin/areas`, with the server's three counts. */
export interface CatalogueArea {
  areaId: ID;
  governorateId: ID;
  parentAreaId: ID | null;
  name: string;
  /** Kept and sent back unchanged: the page has no field for it. */
  nameEn: string | null;
  active: boolean;
  aliases: string[];
  adminNotes: string | null;
  /** Direct subdivisions. */
  subdivisionCount: number;
  /** Merchant branches covering this destination (coverage rows, priced or not). */
  merchantCoverageCount: number;
  /** Orders sent to this destination, in any status. */
  orderCount: number;
}

/**
 * One persisted record on a page of the Delivery Areas table. A subdivision also carries its area's name and status as
 * scalar context (null on an area), so it can be shown when its area is on another page. Never a child list.
 */
export interface CatalogueDirectoryArea extends CatalogueArea {
  parentName: string | null;
  parentActive: boolean | null;
}

/**
 * One page of the Delivery Areas table (`GET /admin/areas/directory`, Codex review 2026-12-14): at most ten persisted
 * area and subdivision records (`items.length <= 10`) in tree order; `total` counts records.
 */
export type AreaDirectoryPage = TablePage<CatalogueDirectoryArea>;

/** The table's server query: governorate, search text and page (at most ten groups per page, D-A119). */
export interface AreaDirectoryQuery {
  governorateId?: ID;
  q?: string;
  page: number;
}

/** The full editable set of `PATCH /admin/areas/{id}`. */
export interface AreaUpdateInput {
  nameAr: string;
  nameEn: string | null;
  aliases: string[];
  adminNotes: string | null;
  isActive: boolean;
}

/** `POST /admin/areas`: a top-level area (`parentAreaId` null) or a subdivision. */
export interface AreaCreateInput extends AreaUpdateInput {
  governorateId: ID;
  parentAreaId: ID | null;
}

/** The bundle draft as the server reads it (`AreaBundleDraft`). */
export interface BundleRequest {
  governorateId: ID;
  areas: { nameAr: string; aliases: string[]; adminNotes: string | null; subdivisions: { nameAr: string }[] }[];
}

/** One planned entry of `POST /admin/areas/bundles/preview`. */
export interface BundlePreviewEntry {
  status: 'new' | 'existing' | 'error';
  existingAreaId: ID | null;
  errors: string[];
  /** The reused record's status (the «متوقفة» badge); null unless `existing`. */
  existingIsActive: boolean | null;
  /** The record whose alias this entry matched (`alias_only_match`); otherwise null. */
  matchedAreaName: string | null;
}

/** The server's bundle plan: per-entry status, path-keyed errors and the version a confirm must send back. */
export interface BundlePreview {
  governorateId: ID;
  governorateName: string;
  isValid: boolean;
  counts: { newAreas: number; newSubdivisions: number; reusedAreas: number; reusedSubdivisions: number; errors: number };
  areas: (BundlePreviewEntry & { subdivisions: BundlePreviewEntry[] })[];
  /** Field path (`areas[0].aliases[1]`) → stable codes. */
  errors: Record<string, string[]>;
  catalogueVersion: string;
  /** For each `alias_conflict` path, the name of the record or draft entry already using that alias. */
  aliasOwners: Record<string, string>;
}

/** The receipt of a committed bundle. */
export interface BundleReceipt {
  governorateId: ID;
  newAreas: number;
  newSubdivisions: number;
  reused: number;
}

/** Catalogue writes add the sibling-name conflict (`area_name_conflict`) to the shared write failures. */
export type CatalogueWriteFailure = AdminWriteFailure | { kind: 'name_conflict' };
export type CatalogueWrite<T> = { ok: true; value: T; replayed: boolean } | { ok: false; failure: CatalogueWriteFailure };

/** The live Catalogue port, wired in `app/backend.ts`. A failed read is a failure, never an empty list. */
export interface AdminCataloguePort {
  governorates(signal?: AbortSignal): Promise<AdminRead<CatalogueGovernorate[]>>;
  /** The Delivery Areas table: one page of at most ten records, filtered and ordered by the server (D-A119). */
  areaDirectory(query: AreaDirectoryQuery, signal?: AbortSignal): Promise<AdminRead<AreaDirectoryPage>>;
  createArea(input: AreaCreateInput, key: string): Promise<CatalogueWrite<CatalogueArea>>;
  updateArea(areaId: ID, input: AreaUpdateInput, key: string): Promise<CatalogueWrite<CatalogueArea>>;
  /** Writes nothing; `ok: false` with `invalid` only for a malformed request (blank governorate, no areas). */
  previewBundle(request: BundleRequest): Promise<CatalogueWrite<BundlePreview>>;
  commitBundle(request: BundleRequest, catalogueVersion: string, key: string): Promise<CatalogueWrite<BundleReceipt>>;
}

/** The shared presentation model of an area (the demo's `ServiceArea`), built from a live row. */
export const toServiceArea = (a: CatalogueArea): ServiceArea => ({
  id: a.areaId,
  governorateId: a.governorateId,
  parentId: a.parentAreaId,
  name: a.name,
  aliases: a.aliases,
  notes: a.adminNotes ?? undefined,
  polygon: [],
  status: a.active ? 'active' : 'inactive',
  createdAt: 0,
  updatedAt: 0,
});

const splitAliases = (raw: string) => raw.split(/[،,]/).map((x) => x.trim()).filter(Boolean);

/** The draft of the shared bundle dialog as the server's request. Subdivision rows carry a name only. */
export const bundleRequestOf = (draft: BundleDraft): BundleRequest => ({
  governorateId: draft.governorateId,
  areas: draft.roots.map((r) => ({
    nameAr: r.name.trim(),
    aliases: splitAliases(r.aliases),
    adminNotes: r.notes.trim() || null,
    subdivisions: r.children.map((c) => ({ nameAr: c.name.trim() })),
  })),
});

/** Arabic text of one server code for a bundle entry; the demo's wording where the demo has the same rule. */
function entryMessage(code: string, ctx: { aliasOwner?: string; alias?: string; aliasOther?: string }): string {
  switch (code) {
    case 'name_required':
    case 'entry_required':
      return BUNDLE_NAME_REQUIRED;
    case 'repeated_in_bundle':
      return BUNDLE_REPEATED;
    case 'ambiguous_match':
      return BUNDLE_AMBIGUOUS;
    case 'alias_only_match':
      return ctx.aliasOwner ? BUNDLE_ALIAS_MATCH(ctx.aliasOwner) : 'يطابق اسماً بديلاً لمنطقة موجودة — غيّر الاسم أو استخدم الاسم الأساسي';
    case 'alias_conflict':
      return ctx.alias && ctx.aliasOther ? BUNDLE_ALIAS_COLLISION(ctx.alias, ctx.aliasOther) : `الاسم البديل «${ctx.alias ?? ''}» مستخدم في المحافظة نفسها`;
    case 'alias_repeated':
      return `الاسم البديل «${ctx.alias ?? ''}» مكرر`;
    case 'name_too_long':
      return 'الاسم أطول من 100 حرف';
    case 'alias_too_long':
      return 'أحد الأسماء البديلة أطول من 100 حرف';
    case 'aliases_too_many':
      return 'الحد الأقصى 20 اسماً بديلاً';
    case 'notes_too_long':
      return 'الملاحظات أطول من 1000 حرف';
    default:
      return 'قيمة غير صحيحة';
  }
}

/**
 * The server's plan as the review model of the shared dialog (`BundlePlan`). Entries line up with the draft by
 * position. Everything shown comes from the preview itself (Codex review, 2026-12-14): the «متوقفة» badge from
 * `existingIsActive`, the area named in an alias message from `matchedAreaName` and `aliasOwners`. No catalogue read.
 * When a name is missing the message stays generic. The plan's fingerprint is the server's catalogue version.
 */
export function bundlePlanFromPreview(preview: BundlePreview, draft: BundleDraft): BundlePlan {
  const fieldErrors = (path: string) => preview.errors[path] ?? [];

  const roots: BundlePlanRoot[] = draft.roots.map((r, i) => {
    const entry = preview.areas[i];
    const name = r.name.trim();
    const aliases = splitAliases(r.aliases);
    const node: BundlePlanRoot = {
      key: r.key,
      name,
      aliases,
      notes: r.notes.trim() || undefined,
      status: entry?.status === 'existing' ? 'existing' : 'new',
      existingId: entry?.existingAreaId ?? undefined,
      existingInactive: entry?.status === 'existing' ? entry.existingIsActive === false : undefined,
      children: [],
    };
    const nameCode = entry?.errors[0] ?? fieldErrors(`areas[${i}].nameAr`)[0];
    if (nameCode) node.error = entryMessage(nameCode, { aliasOwner: entry?.matchedAreaName ?? undefined });
    else {
      const aliasError = Object.entries(preview.errors).find(([path]) => path.startsWith(`areas[${i}].aliases`) || path === `areas[${i}].adminNotes`);
      if (aliasError) {
        const index = /aliases\[(\d+)\]/.exec(aliasError[0])?.[1];
        const alias = index === undefined ? undefined : aliases[Number(index)];
        node.error = entryMessage(aliasError[1][0] ?? '', { alias, aliasOther: preview.aliasOwners[aliasError[0]] });
      }
    }
    node.children = r.children.map((c, j): BundlePlanNode => {
      const sub = entry?.subdivisions[j];
      const child: BundlePlanNode = {
        key: c.key,
        name: c.name.trim(),
        aliases: [],
        status: sub?.status === 'existing' ? 'existing' : 'new',
        existingId: sub?.existingAreaId ?? undefined,
        existingInactive: sub?.status === 'existing' ? sub.existingIsActive === false : undefined,
      };
      const code = sub?.errors[0] ?? fieldErrors(`areas[${i}].subdivisions[${j}].nameAr`)[0];
      if (code) child.error = entryMessage(code, { aliasOwner: sub?.matchedAreaName ?? undefined });
      return child;
    });
    return node;
  });

  const governorateError = fieldErrors('governorateId').length > 0 ? 'اختر المحافظة' : undefined;
  const all = roots.flatMap((r) => [r, ...r.children]);
  return {
    governorateId: draft.governorateId,
    governorateError,
    roots,
    newRoots: preview.counts.newAreas,
    newChildren: preview.counts.newSubdivisions,
    reused: preview.counts.reusedAreas + preview.counts.reusedSubdivisions,
    errors: all.filter((n) => n.error).length + (governorateError ? 1 : 0) + (roots.length === 0 ? 1 : 0),
    fingerprint: preview.catalogueVersion,
  };
}

/** A plan for a draft the server refused before planning (no governorate chosen): the governorate error only. */
export const governorateOnlyPlan = (draft: BundleDraft): BundlePlan => ({
  governorateId: draft.governorateId,
  governorateError: 'اختر المحافظة',
  roots: draft.roots.map((r) => ({ key: r.key, name: r.name.trim(), aliases: splitAliases(r.aliases), status: 'new', children: r.children.map((c) => ({ key: c.key, name: c.name.trim(), aliases: [], status: 'new' })) })),
  newRoots: 0,
  newChildren: 0,
  reused: 0,
  errors: 1,
  fingerprint: '',
});
