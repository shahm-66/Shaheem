import { useState } from 'react';
import { Check, Inbox, UserCheck, X } from 'lucide-react';
import { useAppStore } from '@/app/state';
import type { DemoCaptainRegistration } from '@/domain/types';
import { reportResult } from '@/shared/components/toast';
import { Button, Card, ConfirmDialog, DataTable, EmptyState, PageHeader, SimTag } from '@/shared/components/ui';
import { formatDateTime } from '@/shared/lib/format';

const HEADERS = ['الاسم الكامل', 'رقم الهاتف', 'اسم المستخدم', 'وقت التقديم', 'القرار'];
type Decision = 'approve' | 'reject';

/**
 * Demo «طلبات تسجيل الكباتن» (`/demo/admin/captain-registrations`; D-A103 demo, demo parity D-A115).
 * Same shape as the real screen, over the demo store: approving creates the demo Captain (offline,
 * zero balance), rejecting creates nothing. New requests come from the presenter tool that stands in
 * for the Captain app («أدوات العرض» → «طلب تسجيل كابتن»). Demo routes only.
 */
export function DemoCaptainRegistrationsPage() {
  const requests = useAppStore((s) => s.registrationRequests);
  const decideCaptainRegistration = useAppStore((s) => s.decideCaptainRegistration);
  const [pending, setPending] = useState<{ row: DemoCaptainRegistration; decision: Decision } | null>(null);
  const rows = requests.filter((r) => r.status === 'pending');

  const decide = (row: DemoCaptainRegistration, decision: Decision) =>
    reportResult(decideCaptainRegistration(row.id, decision), decision === 'approve' ? `تمت الموافقة على ${row.fullName} — أُنشئ حساب الكابتن` : `تم رفض طلب ${row.fullName}`);

  return (
    <>
      <PageHeader title="طلبات تسجيل الكباتن" description="طلبات الكباتن الذين سجّلوا من التطبيق. لا يحصل المتقدّم على أي صلاحية قبل قرارك." actions={<SimTag>بيانات تجريبية</SimTag>} />
      <Card>
        {rows.length === 0 ? (
          <EmptyState
            icon={<Inbox className="h-6 w-6" />}
            title="لا توجد طلبات تسجيل بانتظار المراجعة"
            description="في النسخة التجريبية تُضاف الطلبات من «أدوات العرض» ← «طلب تسجيل كابتن» بدلاً من تطبيق الكابتن."
          />
        ) : (
          <>
            <div className="flex min-h-12 items-center border-b border-cream-deep px-4 py-1">
              <span className="text-sm text-ink-muted" aria-live="polite">{rows.length} طلب بانتظار المراجعة</span>
            </div>
            <DataTable headers={HEADERS} minWidth={860}>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-3"><span className="whitespace-nowrap text-base font-bold text-ink">{row.fullName}</span></td>
                  <td className="px-4 py-3"><span dir="ltr" className="whitespace-nowrap text-base font-bold text-ink">{row.phone}</span></td>
                  <td className="px-4 py-3"><span dir="ltr" className="whitespace-nowrap text-ink-soft">{row.username}</span></td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-ink-muted">{formatDateTime(row.submittedAt)}</td>
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" icon={<Check className="h-4 w-4" />} aria-label={`موافقة على طلب ${row.fullName}`} onClick={() => setPending({ row, decision: 'approve' })}>موافقة</Button>
                      <Button size="sm" variant="outline" className="text-red-700" icon={<X className="h-4 w-4" />} aria-label={`رفض طلب ${row.fullName}`} onClick={() => setPending({ row, decision: 'reject' })}>رفض</Button>
                    </div>
                  </td>
                </tr>
              ))}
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
              <UserCheck className="h-4 w-4" aria-hidden /> {pending.row.fullName} — <span dir="ltr">{pending.row.phone}</span>
            </p>
            <p>
              {pending.decision === 'approve'
                ? 'سيُنشأ حساب كابتن تجريبي بحالة «غير متاح» ورصيد صفر، ويظهر في «قائمة الكباتن» ومحاكي الكابتن.'
                : 'لن يُنشأ أي حساب لهذا المتقدّم.'}
            </p>
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}
