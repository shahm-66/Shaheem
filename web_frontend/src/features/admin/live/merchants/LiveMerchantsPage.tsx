import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Eye, History, Pencil, Plus, Power, RotateCcw, Store, Tags, X } from 'lucide-react';
import { useBackend } from '@/app/backend';
import { REAL_ADMIN } from '@/app/routes';
import type { AdminMerchantView, DirectoryQuery, DirectoryStatusFilter } from '@/application/adminMerchants';
import { Badge, Button, Card, DataTable, EmptyState, IconAction, PageHeader, RowActions, SearchField, Select } from '@/shared/components/ui';
import { formatDate } from '@/shared/lib/format';
import { CommercialStatusDialog } from './CommercialStatusDialog';
import { CreateMerchantDialog } from './CreateMerchantDialog';
import { EditMerchantDialog } from './EditMerchantDialog';
import { categoryText, LiveMerchantDrawer } from './LiveMerchantDrawer';
import { COMMERCIAL_ACTIVE, COMMERCIAL_INACTIVE, LOGIN_INACTIVE, readFailureMessage } from './messages';
import { useAdminRead } from './useAdminRead';

export const PAGE_SIZE = 25;
const SEARCH_DELAY_MS = 300;
const HEADERS = ['النشاط التجاري', 'الفئة', 'الهاتف', 'موقع الاستلام', 'الطلبات', 'الحالة'];
const LEGEND = [
  { icon: <Eye />, label: 'عرض التفاصيل', description: 'بيانات الفرع وموقع الاستلام وحساب الدخول وآخر الطلبات.' },
  { icon: <Tags />, label: 'المناطق والأسعار', description: 'تغطية مناطق التوصيل وسعر كل منطقة لهذا الفرع.' },
  { icon: <History />, label: 'طلبات التاجر', description: 'طلبات هذا الفرع المحفوظة في الخادم.' },
  { icon: <Pencil />, label: 'تعديل البيانات', description: 'الاسم والفئة والهاتف، وموقع الاستلام بحفظ مستقل.' },
  { icon: <Power />, label: 'تفعيل / إيقاف الطلبات', description: 'يطلب تأكيداً. الفرع الموقوف لا ينشئ طلبات جديدة، وتسجيل الدخول لا يتأثر.' },
];

type Banner = { kind: 'created'; merchant: AdminMerchantView } | { kind: 'unknown' } | null;

/**
 * «التجار» in the real Admin area (`/admin/merchants`, 2026-12-08), on the SHAHM API. The directory is
 * the server's paged read (`GET /admin/merchants/directory`): search by name, phone or pickup area,
 * category and status filters, counts, newest first. After a create, the list re-reads the server,
 * and if the filters hide the new row the banner offers a way to show it. Every number is the server's.
 */
