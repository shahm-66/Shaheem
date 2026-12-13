import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Inbox, LogIn, PlugZap, RefreshCw, UserCheck, X } from 'lucide-react';
import { useBackend, useBackendAdmin, type BackendWiring } from '@/app/backend';
import { REAL_LOGIN } from '@/app/routes';
import type { CaptainRegistrationRow, RegistrationDecision } from '@/application/captainRegistrations';
import { TablePagination } from '@/shared/components/ui/TablePagination';
import { Button, Card, ConfirmDialog, DataTable, EmptyState, PageHeader } from '@/shared/components/ui';
import { formatDateTime } from '@/shared/lib/format';
import { failureMessage } from './messages';
import { useRegistrationQueue } from './useRegistrationQueue';

const TITLE = 'طلبات تسجيل الكباتن';
const DESCRIPTION = 'طلبات الكباتن الذين سجّلوا من التطبيق. لا يحصل المتقدّم على أي صلاحية قبل قرارك.';
const HEADERS = ['الاسم الكامل', 'رقم الهاتف', 'اسم المستخدم', 'وقت التقديم', 'القرار'];

/**
 * «طلبات تسجيل الكباتن» (D-A103), a page of the real Admin area (`/admin/captain-registrations`).
 * `RequireBackendAdmin` has already restored or required the Admin session (2026-12-07), so there
 * is no second sign-in here; every call is authorized again by the server, and a refused session
 * ends the backend session, which returns the Admin to `/login`.
 *
 * States: API not configured → explanation; no Admin session (only if rendered outside the guard)
 * → a link to `/login`; otherwise the live pending queue from the server.
 */
export function CaptainRegistrationsPage() {
  const backend = useBackend();
  const admin = useBackendAdmin(backend);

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
      ) : !admin ? (
        <Card>
          <EmptyState
            icon={<LogIn className="h-6 w-6" />}
            title="سجّل الدخول بحساب مدير"
            description="مراجعة طلبات التسجيل تحتاج إلى جلسة مدير في خادم شهم."
            action={<Link to={REAL_LOGIN} className={LINK_BUTTON}>تسجيل الدخول</Link>}
          />
        </Card>
      ) : (
        <RegistrationQueue backend={backend} />
      )}
    </>
  );
}

const LINK_BUTTON = 'inline-flex h-8 items-center rounded-lg px-3 text-sm font-bold text-secondary hover:bg-cream-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300';

/** The pending queue with approve/reject on each row. */
function RegistrationQueue({ backend }: { backend: BackendWiring }) {
  const onSessionLost = useCallback(() => void backend.client.signOut(), [backend]);
  const { state, setPage, reload, decide, savingIds } = useRegistrationQueue(backend.registrations, onSessionLost);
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

  const { data, refreshing } = state;
  const rows = data.items;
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
            description="تظهر هنا الطلبات الجديدة عند التحديث. الطلب المعتمد يصبح حساب كابتن يدخل من التطبيق."
            action={refresh}
          />
        ) : (
          <>
            <div className="flex min-h-12 items-center justify-between gap-2 border-b border-cream-deep px-4 py-1">
              <span className="text-sm text-ink-muted" aria-live="polite">{data.total > data.returnedCount ? `${data.returnedCount} من ${data.total}` : data.total} طلب بانتظار المراجعة</span>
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
            <TablePagination label="صفحات طلبات التسجيل" page={data.page} total={data.total} pageSize={data.pageSize} onPageChange={setPage} />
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
