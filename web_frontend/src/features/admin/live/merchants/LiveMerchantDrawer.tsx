import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Marker } from 'react-leaflet';
import { History, KeyRound, Pencil, RotateCcw, Tags, UserPen } from 'lucide-react';
import { useBackend } from '@/app/backend';
import { REAL_ADMIN } from '@/app/routes';
import type { AdminMerchantView } from '@/application/adminMerchants';
import { formatMoney } from '@/domain/money';
import { Badge, Button, Card, DetailRow, Drawer, Toggle } from '@/shared/components/ui';
import { OrderStatusBadge } from '@/shared/components/StatusBadge';
import { ExternalOrderBadge } from './ExternalOrderBadge';
import { BaseMap } from '@/shared/components/map/BaseMap';
import { merchantIcon } from '@/shared/components/map/markers';
import { formatDate, formatDateTime } from '@/shared/lib/format';
import { CommercialStatusDialog } from './CommercialStatusDialog';
import { LoginAccessDialog } from './LoginAccessDialog';
import { PasswordResetDialog } from './PasswordResetDialog';
import { RenameDialog } from './RenameDialog';
import { COMMERCIAL_ACTIVE, COMMERCIAL_INACTIVE, LOGIN_ACTIVE, LOGIN_INACTIVE, readFailureMessage, RENAME_UNAVAILABLE } from './messages';
import { useAdminRead } from './useAdminRead';

export const RECENT_ORDERS = 10;

/** Category text: the catalogue label, or an honest note for a null or legacy code. */
export function categoryText(m: AdminMerchantView): string {
  if (m.categoryCode === null) return 'غير مصنّف';
  const label = m.categoryLabel ?? m.categoryCode;
  return m.categorySelectable ? label : `${label} (فئة سابقة)`;
}

function Retry({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-800">
      {text}
      <Button size="sm" variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={onRetry}>إعادة المحاولة</Button>
    </p>
  );
}

/**
 * The live Merchant details drawer (2026-12-08). Reads the branch with its pricing counters
 * (`GET /admin/merchants/{id}/summary`, no pricing rows) and its ten latest orders (`GET …/orders`). The commercial status
 * (new orders) and the sign-in status are separate switches with separate confirmations. The
 * prototype's "enabled areas" number counted active prices; here coverage, active prices and
 * orderable destinations are shown as the server counts them. `canRename` is the server's provisioning
 * setting: where it is off, the rename action is disabled and the drawer says why.
 */
export function LiveMerchantDrawer({ merchantId, canRename, onClose, onEdit, onChanged }: {
  merchantId: string | null;
  canRename: boolean;
  onClose: () => void;
  onEdit: (m: AdminMerchantView) => void;
  onChanged: (m: AdminMerchantView) => void;
}) {
  if (!merchantId) return null;
  return <DrawerBody key={merchantId} merchantId={merchantId} canRename={canRename} onClose={onClose} onEdit={onEdit} onChanged={onChanged} />;
}

