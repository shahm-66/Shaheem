// @vitest-environment jsdom
// The live Delivery Areas page (`/admin/areas`, D-A125, 2026-12-14) over a fake Catalogue port that pages and filters
// like the server: server governorates and counts, the paged table (at most ten area and subdivision records per page,
// D-A119; a subdivision whose area is on another page shows «ضمن: <area>» and no parent row repeats), edit, new subdivision, activation, the server-planned bundle bound to
// the previewed draft and decorated only from the preview, session-safe dialogs, loading and failure, and the same
// markup as the demo page for the same data.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '@/app/App';
import { setBackendForTests } from '@/app/backend';
import { Toaster } from '@/shared/components/toast';
import { useAppStore } from '@/app/state';
import { areaUsage } from '@/application/queries';
import type {
  AdminCataloguePort,
  AreaDirectoryQuery,
  BundlePreview,
  BundlePreviewEntry,
  BundleRequest,
  CatalogueArea,
  CatalogueGovernorate,
  CatalogueWrite,
} from '@/application/adminCatalogue';
import { GOVERNORATES } from '@/domain/governorates';
import { ServiceAreasPage } from '@/features/admin/service-areas/ServiceAreasPage';
import { LiveServiceAreasPage } from '@/features/admin/live/areas/LiveServiceAreasPage';
import { ADMIN_USER, fakeSession, tablePage, wiring } from './backendFakes';

const GOVS: CatalogueGovernorate[] = [
  { governorateId: 'g-amman', name: 'عمّان', active: true },
  { governorateId: 'g-irbid', name: 'إربد', active: true },
];
const area = (over: Partial<CatalogueArea> & Pick<CatalogueArea, 'areaId' | 'name'>): CatalogueArea => ({
  governorateId: 'g-amman', parentAreaId: null, nameEn: null, active: true, aliases: [], adminNotes: null,
  subdivisionCount: 0, merchantCoverageCount: 0, orderCount: 0, ...over,
});
const KHALDA = area({ areaId: 'a-khalda', name: 'خلدا', nameEn: 'Khalda', aliases: ['خلده'], adminNotes: 'داخلية', subdivisionCount: 1, merchantCoverageCount: 3, orderCount: 7 });
const EAST = area({ areaId: 'a-east', name: 'الحي الشرقي', parentAreaId: 'a-khalda', merchantCoverageCount: 1, orderCount: 2 });
const HUSN = area({ areaId: 'a-husn', name: 'الحصن', governorateId: 'g-irbid' });

const ok = <T,>(value: T): CatalogueWrite<T> => ({ ok: true, value, replayed: false });
/** One planned bundle entry; new unless overridden. */
function entry(over: Partial<BundlePreviewEntry>): BundlePreviewEntry;
function entry(over: Partial<BundlePreviewEntry> & { subdivisions: BundlePreviewEntry[] }): BundlePreviewEntry & { subdivisions: BundlePreviewEntry[] };
function entry(over: Partial<BundlePreviewEntry>) {
  return { status: 'new', existingAreaId: null, errors: [], existingIsActive: null, matchedAreaName: null, ...over };
}
const plan = (over: Partial<BundlePreview> = {}): BundlePreview => ({
  governorateId: 'g-irbid', governorateName: 'إربد', isValid: true,
  counts: { newAreas: 1, newSubdivisions: 0, reusedAreas: 0, reusedSubdivisions: 0, errors: 0 },
  areas: [entry({ subdivisions: [] })],
  errors: {}, catalogueVersion: 'v1', aliasOwners: {}, ...over,
});

/** A promise the test resolves when it chooses. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

/**
 * The server's directory over an in-memory list: records in tree order (each area by name, then its subdivisions),
 * ten per page, search on names and aliases (a chosen area brings only its matching subdivisions); each subdivision
 * carries its area's name and status as scalars.
 */
function directoryOf(all: CatalogueArea[], { governorateId, q, page }: AreaDirectoryQuery) {
  const hit = (a: CatalogueArea) => !q || [a.name, ...a.aliases].some((n) => n.includes(q));
  const byName = (a: CatalogueArea, b: CatalogueArea) => a.name.localeCompare(b.name, 'ar');
  const childrenOf = (r: CatalogueArea) => all.filter((c) => c.parentAreaId === r.areaId).sort(byName);
  const roots = all
    .filter((a) => a.parentAreaId === null && (!governorateId || a.governorateId === governorateId))
    .filter((r) => hit(r) || childrenOf(r).some(hit))
    .sort(byName);
  const records = roots.flatMap((r) => [r, ...childrenOf(r).filter((c) => !q || hit(c))]);
  const parentOf = (a: CatalogueArea) => all.find((p) => p.areaId === a.parentAreaId);
  const items = records.slice((page - 1) * 10, page * 10)
    .map((a) => ({ ...a, parentName: parentOf(a)?.name ?? null, parentActive: parentOf(a)?.active ?? null }));
  return tablePage(items, page, records.length);
}

