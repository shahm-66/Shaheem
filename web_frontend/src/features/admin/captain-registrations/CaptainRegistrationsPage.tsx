import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Inbox, LogOut, PlugZap, RefreshCw, ServerCog, UserCheck, X } from 'lucide-react';
import { useBackend, useBackendAdmin, type BackendAdmin, type BackendWiring } from '@/app/backend';
import type { CaptainRegistrationRow, RegistrationDecision } from '@/application/captainRegistrations';
import { Button, Card, ConfirmDialog, DataTable, EmptyState, PageHeader } from '@/shared/components/ui';
import { formatDateTime } from '@/shared/lib/format';
import { BackendAdminSignIn } from './BackendAdminSignIn';
import { failureMessage } from './messages';
import { useRegistrationQueue } from './useRegistrationQueue';

const TITLE = 'طلبات تسجيل الكباتن';
const DESCRIPTION = 'طلبات الكباتن الذين سجّلوا من التطبيق. لا يحصل المتقدّم على أي صلاحية قبل قرارك.';
const HEADERS = ['الاسم الكامل', 'رقم الهاتف', 'اسم المستخدم', 'وقت التقديم', 'القرار'];

/**
 * «طلبات تسجيل الكباتن» (D-A103, Admin only — the route sits under `RequireSession role="admin"`
 * and every call is authorized again by the server).
 *
 * States: API not configured → explanation; checking the saved session → loading; no backend
 * Admin session → `BackendAdminSignIn`; otherwise the live pending queue from the server.
 */
export function CaptainRegistrationsPage() {
  const backend = useBackend();
  const admin = useBackendAdmin(backend);
  const [restoring, setRestoring] = useState(!!backend && !admin);

  // A page reload loses the in-memory token: try the HttpOnly refresh cookie once.
  useEffect(() => {
    if (!backend || backend.client.currentAdmin()) return setRestoring(false);
    let live = true;
    setRestoring(true);
    void backend.client.restore().finally(() => live && setRestoring(false));
    return () => { live = false; };
  }, [backend]);

  return (
    <>
      <PageHeader title={TITLE} description={DESCRIPTION} />
      {!backend ? (
        <Card>
          <EmptyState
            icon={<PlugZap className="h-6 w-6" />}
            title="الربط بخادم شهم غير مهيأ"
            description="هذه الصفحة تعمل مع خادم شهم فقط. عيّن VITE_SHAHM_API_BASE_URL عند تشغيل لوحة الإدارة، ولا تُعرض هنا بيانات تجريبية."
          />
        </Card>
      ) : restoring ? (
        <Card><p role="status" className="px-5 py-10 text-center text-sm text-ink-muted">جارٍ التحقق من جلسة الخادم…</p></Card>
      ) : !admin ? (
        <BackendAdminSignIn backend={backend} />
      ) : (
        <>
          <BackendSessionBar backend={backend} admin={admin} />
          <RegistrationQueue backend={backend} />
        </>
      )}
    </>
  );
}

/**
 * Who is signed in to the SHAHM server, and the way out. Ending this backend session revokes it on
 * the server; the prototype's own (demo) session is not touched.
 */
function BackendSessionBar({ backend, admin }: { backend: BackendWiring; admin: BackendAdmin }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cream-deep bg-white px-4 py-2.5 text-sm">
      <p className="flex items-center gap-2 text-ink-soft">
        <ServerCog className="h-4 w-4 text-sand-ink" aria-hidden />
        متصل بخادم شهم باسم <span dir="ltr" className="font-bold text-ink">{admin.username}</span>
      </p>
      <Button variant="ghost" size="sm" icon={<LogOut className="h-4 w-4" />} onClick={() => setConfirming(true)}>
        الخروج من الخادم
      </Button>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          await backend.client.signOut();
          return true;
        }}
        title="تأكيد الخروج من خادم شهم"
        confirmLabel="الخروج"
        variant="danger"
      >
        <p className="text-sm text-ink-soft">تنتهي جلستك في الخادم على هذا المتصفح، وتحتاج إلى الدخول مرة أخرى لمراجعة طلبات التسجيل. لا يتأثر حسابك في لوحة العرض.</p>
      </ConfirmDialog>
    </div>
  );
}

