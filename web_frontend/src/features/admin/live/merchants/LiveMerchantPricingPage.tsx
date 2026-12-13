import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Copy, Pencil, RotateCcw, Shapes } from 'lucide-react';
import { useBackend } from '@/app/backend';
import { REAL_ADMIN } from '@/app/routes';
import type { CoverageAction, PricingFilter, PricingRowView } from '@/application/adminMerchants';
import { formatMoney } from '@/domain/money';
import { Badge, Button, Card, CardHeader, ConfirmDialog, DataTable, EmptyState, IconAction, PageHeader, RowActions, SearchField, Select, StatCard, Toggle } from '@/shared/components/ui';
import { TablePagination } from '@/shared/components/ui/TablePagination';
import { usePageClamp } from '@/shared/hooks/usePageClamp';
import { useSearchTerm } from '@/shared/hooks/useSearchTerm';
import { toast } from '@/shared/components/toast';
import { formatDateTime } from '@/shared/lib/format';
import { LiveCopyPricingDialog } from './LiveCopyPricingDialog';
import { LivePriceDialog } from './LivePriceDialog';
import { readFailureMessage, writeFailureMessage } from './messages';
import { useAdminRead } from './useAdminRead';
import { useWriteAttempt } from './useWriteAttempt';

type RowFilter = '' | PricingFilter;
const HEADERS = ['', 'المنطقة', 'التغطية', 'السعر', 'متاحة للطلب'];

const BULK: Record<'enable_all_active' | 'disable_all', { title: string; body: string; label: string }> = {
  enable_all_active: {
    title: 'تغطية كل المناطق المفعّلة؟',
    body: 'تُغطّى كل منطقة مفعّلة في الكتالوج لهذا الفرع، وليس نتائج البحث فقط. لا تُضاف أسعار؛ المنطقة بلا سعر تبقى غير متاحة للطلب.',
    label: 'تغطية الكل',
  },
  disable_all: {
    title: 'إلغاء تغطية كل المناطق؟',
    body: 'تُلغى تغطية كل المناطق لهذا الفرع فلا يستطيع الطلب إليها. الأسعار المحفوظة تبقى كما هي.',
    label: 'إلغاء التغطية',
  },
};

/**
 * «مناطق التوصيل والأسعار» for one branch on the real API (`/admin/merchants/:merchantId/pricing`,
 * 2026-12-08). Coverage and price are independent (D-A95): a row can be covered without a price or
 * priced without coverage, and only a covered, actively priced destination in an active area is
 * orderable. Bulk coverage acts on the whole active catalogue (server-side), never on search results.
 * The table is the server's ten-row page with its search and filter (D-A119); a selection is kept across pages.
 * The counters cover the whole catalogue whatever the filter.
 * Every write re-reads the server's view; existing orders and valid quotes keep their own fee.
 */
