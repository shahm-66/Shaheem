import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, MapPin, Pencil, Power, RotateCcw, Star, Users, Wallet } from 'lucide-react';
import { useAppStore } from '@/app/state';
import { useCaptainViews, useNow, type CaptainView } from '@/shared/hooks/application';
import type { Captain } from '@/domain/types';
import { formatCaptainNumber, parseCaptainNumber } from '@/domain/captainNumber';
import { formatMoney } from '@/domain/money';
import { describeReasons } from '@/domain/eligibility';
import { Badge, Button, Card, DataTable, Dialog, EmptyState, IconAction, PageHeader, RowActions, SearchField, Select } from '@/shared/components/ui';
import { CaptainStatusBadge, FreshnessBadge } from '@/shared/components/StatusBadge';
import { formatRelative } from '@/shared/lib/format';
import { cn } from '@/shared/lib/cn';
import { WalletOperationDialog } from '../wallets/WalletOperationDialog';
import { CaptainFormDialog } from './CaptainFormDialog';
import { CaptainDetailDrawer } from './CaptainDetailDrawer';
import { CaptainRatingForm } from './CaptainRatingForm';
import { CaptainStatusDialog } from './CaptainStatusDialog';
import { DuplicateUsernamesNotice } from '../DuplicateUsernamesNotice';
import { DEMO_ADMIN } from '@/app/routes';

type AccountFilter = '' | 'active' | 'inactive';
type AvailabilityFilter = '' | 'available' | 'busy' | 'offline';

/** Availability as shown to Admin: busy while delivering, otherwise the Captain's own switch. */
const availabilityOf = (v: CaptainView): Exclude<AvailabilityFilter, ''> => (v.activeOrderId ? 'busy' : v.captain.availability === 'available' ? 'available' : 'offline');
const AVAILABILITY_LABEL = { available: 'متاح', busy: 'في توصيل', offline: 'غير متاح' } as const;

const HEADERS = ['رقم الكابتن', 'الكابتن', 'التوفر', 'الحساب', 'الأهلية للعروض', 'آخر موقع', 'المحفظة', 'التقييم', 'المكتملة'];
const LEGEND = [
  { icon: <Eye />, label: 'عرض التفاصيل', description: 'ملف الكابتن وسجل توصيلاته.' },
  { icon: <Pencil />, label: 'تعديل البيانات', description: 'الاسم والهاتف وبيانات الدخول.' },
  { icon: <Wallet />, label: 'شحن المحفظة', description: 'إضافة رصيد لمحفظة الكابتن.' },
  { icon: <Star />, label: 'تقييم الكابتن', description: 'تقييم من 1 إلى 5 نجوم.' },
  { icon: <MapPin />, label: 'فتح الموقع على الخريطة', description: 'يظهر على الخريطة الحية. غير متاح إن لم يُسجَّل للكابتن موقع بعد.' },
  { icon: <Power />, label: 'تفعيل / إيقاف الحساب', description: 'يطلب تأكيداً أولاً. الكابتن الموقوف لا يستلم عروض الطلبات.' },
];