/** A small in-memory server: writes change it, so a re-read shows what was saved. */
function mount(parts: Partial<AdminCataloguePort> = {}, seed: CatalogueArea[] = [KHALDA, EAST, HUSN]) {
  const db = new Map(seed.map((a) => [a.areaId, { ...a }]));
  const port = {
    governorates: vi.fn(async () => ({ ok: true as const, value: GOVS })),
    areaDirectory: vi.fn(async (query: AreaDirectoryQuery) => ({ ok: true as const, value: directoryOf([...db.values()], query) })),
    createArea: vi.fn(async (input: Parameters<AdminCataloguePort['createArea']>[0]) => {
      const row = area({ areaId: `a-${db.size + 1}`, name: input.nameAr, governorateId: input.governorateId, parentAreaId: input.parentAreaId, aliases: input.aliases, adminNotes: input.adminNotes });
      db.set(row.areaId, row);
      return ok(row);
    }),
    updateArea: vi.fn(async (id: string, input: Parameters<AdminCataloguePort['updateArea']>[1]) => {
      const row = { ...db.get(id)!, name: input.nameAr, nameEn: input.nameEn, aliases: input.aliases, adminNotes: input.adminNotes, active: input.isActive };
      db.set(id, row);
      return ok(row);
    }),
    previewBundle: vi.fn(async () => ok(plan())),
    commitBundle: vi.fn(async () => ok({ governorateId: 'g-irbid', newAreas: 1, newSubdivisions: 0, reused: 0 })),
    ...parts,
  } as { [K in keyof AdminCataloguePort]: ReturnType<typeof vi.fn> & AdminCataloguePort[K] };
  setBackendForTests(wiring({ client: fakeSession(ADMIN_USER), adminCatalogue: port }));
  render(<MemoryRouter initialEntries={['/admin/areas']}><AppRoutes /><Toaster /></MemoryRouter>);
  return { port, db, user: userEvent.setup() };
}

const rowOf = async (name: string) => within((await screen.findAllByText(name))[0].closest('tr')!);
const dialog = async (name: string | RegExp) => within(await screen.findByRole('dialog', { name }));
/** The names of the top-level rows on screen, in order (each has the expand button «تفرعات …»). */
const topRows = () => screen.getAllByRole('button', { name: /^تفرعات / }).map((b) => b.closest('tr')!.querySelector('p')!.textContent);
const lastCall = <T,>(fn: { mock: { calls: T[][] } }) => fn.mock.calls[fn.mock.calls.length - 1][0];

afterEach(() => setBackendForTests(null));

