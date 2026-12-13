import { useState } from 'react';
import { Eye, MapPin, Pencil, Power, RotateCcw, Star, Users, Wallet } from 'lucide-react';
import { useBackend } from '@/app/backend';
import { captainRowOf, type AdminCaptainDetailView, type AdminCaptainRowView, type CaptainDirectoryQuery } from '@/application/adminCaptains';
import { formatExactFils } from '@/domain/money';
import { Badge, Button, Card, DataTable, Dialog, EmptyState, IconAction, PageHeader, RowActions, SearchField, Select } from '@/shared/components/ui';
import { TablePagination } from '@/shared/components/ui/TablePagination';
import { usePageClamp } from '@/shared/hooks/usePageClamp';
import { useSearchTerm } from '@/shared/hooks/useSearchTerm';
import { useAdminRead } from '../merchants/useAdminRead';
import { CaptainDetailGate } from './CaptainDetailGate';
import { LiveCaptainDrawer } from './LiveCaptainDrawer';
import { LiveCaptainEditDialog } from './LiveCaptainEditDialog';
import { LiveCaptainRatingForm } from './LiveCaptainRatingForm';
import { LiveCaptainStatusDialog } from './LiveCaptainStatusDialog';
import { captainReadMessage, MAP_UNAVAILABLE, RECHARGE_PENDING } from './messages';

const HEADERS = ['رقم الكابتن', 'الكابتن', 'اسم المستخدم', 'رقم الهاتف', 'التوفر المعلن', 'حالة الحساب', 'رصيد المحفظة', 'التقييم'];
const LEGEND = [
  { icon: <Eye />, label: 'عرض التفاصيل', description: 'بيانات الكابتن وأهليته وتقييمه.' },
  { icon: <Pencil />, label: 'تعديل البيانات', description: 'الاسم والهاتف واسم المستخدم، وإعادة تعيين كلمة المرور.' },
  { icon: <Wallet />, label: 'شحن المحفظة', description: `${RECHARGE_PENDING}.` },
  { icon: <Star />, label: 'تقييم الكابتن', description: 'من 0 إلى 5، مع ملاحظات إدارية داخلية.' },
  { icon: <MapPin />, label: 'الموقع على الخريطة', description: `${MAP_UNAVAILABLE}.` },
  { icon: <Power />, label: 'تفعيل / إيقاف الحساب', description: 'يطلب تأكيداً أولاً. الإيقاف ينهي جلسات الكابتن.' },
];

type Action = { kind: 'edit' | 'rate' | 'status'; captain: AdminCaptainRowView };

/**
 * Live Captain management (`/admin/captains`, 2026-12-13) over the Admin Captain API, behind the real
 * Admin guard. The page owns the drawer and the action dialogs, so a dialog survives the drawer and a
 * confirmed write updates the table row and the open drawer from the same server answer. A replayed
 * answer may describe an older moment, so it triggers a re-read instead. Demo Captains stay on
 * `/demo/admin/captains`; nothing here reads the demo store.
 */