export function CaptainsPage() {
  const now = useNow(5000);
  const views = useCaptainViews(now);
  const orders = useAppStore((s) => s.orders);
  const [q, setQ] = useState('');
  const [account, setAccount] = useState<AccountFilter>('');
  const [availability, setAvailability] = useState<AvailabilityFilter>('');
  const [editing, setEditing] = useState<Captain | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [recharging, setRecharging] = useState<CaptainView | null>(null);
  const [rating, setRating] = useState<Captain | null>(null);
  const [toggling, setToggling] = useState<Captain | null>(null);

  const needle = q.trim();
  const number = parseCaptainNumber(needle);
  const filtered = views.filter(
    (v) =>
      (!needle || (number !== null ? v.captain.captainNumber === number : [v.captain.fullName, v.captain.phone].some((x) => x.includes(needle)))) &&
      (!account || v.captain.status === account) &&
      (!availability || availabilityOf(v) === availability),
  );
  const filtering = !!(needle || account || availability);
  const reset = () => {
    setQ('');
    setAccount('');
    setAvailability('');
  };

  return (
    <>
      <PageHeader
        title="الكباتن"
        // D-A103: no direct Captain creation here; new Captains come from approved registrations,
        // reviewed in the real Admin area only (no link from this demo page since 2026-12-07).
        description="متابعة الكباتن المعتمدين: التوفر والأهلية والموقع والمحفظة. الكباتن الجدد يسجّلون من التطبيق ويُعتمدون في لوحة الإدارة الحية."
      />
      <DuplicateUsernamesNotice />
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-4">
        <SearchField label="بحث في الكباتن" className="min-w-0 w-full sm:w-auto sm:min-w-[200px] max-w-md flex-1" placeholder="رقم الكابتن، الاسم أو الهاتف" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="w-full sm:w-48">
        <Select aria-label="حالة التوفر" value={availability} onChange={(e) => setAvailability(e.target.value as AvailabilityFilter)}>
          <option value="">كل حالات التوفر</option>
          <option value="available">{AVAILABILITY_LABEL.available}</option>
          <option value="busy">{AVAILABILITY_LABEL.busy}</option>
          <option value="offline">{AVAILABILITY_LABEL.offline}</option>
        </Select>
        </div>
        <div className="w-full sm:w-44">
        <Select aria-label="حالة الحساب" value={account} onChange={(e) => setAccount(e.target.value as AccountFilter)}>
          <option value="">كل الحسابات</option>
          <option value="active">مفعّل</option>
          <option value="inactive">موقوف</option>
        </Select>
        </div>
        {filtering && <Button variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={reset}>مسح الفلاتر</Button>}
      </Card>
      <Card>
        {filtered.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="لا يوجد كباتن مطابقون"
            action={filtering && <Button variant="outline" icon={<RotateCcw className="h-4 w-4" />} onClick={reset}>مسح الفلاتر</Button>}
          />
        ) : (
          <DataTable headers={HEADERS} actionsLegend={LEGEND} legendTitle="شرح إجراءات الكباتن" toolbar={<span aria-live="polite">{filtered.length} من {views.length} كابتن</span>} minWidth={1160}>
            {filtered.map((v) => {
              const c = v.captain;
              const avail = availabilityOf(v);
              return (
                <tr key={c.id}>
                  <td className="whitespace-nowrap px-4 py-3 font-bold"><bdi dir="ltr">{formatCaptainNumber(c.captainNumber)}</bdi></td>
                  <td className="px-4 py-3">
                    <p className="whitespace-nowrap font-bold text-ink">{c.fullName}</p>
                    <p className="whitespace-nowrap text-xs text-ink-muted" dir="ltr" style={{ textAlign: 'right' }}>{c.phone}</p>
                  </td>
                  <td className="px-4 py-3">{c.status === 'active' ? <CaptainStatusBadge status={avail} /> : <span className="text-xs text-ink-muted">—</span>}</td>
                  <td className="px-4 py-3"><Badge tone={c.status === 'active' ? 'success' : 'danger'} dot>{c.status === 'active' ? 'مفعّل' : 'موقوف'}</Badge></td>
                  <td className="max-w-[220px] px-4 py-3">
                    {v.eligibility.eligible ? <Badge tone="success">مؤهل</Badge> : <span className="text-xs text-red-700">{describeReasons(v.eligibility.reasons)}</span>}
                  </td>
                  <td className="px-4 py-3">
                    <FreshnessBadge freshness={v.freshness} />
                    {c.lastLocation && <p className="mt-0.5 text-[11px] text-ink-muted">{formatRelative(c.lastLocation.recordedAt, now)}</p>}
                  </td>
                  <td className={cn('whitespace-nowrap px-4 py-3 font-bold', v.balance < 0 && 'text-red-700')}>{formatMoney(v.balance)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs">{c.rating !== undefined ? (
                      // 0 is a real rating (owner 2026-12-02): show the number beside the stars.
                      <span aria-label={`التقييم ${c.rating} من 5`}>
                        <span aria-hidden>{'★'.repeat(Math.round(c.rating))}{'☆'.repeat(5 - Math.round(c.rating))}</span>{' '}
                        <span dir="ltr" className="font-bold">{c.rating}/5</span>
                      </span>
                    ) : <span className="text-ink-muted">لم يُقيَّم</span>}</td>
                  <td className="px-4 py-3">{orders.filter((o) => o.captainId === c.id && o.status === 'delivered').length}</td>
                  <RowActions>
                    <IconAction icon={<Eye />} label="عرض التفاصيل" onClick={() => setDetailId(c.id)} />
                    <IconAction icon={<Pencil />} label="تعديل البيانات" onClick={() => setEditing(c)} />
                    <IconAction icon={<Wallet />} label="شحن المحفظة" tone="secondary" onClick={() => setRecharging(v)} />
                    <IconAction icon={<Star />} label="تقييم الكابتن" onClick={() => setRating(c)} />
                    <IconAction icon={<MapPin />} label="فتح الموقع على الخريطة" to={`${DEMO_ADMIN}/map?captain=${c.id}`} disabled={v.presence === 'hidden'} disabledReason="لا يظهر على الخريطة الحية: غير متاح أو لا يوجد موقع محدَّث" />
                    <IconAction icon={<Power />} label={c.status === 'active' ? 'إيقاف الحساب' : 'تفعيل الحساب'} tone={c.status === 'active' ? 'danger' : 'secondary'} onClick={() => setToggling(c)} />
                  </RowActions>
                </tr>
              );
            })}
          </DataTable>
        )}
      </Card>

      <CaptainFormDialog captain={editing} onClose={() => setEditing(null)} />
      <CaptainDetailDrawer
        captainId={detailId}
        onClose={() => setDetailId(null)}
        onEdit={(c) => { setDetailId(null); setEditing(c); }}
        onRecharge={(view) => setRecharging(view)}
      />
      <WalletOperationDialog view={recharging} kind="recharge" onClose={() => setRecharging(null)} />
      <CaptainStatusDialog captain={toggling} onClose={() => setToggling(null)} />
      <Dialog open={!!rating} onClose={() => setRating(null)} size="sm" title={`تقييم ${rating?.fullName ?? ''}`}>
        {rating && <CaptainRatingForm key={rating.id} captain={rating} onSaved={() => setRating(null)} />}
      </Dialog>
    </>
  );
}