function DrawerBody({ merchantId, canRename, onClose, onEdit, onChanged }: { merchantId: string; canRename: boolean; onClose: () => void; onEdit: (m: AdminMerchantView) => void; onChanged: (m: AdminMerchantView) => void }) {
  const port = useBackend()!.adminMerchants;
  const summary = useAdminRead(() => port.summary(merchantId), merchantId);
  const orders = useAdminRead((signal) => port.orders(merchantId, 1, RECENT_ORDERS, signal), merchantId);
  const [dialog, setDialog] = useState<'commercial' | 'login' | 'password' | 'rename' | null>(null);
  const { merchant: m, pricing } = summary.state.status === 'ok' ? summary.state.value : { merchant: null, pricing: null };

  const refreshed = (next: AdminMerchantView) => {
    onChanged(next);
    summary.reload(true);
  };

  /** The sign-in switch answers with the account only, so the branch is read again, once, for both the drawer and the list. */
  const loginChanged = () => void port.summary(merchantId).then((out) => {
    if (!out.ok) return;
    onChanged(out.value.merchant);
    summary.update(() => out.value);
  });

  // An Escape meant for the dialog on top must not close the drawer under it as well.
  const close = () => { if (!dialog) onClose(); };

  return (
    <Drawer
      open
      onClose={close}
      title={m?.storeName ?? 'تفاصيل التاجر'}
      subtitle={m && (
        <span className="flex flex-wrap gap-1.5">
          <Badge tone={m.active ? 'success' : 'danger'} dot>{m.active ? COMMERCIAL_ACTIVE : COMMERCIAL_INACTIVE}</Badge>
          <Badge tone={m.loginActive ? 'neutral' : 'danger'} dot>{m.loginActive ? LOGIN_ACTIVE : LOGIN_INACTIVE}</Badge>
        </span>
      )}
      footer={m && (
        <>
          <Link to={`${REAL_ADMIN}/merchants/${m.merchantId}/pricing`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white hover:bg-primary-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300">
            <Tags className="h-4 w-4" aria-hidden /> مناطق التوصيل والأسعار
          </Link>
          <Button variant="outline" icon={<Pencil className="h-4 w-4" />} onClick={() => onEdit(m)}>تعديل</Button>
        </>
      )}
    >
      {summary.state.status === 'loading' && <p role="status" className="py-8 text-center text-sm text-ink-muted">جارٍ تحميل بيانات التاجر…</p>}
      {summary.state.status === 'failed' && <Card className="p-4"><Retry text={readFailureMessage(summary.state.failure)} onRetry={() => summary.reload()} /></Card>}
      {m && pricing && (
        <>
          <Card className="divide-y divide-cream-dark px-4">
            <div className="py-3">
              <Toggle checked={m.active} onChange={() => setDialog('commercial')} label="استقبال الطلبات" description="الفرع الموقوف لا يستطيع إنشاء طلبات جديدة؛ سجلاته تبقى." />
            </div>
            <div className="py-3">
              <Toggle checked={m.loginActive} onChange={() => setDialog('login')} label="السماح بتسجيل الدخول" description="إيقافه ينهي جلسات الحساب ولا يغيّر حالة الطلبات." />
            </div>
          </Card>

          {m.pickup ? (
            <BaseMap className="h-48" center={{ lat: m.pickup.lat, lng: m.pickup.lng }} zoom={15} label="موقع الاستلام">
              <Marker position={[m.pickup.lat, m.pickup.lng]} icon={merchantIcon()} title="موقع الاستلام" />
            </BaseMap>
          ) : (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">لا يوجد موقع استلام محفوظ لهذا الفرع (سجل قديم). أضفه من «تعديل».</p>
          )}

          <Card className="px-4 py-2">
            <dl className="divide-y divide-cream-dark">
              <DetailRow label="فئة النشاط">{categoryText(m)}</DetailRow>
              <DetailRow label="الهاتف"><span dir="ltr">{m.phone}</span></DetailRow>
              <DetailRow label="المحافظة">{m.pickupGovernorateName ?? <span className="text-ink-muted">غير محددة</span>}</DetailRow>
              <DetailRow label="منطقة الاستلام">{m.pickupAreaLabel ?? <span className="text-ink-muted">غير محددة</span>}</DetailRow>
              {m.pickup && !m.pickup.active && <DetailRow label="موقع الاستلام">موقوف</DetailRow>}
              <DetailRow label="تاريخ الإنشاء"><span className="whitespace-nowrap">{formatDate(m.createdAt)}</span></DetailRow>
            </dl>
          </Card>

          <Card className="px-4 py-2">
            <h3 className="pt-2 text-sm font-bold">حساب الدخول</h3>
            <dl className="divide-y divide-cream-dark">
              <DetailRow label="اسم المستخدم"><span dir="ltr">{m.username}</span></DetailRow>
            </dl>
            <div className="flex flex-wrap gap-2 py-2">
              <Button size="sm" variant="outline" icon={<UserPen className="h-4 w-4" />} onClick={() => setDialog('rename')} disabled={!canRename} aria-describedby={canRename ? undefined : 'merchant-rename-off'}>تغيير اسم المستخدم</Button>
              <Button size="sm" variant="outline" icon={<KeyRound className="h-4 w-4" />} onClick={() => setDialog('password')}>إعادة تعيين كلمة المرور</Button>
            </div>
            {!canRename && <p id="merchant-rename-off" className="pb-2 text-xs text-ink-muted">{RENAME_UNAVAILABLE}</p>}
          </Card>

          <Card className="px-4 py-2">
            <h3 className="pt-2 text-sm font-bold">التغطية والأسعار</h3>
            <dl className="divide-y divide-cream-dark">
              <DetailRow label="مناطق مغطاة">{pricing.covered} من {pricing.activeDestinations} منطقة مفعّلة</DetailRow>
              <DetailRow label="أسعار مفعّلة">{pricing.priced}</DetailRow>
              <DetailRow label="مناطق متاحة للطلب">{pricing.orderable}</DetailRow>
            </dl>
          </Card>

          <Card className="p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">طلبات التاجر ({m.orderCount})</h3>
              <span className="text-xs text-ink-muted">طلبات مفتوحة: {m.openOrderCount}</span>
            </div>
            {orders.state.status === 'loading' && <p role="status" className="py-2 text-sm text-ink-muted">جارٍ تحميل الطلبات…</p>}
            {orders.state.status === 'failed' && <Retry text={readFailureMessage(orders.state.failure)} onRetry={() => orders.reload()} />}
            {orders.state.status === 'ok' && (
              <ul className="divide-y divide-cream-dark">
                {orders.state.value.items.map((o) => (
                  <li key={o.orderId} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <span className="font-mono font-bold" dir="ltr">{o.orderNumber}</span>
                    <ExternalOrderBadge origin={o.origin} />
                    <span className="flex-1 text-ink-muted">{o.destinationLabel} · <span className="whitespace-nowrap">{formatDateTime(o.createdAt)}</span></span>
                    <span className="font-bold">{formatMoney(o.fee)}</span>
                    <OrderStatusBadge status={o.status} />
                  </li>
                ))}
                {orders.state.value.items.length === 0 && <li className="py-4 text-center text-sm text-ink-muted">لا توجد طلبات بعد</li>}
              </ul>
            )}
            {m.orderCount > 0 && (
              <Link to={`${REAL_ADMIN}/merchants/${m.merchantId}/orders`} className="mt-2 inline-flex items-center gap-1 text-sm font-bold text-primary hover:underline">
                <History className="h-4 w-4" aria-hidden /> كل طلبات التاجر
              </Link>
            )}
          </Card>

          <CommercialStatusDialog merchant={dialog === 'commercial' ? m : null} onClose={() => setDialog(null)} onChanged={refreshed} />
          <LoginAccessDialog merchant={dialog === 'login' ? m : null} onClose={() => setDialog(null)} onChanged={loginChanged} />
          <PasswordResetDialog account={dialog === 'password' ? { userId: m.userId, username: m.username, name: m.storeName } : null} who="التاجر" reset={port.resetPassword} onClose={() => setDialog(null)} />
          <RenameDialog merchant={dialog === 'rename' ? m : null} onClose={() => setDialog(null)} onRenamed={(next) => { setDialog(null); refreshed(next); }} />
        </>
      )}
    </Drawer>
  );
}
