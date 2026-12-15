import type { AdminReadFailure } from '@/application/adminMerchants';
import type { CatalogueWriteFailure } from '@/application/adminCatalogue';
import { OUTCOME_UNKNOWN, readFailureMessage, writeFailureMessage } from '../merchants/messages';

/** Arabic copy of the live Delivery Areas page (2026-12-14) that differs from the shared Admin messages. */

export const AREAS_LOADING = 'جارٍ تحميل مناطق التوصيل…';
export const AREAS_LOAD_FAILED = 'تعذّر تحميل مناطق التوصيل';

export function areasReadMessage(f: AdminReadFailure): string {
  if (f.kind === 'forbidden') return 'هذا الحساب لا يملك صلاحية إدارة مناطق التوصيل.';
  if (f.kind === 'not_found') return 'لم تعد هذه المنطقة موجودة.';
  return readFailureMessage(f);
}

/**
 * The toast of a refused or unconfirmed area write. Name messages follow the demo's wording; the server does not
 * say which sibling holds the name, so the conflict message names none.
 */
export function areaWriteMessage(f: CatalogueWriteFailure, section: boolean): string {
  switch (f.kind) {
    case 'name_conflict':
      return `يوجد ${section ? 'تفرع' : 'منطقة'} بنفس الاسم أو الاسم البديل في نفس المكان`;
    case 'invalid': {
      const code = f.fields.nameAr ?? Object.values(f.fields)[0];
      if (code === 'name_required') return section ? 'اسم التفرع مطلوب' : 'اسم المنطقة مطلوب';
      if (code === 'name_too_long') return 'الاسم أطول من 100 حرف';
      if (code === 'alias_too_long') return 'أحد الأسماء البديلة أطول من 100 حرف';
      if (code === 'aliases_too_many') return 'الحد الأقصى 20 اسماً بديلاً';
      if (code === 'notes_too_long') return 'الملاحظات أطول من 1000 حرف';
      return writeFailureMessage(f);
    }
    case 'forbidden':
    case 'not_found':
      return areasReadMessage(f);
    case 'network':
    case 'unavailable':
    case 'unexpected':
    case 'in_progress':
      return OUTCOME_UNKNOWN;
    default:
      return writeFailureMessage(f);
  }
}

/** The bundle's created/reused summary, the demo's wording. */
export const bundleCreatedMessage = (newAreas: number, newSubdivisions: number, reused: number) =>
  `أُنشئت ${newAreas} منطقة و${newSubdivisions} تفرع، واستُخدم ${reused} سجل موجود`;