describe('live Delivery Areas', () => {
  it('lists areas with the server counts and governorate names, and the nav entry', async () => {
    const { port } = mount();
    const row = await rowOf('خلدا');
    const cells = row.getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toEqual(expect.arrayContaining(['المحافظةعمّان', 'تفرعات1', 'تجار يغطّونها3', 'طلبات7']));
    expect((await rowOf('الحي الشرقي')).getAllByRole('cell').map((c) => c.textContent)).toEqual(expect.arrayContaining(['تجار يغطّونها1', 'طلبات2']));
    expect(screen.getAllByRole('link', { name: 'مناطق التوصيل' })[0]).toHaveAttribute('href', '/admin/areas');
    expect(screen.getByText('3 من 3 منطقة')).toBeInTheDocument();
    // The demo-only notes are not part of the live page; the table reads one page.
    expect(screen.queryByText(/بيانات عرض/)).not.toBeInTheDocument();
    expect(port.areaDirectory).toHaveBeenCalledWith({ governorateId: undefined, q: undefined, page: 1 }, expect.anything());
  });

  it('filters by a server governorate and searches subdivisions on the server', async () => {
    const { port, user } = mount();
    await rowOf('خلدا');
    const select = screen.getByRole('combobox', { name: 'المحافظة' });
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['كل المحافظات', 'عمّان', 'إربد']);
    await user.selectOptions(select, 'g-irbid');
    await waitFor(() => expect(lastCall(port.areaDirectory)).toEqual({ governorateId: 'g-irbid', q: undefined, page: 1 }));
    expect(await screen.findByText('الحصن')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('خلدا')).not.toBeInTheDocument());
    await user.selectOptions(select, '');
    await user.type(screen.getByRole('searchbox', { name: 'بحث في المناطق والتفرعات' }), 'الشرقي');
    await waitFor(() => expect(lastCall(port.areaDirectory)).toEqual({ governorateId: undefined, q: 'الشرقي', page: 1 }));
    await waitFor(() => expect(screen.queryByText('الحصن')).not.toBeInTheDocument());
    expect(screen.getByText('الحي الشرقي')).toBeInTheDocument();
    expect(screen.getByText('خلدا')).toBeInTheDocument();
    expect(screen.getByText('2 من 2 منطقة')).toBeInTheDocument();
  });

  it('edits an area with the full editable set, keeping the English name and status it does not show', async () => {
    const { port, user } = mount();
    await user.click((await rowOf('خلدا')).getByRole('button', { name: 'تعديل خلدا' }));
    const form = await dialog('تعديل المنطقة');
    expect(form.getByRole('combobox')).toBeDisabled();
    const name = form.getAllByRole('textbox')[0];
    await user.clear(name);
    await user.type(name, 'خلدا الجديدة');
    await user.click(form.getByRole('button', { name: 'حفظ' }));
    await waitFor(() => expect(port.updateArea).toHaveBeenCalledTimes(1));
    expect(port.updateArea.mock.calls[0][0]).toBe('a-khalda');
    expect(port.updateArea.mock.calls[0][1]).toEqual({ nameAr: 'خلدا الجديدة', nameEn: 'Khalda', aliases: ['خلده'], adminNotes: 'داخلية', isActive: true });
    expect(port.updateArea.mock.calls[0][2]).toMatch(/[0-9a-f-]{36}/);
    expect(await screen.findByText('تم الحفظ')).toBeInTheDocument();
    expect(await rowOf('خلدا الجديدة')).toBeTruthy();
    // A normal save closes its own dialog.
    expect(screen.queryByRole('dialog', { name: 'تعديل المنطقة' })).not.toBeInTheDocument();
  });

  it('adds a subdivision under its parent and re-reads the page', async () => {
    const { port, user } = mount();
    await user.click((await rowOf('خلدا')).getByRole('button', { name: 'إضافة تفرع إلى خلدا' }));
    const form = await dialog('تفرع جديد');
    expect(form.getByText('ضمن: عمّان › خلدا')).toBeInTheDocument();
    await user.type(form.getAllByRole('textbox')[0], 'الحي الغربي');
    await user.click(form.getByRole('button', { name: 'حفظ' }));
    await waitFor(() => expect(port.createArea).toHaveBeenCalledTimes(1));
    expect(port.createArea.mock.calls[0][0]).toMatchObject({ governorateId: 'g-amman', parentAreaId: 'a-khalda', nameAr: 'الحي الغربي', isActive: true });
    expect(await screen.findByText('الحي الغربي')).toBeInTheDocument();
  });

  it('shows a refused name with the demo wording in its own dialog, which stays open', async () => {
    const { user } = mount({ createArea: vi.fn(async () => ({ ok: false as const, failure: { kind: 'name_conflict' as const } })) });
    await user.click((await rowOf('خلدا')).getByRole('button', { name: 'إضافة تفرع إلى خلدا' }));
    const form = await dialog('تفرع جديد');
    await user.type(form.getAllByRole('textbox')[0], 'الحي الشرقي');
    await user.click(form.getByRole('button', { name: 'حفظ' }));
    expect(await screen.findByText('يوجد تفرع بنفس الاسم أو الاسم البديل في نفس المكان')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'تفرع جديد' })).toBeInTheDocument();
  });

  it('stops an area with the server counts in the impact list', async () => {
    const { port, user } = mount();
    await user.click((await rowOf('خلدا')).getByRole('switch', { name: 'تفعيل خلدا' }));
    const confirm = await dialog('إيقاف منطقة خلدا؟');
    expect(confirm.getByText((_, el) => el?.tagName === 'LI' && el.textContent === 'لن تُقبل طلبات جديدة لعملاء داخلها لدى 3 تاجر.')).toBeInTheDocument();
    expect(confirm.getByText((_, el) => el?.tagName === 'LI' && el.textContent === 'الطلبات السابقة (7) تبقى كما هي برسومها المحفوظة.')).toBeInTheDocument();
    await user.click(confirm.getByRole('button', { name: 'إيقاف المنطقة' }));
    await waitFor(() => expect(port.updateArea).toHaveBeenCalledTimes(1));
    expect(port.updateArea.mock.calls[0][1]).toEqual({ nameAr: 'خلدا', nameEn: 'Khalda', aliases: ['خلده'], adminNotes: 'داخلية', isActive: false });
    expect((await rowOf('خلدا')).getByText('متوقفة')).toBeInTheDocument();
  });

  it('shows loading, then a failure with retry, never an empty catalogue', async () => {
    let fail = true;
    const areaDirectory = vi.fn(async (q: AreaDirectoryQuery) => (fail ? { ok: false as const, failure: { kind: 'unavailable' as const } } : { ok: true as const, value: directoryOf([KHALDA], q) }));
    const { user } = mount({ areaDirectory });
    expect(screen.getByText('جارٍ تحميل مناطق التوصيل…')).toHaveAttribute('role', 'status');
    expect(await screen.findByText('تعذّر تحميل مناطق التوصيل')).toBeInTheDocument();
    expect(screen.queryByText('لا توجد مناطق')).not.toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(await screen.findByText('خلدا')).toBeInTheDocument();
  });
});

