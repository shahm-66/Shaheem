import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, History, Pencil, Plus, Power, RotateCcw, Store, Tags, X } from 'lucide-react';
import { useBackend } from '@/app/backend';
import { REAL_ADMIN } from '@/app/routes';
import { TABLE_PAGE_SIZE } from '@/application/tablePage';
import { TablePagination } from '@/shared/components/ui/TablePagination';
import { usePageClamp } from '@/shared/hooks/usePageClamp';
import { useSearchTerm } from '@/shared/hooks/useSearchTerm';
import type { AdminMerchantView, DirectoryQuery, DirectoryStatusFilter } from '@/application/adminMerchants';
import { Badge, Button, Card, DataTable, EmptyState, IconAction, PageHeader, RowActions, SearchField, Select } from '@/shared/components/ui';
import { formatDate } from '@/shared/lib/format';
import { CommercialStatusDialog } from './CommercialStatusDialog';
import { CreateMerchantDialog } from './CreateMerchantDialog';
import { EditMerchantDialog } from './EditMerchantDialog';
import { categoryText, LiveMerchantDrawer } from './LiveMerchantDrawer';
import { COMMERCIAL_ACTIVE, COMMERCIAL_INACTIVE, CREATE_UNAVAILABLE, LOGIN_ACTIVE, LOGIN_INACTIVE, readFailureMessage } from './messages';
import { useAdminRead } from './useAdminRead';

export const PAGE_SIZE = TABLE_PAGE_SIZE;
const HEADERS = ['النشاط التجاري', 'الفئة', 'الهاتف', 'موقع الاستلام', 'الطلبات', 'استقبال الطلبات', 'تسجيل الدخول'];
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
 * category and status filters, counts, ten per page, sorted by store name on the server (D-A119). After a create, the list re-reads the server,
 * and if the filters hide the new row the banner offers a way to show it. Every number is the server's.
 * Receiving orders and signing in are two separate statuses with a column each (D-A121). Where the server
 * does not allow branch creation or renaming, the page says so and the actions are off.
 */
export function LiveMerchantsPage() {
  const port = useBackend()!.adminMerchants;
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState<DirectoryStatusFilter | ''>('');
  const [page, setPage] = useState(1);
  const search = useSearchTerm({ onApply: () => setPage(1) });
  const q = search.term;
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AdminMerchantView | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [toggling, setToggling] = useState<AdminMerchantView | null>(null);
  const [banner, setBanner] = useState<Banner>(null);

  const query: DirectoryQuery = useMemo(() => ({ q, categoryCode: category || undefined, status: status || undefined, page, pageSize: PAGE_SIZE }), [q, category, status, page]);
  const directory = useAdminRead((signal) => port.directory(query, signal), JSON.stringify(query), 'merchants');
  const categories = useAdminRead(() => port.categories(), 'categories');
  const filtered = !!(search.text || category || status);
  const data = directory.state.status === 'ok' ? directory.state.value : null;
  usePageClamp(data, page, setPage);
  // Kept across a refresh, so the note and the buttons do not flicker while the list loads again.
  const [gated, setGated] = useState(false);
  useEffect(() => { if (data) setGated(!data.provisioningEnabled); }, [data]);
  const createButton = <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)} disabled={gated} aria-describedby={gated ? 'merchant-provisioning-off' : undefined}>إضافة تاجر</Button>;
  const createdHidden = banner?.kind === 'created' && data !== null && !data.items.some((m) => m.merchantId === banner.merchant.merchantId);

  const changed = () => directory.reload(true);
  const showCreated = (m: AdminMerchantView) => {
    search.set(m.storeName);
    setCategory('');
    setStatus('');
    setPage(1);
  };
  const clearFilters = () => {
    search.set('');
    setCategory('');
    setStatus('');
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title="التجار"
        description="فروع التجار من خادم شهم. موقع الاستلام يُحفظ في ملف الفرع فلا يُدخل مع كل طلب."
        actions={<>
          <Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={() => directory.reload()} disabled={directory.state.status === 'loading'}>تحديث</Button>
          {createButton}
        </>}
      />
      {gated && <p id="merchant-provisioning-off" className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{CREATE_UNAVAILABLE}</p>}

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
        <SearchField label="بحث في التجار" className="min-w-0 w-full max-w-md flex-1 sm:w-auto sm:min-w-[200px]" placeholder="ابحث بالاسم أو الهاتف أو منطقة الاستلام" value={search.text} onChange={(e) => search.setText(e.target.value)} />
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
        {filtered && <Button variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={clearFilters}>مسح الفلاتر</Button>}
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
            description={filtered || gated ? undefined : 'أضف أول فرع تاجر، ثم حدّد مناطق التوصيل والأسعار.'}
            action={filtered || gated ? undefined : createButton}
          />
        )}
        {data && data.items.length > 0 && (
          <div aria-busy={directory.busy || undefined}>
            <DataTable
              headers={HEADERS}
              actionsLegend={LEGEND}
              legendTitle="شرح إجراءات التجار"
              toolbar={<span aria-live="polite">{data.returnedCount} في الصفحة · {data.total} من {data.allMerchants} تاجر</span>}
              minWidth={1080}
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
                  <td className="whitespace-nowrap px-4 py-3"><Badge tone={m.active ? 'success' : 'danger'} dot>{m.active ? COMMERCIAL_ACTIVE : COMMERCIAL_INACTIVE}</Badge></td>
                  <td className="whitespace-nowrap px-4 py-3"><Badge tone={m.loginActive ? 'neutral' : 'danger'}>{m.loginActive ? LOGIN_ACTIVE : LOGIN_INACTIVE}</Badge></td>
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
            <TablePagination label="صفحات التجار" page={data.page} total={data.total} pageSize={data.pageSize} onPageChange={setPage} />
          </div>
        )}
      </Card>

      <CreateMerchantDialog
        open={creating}
        onClose={(maybeCreated) => { setCreating(false); if (maybeCreated) { setBanner({ kind: 'unknown' }); changed(); } }}
        onCreated={(m) => { setCreating(false); setBanner({ kind: 'created', merchant: m }); changed(); }}
      />
      <EditMerchantDialog merchant={editing} onClose={() => setEditing(null)} onSaved={changed} />
      <LiveMerchantDrawer merchantId={detailId} canRename={!gated} onClose={() => setDetailId(null)} onEdit={(m) => { setDetailId(null); setEditing(m); }} onChanged={changed} />
      <CommercialStatusDialog merchant={toggling} onClose={() => setToggling(null)} onChanged={changed} />
    </>
  );
}