export function LiveCaptainsPage() {
  const port = useBackend()!.adminCaptains;
  const [account, setAccount] = useState<CaptainDirectoryQuery['status']>();
  const [availability, setAvailability] = useState<CaptainDirectoryQuery['availability']>();
  const [page, setPage] = useState(1);
  const search = useSearchTerm({ onApply: () => setPage(1) });
  const q = search.term;
  const [openId, setOpenId] = useState<string | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [change, setChange] = useState<{ captainId: string; detail?: AdminCaptainDetailView } | null>(null);

  const query = { q: q || undefined, status: account, availability, page };
  const { state, busy, reload, update } = useAdminRead((signal) => port.list(query, signal), JSON.stringify(query), 'captains');
  const data = state.status === 'ok' ? state.value : null;
  usePageClamp(data, page, setPage);

  const filtering = !!(search.text || account || availability);
  const clearFilters = () => { search.set(''); setAccount(undefined); setAvailability(undefined); setPage(1); };

  const saved = (next: AdminCaptainDetailView, replayed: boolean) => {
    if (replayed) {
      reload(true);
      return setChange({ captainId: next.userId });
    }
    if (q) reload(true);
    else update((current) => ({ ...current, items: current.items.map((c) => (c.userId === next.userId ? captainRowOf(next) : c)) }));
    setChange({ captainId: next.userId, detail: next });
  };
  const statusChanged = (captainId: string, active: boolean, replayed: boolean) => {
    if (replayed || account) reload(true);
    else update((current) => ({ ...current, items: current.items.map((c) => (c.userId === captainId ? { ...c, active } : c)) }));
    setChange({ captainId });
  };
  // An Escape meant for the dialog on top must not close the drawer under it as well.
  const closeDrawer = () => { if (!action) setOpenId(null); };
  const open = (kind: Action['kind'], captain: AdminCaptainRowView) => setAction({ kind, captain });
  const closeAction = () => setAction(null);

  return (
    <>
      <PageHeader
        title="قائمة الكباتن"
        actions={<Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={() => reload()} disabled={state.status === 'loading'}>تحديث</Button>}
      />
      <Card className="mb-4">
        <div className="flex flex-col gap-3 p-4 md:flex-row md:flex-wrap">
          <SearchField className="min-w-0 flex-1 md:min-w-72" label="بحث عن كابتن" placeholder="الرقم، الاسم، المستخدم أو الهاتف" value={search.text} onChange={(event) => search.setText(event.target.value)} />
          <Select className="md:w-48" aria-label="فلترة حسب التوفر المعلن" value={availability ?? ''} onChange={(event) => { setAvailability(event.target.value as CaptainDirectoryQuery['availability'] || undefined); setPage(1); }}>
            <option value="">كل حالات التوفر</option>
            <option value="available">متاح</option>
            <option value="unavailable">غير متاح</option>
          </Select>
          <Select className="md:w-44" aria-label="فلترة حسب حالة الحساب" value={account ?? ''} onChange={(event) => { setAccount(event.target.value as CaptainDirectoryQuery['status'] || undefined); setPage(1); }}>
            <option value="">كل الحسابات</option>
            <option value="active">نشط</option>
            <option value="inactive">موقوف الدخول</option>
          </Select>
          {filtering && <Button variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={clearFilters}>مسح الفلاتر</Button>}
        </div>
      </Card>
      <Card>
        {state.status === 'loading' && (
          <p role="status" className="px-5 py-10 text-center text-sm text-ink-muted">جارٍ تحميل قائمة الكباتن…</p>
        )}
        {state.status === 'failed' && (
          <EmptyState icon={<RotateCcw className="h-6 w-6" />} title="تعذّر تحميل قائمة الكباتن"
            description={captainReadMessage(state.failure)}
            action={<Button variant="outline" onClick={() => reload()}>إعادة المحاولة</Button>} />
        )}
        {data && (
          <div aria-busy={busy || undefined}>
            {data.items.length === 0 ? (
              <EmptyState icon={<Users className="h-6 w-6" />} title={filtering ? "لا توجد نتائج مطابقة" : "لا يوجد كباتن بعد"} />
            ) : (
              <DataTable headers={HEADERS} actionsLegend={LEGEND} legendTitle="شرح إجراءات الكباتن" toolbar={<span aria-live="polite">{data.returnedCount} من {data.total} كابتن</span>} minWidth={1080}>
                {data.items.map((captain) => {
                  const balance = captain.balanceExact === null ? null : formatExactFils(captain.balanceExact);
                  return (
                    <tr key={captain.userId}>
                      <td className="whitespace-nowrap px-3 py-3 font-bold"><bdi dir="ltr">{captain.captainNumber}</bdi></td>
                      <td className="break-words px-3 py-3 font-bold md:min-w-32 md:max-w-56">{captain.fullName}</td>
                      <td className="whitespace-nowrap px-3 py-3"><bdi dir="ltr">{captain.username}</bdi></td>
                      <td className="whitespace-nowrap px-3 py-3"><bdi dir="ltr">{captain.phone}</bdi></td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <Badge tone={captain.available ? 'success' : 'neutral'}>{captain.available ? 'متاح' : 'غير متاح'}</Badge>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <Badge tone={captain.active ? 'success' : 'warning'}>{captain.active ? 'نشط' : 'موقوف الدخول'}</Badge>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {balance === null ? <span className="text-ink-muted">غير متاح</span> : <bdi dir="ltr">{balance}</bdi>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {captain.rating === null ? <span className="text-ink-muted">لم يُقيَّم</span> : <bdi dir="ltr" className="font-bold">{captain.rating}/5</bdi>}
                      </td>
                      <RowActions>
                        <IconAction icon={<Eye />} label="عرض التفاصيل" onClick={() => { setChange(null); setOpenId(captain.userId); }} />
                        <IconAction icon={<Pencil />} label="تعديل البيانات" onClick={() => open('edit', captain)} />
                        <IconAction icon={<Wallet />} label="شحن المحفظة" disabled disabledReason={RECHARGE_PENDING} />
                        <IconAction icon={<Star />} label="تقييم الكابتن" onClick={() => open('rate', captain)} />
                        <IconAction icon={<MapPin />} label="الموقع على الخريطة" disabled disabledReason={MAP_UNAVAILABLE} />
                        <IconAction icon={<Power />} label={captain.active ? 'إيقاف الحساب' : 'تفعيل الحساب'} tone={captain.active ? 'danger' : 'secondary'} onClick={() => open('status', captain)} />
                      </RowActions>
                    </tr>
                  );
                })}
              </DataTable>
            )}
            <TablePagination label="صفحات الكباتن" page={data.page} pageSize={data.pageSize} total={data.total} onPageChange={setPage} />
          </div>
        )}
      </Card>

      {openId && (
        <LiveCaptainDrawer
          key={openId}
          captainId={openId}
          change={change}
          onClose={closeDrawer}
          onEdit={(captain) => open('edit', captain)}
          onToggle={(captain) => open('status', captain)}
          onRated={saved}
        />
      )}
      <LiveCaptainEditDialog captainId={action?.kind === 'edit' ? action.captain.userId : null} onClose={closeAction} onSaved={saved} />
      <LiveCaptainStatusDialog captain={action?.kind === 'status' ? action.captain : null} onClose={closeAction} onChanged={statusChanged} />
      <Dialog open={action?.kind === 'rate'} onClose={closeAction} size="sm" title={`تقييم ${action?.captain.fullName ?? ''}`}>
        {action?.kind === 'rate' && (
          <CaptainDetailGate key={action.captain.userId} captainId={action.captain.userId}>
            {(captain) => <LiveCaptainRatingForm captain={captain} onSaved={(next, replayed) => { saved(next, replayed); setAction((current) => (current === action ? null : current)); }} />}
          </CaptainDetailGate>
        )}
      </Dialog>
    </>
  );
}