describe('paged table: at most ten records (Codex findings, 2026-12-14)', () => {
  const rowsOnScreen = () => [...document.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('p')!.textContent);
  const nav = () => within(screen.getByRole('navigation', { name: 'صفحات مناطق التوصيل' }));

  it('one area with 25 subdivisions spans three pages of at most ten records; continued subdivisions name their area once', async () => {
    const big = area({ areaId: 'big', name: 'منطقة كبيرة', subdivisionCount: 25 });
    const subs = Array.from({ length: 25 }, (_, i) => area({ areaId: `s-${i + 1}`, name: `تفرع ${String(i + 1).padStart(2, '0')}`, parentAreaId: 'big' }));
    const { port, user } = mount({}, [big, ...subs]);
    await rowOf('منطقة كبيرة');
    expect(rowsOnScreen()).toEqual(['منطقة كبيرة', ...subs.slice(0, 9).map((a) => a.name)]);
    expect(screen.getByText('10 من 26 منطقة')).toBeInTheDocument();
    expect((await rowOf('منطقة كبيرة')).getAllByRole('cell').map((c) => c.textContent)).toContain('تفرعات25');

    // Page 1 has the area itself: its subdivisions need no «ضمن» line.
    expect(screen.queryByText('ضمن: منطقة كبيرة')).not.toBeInTheDocument();

    await user.click(nav().getByRole('button', { name: 'صفحة 2' }));
    await waitFor(() => expect(lastCall(port.areaDirectory)).toEqual({ governorateId: undefined, q: undefined, page: 2 }));
    // Ten rows, one per record: no repeated area row; each subdivision names its area under its own name.
    await waitFor(() => expect(rowsOnScreen()).toEqual(subs.slice(9, 19).map((a) => a.name)));
    expect(screen.getAllByText('ضمن: منطقة كبيرة')).toHaveLength(10);
    expect(screen.queryByRole('switch', { name: 'تفعيل منطقة كبيرة' })).not.toBeInTheDocument();
    expect((await rowOf('تفرع 10')).getByRole('button', { name: 'تعديل تفرع 10' })).toBeInTheDocument();
    expect(screen.getByText('10 من 26 منطقة')).toBeInTheDocument();

    await user.click(nav().getByRole('button', { name: 'صفحة 3' }));
    await waitFor(() => expect(rowsOnScreen()).toEqual(subs.slice(19).map((a) => a.name)));
    expect(screen.getByText('6 من 26 منطقة')).toBeInTheDocument();
    // Every request asked the server for one page, and every answer held at most ten records: 10, 10, 6.
    const sizes = await Promise.all(port.areaDirectory.mock.results.map(async (r) => (await r.value).value.items.length));
    expect(sizes.slice(-3)).toEqual([10, 10, 6]);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(10);
  });

  it('mixed sizes: ten records per page; a filter or a search returns to page 1 with the server\'s counts', async () => {
    const mixed = [
      ...Array.from({ length: 12 }, (_, i) => area({ areaId: `r-${i + 1}`, name: `منطقة ${String(i + 1).padStart(2, '0')}` })),
      area({ areaId: 's-1', name: 'تفرع أ', parentAreaId: 'r-1' }),
      area({ areaId: 's-2', name: 'تفرع ب', parentAreaId: 'r-1' }),
      area({ areaId: 'x-1', name: 'منطقة إربد', governorateId: 'g-irbid' }),
    ];
    const { port, user } = mount({}, mixed);
    await rowOf('منطقة 01');
    expect(rowsOnScreen()).toEqual(['منطقة 01', 'تفرع أ', 'تفرع ب', 'منطقة 02', 'منطقة 03', 'منطقة 04', 'منطقة 05', 'منطقة 06', 'منطقة 07', 'منطقة 08']);
    expect(screen.getByText('10 من 15 منطقة')).toBeInTheDocument();
    await user.click(nav().getByRole('button', { name: 'صفحة 2' }));
    await waitFor(() => expect(lastCall(port.areaDirectory)).toEqual({ governorateId: undefined, q: undefined, page: 2 }));
    await waitFor(() => expect(rowsOnScreen()).toEqual(['منطقة 09', 'منطقة 10', 'منطقة 11', 'منطقة 12', 'منطقة إربد']));
    expect(screen.getByText('5 من 15 منطقة')).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'المحافظة' }), 'g-amman');
    await waitFor(() => expect(lastCall(port.areaDirectory)).toEqual({ governorateId: 'g-amman', q: undefined, page: 1 }));
    expect(await screen.findByText('10 من 14 منطقة')).toBeInTheDocument();
    await user.type(screen.getByRole('searchbox', { name: 'بحث في المناطق والتفرعات' }), 'تفرع');
    await waitFor(() => expect(lastCall(port.areaDirectory)).toEqual({ governorateId: 'g-amman', q: 'تفرع', page: 1 }));
    expect(await screen.findByText('3 من 3 منطقة')).toBeInTheDocument();
    expect(rowsOnScreen()).toEqual(['منطقة 01', 'تفرع أ', 'تفرع ب']);
    expect(screen.queryByRole('navigation', { name: 'صفحات مناطق التوصيل' })).not.toBeInTheDocument();
  });

  it('an empty result is the existing empty state', async () => {
    const { user } = mount();
    await rowOf('خلدا');
    await user.type(screen.getByRole('searchbox', { name: 'بحث في المناطق والتفرعات' }), 'لا شيء');
    expect(await screen.findByText('لا توجد مناطق')).toBeInTheDocument();
  });
});