export function LiveMerchantsPage() {
  const port = useBackend()!.adminMerchants;
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState<DirectoryStatusFilter | ''>('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AdminMerchantView | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [toggling, setToggling] = useState<AdminMerchantView | null>(null);
  const [banner, setBanner] = useState<Banner>(null);

  useEffect(() => {
    const t = window.setTimeout(() => { setQ(search.trim()); setPage(1); }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [search]);

  const query: DirectoryQuery = useMemo(() => ({ q, categoryCode: category || undefined, status: status || undefined, page, pageSize: PAGE_SIZE }), [q, category, status, page]);
  const directory = useAdminRead(() => port.directory(query), JSON.stringify(query));
  const categories = useAdminRead(() => port.categories(), 'categories');
  const filtered = !!(q || category || status);
  const data = directory.state.status === 'ok' ? directory.state.value : null;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const createdHidden = banner?.kind === 'created' && data !== null && !data.items.some((m) => m.merchantId === banner.merchant.merchantId);

  const changed = () => directory.reload(true);
  const showCreated = (m: AdminMerchantView) => {
    setSearch(m.storeName);
    setQ(m.storeName);
    setCategory('');
    setStatus('');
    setPage(1);
  };
  const clearFilters = () => {
    setSearch('');
    setQ('');
    setCategory('');
    setStatus('');
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title="التجار"
        description="فروع التجار من خادم شهم. موقع الاستلام يُحفظ في ملف الفرع فلا يُدخل مع كل طلب."
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>إضافة تاجر</Button>}
      />

      {banner?.kind === 'created' && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-secondary-50 px-4 py-3 text-sm text-secondary">
          <span className="flex-1 font-medium">تم إنشاء «{banner.merchant.storeName}». حدّد الآن مناطق التوصيل والأسعار ليتمكن من الطلب.</span>
          <Link to={`${REAL_ADMIN}/merchants/${banner.merchant.merchantId}/pricing`} className="inline-flex h-9 items-center gap-2 rounded-xl bg-primary px-3 text-sm font-bold text-white hover:bg-primary-600">
            <Tags className="h-4 w-4" aria-hidden /> تحديد المناطق والأسعار
          </Link>
          {createdHidden && <Button size="sm" variant="outline" onClick={() => showCreated(banner.merchant)}>إظهار التاجر الجديد</Button>}
          <Button size="sm" variant="ghost" icon={<X className="h-4 w-4" />} aria-label="إخفاء الرسالة" onClick={() => setBanner(null)} />
        </div>
      )}
      {banner?.kind === 'unknown' && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="flex-1">لم تُعرف نتيجة الإنشاء الأخير. قد يكون التاجر قد أُنشئ؛ ابحث عنه في القائمة قبل إنشائه مجدداً.</span>
          <Button size="sm" variant="ghost" icon={<X className="h-4 w-4" />} aria-label="إخفاء الرسالة" onClick={() => setBanner(null)} />
        </div>
      )}

      <Card className="mb-4 flex flex-wrap gap-3 p-4">
        <SearchField label="بحث في التجار" className="min-w-0 w-full max-w-md flex-1 sm:w-auto sm:min-w-[200px]" placeholder="ابحث بالاسم أو الهاتف أو منطقة الاستلام" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="w-full sm:w-56">
          <Select aria-label="تصفية حسب فئة النشاط" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
            <option value="">كل الفئات</option>
            {categories.state.status === 'ok' && categories.state.value.filter((c) => c.selectable).map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            <option value="review">يحتاج تصنيف</option>
          </Select>
        </div>
        <div className="w-full sm:w-48">
          <Select aria-label="تصفية حسب حالة الطلبات" value={status} onChange={(e) => { setStatus(e.target.value as DirectoryStatusFilter | ''); setPage(1); }}>
            <option value="">كل الحالات</option>
            <option value="active">{COMMERCIAL_ACTIVE}</option>
            <option value="inactive">{COMMERCIAL_INACTIVE}</option>
          </Select>
        </div>
      </Card>

      <Card>
        {directory.state.status === 'loading' && <p role="status" className="px-5 py-10 text-center text-sm text-ink-muted">جارٍ تحميل التجار…</p>}
        {directory.state.status === 'failed' && (
          <EmptyState
            icon={<RotateCcw className="h-6 w-6" />}
            title="تعذّر تحميل التجار"
            description={readFailureMessage(directory.state.failure)}
            action={<Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={() => directory.reload()}>إعادة المحاولة</Button>}
          />
        )}
        {data && data.items.length === 0 && (
          <EmptyState
            icon={<Store className="h-6 w-6" />}
            title={filtered ? 'لا يوجد تجار مطابقون' : 'لا يوجد تجار بعد'}
            description={filtered ? undefined : 'أضف أول فرع تاجر، ثم حدّد مناطق التوصيل والأسعار.'}
            action={filtered
              ? <Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={clearFilters}>مسح الفلاتر</Button>
              : <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>إضافة تاجر</Button>}
          />
        )}
        {data && data.items.length > 0 && (
          <>
            <DataTable
              headers={HEADERS}
              actionsLegend={LEGEND}
              legendTitle="شرح إجراءات التجار"
              toolbar={<span aria-live="polite">{data.total} من {data.allMerchants} تاجر</span>}
              minWidth={960}
            >
              {data.items.map((m) => (
                <tr key={m.merchantId}>
                  <td className="px-4 py-3">
                    <p className="font-bold text-ink">{m.storeName}</p>
                    <p className="whitespace-nowrap text-xs text-ink-muted">منذ {formatDate(m.createdAt)}</p>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={m.categorySelectable ? 'neutral' : 'warning'}>{categoryText(m)}</Badge>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3"><span dir="ltr">{m.phone}</span></td>
                  <td className="max-w-[220px] px-4 py-3">
                    {m.pickupAreaLabel ? (
                      <>
                        <p className="truncate">{m.pickupAreaLabel}</p>
                        <p className="truncate text-xs text-ink-muted">{m.pickupGovernorateName}</p>
                      </>
                    ) : <span className="text-ink-muted">غير محدد</span>}
                  </td>
                  <td className="px-4 py-3">
                    {m.orderCount}
                    {m.openOrderCount > 0 && <span className="block text-xs text-ink-muted">{m.openOrderCount} مفتوح</span>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1">
                      <Badge tone={m.active ? 'success' : 'danger'} dot>{m.active ? COMMERCIAL_ACTIVE : COMMERCIAL_INACTIVE}</Badge>
                      {!m.loginActive && <Badge tone="danger">{LOGIN_INACTIVE}</Badge>}
                    </div>
                  </td>
                  <RowActions>
                    <IconAction icon={<Eye />} label="عرض التفاصيل" onClick={() => setDetailId(m.merchantId)} />
                    <IconAction icon={<Tags />} label="المناطق والأسعار" tone="primary" to={`${REAL_ADMIN}/merchants/${m.merchantId}/pricing`} />
                    <IconAction icon={<History />} label="طلبات التاجر" to={`${REAL_ADMIN}/merchants/${m.merchantId}/orders`} />
                    <IconAction icon={<Pencil />} label="تعديل البيانات" onClick={() => setEditing(m)} />
                    <IconAction icon={<Power />} label={m.active ? 'إيقاف الطلبات' : 'تفعيل الطلبات'} tone={m.active ? 'danger' : 'secondary'} onClick={() => setToggling(m)} />
                  </RowActions>
                </tr>
              ))}
            </DataTable>
            {pages > 1 && (
              <nav aria-label="صفحات التجار" className="flex items-center justify-between gap-2 border-t border-cream-deep px-4 py-3 text-sm">
                <Button size="sm" variant="outline" icon={<ChevronRight className="h-4 w-4" />} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>السابق</Button>
                <span aria-live="polite">صفحة {data.page} من {pages}</span>
                <Button size="sm" variant="outline" icon={<ChevronLeft className="h-4 w-4" />} disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>التالي</Button>
              </nav>
            )}
          </>
        )}
      </Card>

      <CreateMerchantDialog
        open={creating}
        onClose={(maybeCreated) => { setCreating(false); if (maybeCreated) { setBanner({ kind: 'unknown' }); changed(); } }}
        onCreated={(m) => { setCreating(false); setBanner({ kind: 'created', merchant: m }); changed(); }}
      />
      <EditMerchantDialog merchant={editing} onClose={() => setEditing(null)} onSaved={changed} />
      <LiveMerchantDrawer merchantId={detailId} onClose={() => setDetailId(null)} onEdit={(m) => { setDetailId(null); setEditing(m); }} onChanged={changed} />
      <CommercialStatusDialog merchant={toggling} onClose={() => setToggling(null)} onChanged={changed} />
    </>
  );
}