export function LiveMerchantPricingPage() {
  const { merchantId = '' } = useParams();
  const backend = useBackend()!;
  const port = backend.adminMerchants;
  const merchant = useAdminRead(() => port.merchant(merchantId), merchantId);
  const [filter, setFilter] = useState<RowFilter>('');
  const [page, setPage] = useState(1);
  const search = useSearchTerm({ onApply: () => setPage(1) });
  const q = search.term;
  const [historyPage, setHistoryPage] = useState(1);
  const pricing = useAdminRead((signal) => port.pricingPage(merchantId, { q: q || undefined, filter: filter || undefined, page }, signal), `${merchantId}:${page}:${filter}:${q}`, merchantId);
  const history = useAdminRead((signal) => port.copyHistory(merchantId, historyPage, signal), `${merchantId}:${historyPage}`, merchantId);
  const coverageAttempt = useWriteAttempt<{ action: CoverageAction; ids: string[] }>();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<PricingRowView | null>(null);
  const [bulk, setBulk] = useState<'enable_all_active' | 'disable_all' | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);

  const view = pricing.state.status === 'ok' ? pricing.state.value : null;
  const copies = history.state.status === 'ok' ? history.state.value : null;
  usePageClamp(view, page, setPage);
  usePageClamp(copies, historyPage, setHistoryPage);
  // The route can change branch while this page stays mounted: start the new branch from its first page.
  useEffect(() => { setPage(1); setHistoryPage(1); setSelected(new Set()); }, [merchantId]);
  const clearFilters = () => { search.set(''); setFilter(''); setPage(1); };

  const name = merchant.state.status === 'ok' ? merchant.state.value.storeName : '…';
  const refresh = () => { pricing.reload(true); history.reload(true); };

  const setCoverage = async (action: CoverageAction, ids: string[]) => {
    setRowError(null);
    setBusy((b) => new Set([...b, ...ids]));
    const out = await coverageAttempt.run({ action, ids }, (b, key) => port.setCoverage(merchantId, b.action, b.ids, key));
    setBusy((b) => new Set([...b].filter((id) => !ids.includes(id))));
    if (out.ok) {
      setSelected(new Set());
      pricing.reload(true);
      return true;
    }
    if (out.failure.kind === 'session') void backend.client.signOut();
    return writeFailureMessage(out.failure);
  };

  const toggleRow = async (row: PricingRowView) => {
    const result = await setCoverage(row.covered ? 'disable' : 'enable', [row.areaId]);
    if (result !== true) setRowError(`${row.label}: ${result}`);
  };

  const confirmBulk = async () => {
    if (!bulk) return false;
    const result = await setCoverage(bulk, []);
    if (result === true) { setBulkError(null); return true; }
    setBulkError(result);
    return false;
  };

  const selectedIds = [...selected];

  return (
    <>
      <Link to={`${REAL_ADMIN}/merchants`} className="mb-3 inline-flex items-center gap-1 text-sm font-bold text-primary hover:underline">
        <ArrowRight className="h-4 w-4" aria-hidden /> التجار
      </Link>
      <PageHeader
        title={`مناطق التوصيل والأسعار — ${name}`}
        description="التغطية والسعر مستقلان. المنطقة متاحة للطلب فقط إذا كانت مفعّلة ومغطاة ولها سعر مفعّل."
        actions={<Button variant="outline" icon={<Copy className="h-4 w-4" />} onClick={() => setCopying(true)}>نسخ الأسعار من تاجر</Button>}
      />
      {pricing.state.status === 'loading' && <Card><p role="status" className="px-5 py-10 text-center text-sm text-ink-muted">جارٍ تحميل المناطق والأسعار…</p></Card>}
      {pricing.state.status === 'failed' && (
        <Card><EmptyState icon={<RotateCcw className="h-6 w-6" />} title="تعذّر تحميل المناطق والأسعار" description={readFailureMessage(pricing.state.failure)}
          action={<Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={() => pricing.reload()}>إعادة المحاولة</Button>} /></Card>
      )}
      {view && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="مناطق مفعّلة في الكتالوج" value={view.counters.activeDestinations} />
            <StatCard label="مناطق مغطاة" value={view.counters.covered} />
            <StatCard label="أسعار مفعّلة" value={view.counters.priced} />
            <StatCard label="متاحة للطلب" value={view.counters.orderable} tone={view.counters.orderable === 0 ? 'warning' : 'secondary'}
              hint={view.counters.orderable === 0 ? 'لن يتمكن الفرع من الطلب بعد' : undefined} />
          </div>
          <Card className="mb-4 flex flex-wrap items-end gap-3 p-4">
            <SearchField label="بحث في المناطق" className="min-w-0 w-full max-w-sm flex-1 sm:w-auto" placeholder="ابحث باسم المنطقة" value={search.text} onChange={(e) => search.setText(e.target.value)} />
            <div className="w-full sm:w-52">
              <Select aria-label="تصفية المناطق" value={filter} onChange={(e) => { setFilter(e.target.value as RowFilter); setPage(1); }}>
                <option value="">كل المناطق</option>
                <option value="covered">مغطاة</option>
                <option value="uncovered">غير مغطاة</option>
                <option value="priced">لها سعر مفعّل</option>
                <option value="unpriced">بلا سعر مفعّل</option>
                <option value="orderable">متاحة للطلب</option>
              </Select>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => { setBulkError(null); setBulk('enable_all_active'); }}>تغطية كل المناطق المفعّلة</Button>
              <Button size="sm" variant="outline" onClick={() => { setBulkError(null); setBulk('disable_all'); }}>إلغاء تغطية الكل</Button>
            </div>
          </Card>
          {selectedIds.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-cream px-4 py-2 text-sm">
              <span className="flex-1">{selectedIds.length} منطقة محددة</span>
              <Button size="sm" onClick={() => void setCoverage('enable', selectedIds).then((r) => r !== true && setRowError(r))}>تغطية المحدد</Button>
              <Button size="sm" variant="outline" onClick={() => void setCoverage('disable', selectedIds).then((r) => r !== true && setRowError(r))}>إلغاء تغطية المحدد</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>إلغاء التحديد</Button>
            </div>
          )}
          {rowError && <p role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{rowError}</p>}
          <Card className="mb-6" aria-busy={pricing.busy || undefined}>
            {view.counters.destinations === 0 ? (
              <EmptyState icon={<Shapes className="h-6 w-6" />} title="لا توجد مناطق في الكتالوج بعد" description="أضف المحافظات والمناطق أولاً، ثم حدّد التغطية والأسعار." />
            ) : view.items.length === 0 ? (
              <EmptyState icon={<Shapes className="h-6 w-6" />} title="لا توجد مناطق مطابقة" action={<Button variant="outline" onClick={clearFilters}>مسح الفلاتر</Button>} />
            ) : (
              <DataTable headers={HEADERS} toolbar={<span aria-live="polite">{view.returnedCount} من {view.total} منطقة</span>} minWidth={760}
                actionsLegend={[{ icon: <Pencil />, label: 'تعديل السعر', description: 'سعر التوصيل الكامل لهذا الفرع إلى هذه المنطقة.' }]}>
                {view.items.map((r) => (
                  <tr key={r.areaId} aria-busy={busy.has(r.areaId) || undefined}>
                    <td className="w-10 px-3 py-3">
                      <input type="checkbox" aria-label={`تحديد ${r.label}`} checked={selected.has(r.areaId)}
                        onChange={(e) => setSelected((s) => { const next = new Set(s); if (e.target.checked) next.add(r.areaId); else next.delete(r.areaId); return next; })} />
                    </td>
                    <td className="px-4 py-3">
                      {r.label}
                      {!r.areaActive && <Badge tone="danger" className="ms-2">منطقة موقوفة</Badge>}
                    </td>
                    <td className="px-4 py-3">
                      <Toggle checked={r.covered} disabled={busy.has(r.areaId)} onChange={() => void toggleRow(r)} aria-label={`تغطية ${r.label}`} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {r.fee === null ? <span className="text-ink-muted">بلا سعر</span> : (
                        <>
                          <b>{formatMoney(r.fee)}</b>
                          {r.priceActive === false && <Badge tone="warning" className="ms-2">موقوف</Badge>}
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={r.orderable ? 'success' : 'neutral'} dot>{r.orderable ? 'متاحة' : 'غير متاحة'}</Badge>
                    </td>
                    <RowActions>
                      <IconAction icon={<Pencil />} label="تعديل السعر" onClick={() => setEditing(r)} />
                    </RowActions>
                  </tr>
                ))}
              </DataTable>
            )}
            <TablePagination label="صفحات المناطق" page={view.page} total={view.total} pageSize={view.pageSize} onPageChange={setPage} />
          </Card>
        </>
      )}

      <Card>
        <CardHeader title="سجل نسخ الأسعار" />
        <div className="px-5 py-4">
          {history.state.status === 'loading' && <p role="status" className="text-sm text-ink-muted">جارٍ التحميل…</p>}
          {history.state.status === 'failed' && <p role="alert" className="text-sm text-red-800">{readFailureMessage(history.state.failure)} <button type="button" className="font-bold underline" onClick={() => history.reload()}>إعادة المحاولة</button></p>}
          {copies && (copies.items.length === 0 ? (
            <p className="text-sm text-ink-muted">لم تُنسخ أسعار إلى هذا الفرع بعد.</p>
          ) : (
            <ul className="divide-y divide-cream-dark text-sm">
              {copies.items.map((h, i) => (
                <li key={`${h.copiedAt}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span className="whitespace-nowrap text-ink-muted">{formatDateTime(h.copiedAt)}</span>
                  <span>من <b>{h.sourceStoreName ?? 'تاجر غير معروف'}</b></span>
                  <span>جديد {h.counts.new} · مستبدل {h.counts.update} · مطابق {h.counts.same}{h.counts.kept !== null && ` · بقي ${h.counts.kept}`}</span>
                  <Badge tone="neutral">{h.mode === 'fill_missing' ? 'إكمال الناقص' : h.mode === 'overwrite' ? 'استبدال' : 'قبل تسجيل الطريقة (استبدال)'}</Badge>
                  {h.actorUsername && <span className="text-xs text-ink-muted" dir="ltr">{h.actorUsername}</span>}
                </li>
              ))}
            </ul>
          ))}
        </div>
        {copies && <TablePagination label="صفحات سجل النسخ" page={copies.page} total={copies.total} pageSize={copies.pageSize} onPageChange={setHistoryPage} />}
      </Card>

      <LivePriceDialog merchantId={merchantId} row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); pricing.reload(true); }} />
      <ConfirmDialog
        open={!!bulk}
        onClose={() => setBulk(null)}
        onConfirm={confirmBulk}
        title={bulk ? BULK[bulk].title : ''}
        description={bulk ? BULK[bulk].body : undefined}
        confirmLabel={bulk ? BULK[bulk].label : 'تأكيد'}
        variant={bulk === 'disable_all' ? 'danger' : 'primary'}
      >
        {bulkError && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{bulkError}</p>}
      </ConfirmDialog>
      <LiveCopyPricingDialog
        target={{ merchantId, storeName: name }}
        open={copying}
        onClose={() => setCopying(false)}
        onMaybeChanged={refresh}
        onCopied={(r) => {
          setCopying(false);
          toast.success(`تم نسخ الأسعار: ${r.new} جديد، ${r.update} مستبدل${r.kept ? `، ${r.kept} بقي كما هو` : ''}.`);
          refresh();
        }}
      />
    </>
  );
}