describe('bundle bound to the previewed draft (Codex finding 2)', () => {
  /** Opens the bundle dialog with Irbid chosen and `name` typed in the first card. */
  async function openBundle(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(await screen.findByRole('button', { name: 'إضافة حزمة مناطق' }));
    const form = await dialog('إضافة حزمة مناطق');
    await user.selectOptions(form.getByRole('combobox', { name: /المحافظة/ }), 'g-irbid');
    await user.type(form.getByPlaceholderText('مثال: خلدا'), name);
    return form;
  }
  const request = (name: string): BundleRequest => ({ governorateId: 'g-irbid', areas: [{ nameAr: name, aliases: [], adminNotes: null, subdivisions: [] }] });

  it('plans a bundle on the server: preview writes nothing, confirm sends its version once', async () => {
    const commitBundle = vi.fn(async (_request: BundleRequest, _version: string, _key: string) => ok({ governorateId: 'g-irbid', newAreas: 1, newSubdivisions: 1, reused: 0 }));
    const previewBundle = vi.fn(async (_request: BundleRequest) => ok(plan({ counts: { newAreas: 1, newSubdivisions: 1, reusedAreas: 0, reusedSubdivisions: 0, errors: 0 }, areas: [entry({ subdivisions: [entry({})] })] })));
    const { port, user } = mount({ commitBundle, previewBundle });
    const form = await openBundle(user, 'كفر يوبا');
    await user.click(form.getByRole('button', { name: 'إضافة تفرع من هذه المنطقة' }));
    await user.type(form.getByPlaceholderText('مثال: الحي الشرقي'), 'الحي الأول');
    await user.click(form.getByRole('button', { name: 'إنشاء' }));
    const review = await dialog('مراجعة حزمة المناطق');
    expect(previewBundle).toHaveBeenCalledWith({ governorateId: 'g-irbid', areas: [{ nameAr: 'كفر يوبا', aliases: [], adminNotes: null, subdivisions: [{ nameAr: 'الحي الأول' }] }] });
    expect(commitBundle).not.toHaveBeenCalled();
    expect(review.getByText('إربد')).toBeInTheDocument();
    const reads = port.areaDirectory.mock.calls.length;
    await user.click(review.getByRole('button', { name: 'تأكيد الإنشاء' }));
    await waitFor(() => expect(commitBundle).toHaveBeenCalledTimes(1));
    expect(commitBundle.mock.calls[0][0]).toEqual(previewBundle.mock.calls[0][0]);
    expect(commitBundle.mock.calls[0][1]).toBe('v1');
    expect(await screen.findByText('أُنشئت 1 منطقة و1 تفرع، واستُخدم 0 سجل موجود')).toBeInTheDocument();
    await waitFor(() => expect(port.areaDirectory.mock.calls.length).toBeGreaterThan(reads));
  });

  it('shows the server errors on the cards with the demo wording, and nothing is reviewed', async () => {
    const preview = plan({
      isValid: false,
      counts: { newAreas: 0, newSubdivisions: 0, reusedAreas: 0, reusedSubdivisions: 0, errors: 1 },
      areas: [entry({ status: 'error', errors: ['repeated_in_bundle'], subdivisions: [] })],
      errors: { 'areas[0].nameAr': ['repeated_in_bundle'] },
    });
    const { port, user } = mount({ previewBundle: vi.fn(async () => ok(preview)) });
    const form = await openBundle(user, 'الحصن');
    await user.click(form.getByRole('button', { name: 'إنشاء' }));
    expect(await form.findByText('مكرر في هذه الحزمة — احذفه أو غيّر الاسم')).toBeInTheDocument();
    expect(form.getByText('صحّح 1 من الأخطاء قبل المتابعة.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'مراجعة حزمة المناطق' })).not.toBeInTheDocument();
    expect(port.commitBundle).not.toHaveBeenCalled();
  });

  it('previewing one new area makes one preview call and no other catalogue read', async () => {
    const { port, user } = mount();
    const form = await openBundle(user, 'كفر يوبا');
    const before = { governorates: port.governorates.mock.calls.length, directory: port.areaDirectory.mock.calls.length };
    await user.click(form.getByRole('button', { name: 'إنشاء' }));
    await dialog('مراجعة حزمة المناطق');
    expect(port.previewBundle).toHaveBeenCalledTimes(1);
    expect(port.previewBundle).toHaveBeenCalledWith(request('كفر يوبا'));
    expect({ governorates: port.governorates.mock.calls.length, directory: port.areaDirectory.mock.calls.length }).toEqual(before);
  });

  it('shows the stopped badge and the alias names from the preview itself', async () => {
    const preview = plan({
      isValid: false,
      counts: { newAreas: 0, newSubdivisions: 0, reusedAreas: 1, reusedSubdivisions: 0, errors: 2 },
      areas: [
        entry({ status: 'existing', existingAreaId: 'a-stop', existingIsActive: false, subdivisions: [] }),
        entry({ status: 'error', errors: ['alias_only_match'], matchedAreaName: 'خلدا', subdivisions: [] }),
        entry({ subdivisions: [] }),
      ],
      errors: { 'areas[1].nameAr': ['alias_only_match'], 'areas[2].aliases[0]': ['alias_conflict'] },
      aliasOwners: { 'areas[2].aliases[0]': 'خلدا' },
    });
    const valid = plan({ counts: { newAreas: 1, newSubdivisions: 0, reusedAreas: 1, reusedSubdivisions: 0, errors: 0 }, areas: [entry({ status: 'existing', existingAreaId: 'a-stop', existingIsActive: false, subdivisions: [] }), entry({ subdivisions: [] })] });
    const previewBundle = vi.fn().mockResolvedValueOnce(ok(preview)).mockResolvedValueOnce(ok(valid));
    const { port, user } = mount({ previewBundle });
    const form = await openBundle(user, 'متوقفة');
    await user.click(form.getByRole('button', { name: 'إضافة منطقة جديدة' }));
    await user.click(form.getByRole('button', { name: 'إضافة منطقة جديدة' }));
    const names = form.getAllByPlaceholderText('مثال: خلدا');
    await user.type(names[1], 'الخالدية');
    await user.type(names[2], 'جديدة');
    await user.click(form.getAllByText('تفاصيل إضافية (اختياري)')[2]);
    await user.type(form.getAllByLabelText(/أسماء بديلة/)[2], 'خلدا');
    await user.click(form.getByRole('button', { name: 'إنشاء' }));
    expect(await form.findByText('يطابق اسماً بديلاً للمنطقة الموجودة «خلدا» — غيّر الاسم أو استخدم الاسم الأساسي')).toBeInTheDocument();
    expect(form.getByText('الاسم البديل «خلدا» مستخدم للمنطقة «خلدا» في المحافظة نفسها')).toBeInTheDocument();
    // Fix the draft (drop the alias-only entry, clear the conflicting alias): the next preview reviews the reused
    // stopped area with its badge, next to the new one.
    await user.clear(form.getAllByLabelText(/أسماء بديلة/)[2]);
    await user.click(form.getAllByRole('button', { name: /حذف المنطقة/ })[1]);
    await user.click(form.getByRole('button', { name: 'إنشاء' }));
    const review = await dialog('مراجعة حزمة المناطق');
    expect(review.getByText('متوقفة وتبقى متوقفة')).toBeInTheDocument();
    expect(port.previewBundle).toHaveBeenCalledTimes(2);
  });

  it('shows the refreshed plan when the catalogue changed, and keeps the same key after a lost answer', async () => {
    const commitBundle = vi.fn()
      .mockResolvedValueOnce({ ok: false, failure: { kind: 'preview_outdated' } })
      .mockResolvedValueOnce({ ok: false, failure: { kind: 'network' } })
      .mockResolvedValueOnce(ok({ governorateId: 'g-irbid', newAreas: 1, newSubdivisions: 0, reused: 0 }));
    const previewBundle = vi.fn().mockResolvedValueOnce(ok(plan())).mockResolvedValueOnce(ok(plan({ catalogueVersion: 'v2' })));
    const { user } = mount({ commitBundle, previewBundle });
    const form = await openBundle(user, 'كفر يوبا');
    await user.click(form.getByRole('button', { name: 'إنشاء' }));
    const review = await dialog('مراجعة حزمة المناطق');
    await user.click(review.getByRole('button', { name: 'تأكيد الإنشاء' }));
    expect(await review.findByText(/تغيّرت المناطق المحفوظة منذ المراجعة/)).toBeInTheDocument();
    await user.click(review.getByRole('button', { name: 'تأكيد الإنشاء' }));
    expect(await screen.findByText(/تعذّر التأكد من نتيجة العملية/)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'مراجعة حزمة المناطق' })).toBeInTheDocument();
    await user.click(review.getByRole('button', { name: 'تأكيد الإنشاء' }));
    await waitFor(() => expect(commitBundle).toHaveBeenCalledTimes(3));
    expect(commitBundle.mock.calls[1][1]).toBe('v2');
    expect(commitBundle.mock.calls[2][2]).toBe(commitBundle.mock.calls[1][2]);
    expect(commitBundle.mock.calls[1][2]).not.toBe(commitBundle.mock.calls[0][2]);
    // The refreshed plan was made for the same snapshot, and every commit sent that snapshot.
    for (const call of commitBundle.mock.calls) expect(call[0]).toEqual(request('كفر يوبا'));
  });

  it('a preview answered after an edit is ignored; confirm commits exactly the draft of the shown preview', async () => {
    const first = deferred<CatalogueWrite<BundlePreview>>();
    const previewBundle = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(ok(plan({ catalogueVersion: 'v-b' })));
    const { port, user } = mount({ previewBundle });
    const form = await openBundle(user, 'كفر أ');
    await user.click(form.getByRole('button', { name: 'إنشاء' }));
    expect(previewBundle).toHaveBeenLastCalledWith(request('كفر أ'));
    // Edit to draft B while preview A is on its way, then let A answer.
    const name = form.getByPlaceholderText('مثال: خلدا');
    await user.clear(name);
    await user.type(name, 'كفر ب');
    await act(async () => first.resolve(ok(plan({ catalogueVersion: 'v-a' }))));
    expect(screen.queryByRole('dialog', { name: 'مراجعة حزمة المناطق' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'تأكيد الإنشاء' })).not.toBeInTheDocument();
    expect(port.commitBundle).not.toHaveBeenCalled();
    // B gets its own preview, and the commit sends exactly the request that produced it.
    await user.click(form.getByRole('button', { name: 'إنشاء' }));
    const review = await dialog('مراجعة حزمة المناطق');
    expect(previewBundle).toHaveBeenLastCalledWith(request('كفر ب'));
    await user.click(review.getByRole('button', { name: 'تأكيد الإنشاء' }));
    await waitFor(() => expect(port.commitBundle).toHaveBeenCalledTimes(1));
    expect(port.commitBundle.mock.calls[0][0]).toEqual(previewBundle.mock.calls[1][0]);
    expect(port.commitBundle.mock.calls[0][0]).toEqual(request('كفر ب'));
    expect(port.commitBundle.mock.calls[0][1]).toBe('v-b');
  });

  it('editing after a completed preview needs a new preview, and the commit follows it', async () => {
    const previewBundle = vi.fn().mockResolvedValueOnce(ok(plan({ catalogueVersion: 'v-1' }))).mockResolvedValueOnce(ok(plan({ catalogueVersion: 'v-2' })));
    const { port, user } = mount({ previewBundle });
    const form = await openBundle(user, 'كفر أ');
    await user.click(form.getByRole('button', { name: 'إنشاء' }));
    await user.click((await dialog('مراجعة حزمة المناطق')).getByRole('button', { name: 'رجوع للتعديل' }));
    const name = (await dialog('إضافة حزمة مناطق')).getByPlaceholderText('مثال: خلدا');
    await user.clear(name);
    await user.type(name, 'كفر ج');
    expect(screen.queryByRole('button', { name: 'تأكيد الإنشاء' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'إنشاء' }));
    await user.click((await dialog('مراجعة حزمة المناطق')).getByRole('button', { name: 'تأكيد الإنشاء' }));
    await waitFor(() => expect(port.commitBundle).toHaveBeenCalledTimes(1));
    expect(port.commitBundle.mock.calls[0][0]).toEqual(request('كفر ج'));
    expect(port.commitBundle.mock.calls[0][0]).toEqual(previewBundle.mock.calls[1][0]);
    expect(port.commitBundle.mock.calls[0][1]).toBe('v-2');
  });

  it('an older overlapping answer cannot replace a newer preview', async () => {
    const a = deferred<CatalogueWrite<BundlePreview>>();
    const b = deferred<CatalogueWrite<BundlePreview>>();
    const previewBundle = vi.fn().mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const { port, user } = mount({ previewBundle });
    const form = await openBundle(user, 'كفر أ');
    await user.click(form.getByRole('button', { name: 'إنشاء' }));
    const name = form.getByPlaceholderText('مثال: خلدا');
    await user.clear(name);
    await user.type(name, 'كفر ب');
    await user.click(form.getByRole('button', { name: 'إنشاء' }));
    await act(async () => b.resolve(ok(plan({ catalogueVersion: 'v-b' }))));
    const review = await dialog('مراجعة حزمة المناطق');
    await act(async () => a.resolve(ok(plan({ catalogueVersion: 'v-a' }))));
    await user.click(review.getByRole('button', { name: 'تأكيد الإنشاء' }));
    await waitFor(() => expect(port.commitBundle).toHaveBeenCalledTimes(1));
    expect(port.commitBundle.mock.calls[0][0]).toEqual(request('كفر ب'));
    expect(port.commitBundle.mock.calls[0][1]).toBe('v-b');
  });

  it('a preview answered after the dialog closed does not reach the reopened dialog', async () => {
    const late = deferred<CatalogueWrite<BundlePreview>>();
    const previewBundle = vi.fn().mockReturnValueOnce(late.promise);
    const { user } = mount({ previewBundle });
    const form = await openBundle(user, 'كفر أ');
    await user.click(form.getByRole('button', { name: 'إنشاء' }));
    await user.click(form.getByRole('button', { name: 'إلغاء' }));
    await user.click((await dialog('تجاهل الحزمة؟')).getByRole('button', { name: 'تجاهل المسودة' }));
    await user.click(screen.getByRole('button', { name: 'إضافة حزمة مناطق' }));
    const reopened = await dialog('إضافة حزمة مناطق');
    await act(async () => late.resolve(ok(plan())));
    expect(screen.queryByRole('dialog', { name: 'مراجعة حزمة المناطق' })).not.toBeInTheDocument();
    expect(reopened.getByPlaceholderText('مثال: خلدا')).toHaveValue('');
  });
});

