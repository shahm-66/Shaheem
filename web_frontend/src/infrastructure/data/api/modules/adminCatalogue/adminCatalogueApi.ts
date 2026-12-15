import type { TablePage } from '@/application/tablePage';
import type { BackendSession } from '../../session';
import { parseTablePage } from '../../tablePage';
import type { ApiResult } from '../../transport';

/**
 * Admin Catalogue API (live Delivery Areas, 2026-12-14): governorates, areas and subdivisions, and area bundles.
 * Raw calls with strict DTO parsing over the one shared session and transport; the mapping to the port lives in
 * the repository. Every write sends the caller's `Idempotency-Key`; the bundle preview is a read and sends none.
 */

export interface CatalogueGovernorateDto { governorateId: string; nameAr: string; isActive: boolean }
export interface CatalogueAreaDto {
  areaId: string;
  governorateId: string;
  parentAreaId: string | null;
  nameAr: string;
  nameEn: string | null;
  isActive: boolean;
  aliases: string[];
  adminNotes: string | null;
  subdivisionCount: number;
  merchantCoverageCount: number;
  orderCount: number;
}
export interface AreaWriteBody { nameAr: string; nameEn: string | null; aliases: string[]; adminNotes: string | null; isActive: boolean }
export interface AreaCreateBody extends AreaWriteBody { governorateId: string; parentAreaId: string | null }
export interface BundleBody {
  governorateId: string;
  areas: { nameAr: string; aliases: string[]; adminNotes: string | null; subdivisions: { nameAr: string }[] }[];
}
export interface BundleEntryDto {
  status: 'new' | 'existing' | 'error';
  existingAreaId: string | null;
  errors: string[];
  existingIsActive: boolean | null;
  matchedAreaName: string | null;
}
export interface BundleCountsDto { newAreas: number; newSubdivisions: number; reusedAreas: number; reusedSubdivisions: number; errors: number }
export interface BundlePlanDto {
  governorateId: string;
  governorateName: string;
  isValid: boolean;
  counts: BundleCountsDto;
  areas: (BundleEntryDto & { subdivisions: BundleEntryDto[] })[];
  errors: Record<string, string[]>;
  catalogueVersion: string;
  aliasOwners: Record<string, string>;
}
export interface BundleReceiptDto { governorateId: string; counts: BundleCountsDto; createdAreaIds: string[] }

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const bool = (v: unknown): v is boolean => typeof v === 'boolean';
const optStr = (v: unknown): string | null | undefined => (v == null ? null : typeof v === 'string' ? v : undefined);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** A list of items that must all parse; otherwise the whole answer is off-contract. */
function all<T>(v: unknown, parse: (x: unknown) => T | null): T[] | null {
  if (!Array.isArray(v)) return null;
  const items = v.map(parse);
  return items.every((x): x is T => x !== null) ? items : null;
}

export const parseGovernorateList = (v: unknown): CatalogueGovernorateDto[] | null => all(v, (x) => {
  const g = obj(x);
  return g && str(g.governorateId) && str(g.nameAr) && bool(g.isActive) ? { governorateId: g.governorateId, nameAr: g.nameAr, isActive: g.isActive } : null;
});

export function parseCatalogueArea(x: unknown): CatalogueAreaDto | null {
  const a = obj(x);
  if (!a || !str(a.areaId) || !str(a.governorateId) || !str(a.nameAr) || !bool(a.isActive) || !strings(a.aliases)) return null;
  if (!count(a.subdivisionCount) || !count(a.merchantCoverageCount) || !count(a.orderCount)) return null;
  const parent = optStr(a.parentAreaId);
  const nameEn = optStr(a.nameEn);
  const notes = optStr(a.adminNotes);
  if (parent === undefined || nameEn === undefined || notes === undefined) return null;
  return {
    areaId: a.areaId, governorateId: a.governorateId, parentAreaId: parent || null, nameAr: a.nameAr, nameEn, isActive: a.isActive,
    aliases: a.aliases, adminNotes: notes, subdivisionCount: a.subdivisionCount, merchantCoverageCount: a.merchantCoverageCount, orderCount: a.orderCount,
  };
}

/** One record of the directory: the area fields plus the parent's name and status on a subdivision (null on an area). */
export interface CatalogueDirectoryAreaDto extends CatalogueAreaDto { parentAreaNameAr: string | null; parentAreaIsActive: boolean | null }

export function parseDirectoryArea(x: unknown): CatalogueDirectoryAreaDto | null {
  const area = parseCatalogueArea(x);
  const r = obj(x);
  if (!area || !r) return null;
  const name = optStr(r.parentAreaNameAr);
  const active = r.parentAreaIsActive == null ? null : bool(r.parentAreaIsActive) ? r.parentAreaIsActive : undefined;
  if (name === undefined || active === undefined) return null;
  // A subdivision names its area; an area names none.
  if ((area.parentAreaId === null) !== (name === null)) return null;
  return { ...area, parentAreaNameAr: name, parentAreaIsActive: active };
}

