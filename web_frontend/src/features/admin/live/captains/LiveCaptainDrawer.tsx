import { useEffect } from 'react';
import { MapPin, Pencil, Wallet } from 'lucide-react';
import { useBackend } from '@/app/backend';
import type { AdminCaptainDetailView } from '@/application/adminCaptains';
import { eligibilityReasonLabel } from '@/application/adminDispatch';
import { formatExactFils } from '@/domain/money';
import { Badge, Button, Card, DetailRow, Drawer, Toggle } from '@/shared/components/ui';
import { formatDate, formatDateTime, formatTime } from '@/shared/lib/format';
import { useAdminRead } from '../merchants/useAdminRead';
import { ReadProblem } from './CaptainDetailGate';
import { LiveCaptainRatingForm } from './LiveCaptainRatingForm';
import { captainReadMessage, DELIVERIES_UNAVAILABLE, MAP_UNAVAILABLE, RECHARGE_PENDING } from './messages';

/**
 * Live Captain details (2026-12-13), after the demo drawer but only with values the server has. The
 * sections whose source does not exist yet (location, completed deliveries) say so and show no number.
 * Offer eligibility is the server's reading for a private offer at the time shown; it is checked again
 * when an offer is sent and accepted. `change` is the last confirmed change made outside the drawer.
 */
export function LiveCaptainDrawer({ captainId, change, onClose, onEdit, onToggle, onRated }: {
  captainId: string;
  /** A new object per confirmed write to this Captain; `detail` is absent when only a re-read is right. */
  change: { captainId: string; detail?: AdminCaptainDetailView } | null;
  onClose: () => void;
  onEdit: (captain: AdminCaptainDetailView) => void;
  onToggle: (captain: AdminCaptainDetailView) => void;
  onRated: (next: AdminCaptainDetailView, replayed: boolean) => void;
}) {
  const port = useBackend()!.adminCaptains;
  const detail = useAdminRead(() => port.detail(captainId), captainId);
  const eligibility = useAdminRead(() => port.eligibility(captainId), captainId);
  const { update, reload } = detail;
  const reloadEligibility = eligibility.reload;

  useEffect(() => {
    if (!change || change.captainId !== captainId) return;
    const next = change.detail;
    if (next) update(() => next);
    else {
      reload(true);
      reloadEligibility(true); // The account status is one of the eligibility conditions.
    }
  }, [change, captainId, update, reload, reloadEligibility]);

  const c = detail.state.status === 'ok' ? detail.state.value : null;
  const balance = c?.balanceExact == null ? null : formatExactFils(c.balanceExact);

  return (
    <Drawer
      open
      onClose={onClose}
      title={c?.fullName ?? 'تفاصيل الكابتن'}
      subtitle={c && (
        <span className="flex flex-wrap gap-1.5">
          <Badge tone={c.available ? 'success' : 'neutral'}>{c.available ? 'التوفر المعلن: متاح' : 'التوفر المعلن: غير متاح'}</Badge>
          <Badge tone={c.active ? 'success' : 'warning'} dot>{c.active ? 'الحساب نشط' : 'موقوف الدخول'}</Badge>
        </span>
      )}
      footer={c && (
        <>
          <p id="captain-recharge-pending" className="w-full text-xs text-ink-muted">{RECHARGE_PENDING}.</p>
          <Button variant="outline" icon={<Wallet className="h-4 w-4" />} disabled aria-describedby="captain-recharge-pending">شحن المحفظة</Button>
          <Button variant="outline" icon={<Pencil className="h-4 w-4" />} onClick={() => onEdit(c)}>تعديل</Button>
        </>
      )}
    >
      {detail.state.status === 'loading' && <p role="status" className="py-8 text-center text-sm text-ink-muted">جارٍ تحميل بيانات الكابتن…</p>}
      {detail.state.status === 'failed' && <Card className="p-4"><ReadProblem text={captainReadMessage(detail.state.failure)} onRetry={() => reload()} /></Card>}
      {c && (
        <>
          <Card className="p-4">
            <Toggle checked={c.active} onChange={() => onToggle(c)} label="حساب الكابتن مفعّل" description="الإيقاف ينهي جلساته ويمنع الدخول. لا يغيّر التوفر المعلن." />
          </Card>

          <Card className="px-4 py-2">
            <dl className="divide-y divide-cream-dark">
              <DetailRow label="رقم الكابتن"><bdi dir="ltr">{c.captainNumber}</bdi></DetailRow>
              <DetailRow label="اسم المستخدم"><bdi dir="ltr">{c.username}</bdi></DetailRow>
              <DetailRow label="الهاتف"><bdi dir="ltr">{c.phone}</bdi></DetailRow>
              <DetailRow label="رصيد المحفظة">{balance === null ? <span className="text-ink-muted">غير متاح</span> : <bdi dir="ltr" className={c.balanceExact!.startsWith('-') ? 'text-red-800' : undefined}>{balance}</bdi>}</DetailRow>
              <DetailRow label="التقييم الحالي">
                {c.rating === null ? <span className="text-ink-muted">لم يُقيَّم</span> : <><bdi dir="ltr">{c.rating}/5</bdi>{c.ratedAt !== null && <span className="block text-xs font-normal text-ink-muted">{formatDateTime(c.ratedAt)}</span>}</>}
              </DetailRow>
              <DetailRow label="تاريخ التسجيل"><span className="whitespace-nowrap">{formatDate(c.createdAt)}</span></DetailRow>
            </dl>
          </Card>

          <Card className="space-y-2 p-4">
            <h3 className="text-sm font-bold">الأهلية لاستلام عرض خاص</h3>
            {eligibility.state.status === 'loading' && <p role="status" className="text-sm text-ink-muted">جارٍ التحقق…</p>}
            {eligibility.state.status === 'failed' && <ReadProblem text={captainReadMessage(eligibility.state.failure)} onRetry={() => eligibility.reload()} />}
            {eligibility.state.status === 'ok' && (
              <>
                {eligibility.state.value.eligible
                  ? <Badge tone="success">مؤهل</Badge>
                  : <><Badge tone="warning">غير مؤهل</Badge><ul className="list-disc ps-5 text-sm text-ink-soft">{eligibility.state.value.reasons.map((r) => <li key={r}>{eligibilityReasonLabel(r)}</li>)}</ul></>}
                <p className="text-xs text-ink-muted">حسب الخادم عند {formatTime(eligibility.state.value.checkedAt)}. لا تخص طلباً بعينه ولا تشمل المسافة، ويُعاد التحقق عند إرسال العرض وقبوله.</p>
              </>
            )}
          </Card>

          <Card className="space-y-1 p-4">
            <h3 className="flex items-center gap-2 text-sm font-bold"><MapPin className="h-4 w-4 text-ink-muted" aria-hidden /> آخر موقع</h3>
            <p className="text-sm text-ink-muted">{MAP_UNAVAILABLE}.</p>
          </Card>

          <Card className="space-y-1 p-4">
            <h3 className="text-sm font-bold">التوصيلات المكتملة وآخر 3 أيام</h3>
            <p className="text-sm text-ink-muted">{DELIVERIES_UNAVAILABLE}</p>
          </Card>

          <Card className="space-y-3 p-4">
            <h3 className="text-sm font-bold">تقييم الكابتن</h3>
            <LiveCaptainRatingForm captain={c} onSaved={onRated} />
          </Card>
        </>
      )}
    </Drawer>
  );
}