describe('session-safe area dialogs (Codex finding 3)', () => {
  const TWO = [KHALDA, EAST, area({ areaId: 'a-sweileh', name: 'صويلح' })];

  it('a late successful save of A neither closes nor resets the open dialog of B, and still refreshes', async () => {
    const save = deferred<CatalogueWrite<CatalogueArea>>();
    const updateArea = vi.fn().mockReturnValueOnce(save.promise);
    const { port, user } = mount({ updateArea }, TWO);
    await user.click((await rowOf('خلدا')).getByRole('button', { name: 'تعديل خلدا' }));
    const a = await dialog('تعديل المنطقة');
    const nameA = a.getAllByRole('textbox')[0];
    await user.clear(nameA);
    await user.type(nameA, 'خلدا أ');
    await user.click(a.getByRole('button', { name: 'حفظ' }));
    await user.click(a.getByRole('button', { name: 'إلغاء' }));
    await user.click((await rowOf('صويلح')).getByRole('button', { name: 'تعديل صويلح' }));
    const b = await dialog('تعديل المنطقة');
    const nameB = b.getAllByRole('textbox')[0];
    expect(nameB).toHaveValue('صويلح');
    await user.type(nameB, ' الجديدة');
    // A's pending save does not block or mark B's dialog.
    expect(b.getByRole('button', { name: 'حفظ' })).not.toBeDisabled();
    const reads = port.areaDirectory.mock.calls.length;
    await act(async () => save.resolve(ok({ ...KHALDA, name: 'خلدا أ' })));
    expect(await screen.findByText('تم الحفظ')).toBeInTheDocument();
    await waitFor(() => expect(port.areaDirectory.mock.calls.length).toBeGreaterThan(reads));
    const stillB = await dialog('تعديل المنطقة');
    expect(stillB.getAllByRole('textbox')[0]).toHaveValue('صويلح الجديدة');
  });

  it('a late failure of A is not shown in the open dialog of B', async () => {
    const save = deferred<CatalogueWrite<CatalogueArea>>();
    const updateArea = vi.fn().mockReturnValueOnce(save.promise);
    const { user } = mount({ updateArea }, TWO);
    await user.click((await rowOf('خلدا')).getByRole('button', { name: 'تعديل خلدا' }));
    const a = await dialog('تعديل المنطقة');
    await user.click(a.getByRole('button', { name: 'حفظ' }));
    await user.click(a.getByRole('button', { name: 'إلغاء' }));
    await user.click((await rowOf('صويلح')).getByRole('button', { name: 'تعديل صويلح' }));
    const b = await dialog('تعديل المنطقة');
    await user.type(b.getAllByRole('textbox')[0], ' ب');
    await act(async () => save.resolve({ ok: false, failure: { kind: 'name_conflict' } }));
    expect(screen.queryByText('يوجد منطقة بنفس الاسم أو الاسم البديل في نفس المكان')).not.toBeInTheDocument();
    expect((await dialog('تعديل المنطقة')).getAllByRole('textbox')[0]).toHaveValue('صويلح ب');
  });

  it('a late status change of one area does not close the status dialog of another', async () => {
    const save = deferred<CatalogueWrite<CatalogueArea>>();
    const updateArea = vi.fn().mockReturnValueOnce(save.promise);
    const { user } = mount({ updateArea }, TWO);
    await user.click((await rowOf('خلدا')).getByRole('switch', { name: 'تفعيل خلدا' }));
    const first = await dialog('إيقاف منطقة خلدا؟');
    await user.click(first.getByRole('button', { name: 'إيقاف المنطقة' }));
    await user.click(first.getByRole('button', { name: 'تراجع' }));
    await user.click((await rowOf('صويلح')).getByRole('switch', { name: 'تفعيل صويلح' }));
    await dialog('إيقاف منطقة صويلح؟');
    await act(async () => save.resolve(ok({ ...KHALDA, active: false })));
    expect(await screen.findByText('تم تحديث حالة المنطقة')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'إيقاف منطقة صويلح؟' })).toBeInTheDocument();
  });
});