/** One page of the Delivery Areas table: at most ten records (the shared parser also refuses more). */
export const parseAreaDirectory = (v: unknown): TablePage<CatalogueDirectoryAreaDto> | null => parseTablePage(v, parseDirectoryArea);

function parseEntry(x: unknown): BundleEntryDto | null {
  const e = obj(x);
  if (!e || !(e.status === 'new' || e.status === 'existing' || e.status === 'error') || !strings(e.errors)) return null;
  const existing = optStr(e.existingAreaId);
  const matched = optStr(e.matchedAreaName);
  if (existing === undefined || matched === undefined || !(e.existingIsActive === null || bool(e.existingIsActive))) return null;
  return { status: e.status, existingAreaId: existing || null, errors: e.errors, existingIsActive: e.existingIsActive, matchedAreaName: matched };
}

function parseCounts(v: unknown): BundleCountsDto | null {
  const c = obj(v);
  return c && count(c.newAreas) && count(c.newSubdivisions) && count(c.reusedAreas) && count(c.reusedSubdivisions) && count(c.errors)
    ? { newAreas: c.newAreas, newSubdivisions: c.newSubdivisions, reusedAreas: c.reusedAreas, reusedSubdivisions: c.reusedSubdivisions, errors: c.errors }
    : null;
}

export function parseBundlePlan(v: unknown): BundlePlanDto | null {
  const p = obj(v);
  if (!p || !str(p.governorateId) || typeof p.governorateName !== 'string' || !bool(p.isValid) || !str(p.catalogueVersion)) return null;
  const counts = parseCounts(p.counts);
  const areas = all(p.areas, (x) => {
    const a = obj(x);
    const entry = parseEntry(x);
    const subdivisions = a ? all(a.subdivisions, parseEntry) : null;
    return entry && subdivisions ? { ...entry, subdivisions } : null;
  });
  const errors = obj(p.errors);
  const owners = obj(p.aliasOwners);
  if (!counts || !areas || !errors || !Object.values(errors).every(strings) || !owners || !Object.values(owners).every((x) => typeof x === 'string')) return null;
  return {
    governorateId: p.governorateId, governorateName: p.governorateName, isValid: p.isValid, counts, areas,
    errors: errors as Record<string, string[]>, catalogueVersion: p.catalogueVersion, aliasOwners: owners as Record<string, string>,
  };
}

export function parseBundleReceipt(v: unknown): BundleReceiptDto | null {
  const r = obj(v);
  const counts = r ? parseCounts(r.counts) : null;
  return r && str(r.governorateId) && counts && strings(r.createdAreaIds) ? { governorateId: r.governorateId, counts, createdAreaIds: r.createdAreaIds } : null;
}

function typed<T>(result: ApiResult, parse: (body: unknown) => T | null): ApiResult<T> {
  if (!result.ok) return result;
  const value = parse(result.body);
  return value === null ? { ok: false, failure: { kind: 'malformed', status: result.status } } : { ...result, body: value };
}

const id = encodeURIComponent;

export function createAdminCatalogueApi(session: Pick<BackendSession, 'request'>) {
  const write = (key: string) => ({ 'Idempotency-Key': key });
  return {
    async governorates(signal?: AbortSignal) {
      return typed(await session.request('/admin/governorates', { signal }), parseGovernorateList);
    },
    async areaDirectory(query: Record<string, string>, signal?: AbortSignal) {
      return typed(await session.request('/admin/areas/directory', { query, signal }), parseAreaDirectory);
    },
    async createArea(body: AreaCreateBody, key: string) {
      return typed(await session.request('/admin/areas', { method: 'POST', body, headers: write(key) }), parseCatalogueArea);
    },
    async updateArea(areaId: string, body: AreaWriteBody, key: string) {
      return typed(await session.request(`/admin/areas/${id(areaId)}`, { method: 'PATCH', body, headers: write(key) }), parseCatalogueArea);
    },
    async previewBundle(body: BundleBody) {
      return typed(await session.request('/admin/areas/bundles/preview', { method: 'POST', body }), parseBundlePlan);
    },
    async commitBundle(body: BundleBody, catalogueVersion: string, key: string) {
      return typed(await session.request('/admin/areas/bundles', { method: 'POST', body: { ...body, catalogueVersion }, headers: write(key) }), parseBundleReceipt);
    },
  };
}

export type AdminCatalogueApi = ReturnType<typeof createAdminCatalogueApi>;