/** The pending queue with approve/reject on each row. */
function RegistrationQueue({ backend }: { backend: BackendWiring }) {
  const onSessionLost = useCallback(() => void backend.client.signOut(), [backend]);
  const { state, reload, decide, savingIds } = useRegistrationQueue(backend.registrations, onSessionLost);
  const [pending, setPending] = useState<{ row: CaptainRegistrationRow; decision: RegistrationDecision } | null>(null);

  if (state.phase === 'loading') {
    return <Card><p role="status" className="px-5 py-10 text-center text-sm text-ink-muted">جارٍ تحميل طلبات التسجيل…</p></Card>;
  }
  if (state.phase === 'error') {
    return (
      <Card>
        <EmptyState
          icon={<RefreshCw className="h-6 w-6" />}
          title="تعذّر تحميل طلبات التسجيل"
          description={failureMessage(state.failure)}
          action={<Button variant="outline" icon={<RefreshCw className="h-4 w-4" />} onClick={() => void reload()}>إعادة المحاولة</Button>}
        />
      </Card>
    );
  }

  const { rows, refreshing } = state;
  const refresh = (
    <Button variant="ghost" size="sm" icon={<RefreshCw className="h-4 w-4" />} loading={refreshing} onClick={() => void reload()}>
      تحديث
    </Button>
  );

  return (
    <>
      <Card>
        {rows.length === 0 ? (
          <EmptyState
            icon={<Inbox className="h-6 w-6" />}
            title="لا توجد طلبات تسجيل بانتظار المراجعة"
            description="تظهر هنا الطلبات الجديدة عند التحديث. الكباتن المعتمدون في صفحة «الكباتن»."
            action={<div className="flex flex-wrap justify-center gap-2">{refresh}<Link to="/admin/captains" className="inline-flex h-8 items-center rounded-lg px-3 text-sm font-bold text-secondary hover:bg-cream-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300">الكباتن</Link></div>}
          />
        ) : (
          <>
            <div className="flex min-h-12 items-center justify-between gap-2 border-b border-cream-deep px-4 py-1">
              <span className="text-sm text-ink-muted" aria-live="polite">{rows.length} طلب بانتظار المراجعة</span>
              {refresh}
            </div>
            <DataTable headers={HEADERS} minWidth={860}>
              {rows.map((row) => {
                const saving = savingIds.has(row.requestId);
                return (
                  <tr key={row.requestId} aria-busy={saving || undefined}>
                    <td className="px-4 py-3"><span className="whitespace-nowrap text-base font-bold text-ink">{row.fullName}</span></td>
                    <td className="px-4 py-3"><span dir="ltr" className="whitespace-nowrap text-base font-bold text-ink">{row.phoneNumber}</span></td>
                    <td className="px-4 py-3"><span dir="ltr" className="whitespace-nowrap text-ink-soft">{row.username}</span></td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-ink-muted">{formatDateTime(Date.parse(row.submittedAt))}</td>
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="secondary" icon={<Check className="h-4 w-4" />} disabled={saving} aria-label={`موافقة على طلب ${row.fullName}`} onClick={() => setPending({ row, decision: 'approve' })}>موافقة</Button>
                        <Button size="sm" variant="outline" className="text-red-700" icon={<X className="h-4 w-4" />} disabled={saving} aria-label={`رفض طلب ${row.fullName}`} onClick={() => setPending({ row, decision: 'reject' })}>رفض</Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </DataTable>
          </>
        )}
      </Card>

      <ConfirmDialog
        open={!!pending}
        onClose={() => setPending(null)}
        onConfirm={() => (pending ? decide(pending.row, pending.decision) : true)}
        title={pending?.decision === 'approve' ? 'تأكيد الموافقة' : 'تأكيد الرفض'}
        confirmLabel={pending?.decision === 'approve' ? 'موافقة' : 'رفض'}
        variant={pending?.decision === 'approve' ? 'secondary' : 'danger'}
      >
        {pending && (
          <div className="space-y-3 text-sm text-ink-soft">
            <p className="flex items-center gap-2 font-bold text-ink">
              <UserCheck className="h-4 w-4" aria-hidden /> {pending.row.fullName} — <span dir="ltr">{pending.row.phoneNumber}</span>
            </p>
            <p>
              {pending.decision === 'approve'
                ? 'سيُنشأ حساب كابتن بحالة «غير متاح» ورصيد صفر، ويمكنه تسجيل الدخول في التطبيق باسم المستخدم وكلمة المرور اللذين اختارهما. القرار نهائي.'
                : 'لن يتمكن المتقدّم من الدخول، ويبقى اسم المستخدم محجوزاً. القرار نهائي.'}
            </p>
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}