describe('same screen as the demo', () => {
  it('renders the same header, filters and table rows for the same data (React ids aside)', async () => {
    // The demo fixture, served by a fake API that uses the demo's governorate codes as ids.
    const data = useAppStore.getState();
    const rows: CatalogueArea[] = data.areas.map((a) => ({
      areaId: a.id, governorateId: a.governorateId, parentAreaId: a.parentId, name: a.name, nameEn: null, active: a.status === 'active',
      aliases: a.aliases, adminNotes: a.notes ?? null, subdivisionCount: data.areas.filter((c) => c.parentId === a.id).length,
      merchantCoverageCount: areaUsage(data, a.id).merchants, orderCount: areaUsage(data, a.id).orders,
    }));
    const port = {
      governorates: async () => ({ ok: true as const, value: GOVERNORATES.map((g) => ({ governorateId: g.id, name: g.name, active: true })) }),
      areaDirectory: async (q: AreaDirectoryQuery) => ({ ok: true as const, value: directoryOf(rows, q) }),
    } as unknown as AdminCataloguePort;
    setBackendForTests(wiring({ client: fakeSession(ADMIN_USER), adminCatalogue: port }));

    // React's generated ids (`:r1:`) differ between any two renders; everything else must be identical.
    const html = (el: Element) => el.outerHTML.replace(/:r[0-9a-z]+:/g, ':id:');
    const demo = render(<MemoryRouter><ServiceAreasPage /></MemoryRouter>);
    const demoHeader = html(demo.container.firstElementChild!);
    const demoFilters = html(demo.container.querySelector('.space-y-6 .border-b')!);
    const demoHead = html(demo.container.querySelector('thead')!);
    const demoRows = [...demo.container.querySelectorAll('tbody tr')].map(html);
    demo.unmount();

    const live = render(<MemoryRouter><LiveServiceAreasPage /></MemoryRouter>);
    await within(live.container).findAllByText(data.areas.find((a) => !a.parentId)!.name);
    expect(html(live.container.firstElementChild!.firstElementChild!)).toBe(demoHeader);
    expect(html(live.container.querySelector('.space-y-6 .border-b')!)).toBe(demoFilters);
    expect(html(live.container.querySelector('thead')!)).toBe(demoHead);
    // The live page shows one page of the same rows: every row it renders is a demo row, unchanged.
    const liveRows = [...live.container.querySelectorAll('tbody tr')].map(html);
    expect(liveRows.length).toBeGreaterThan(0);
    for (const row of liveRows) expect(demoRows).toContain(row);
    // Unmount under the backend it was given: the page is not behind the Admin guard here.
    live.unmount();
  });
});
